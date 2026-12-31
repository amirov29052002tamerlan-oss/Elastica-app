import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  ALTEGIO_IMPORT_ENTITIES,
  addDays,
  type AltegioImportCounts,
  type AltegioImportEntity,
  type AltegioImportProblem,
  type AltegioImportReport,
  type Settings,
  zonedDate,
} from '@elastica/shared';
import { AppException } from '../../../../common/errors/app-exception.js';
import { Clock } from '../../../../common/clock.js';
import { isExclusionViolation, isUniqueViolation, lockSession } from '../../../../common/db/tx.js';
import { DAY } from '../../../../common/time/studio-time.js';
import { PrismaService } from '../../../../prisma/prisma.service.js';
import { AuditService } from '../../../audit/audit.service.js';
import { byPreference, checkEligibility } from '../../../memberships/eligibility.js';
import { LedgerService } from '../../../memberships/ledger.service.js';
import { SettingsService } from '../../../settings/settings.service.js';
import { AltegioGateway } from '../altegio.gateway.js';
import type { AltegioApi } from '../client/altegio-client.js';
import type {
  AltegioAppointment,
  AltegioClient,
  AltegioEvent,
  AltegioMembership,
  AltegioMembershipType,
  AltegioService,
  AltegioTeamMember,
} from '../client/types.js';
import {
  activationOf,
  altegioExpiry,
  altegioPhone,
  balanceOf,
  birthDate,
  coveredTargets,
  eventMinutes,
  freezeDaysOf,
  normName,
  parseAltegioTime,
  periodToDays,
  splitName,
  visitsLeftOf,
} from '../mapper.js';
import { AltegioRunsService } from '../runs.service.js';

const MAX_PROBLEMS = 500;
const IMPORT_COMMENT = 'Перенос из Altegio';
const USED_COMMENT = 'Использовано в Altegio до переноса';

/** Ids of entities the dry run would create: they do not exist, so they are placeholders. */
const planned = (altegioId: string) => `planned:${altegioId}`;
const isPlanned = (id: string) => id.startsWith('planned:');

interface Branch {
  id: string;
  name: string;
  timezone: string;
  locationId: string;
  roomId: string | null;
}

/** Everything read from Altegio before any write. */
interface Source {
  services: AltegioService[];
  team: AltegioTeamMember[];
  clients: Array<AltegioClient & { locationId: string }>;
  types: AltegioMembershipType[];
  events: Array<AltegioEvent & { branch: Branch }>;
  appointments: Array<AltegioAppointment & { branch: Branch }>;
}

class Report {
  counts = Object.fromEntries(
    ALTEGIO_IMPORT_ENTITIES.map((e) => [
      e,
      { total: 0, created: 0, linked: 0, updated: 0, unchanged: 0, skipped: 0 },
    ]),
  ) as Record<AltegioImportEntity, AltegioImportCounts>;
  problems: AltegioImportProblem[] = [];
  problemsTotal = 0;

  count(entity: AltegioImportEntity, what: Exclude<keyof AltegioImportCounts, 'total'>) {
    this.counts[entity].total++;
    this.counts[entity][what]++;
  }

  /** A problem; `skip` also counts the entity as skipped. */
  problem(
    entity: AltegioImportEntity,
    altegioId: string,
    code: string,
    opts: { label?: string | null; detail?: string | null; skip?: boolean } = {},
  ) {
    if (opts.skip) this.count(entity, 'skipped');
    this.problemsTotal++;
    if (this.problems.length < MAX_PROBLEMS) {
      this.problems.push({
        entity,
        altegioId,
        code,
        label: opts.label ?? null,
        detail: opts.detail ?? null,
      });
    }
  }

  toJSON(requests: number): AltegioImportReport {
    return {
      counts: this.counts,
      problems: this.problems,
      problemsTotal: this.problemsTotal,
      requests,
    };
  }
}

