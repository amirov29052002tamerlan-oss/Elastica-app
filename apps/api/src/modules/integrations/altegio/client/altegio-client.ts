import { z } from 'zod';
import type { AltegioRateLimiter } from './rate-limiter.js';
import {
  type AltegioAppointment,
  altegioAppointmentSchema,
  type AltegioAttendance,
  type AltegioClient,
  altegioClientSchema,
  type AltegioEvent,
  type AltegioEventInput,
  altegioEventSchema,
  type AltegioMembership,
  altegioMembershipSchema,
  type AltegioMembershipType,
  altegioMembershipTypeSchema,
  type AltegioService,
  altegioServiceSchema,
  type AltegioSetBalance,
  type AltegioTeamMember,
  altegioTeamMemberSchema,
  v1Envelope,
  v3Page,
} from './types.js';

export interface AltegioCredentials {
  baseUrl: string;
  partnerToken?: string;
  userToken?: string;
  apiKey?: string;
  chainId?: string;
}

/** One request as written to altegio_api_log: no query string, no body, no personal data. */
export interface AltegioRequestLog {
  method: string;
  path: string;
  status: number;
  durationMs: number;
  errorCode: string | null;
}

/**
 * A failed call. `status` 0 is a network error or a timeout. `retryable` says whether trying
 * again later can help (429, 5xx, network); a 4xx answer will not change by itself.
 */
export class AltegioError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'AltegioError';
  }

  get retryable() {
    return this.status === 0 || this.status === 429 || this.status >= 500 || this.status === 408;
  }
}

type Query = Record<string, string | number | Array<string | number> | undefined>;

interface Call {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Path under the version, with ids only: it is logged as is. */
  path: string;
  query?: Query;
  body?: unknown;
}

const PAGE = 100;
const MAX_PAGES = 1000;

/**
 * HTTP client of Altegio. v1 (group events, appointments, memberships) is authorized with
 * «Bearer <partner token>, User <user token>»; v3 (clients, team members) with the API key.
 * Every request waits for the shared rate limiter, is logged without personal data, and a
 * 429, 5xx or network error is retried a few times with a growing delay (Retry-After wins).
 * Failures that remain are thrown as AltegioError for the caller (import or sync queue).
 */
export class AltegioApi {
  /** Requests made by this instance (reports show it). */
  requests = 0;

  constructor(
    private readonly creds: AltegioCredentials,
    private readonly limiter: AltegioRateLimiter,
    private readonly log: (entry: AltegioRequestLog) => Promise<void> | void,
    private readonly opts: {
      fetch?: typeof fetch;
      timeoutMs?: number;
      retries?: number;
      retryBaseMs?: number;
    } = {},
  ) {}

  /** Names of the missing secrets; empty when the API can be called. */
  static missing(creds: AltegioCredentials): string[] {
    const out: string[] = [];
    if (!creds.partnerToken) out.push('ALTEGIO_PARTNER_TOKEN');
    if (!creds.userToken) out.push('ALTEGIO_USER_TOKEN');
    if (!creds.apiKey) out.push('ALTEGIO_API_KEY');
    if (!creds.chainId) out.push('ALTEGIO_CHAIN_ID');
    return out;
  }

  private get chain() {
    if (!this.creds.chainId) throw new AltegioError(0, 'NOT_CONFIGURED', 'No chain id');
    return this.creds.chainId;
  }

  // ---------- v3: clients and team members ----------

  async *clients(locationId: string): AsyncGenerator<AltegioClient> {
    yield* this.v3List(`/locations/${locationId}/clients`, altegioClientSchema);
  }

  async teamMembers(locationId: string): Promise<AltegioTeamMember[]> {
    const out: AltegioTeamMember[] = [];
    for await (const t of this.v3List(
      `/locations/${locationId}/team_members`,
      altegioTeamMemberSchema,
    ))
      out.push(t);
    return out;
  }

  // ---------- v1: group events ----------

  async eventServices(locationId: string): Promise<AltegioService[]> {
    return this.v1Pages(`/locations/${locationId}/events/services`, {}, altegioServiceSchema);
  }

  /** Events whose date is in [from, till], dates as YYYY-MM-DD in location time. */
  async events(locationId: string, from: string, till: string): Promise<AltegioEvent[]> {
    return this.v1Pages(
      `/locations/${locationId}/events/search`,
      { from, till },
      altegioEventSchema,
    );
  }

  async createEvent(locationId: string, input: AltegioEventInput): Promise<string> {
    const data = await this.v1(
      { method: 'POST', path: `/locations/${locationId}/events`, body: input },
      z.object({ id: z.union([z.number(), z.string()]) }),
    );
    return String(data.id);
  }

  async updateEvent(locationId: string, eventId: string, input: AltegioEventInput) {
    await this.v1(
      { method: 'PUT', path: `/locations/${locationId}/events/${eventId}`, body: input },
      z.unknown(),
    );
  }

