import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

// In-memory Altegio for tests (CLAUDE.md «Интеграция с Altegio»: «адаптер покрывается тестами
// на моках»). It serves the endpoints our client calls, with the shapes of the examples in
// developer.alteg.io: v1 answers in { success, data, meta }, v3 lists in { data, has_more,
// next_cursor }. It checks the auth headers, keeps state, records every call and can fail on
// demand (HTTP status, Retry-After, a dead server).

export const MOCK_TOKENS = { partner: 'partner-test', user: 'user-test', apiKey: 'ag_key_test' };
export const MOCK_CHAIN = '700';

export interface MockClient {
  id: number;
  name: string;
  surname?: string | null;
  phone: string | null;
  birth_day?: number | null;
  birth_month?: number | null;
  birth_year?: number | null;
}
export interface MockMember {
  id: number;
  name: string;
  dismissal_date?: string | null;
}
export interface MockService {
  id: number;
  title: string;
  category_id?: number | null;
}
export interface MockEvent {
  id: number;
  service_id: number;
  staff_id: number;
  date: string;
  length: number;
  capacity: number;
}
export interface MockAppointment {
  id: number;
  activity_id: number;
  client: { id: number };
  attendance: number;
  deleted?: boolean;
  date: string;
  api_id?: string;
}
export interface MockMembershipType {
  id: number;
  title: string;
  cost: number;
  period: number;
  period_unit_id: number;
  allow_freeze: boolean;
  freeze_limit: number;
  freeze_limit_unit_id: number;
  is_united_balance: boolean;
  is_united_balance_unlimited: boolean;
  united_balance_services_count: number;
  expiration_type_id: number;
  is_archived: boolean;
  balance_container: { links: Array<{ count: number; service?: { id: number; title: string } }> };
}
export interface MockMembership {
  id: number;
  number: string;
  phone: string;
  is_frozen: boolean;
  freeze_period: number;
  created_date: string;
  activated_date: string | null;
  expiration_date: string | null;
  is_united_balance: boolean;
  is_united_balance_unlimited: boolean;
  united_balance_services_count: number;
  balance_container: { links: Array<{ count: number; service?: { id: number; title: string } }> };
  type: MockMembershipType;
}
export interface MockLocation {
  services: MockService[];
  team: MockMember[];
  clients: MockClient[];
  types: MockMembershipType[];
  events: MockEvent[];
  appointments: MockAppointment[];
}

export interface MockCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  at: number;
}

type Failure = { status: number; retryAfter?: number; match?: RegExp };

const emptyLocation = (): MockLocation => ({
  services: [],
  team: [],
  clients: [],
  types: [],
  events: [],
  appointments: [],
});

export class AltegioMock {
  locations = new Map<string, MockLocation>();
  memberships = new Map<number, MockMembership>();
  calls: MockCall[] = [];
  private failures: Failure[] = [];
  /** Every request answers 503 while true. */
  down = false;
  private seq = 900_000;
  private server?: Server;
  url = '';

  location(id: string): MockLocation {
    let l = this.locations.get(id);
    if (!l) {
      l = emptyLocation();
      this.locations.set(id, l);
    }
    return l;
  }

  nextId() {
    return ++this.seq;
  }

  /** The next `times` matching requests fail with this status. */
  failNext(status: number, times = 1, opts: { retryAfter?: number; match?: RegExp } = {}) {
    for (let i = 0; i < times; i++) this.failures.push({ status, ...opts });
  }

  callsTo(method: string, path: RegExp) {
    return this.calls.filter((c) => c.method === method && path.test(c.path));
  }

  reset() {
    this.calls = [];
    this.failures = [];
    this.down = false;
  }