interface Ctx {
  apply: boolean;
  actorId: string | null;
  now: Date;
  s: Settings;
  report: Report;
  serviceToClassType: Map<string, string>;
  categoryToClassTypes: Map<string, Set<string>>;
  staffToTrainer: Map<string, string>;
  /** Altegio client id → our user id */
  clientToUser: Map<string, string>;
  /** E.164 phone → our user id (memberships are found by phone) */
  phoneToUser: Map<string, { userId: string; locationId: string }>;
  typeMap: Map<string, string>;
  eventToSession: Map<string, string>;
  /** dry run: users that would get a membership (for counting bookings) */
  plannedMembershipUsers: Set<string>;
}

/**
 * Import from Altegio (CLAUDE.md «Интеграция с Altegio», mode `import`).
 * Reads everything first, then goes entity by entity: class types, trainers, clients,
 * membership types, memberships, the schedule ahead and its bookings. A dry run decides the
 * same way and writes nothing but the report. Everything is matched by `altegio_id` first,
 * so a second run creates nothing; each write is its own transaction, so an interrupted run
 * is simply started again. Clients are not notified.
 */
@Injectable()
export class AltegioImportService {
  private readonly logger = new Logger(AltegioImportService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AltegioGateway) private readonly gateway: AltegioGateway,
    @Inject(AltegioRunsService) private readonly runs: AltegioRunsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** Checks and registers a run; `execute` does the work (in the background from the admin). */
  async start(input: { dryRun: boolean; actorId: string | null; dryRunId?: string }) {
    this.gateway.assertConfigured();
    const s = await this.settings.get();
    if (!input.dryRun) {
      if (s.altegio_mode !== 'import') {
        throw new AppException(
          'ALTEGIO_WRONG_MODE',
          'Import is applied only in the import mode',
          HttpStatus.CONFLICT,
        );
      }
      const base = input.dryRunId
        ? await this.prisma.altegioRun.findUnique({ where: { id: input.dryRunId } })
        : null;
      if (!base || base.kind !== 'import' || !base.dryRun || base.status !== 'done') {
        throw new AppException(
          'VALIDATION_FAILED',
          'Apply needs a finished dry run',
          HttpStatus.BAD_REQUEST,
        );
      }
    }
    const branches = await this.branches();
    if (!branches.length) {
      throw new AppException(
        'ALTEGIO_NOT_CONFIGURED',
        'No branch has an Altegio location',
        HttpStatus.CONFLICT,
        { missing: ['branch.altegioLocationId'] },
      );
    }
    return this.runs.start({
      kind: 'import',
      dryRun: input.dryRun,
      actorId: input.actorId,
      basedOnId: input.dryRunId ?? null,
    });
  }

  async execute(runId: string): Promise<AltegioImportReport> {
    const run = await this.prisma.altegioRun.findUniqueOrThrow({ where: { id: runId } });
    const api = this.gateway.api();
    const s = await this.settings.get();
    const ctx: Ctx = {
      apply: !run.dryRun,
      actorId: run.startedById,
      now: this.clock.now(),
      s,
      report: new Report(),
      serviceToClassType: new Map(),
      categoryToClassTypes: new Map(),
      staffToTrainer: new Map(),
      clientToUser: new Map(),
      phoneToUser: new Map(),
      typeMap: new Map(),
      eventToSession: new Map(),
      plannedMembershipUsers: new Set(),
    };
    try {
      const branches = await this.branches();
      const src = await this.read(api, branches, ctx);
      await this.classTypes(ctx, src.services);
      await this.trainers(ctx, src.team);
      await this.clients(ctx, src.clients);
      const memberships = await this.readMemberships(api, ctx);
      await this.membershipTypes(ctx, [
        ...src.types,
        ...memberships.flatMap((m) => (m.type ? [m.type] : [])),
      ]);
      await this.memberships(ctx, memberships);
      await this.sessions(ctx, src.events);
      await this.bookings(ctx, src.appointments);

      const report = ctx.report.toJSON(api.requests);
      if (run.basedOnId) {
        const base = await this.prisma.altegioRun.findUnique({ where: { id: run.basedOnId } });
        const before = (base?.report as AltegioImportReport | null)?.counts;
        report.changedSinceDryRun = !sameOutcome(before, report.counts);
      }
      await this.runs.finish(runId, report);
      if (ctx.apply) {
        await this.audit.log({
          actorId: ctx.actorId,
          entity: 'altegio',
          entityId: runId,
          action: 'import',
          after: report.counts,
        });
      }
      return report;
    } catch (e) {
      this.logger.error(`import ${runId} failed: ${(e as Error).name}`);
      await this.runs.fail(runId, e, ctx.report.toJSON(api.requests));
      throw e;
    }
  }