  async deleteEvent(locationId: string, eventId: string) {
    await this.ignoreNotFound(
      this.v1(
        { method: 'DELETE', path: `/locations/${locationId}/events/${eventId}` },
        z.unknown(),
      ),
    );
  }

  /** Appointments in [from, till] (YYYY-MM-DD); group ones carry activity_id. */
  async appointments(
    locationId: string,
    from: string,
    till: string,
  ): Promise<AltegioAppointment[]> {
    return this.v1Pages(
      `/locations/${locationId}/appointments`,
      { start_date: from, end_date: till },
      altegioAppointmentSchema,
    );
  }

  /** A client takes a seat in a group event. `api_id` is our booking id. */
  async createAppointment(
    locationId: string,
    input: { activityId: string; clientId: string; attendance: AltegioAttendance; apiId: string },
  ): Promise<string> {
    const data = await this.v1(
      {
        method: 'POST',
        path: `/locations/${locationId}/appointments`,
        body: {
          activity_id: Number(input.activityId),
          client: { id: Number(input.clientId) },
          attendance: input.attendance,
          api_id: input.apiId,
          send_sms: false,
        },
      },
      z.object({ id: z.union([z.number(), z.string()]) }),
    );
    return String(data.id);
  }

  async setAttendance(locationId: string, recordId: string, attendance: AltegioAttendance) {
    await this.v1(
      {
        method: 'POST',
        path: `/locations/${locationId}/appointments/${recordId}/attendance`,
        body: { attendance },
      },
      z.unknown(),
    );
  }

  async deleteAppointment(locationId: string, recordId: string) {
    await this.ignoreNotFound(
      this.v1(
        { method: 'DELETE', path: `/locations/${locationId}/appointments/${recordId}` },
        z.unknown(),
      ),
    );
  }

  // ---------- v1: memberships ----------

  async membershipTypes(locationId: string): Promise<AltegioMembershipType[]> {
    return this.v1Pages(
      `/locations/${locationId}/loyalty/membership_types/search`,
      {},
      altegioMembershipTypeSchema,
      'page_size',
    );
  }

  /** Memberships of a client, found by phone (the only documented lookup by client). */
  async clientMemberships(locationId: string, phone: string): Promise<AltegioMembership[]> {
    return this.v1(
      {
        method: 'GET',
        path: '/loyalty/memberships',
        query: { location_id: locationId, phone, chain_id: this.chain },
      },
      z.array(altegioMembershipSchema),
    );
  }