  async start(port = 0) {
    this.server = createServer((req, res) => {
      void this.handle(req, res).catch((e: Error) => {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ success: false, data: null, meta: { message: e.message } }));
      });
    });
    await new Promise<void>((r) => this.server!.listen(port, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
    return this;
  }

  async stop() {
    await new Promise((r) => this.server?.close(r));
  }

  // ---------- routing ----------

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://x');
    const raw = await new Promise<string>((resolve) => {
      let s = '';
      req.on('data', (c: Buffer) => (s += c.toString()));
      req.on('end', () => resolve(s));
    });
    const body: unknown = raw ? JSON.parse(raw) : undefined;
    const call: MockCall = {
      method: req.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      body,
      at: Date.now(),
    };
    this.calls.push(call);
    const send = (status: number, json: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(json));
    };
    const v1 = (data: unknown, status = 200) =>
      send(status, {
        success: true,
        data,
        meta: Array.isArray(data) ? { count: data.length } : [],
      });
    const v1Error = (status: number, message: string) =>
      send(status, { success: false, data: null, meta: { message } });

    if (this.down) return v1Error(503, 'Service unavailable');
    const failIdx = this.failures.findIndex((f) => !f.match || f.match.test(url.pathname));
    if (failIdx >= 0) {
      const f = this.failures.splice(failIdx, 1)[0]!;
      return send(
        f.status,
        { success: false, data: null, meta: { message: 'Injected failure for Анна +77001234567' } },
        f.retryAfter ? { 'retry-after': String(f.retryAfter) } : {},
      );
    }

    const auth = req.headers.authorization ?? '';
    const parts = url.pathname.split('/').filter(Boolean);
    const version = parts.shift();
    if (version === 'v3') {
      if (auth !== `Bearer ${MOCK_TOKENS.apiKey}`)
        return send(401, { code: 'unauthenticated', title: 'Unauthorized' });
      return this.v3(parts, url, send);
    }
    if (version === 'v1') {
      if (auth !== `Bearer ${MOCK_TOKENS.partner}, User ${MOCK_TOKENS.user}`) {
        return v1Error(401, 'Authentication needed.');
      }
      return this.v1(call, parts, url, body as Record<string, unknown>, v1, v1Error);
    }
    return v1Error(404, 'Not found');
  }

  private v3(parts: string[], url: URL, send: (status: number, json: unknown) => void) {
    // /locations/:loc/clients | /locations/:loc/team_members
    const [, loc, what] = parts;
    const l = this.location(loc!);
    const list = what === 'clients' ? l.clients : what === 'team_members' ? l.team : null;
    if (!list) return send(404, { code: 'resource_not_found' });
    const limit = Number(url.searchParams.get('limit') ?? 25);
    const offset = Number(url.searchParams.get('cursor') || 0);
    const data = list.slice(offset, offset + limit).map((x) => ({ object: what, ...x }));
    const more = offset + limit < list.length;
    send(200, {
      object: 'list',
      data,
      has_more: more,
      next_cursor: more ? String(offset + limit) : null,
    });
  }

  private v1(
    call: MockCall,
    parts: string[],
    url: URL,
    body: Record<string, unknown>,
    ok: (data: unknown, status?: number) => void,
    err: (status: number, message: string) => void,
  ) {
    const q = url.searchParams;
    const page = <T>(rows: T[], sizeParam = 'count') => {
      const p = Number(q.get('page') ?? 1);
      const size = Number(q.get(sizeParam) ?? 25);
      return rows.slice((p - 1) * size, p * size);
    };
    const m = call.method;
    const path = parts.join('/');
    let r: RegExpExecArray | null;

    if (m === 'GET' && (r = /^locations\/(\d+)\/events\/services$/.exec(path))) {
      return ok(page(this.location(r[1]!).services));
    }
    if (m === 'GET' && (r = /^locations\/(\d+)\/events\/search$/.exec(path))) {
      const from = q.get('from')!;
      const till = q.get('till')!;
      const rows = this.location(r[1]!).events.filter(
        (e) => e.date.slice(0, 10) >= from && e.date.slice(0, 10) <= till,
      );
      const services = this.location(r[1]!).services;
      return ok(
        page(rows).map((e) => ({
          ...e,
          company_id: Number(r![1]),
          records_count: this.location(r![1]!).appointments.filter(
            (a) => a.activity_id === e.id && !a.deleted,
          ).length,
          service: services.find((s) => s.id === e.service_id) ?? null,
        })),
      );
    }
    if (m === 'POST' && (r = /^locations\/(\d+)\/events$/.exec(path))) {
      if (!body.service_id || !body.team_member_id || !body.date) return err(422, 'Invalid event');
      const e: MockEvent = {
        id: this.nextId(),
        service_id: Number(body.service_id),
        staff_id: Number(body.team_member_id),
        date: String(body.date),
        length: Number(body.length ?? 3600),
        capacity: Number(body.capacity),
      };
      this.location(r[1]!).events.push(e);
      return ok({ id: e.id, company_id: Number(r[1]) }, 201);
    }
    if ((r = /^locations\/(\d+)\/events\/(\d+)$/.exec(path))) {
      const l = this.location(r[1]!);
      const e = l.events.find((x) => x.id === Number(r![2]));
      if (!e) return err(404, 'Event not found');
      if (m === 'PUT') {
        Object.assign(e, {
          date: String(body.date),
          service_id: Number(body.service_id),
          staff_id: Number(body.team_member_id),
          capacity: Number(body.capacity),
          length: Number(body.length),
        });
        return ok(e);
      }
      if (m === 'DELETE') {
        l.events = l.events.filter((x) => x !== e);
        for (const a of l.appointments) if (a.activity_id === e.id) a.deleted = true;
        return ok(null);
      }
    }
    if (m === 'GET' && (r = /^locations\/(\d+)\/appointments$/.exec(path))) {
      const from = q.get('start_date')!;
      const till = q.get('end_date')!;
      const rows = this.location(r[1]!).appointments.filter(
        (a) => a.date.slice(0, 10) >= from && a.date.slice(0, 10) <= till,
      );
      return ok(page(rows));
    }
    if (m === 'POST' && (r = /^locations\/(\d+)\/appointments$/.exec(path))) {
      const l = this.location(r[1]!);
      const e = l.events.find((x) => x.id === Number(body.activity_id));
      if (!e) return err(422, 'Event not found');
      const client = body.client as { id: number };
      const a: MockAppointment = {
        id: this.nextId(),
        activity_id: e.id,
        client: { id: client.id },
        attendance: Number(body.attendance ?? 0),
        date: e.date,
        api_id: body.api_id as string,
      };
      l.appointments.push(a);
      return ok({ id: a.id, activity_id: e.id }, 201);
    }
    if ((r = /^locations\/(\d+)\/appointments\/(\d+)(\/attendance)?$/.exec(path))) {
      const a = this.location(r[1]!).appointments.find((x) => x.id === Number(r![2]));
      if (!a || a.deleted) return err(404, 'Appointment not found');
      if (m === 'POST' && r[3]) {
        a.attendance = Number(body.attendance);
        return ok(a);
      }
      if (m === 'DELETE') {
        a.deleted = true;
        return ok(null);
      }
    }
    if (m === 'GET' && (r = /^locations\/(\d+)\/loyalty\/membership_types\/search$/.exec(path))) {
      return ok(page(this.location(r[1]!).types, 'page_size'));
    }
    if (m === 'GET' && path === 'loyalty/memberships') {
      if (q.get('chain_id') !== MOCK_CHAIN) return err(403, 'Access denied.');
      const phone = digits(q.get('phone') ?? '');
      return ok([...this.memberships.values()].filter((x) => digits(x.phone) === phone).map(view));
    }
    if ((r = /^chains\/(\d+)\/loyalty\/memberships$/.exec(path)) && m === 'GET') {
      if (r[1] !== MOCK_CHAIN) return err(403, 'Access denied.');
      const ids = q.getAll('membership_ids[]').map(Number);
      if (ids.length)
        return ok(
          ids.flatMap((id) => (this.memberships.has(id) ? [view(this.memberships.get(id)!)] : [])),
        );
      const after = q.get('created_after');
      const before = q.get('created_before');
      if (!after || !before) return err(400, 'membership_ids or created_after and created_before');
      const rows = [...this.memberships.values()].filter(
        (x) => x.created_date.slice(0, 10) >= after && x.created_date.slice(0, 10) <= before,
      );
      return ok(page(rows).map(view));
    }
    if (
      (r =
        /^chains\/(\d+)\/loyalty\/memberships\/(\d+)\/(freeze|unfreeze|set_balance|set_period)$/.exec(
          path,
        ))
    ) {
      if (r[1] !== MOCK_CHAIN) return err(403, 'Access denied.');
      const x = this.memberships.get(Number(r[2]));
      if (!x) return err(404, 'Membership not found');
      switch (r[3]) {
        case 'freeze': {
          if (!body.freeze_till) return err(422, 'freeze_till');
          const days = Math.max(
            1,
            Math.ceil((Date.parse(String(body.freeze_till)) - Date.now()) / 86_400_000),
          );
          x.is_frozen = true;
          x.freeze_period = days;
          if (x.expiration_date) x.expiration_date = shiftDate(x.expiration_date, days);
          break;
        }
        case 'unfreeze':
          x.is_frozen = false;
          break;
        case 'set_balance':
          if (typeof body.united_balance_services_count === 'number') {
            x.united_balance_services_count = body.united_balance_services_count;
          } else if (Array.isArray(body.services_balance_count)) {
            for (const s of body.services_balance_count as Array<{
              service_id: number;
              balance: number;
            }>) {
              const link = x.balance_container.links.find((l) => l.service?.id === s.service_id);
              if (!link) return err(422, 'Invalid service ID.');
              link.count = s.balance;
            }
          } else return err(400, 'Cannot change balance.');
          break;
        case 'set_period': {
          if (!x.activated_date) return err(400, 'Not activated');
          const unit = Number(body.period_unit_id);
          const days =
            Number(body.period) * (unit === 2 ? 7 : unit === 3 ? 30 : unit === 4 ? 365 : 1);
          x.expiration_date = `${shiftDate(x.activated_date, days).slice(0, 10)} 00:00:00`;
          break;
        }
      }
      return ok(view(x));
    }
    return err(404, `No route ${m} ${path}`);
  }
}

function digits(s: string) {
  return s.replace(/\D/g, '').slice(-10);
}

/** Altegio local date-time shifted by whole days (calendar arithmetic, no time zone). */
function shiftDate(value: string, days: number) {
  const d = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.toISOString().slice(0, 10)}${value.slice(10)}`;
}

/** The membership as the API returns it (no phone: memberships carry no client data). */
function view(m: MockMembership) {
  const { phone: _phone, ...rest } = m;
  return structuredClone(rest);
}