  // ---------- read ----------

  private async branches(): Promise<Branch[]> {
    const rows = await this.prisma.branch.findMany({
      where: { altegioId: { not: null }, isActive: true },
      include: { rooms: { where: { isActive: true }, orderBy: { name: 'asc' }, take: 1 } },
      orderBy: { name: 'asc' },
    });
    return rows.map((b) => ({
      id: b.id,
      name: b.name,
      timezone: b.timezone,
      locationId: b.altegioId!,
      roomId: b.rooms[0]?.id ?? null,
    }));
  }

  private async read(api: AltegioApi, branches: Branch[], ctx: Ctx): Promise<Source> {
    const src: Source = {
      services: [],
      team: [],
      clients: [],
      types: [],
      events: [],
      appointments: [],
    };
    for (const b of branches) {
      const today = zonedDate(ctx.now, b.timezone);
      const till = addDays(today, ctx.s.altegio_import_weeks * 7);
      src.services.push(...(await api.eventServices(b.locationId)));
      src.team.push(...(await api.teamMembers(b.locationId)));
      for await (const c of api.clients(b.locationId))
        src.clients.push({ ...c, locationId: b.locationId });
      src.types.push(...(await api.membershipTypes(b.locationId)));
      if (ctx.s.altegio_import_weeks > 0) {
        for (const e of await api.events(b.locationId, today, till))
          src.events.push({ ...e, branch: b });
        for (const a of await api.appointments(b.locationId, today, till)) {
          src.appointments.push({ ...a, branch: b });
        }
      }
    }
    return src;
  }

  /** Memberships are found by the client's phone, one request per client. */
  private async readMemberships(api: AltegioApi, ctx: Ctx) {
    const byId = new Map<string, AltegioMembership & { phone: string }>();
    for (const [phone, { locationId }] of ctx.phoneToUser) {
      for (const m of await api.clientMemberships(locationId, phone)) {
        if (!byId.has(m.id)) byId.set(m.id, { ...m, phone });
      }
    }
    return [...byId.values()];
  }

  // ---------- class types ----------

  private async classTypes(ctx: Ctx, services: AltegioService[]) {
    const existing = await this.prisma.classType.findMany();
    for (const svc of uniqueBy(services, (x) => x.id)) {
      let ct = existing.find((c) => c.altegioId === svc.id);
      if (ct) {
        ctx.report.count('classTypes', 'unchanged');
      } else {
        const byName = existing.filter(
          (c) =>
            !c.altegioId &&
            (normName(c.nameRu) === normName(svc.title) ||
              normName(c.nameKk) === normName(svc.title)),
        );
        if (byName.length > 1) {
          ctx.report.problem('classTypes', svc.id, 'ambiguous_name', {
            label: svc.title,
            skip: true,
          });
          continue;
        }
        if (byName.length === 1) {
          ct = byName[0]!;
          if (ctx.apply)
            await this.prisma.classType.update({
              where: { id: ct.id },
              data: { altegioId: svc.id },
            });
          ct.altegioId = svc.id;
          ctx.report.count('classTypes', 'linked');
        } else {
          if (ctx.apply) {
            ct = await this.prisma.classType.create({
              data: { nameRu: svc.title, nameKk: svc.title, altegioId: svc.id },
            });
          } else {
            ct = { ...placeholderClassType(svc), id: planned(svc.id) };
          }
          existing.push(ct);
          ctx.report.count('classTypes', 'created');
          ctx.report.problem('classTypes', svc.id, 'created_check_details', { label: svc.title });
        }
      }
      ctx.serviceToClassType.set(svc.id, ct.id);
      if (svc.category_id) {
        const set = ctx.categoryToClassTypes.get(svc.category_id) ?? new Set<string>();
        set.add(ct.id);
        ctx.categoryToClassTypes.set(svc.category_id, set);
      }
    }
  }