  /** Memberships of the chain by id (reconciliation and sync read the current state). */
  async membershipsByIds(ids: string[]): Promise<AltegioMembership[]> {
    const out: AltegioMembership[] = [];
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50);
      out.push(
        ...(await this.v1(
          {
            method: 'GET',
            path: `/chains/${this.chain}/loyalty/memberships`,
            query: { 'membership_ids[]': chunk, count: chunk.length },
          },
          z.array(altegioMembershipSchema),
        )),
      );
    }
    return out;
  }

  /** Memberships of the chain created in [after, before] (YYYY-MM-DD). */
  async membershipsCreated(after: string, before: string): Promise<AltegioMembership[]> {
    return this.v1Pages(
      `/chains/${this.chain}/loyalty/memberships`,
      { created_after: after, created_before: before },
      altegioMembershipSchema,
    );
  }

  async freeze(membershipId: string, till: string) {
    await this.v1(
      {
        method: 'POST',
        path: `/chains/${this.chain}/loyalty/memberships/${membershipId}/freeze`,
        body: { freeze_till: till },
      },
      z.unknown(),
    );
  }

  async unfreeze(membershipId: string) {
    await this.v1(
      {
        method: 'POST',
        path: `/chains/${this.chain}/loyalty/memberships/${membershipId}/unfreeze`,
      },
      z.unknown(),
    );
  }

  async setBalance(membershipId: string, body: AltegioSetBalance) {
    await this.v1(
      {
        method: 'POST',
        path: `/chains/${this.chain}/loyalty/memberships/${membershipId}/set_balance`,
        body,
      },
      z.unknown(),
    );
  }

  /** Validity counted from activation; we always send days. */
  async setPeriod(membershipId: string, days: number) {
    await this.v1(
      {
        method: 'POST',
        path: `/chains/${this.chain}/loyalty/memberships/${membershipId}/set_period`,
        body: { period: days, period_unit_id: 1 },
      },
      z.unknown(),
    );
  }

  // ---------- transport ----------

  private async v1<S extends z.ZodType>(call: Call, data: S): Promise<z.output<S>> {
    if (!this.creds.partnerToken || !this.creds.userToken) {
      throw new AltegioError(0, 'NOT_CONFIGURED', 'Altegio v1 tokens are missing');
    }
    const json = await this.send(
      'v1',
      call,
      `Bearer ${this.creds.partnerToken}, User ${this.creds.userToken}`,
    );
    const parsed = v1Envelope(data).safeParse(json);
    if (!parsed.success) throw this.shapeError(call, parsed.error);
    return (parsed.data as { data: unknown }).data as z.output<S>;
  }

  private async v1Pages<S extends z.ZodType>(
    path: string,
    query: Query,
    item: S,
    sizeParam = 'count',
  ): Promise<Array<z.output<S>>> {
    const out: Array<z.output<S>> = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const rows = await this.v1(
        { method: 'GET', path, query: { ...query, page, [sizeParam]: PAGE } },
        z.array(item),
      );
      out.push(...rows);
      if (rows.length < PAGE) break;
    }
    return out;
  }

  private async *v3List<S extends z.ZodType>(path: string, item: S): AsyncGenerator<z.output<S>> {
    if (!this.creds.apiKey)
      throw new AltegioError(0, 'NOT_CONFIGURED', 'Altegio API key is missing');
    let cursor: string | undefined;
    for (let i = 0; i < MAX_PAGES; i++) {
      const call: Call = { method: 'GET', path, query: { limit: PAGE, cursor } };
      const json = await this.send('v3', call, `Bearer ${this.creds.apiKey}`);
      const parsed = v3Page(item).safeParse(json);
      if (!parsed.success) throw this.shapeError(call, parsed.error);
      for (const row of parsed.data.data) yield row as z.output<S>;
      if (!parsed.data.has_more || !parsed.data.next_cursor) return;
      cursor = parsed.data.next_cursor;
    }
  }

  private shapeError(call: Call, err: z.ZodError) {
    const where = err.issues[0]?.path.join('.') ?? '';
    return new AltegioError(200, 'UNEXPECTED_RESPONSE', `${call.method} ${call.path}: ${where}`);
  }

  private async ignoreNotFound(p: Promise<unknown>) {
    try {
      await p;
    } catch (e) {
      if (e instanceof AltegioError && e.status === 404) return;
      throw e;
    }
  }

  private async send(version: 'v1' | 'v3', call: Call, authorization: string): Promise<unknown> {
    const retries = this.opts.retries ?? 3;
    const base = this.opts.retryBaseMs ?? 1000;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once(version, call, authorization);
      } catch (e) {
        if (!(e instanceof AltegioError) || !e.retryable || attempt >= retries) throw e;
        const delay = e.retryAfterMs ?? base * 2 ** attempt;
        await new Promise((r) => setTimeout(r, Math.min(delay, 60_000)));
      }
    }
  }

  private async once(version: 'v1' | 'v3', call: Call, authorization: string): Promise<unknown> {
    await this.limiter.acquire();
    const url = new URL(`${this.creds.baseUrl.replace(/\/$/, '')}/${version}${call.path}`);
    for (const [k, v] of Object.entries(call.query ?? {})) {
      if (v === undefined) continue;
      if (Array.isArray(v)) for (const x of v) url.searchParams.append(k, String(x));
      else url.searchParams.set(k, String(v));
    }
    const started = Date.now();
    this.requests++;
    let status = 0;
    let errorCode: string | null = null;
    try {
      const res = await (this.opts.fetch ?? fetch)(url, {
        method: call.method,
        headers: {
          Accept: 'application/vnd.api.v2+json',
          'Content-Type': 'application/json',
          Authorization: authorization,
        },
        body: call.body === undefined ? undefined : JSON.stringify(call.body),
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 20_000),
      });
      status = res.status;
      const text = await res.text();
      const json: unknown = text ? safeJson(text) : null;
      if (!res.ok) {
        errorCode = errorCodeOf(json, res.status);
        const retryAfter = Number(res.headers.get('retry-after'));
        throw new AltegioError(
          res.status,
          errorCode,
          `${call.method} ${call.path}: HTTP ${res.status} ${errorCode}`,
          Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
        );
      }
      return json;
    } catch (e) {
      if (e instanceof AltegioError) throw e;
      errorCode = (e as Error).name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK';
      throw new AltegioError(0, errorCode, `${call.method} ${call.path}: ${errorCode}`);
    } finally {
      await Promise.resolve(
        this.log({
          method: call.method,
          path: `/${version}${call.path}`,
          status,
          durationMs: Date.now() - started,
          errorCode,
        }),
      ).catch(() => undefined);
    }
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Short machine code of an error answer: v3 problem `code`, else HTTP_<status>.
 * The v1 `meta.message` is free text that may quote client data, so it is not kept.
 */
function errorCodeOf(json: unknown, status: number): string {
  const code = (json as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && /^[a-z_]{1,60}$/i.test(code)) return code;
  return `HTTP_${status}`;
}