  // ---------- trainers ----------

  private async trainers(ctx: Ctx, team: AltegioTeamMember[]) {
    const existing = await this.prisma.trainer.findMany({ include: { user: true } });
    const fullNames = (t: (typeof existing)[number]) => {
      const f = normName(t.user.firstName);
      const l = normName(t.user.lastName);
      return [`${f} ${l}`.trim(), `${l} ${f}`.trim()];
    };
    for (const m of uniqueBy(team, (x) => x.id)) {
      if (m.dismissal_date) {
        ctx.report.count('trainers', 'skipped');
        continue;
      }
      let t = existing.find((x) => x.altegioId === m.id);
      if (t) {
        ctx.report.count('trainers', 'unchanged');
        ctx.staffToTrainer.set(m.id, t.id);
        continue;
      }
      const name = normName(m.name);
      const free = existing.filter((x) => !x.altegioId);
      let found = free.filter((x) => fullNames(x).includes(name));
      if (!found.length) {
        // «Арайлым» in Altegio, «Арайлым Сапарова» here: by first name if it is unique
        const byFirst = existing.filter((x) => normName(x.user.firstName) === name);
        if (byFirst.length === 1 && !byFirst[0]!.altegioId) found = byFirst;
        else if (byFirst.length > 1) {
          ctx.report.problem('trainers', m.id, 'ambiguous_name', { label: m.name, skip: true });
          continue;
        }
      }
      if (found.length > 1) {
        ctx.report.problem('trainers', m.id, 'ambiguous_name', { label: m.name, skip: true });
        continue;
      }
      if (found.length === 1) {
        t = found[0]!;
        if (ctx.apply)
          await this.prisma.trainer.update({ where: { id: t.id }, data: { altegioId: m.id } });
        t.altegioId = m.id;
        ctx.report.count('trainers', 'linked');
        ctx.staffToTrainer.set(m.id, t.id);
        continue;
      }
      // a trainer without a phone: listed in the schedule, cannot sign in (stage 0 decision)
      const { firstName, lastName } = splitName(m.name);
      let id = planned(m.id);
      if (ctx.apply) {
        const created = await this.prisma.trainer.create({
          data: {
            altegioId: m.id,
            user: { create: { firstName, lastName, roles: ['trainer'] } },
          },
        });
        id = created.id;
      }
      ctx.staffToTrainer.set(m.id, id);
      ctx.report.count('trainers', 'created');
      ctx.report.problem('trainers', m.id, 'created_check_details', { label: m.name });
    }
  }

  // ---------- clients ----------

  private async clients(ctx: Ctx, clients: Source['clients']) {
    const byPhone = new Map<string, Source['clients']>();
    for (const c of uniqueBy(clients, (x) => x.id)) {
      const phone = altegioPhone(c.phone);
      const label = [c.name, c.surname].filter(Boolean).join(' ') || null;
      if (!phone) {
        ctx.report.problem('clients', c.id, c.phone ? 'bad_phone' : 'no_phone', {
          label,
          skip: true,
        });
        continue;
      }
      byPhone.set(phone, [...(byPhone.get(phone) ?? []), c]);
    }
    for (const [phone, group] of byPhone) {
      group.sort((a, b) => Number(a.id) - Number(b.id) || a.id.localeCompare(b.id));
      const main = group[0]!;
      const label = [main.name, main.surname].filter(Boolean).join(' ') || null;
      const userId = await this.client(ctx, phone, main, label);
      if (!userId) continue;
      ctx.phoneToUser.set(phone, { userId, locationId: main.locationId });
      for (const dup of group) {
        ctx.clientToUser.set(dup.id, userId);
        if (dup !== main) {
          ctx.report.problem('clients', dup.id, 'duplicate_phone', {
            label: [dup.name, dup.surname].filter(Boolean).join(' ') || null,
            detail: `→ ${main.id}`,
            skip: true,
          });
        }
      }
    }
  }

  private async client(ctx: Ctx, phone: string, c: AltegioClient, label: string | null) {
    const names = splitName(c.name, c.surname);
    const born = birthDate(c);
    const user =
      (await this.prisma.user.findUnique({ where: { altegioId: c.id } })) ??
      (await this.prisma.user.findUnique({ where: { phone } }));
    if (user) {
      if (user.altegioId && user.altegioId !== c.id) {
        ctx.report.problem('clients', c.id, 'phone_linked_other', {
          label,
          detail: user.altegioId,
          skip: true,
        });
        return null;
      }
      // fill only what is empty: what the client typed in the app wins
      const fill = {
        ...(user.firstName ? {} : names.firstName ? { firstName: names.firstName } : {}),
        ...(user.lastName ? {} : names.lastName ? { lastName: names.lastName } : {}),
        ...(user.birthDate || !born ? {} : { birthDate: born }),
      };
      const linking = user.altegioId !== c.id;
      if (ctx.apply && (linking || Object.keys(fill).length)) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: { ...fill, altegioId: c.id },
        });
      }
      ctx.report.count(
        'clients',
        linking ? 'linked' : Object.keys(fill).length ? 'updated' : 'unchanged',
      );
      return user.id;
    }
    ctx.report.count('clients', 'created');
    if (!ctx.apply) return planned(c.id);
    try {
      const created = await this.prisma.user.create({
        data: {
          phone,
          firstName: names.firstName,
          lastName: names.lastName,
          birthDate: born,
          roles: ['client'],
          altegioId: c.id,
        },
      });
      return created.id;
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      // signed up in the app a moment ago: link instead
      const again = await this.prisma.user.update({ where: { phone }, data: { altegioId: c.id } });
      return again.id;
    }
  }

  // ---------- membership types ----------

  private async membershipTypes(ctx: Ctx, types: AltegioMembershipType[]) {
    const existing = await this.prisma.membershipType.findMany();
    const allClassTypes = (
      await this.prisma.classType.findMany({ where: { isArchived: false } })
    ).map((c) => c.id);
    for (const t of uniqueBy(types, (x) => x.id)) {
      let ours = existing.find((x) => x.altegioId === t.id);
      if (ours) {
        ctx.report.count('membershipTypes', 'unchanged');
        ctx.typeMap.set(t.id, ours.id);
        continue;
      }
      const byName = existing.filter(
        (x) => !x.altegioId && normName(x.nameRu) === normName(t.title),
      );
      if (byName.length > 1) {
        ctx.report.problem('membershipTypes', t.id, 'ambiguous_name', {
          label: t.title,
          skip: true,
        });
        continue;
      }
      if (byName.length === 1) {
        ours = byName[0]!;
        if (ctx.apply) {
          await this.prisma.membershipType.update({
            where: { id: ours.id },
            data: { altegioId: t.id },
          });
        }
        ours.altegioId = t.id;
        ctx.report.count('membershipTypes', 'linked');
        ctx.typeMap.set(t.id, ours.id);
        continue;
      }
      const balance = balanceOf(t);
      if (balance.kind === 'split') {
        ctx.report.problem('membershipTypes', t.id, 'split_balance', {
          label: t.title,
          skip: true,
        });
        continue;
      }
      const validityDays = periodToDays(t.period, t.period_unit_id);
      if (!validityDays) {
        ctx.report.problem('membershipTypes', t.id, 'no_period', { label: t.title, detail: '30' });
      }
      const covered = coveredTargets(t);
      const classTypeIds = new Set<string>();
      for (const sid of covered.services) {
        const ct = ctx.serviceToClassType.get(sid);
        if (ct) classTypeIds.add(ct);
      }
      for (const cid of covered.categories) {
        for (const ct of ctx.categoryToClassTypes.get(cid) ?? []) classTypeIds.add(ct);
      }
      if (!classTypeIds.size) {
        for (const ct of allClassTypes) classTypeIds.add(ct);
        ctx.report.problem('membershipTypes', t.id, 'class_types_guessed', { label: t.title });
      }
      let id = planned(t.id);
      if (ctx.apply) {
        const created = await this.prisma.membershipType.create({
          data: {
            nameRu: t.title,
            nameKk: t.title,
            visitsCount: balance.kind === 'unlimited' ? null : balance.count,
            validityDays: validityDays ?? 30,
            priceKzt: Math.max(0, Math.round(t.cost ?? 0)),
            freezeDaysAllowed: freezeDaysOf(t),
            activation: activationOf(t),
            // the owner decides what is sold in the app
            isOnlineSale: false,
            isArchived: t.is_archived ?? false,
            sort: 100,
            altegioId: t.id,
            classTypes: {
              create: [...classTypeIds]
                .filter((c) => !isPlanned(c))
                .map((classTypeId) => ({ classTypeId })),
            },
          },
        });
        id = created.id;
      }
      ctx.typeMap.set(t.id, id);
      ctx.report.count('membershipTypes', 'created');
    }
  }

  // ---------- memberships ----------

  private async memberships(ctx: Ctx, list: Array<AltegioMembership & { phone: string }>) {
    for (const m of list) {
      const userId = ctx.phoneToUser.get(m.phone)?.userId;
      const label = m.type?.title ?? m.number ?? null;
      if (!userId) continue; // cannot happen: memberships are read for known phones
      const existing = await this.prisma.membership.findUnique({ where: { altegioId: m.id } });
      if (existing) {
        ctx.report.count('memberships', 'unchanged');
        continue;
      }
      const tz = ctx.s.timezone;
      const expiresAt = m.expiration_date ? altegioExpiry(m.expiration_date, tz) : null;
      if (expiresAt && expiresAt <= ctx.now) {
        ctx.report.count('memberships', 'skipped'); // expired: history stays in Altegio
        continue;
      }
      const left = visitsLeftOf(m);
      if (left === undefined) {
        ctx.report.problem('memberships', m.id, 'split_balance', { label, skip: true });
        continue;
      }
      if (left !== null && left <= 0) {
        ctx.report.count('memberships', 'skipped'); // used up
        continue;
      }
      const typeId = m.type ? ctx.typeMap.get(m.type.id) : undefined;
      if (!typeId) {
        ctx.report.problem('memberships', m.id, 'unknown_type', { label, skip: true });
        continue;
      }
      const ourType = isPlanned(typeId)
        ? null
        : await this.prisma.membershipType.findUniqueOrThrow({ where: { id: typeId } });
      const typeTotal = ourType ? ourType.visitsCount : m.type ? typeVisits(m.type) : null;
      const total = left === null ? null : Math.max(typeTotal ?? left, left);

      const activated = m.activated_date ? parseAltegioTime(m.activated_date, tz) : null;
      const frozen = !!m.is_frozen && !!activated;
      const status = !activated ? 'pending_activation' : frozen ? 'frozen' : 'active';
      if (status === 'active' && !expiresAt) {
        ctx.report.problem('memberships', m.id, 'no_expiry', { label, skip: true });
        continue;
      }
      // Altegio does not give the end of a freeze in the list: a day, checked by a person
      const frozenUntil = frozen
        ? new Date(ctx.now.getTime() + Math.max(1, m.freeze_period ?? 1) * DAY)
        : null;
      if (frozen) ctx.report.problem('memberships', m.id, 'frozen_check_dates', { label });

      ctx.report.count('memberships', 'created');
      if (!ctx.apply || isPlanned(userId)) {
        ctx.plannedMembershipUsers.add(userId);
        continue;
      }
      const createdAt = m.created_date ? parseAltegioTime(m.created_date, tz) : ctx.now;
      await this.prisma.$transaction(async (tx) => {
        const row = await tx.membership.create({
          data: {
            userId,
            typeId,
            visitsTotal: total,
            visitsLeft: total === null ? null : 0,
            reserved: 0,
            status,
            startsAt: activated,
            expiresAt: status === 'pending_activation' ? null : expiresAt,
            activateBy:
              status === 'pending_activation'
                ? new Date(
                    Math.max(ctx.now.getTime(), createdAt.getTime()) +
                      ctx.s.auto_activate_days * DAY,
                  )
                : null,
            frozenFrom: frozen ? ctx.now : null,
            frozenUntil,
            altegioId: m.id,
          },
        });
        await this.ledger.apply(tx, row.id, 'purchase', {
          deltaVisits: total ?? 0,
          actorId: ctx.actorId,
          comment: IMPORT_COMMENT,
        });
        if (total !== null && left !== null && total - left > 0) {
          await this.ledger.apply(tx, row.id, 'manual_adjust', {
            deltaVisits: -(total - left),
            actorId: ctx.actorId,
            comment: USED_COMMENT,
          });
        }
      });
    }
  }

  // ---------- schedule ----------

  private async sessions(ctx: Ctx, events: Source['events']) {
    for (const e of uniqueBy(events, (x) => x.id)) {
      const b = e.branch;
      const startsAt = parseAltegioTime(e.date, b.timezone);
      if (startsAt <= ctx.now) {
        ctx.report.count('sessions', 'skipped');
        continue;
      }
      const label = `${e.service?.title ?? e.service_id} ${e.date}`;
      const existing = await this.prisma.classSession.findUnique({ where: { altegioId: e.id } });
      if (existing) {
        ctx.eventToSession.set(e.id, existing.id);
        ctx.report.count('sessions', 'unchanged');
        continue;
      }
      const classTypeId = ctx.serviceToClassType.get(e.service_id);
      const trainerId = ctx.staffToTrainer.get(e.staff_id);
      if (!classTypeId) {
        ctx.report.problem('sessions', e.id, 'unknown_service', { label, skip: true });
        continue;
      }
      if (!trainerId) {
        ctx.report.problem('sessions', e.id, 'unknown_trainer', { label, skip: true });
        continue;
      }
      // the same class already in our schedule (generated from a template): link, not copy
      const same = isPlanned(trainerId)
        ? null
        : await this.prisma.classSession.findFirst({
            where: { branchId: b.id, startsAt, trainerId, status: 'scheduled', altegioId: null },
          });
      if (same) {
        if (ctx.apply) {
          await this.prisma.classSession.update({
            where: { id: same.id },
            data: { altegioId: e.id },
          });
        }
        ctx.eventToSession.set(e.id, same.id);
        ctx.report.count('sessions', 'linked');
        continue;
      }
      if (!b.roomId) {
        ctx.report.problem('sessions', e.id, 'no_room', { label: b.name, skip: true });
        continue;
      }
      if (!ctx.apply || isPlanned(classTypeId) || isPlanned(trainerId)) {
        ctx.eventToSession.set(e.id, planned(e.id));
        ctx.report.count('sessions', 'created');
        continue;
      }
      try {
        const created = await this.prisma.classSession.create({
          data: {
            branchId: b.id,
            classTypeId,
            trainerId,
            roomId: b.roomId,
            startsAt,
            endsAt: new Date(startsAt.getTime() + eventMinutes(e.length) * 60_000),
            capacity: Math.max(1, Math.round(e.capacity)),
            altegioId: e.id,
          },
        });
        ctx.eventToSession.set(e.id, created.id);
        ctx.report.count('sessions', 'created');
      } catch (err) {
        if (!isExclusionViolation(err)) throw err;
        ctx.report.problem('sessions', e.id, 'schedule_conflict', { label, skip: true });
      }
    }
  }

  // ---------- bookings ----------

  private async bookings(ctx: Ctx, appointments: Source['appointments']) {
    for (const a of uniqueBy(appointments, (x) => x.id)) {
      if (!a.activity_id || a.activity_id === '0' || a.deleted || a.attendance === -1) continue;
      const sessionId = ctx.eventToSession.get(a.activity_id);
      if (!sessionId) continue; // a past or skipped class: counted with the sessions
      const userId = a.client ? ctx.clientToUser.get(a.client.id) : undefined;
      if (!userId) {
        ctx.report.problem('bookings', a.id, 'unknown_client', { skip: true });
        continue;
      }
      const existing = await this.prisma.booking.findUnique({ where: { altegioId: a.id } });
      if (existing) {
        ctx.report.count('bookings', 'unchanged');
        continue;
      }
      if (isPlanned(sessionId) || isPlanned(userId)) {
        // dry run: the class or the client is still to be created
        if (ctx.plannedMembershipUsers.has(userId) || !isPlanned(userId)) {
          ctx.report.count('bookings', 'created');
        } else {
          ctx.report.problem('bookings', a.id, 'no_membership', { skip: true });
        }
        continue;
      }
      const outcome = await this.booking(ctx, a, sessionId, userId);
      if (outcome === 'no_membership') {
        ctx.report.problem('bookings', a.id, 'no_membership', { skip: true });
      } else {
        ctx.report.count('bookings', outcome);
      }
    }
  }

  private async booking(
    ctx: Ctx,
    a: AltegioAppointment,
    sessionId: string,
    userId: string,
  ): Promise<'linked' | 'created' | 'no_membership'> {
    const session = await this.prisma.classSession.findUniqueOrThrow({ where: { id: sessionId } });
    const active = await this.prisma.booking.findFirst({
      where: { sessionId, userId, status: { in: ['booked', 'attended'] } },
    });
    if (active) {
      if (ctx.apply && !active.altegioId) {
        await this.prisma.booking.update({ where: { id: active.id }, data: { altegioId: a.id } });
      }
      return 'linked';
    }
    const memberships = await this.prisma.membership.findMany({
      where: { userId, status: { in: ['active', 'pending_activation'] } },
      include: { type: { include: { classTypes: true } } },
    });
    const candidates = memberships
      .map((m) => ({
        id: m.id,
        status: m.status,
        visitsTotal: m.visitsTotal,
        visitsLeft: m.visitsLeft,
        reserved: m.reserved,
        startsAt: m.startsAt,
        expiresAt: m.expiresAt,
        createdAt: m.createdAt,
        classTypeIds: m.type.classTypes.map((c) => c.classTypeId),
        maxPerDay: null,
        maxPerWeek: null,
      }))
      .filter((m) => checkEligibility(m, session) === null)
      .sort(byPreference);
    const pick = candidates[0];
    if (!pick) {
      if (!ctx.apply && ctx.plannedMembershipUsers.has(userId)) return 'created';
      return 'no_membership';
    }
    if (!ctx.apply) return 'created';
    await this.prisma.$transaction(async (tx) => {
      await lockSession(tx, sessionId);
      const booking = await tx.booking.create({
        data: {
          sessionId,
          userId,
          membershipId: pick.id,
          status: 'booked',
          source: 'altegio',
          altegioId: a.id,
        },
      });
      await this.ledger.reserve(
        tx,
        { id: pick.id, visitsTotal: pick.visitsTotal },
        booking.id,
        ctx.actorId,
      );
    });
    return 'created';
  }
}

function uniqueBy<T>(rows: T[], key: (x: T) => string): T[] {
  const seen = new Map<string, T>();
  for (const r of rows) if (!seen.has(key(r))) seen.set(key(r), r);
  return [...seen.values()];
}

function placeholderClassType(svc: AltegioService) {
  return {
    nameRu: svc.title,
    nameKk: svc.title,
    descriptionRu: null,
    descriptionKk: null,
    whatToBringRu: null,
    whatToBringKk: null,
    color: '',
    imageUrl: null,
    level: null,
    isArchived: false,
    altegioId: svc.id,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

function typeVisits(t: AltegioMembershipType): number | null {
  const b = balanceOf(t);
  return b.kind === 'united' || b.kind === 'single' ? b.count : null;
}

/** The applied import did what its dry run said, entity by entity. */
function sameOutcome(
  a: Record<string, AltegioImportCounts> | undefined,
  b: Record<string, AltegioImportCounts>,
): boolean {
  if (!a) return false;
  const keys = ['total', 'created', 'linked', 'updated', 'unchanged', 'skipped'] as const;
  return ALTEGIO_IMPORT_ENTITIES.every((e) => keys.every((k) => a[e]?.[k] === b[e]?.[k]));
}
