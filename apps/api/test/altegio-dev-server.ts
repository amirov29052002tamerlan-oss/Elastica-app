import { AltegioMock, MOCK_CHAIN, MOCK_TOKENS, type MockMembershipType } from './altegio-mock.js';

// A standalone mock Altegio for local runs and the admin e2e (stage 6): the same AltegioMock as
// the integration tests, filled with a small studio around the seed (seed trainer and class
// type names, three new clients with memberships, two classes next week).
//
//   pnpm --filter @elastica/api altegio:mock        # http://127.0.0.1:4010
//
// Point the API at it with ALTEGIO_BASE_URL=http://127.0.0.1:4010 and the tokens printed on
// start, and set location 100500 on a branch in the admin («Справочники → Филиалы»).

const PORT = Number(process.env.ALTEGIO_MOCK_PORT ?? 4010);
const LOCATION = process.env.ALTEGIO_MOCK_LOCATION ?? '100500';
const TZ_OFFSET_H = 5; // Asia/Almaty

/** «YYYY-MM-DD HH:mm:ss» in studio time, `days` from today, at `hour`. */
function local(days: number, hour: number, minute = 0) {
  const d = new Date(Date.now() + TZ_OFFSET_H * 3_600_000);
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

const mock = new AltegioMock();
const l = mock.location(LOCATION);
l.services = [
  { id: 101, title: 'Power Stretching', category_id: 1 }, // linked to the seed class type
  { id: 102, title: 'Pilates Mat', category_id: 1 }, // linked
  { id: 103, title: 'Йога-нидра', category_id: 1 }, // new class type
];
l.team = [
  { id: 201, name: 'Екатерина' }, // linked to the seed trainer
  { id: 202, name: 'Даниала' }, // linked
  { id: 203, name: 'Уволенная', dismissal_date: '2026-01-01' }, // skipped
];
l.clients = [
  { id: 301, name: 'Айгерим', surname: 'Тестова', phone: '+77019990001' },
  { id: 302, name: 'Жанна Альтегиева', phone: '8 (701) 999-00-02' },
  { id: 303, name: 'Камила', surname: 'Миграционная', phone: '87019990003', birth_year: 1996 },
  { id: 304, name: 'Без телефона', phone: null }, // report: no phone
];

const type8: MockMembershipType = {
  id: 401,
  title: '8 занятий (Altegio)',
  cost: 32_000,
  period: 1,
  period_unit_id: 3,
  allow_freeze: true,
  freeze_limit: 7,
  freeze_limit_unit_id: 1,
  is_united_balance: true,
  is_united_balance_unlimited: false,
  united_balance_services_count: 8,
  expiration_type_id: 1,
  is_archived: false,
  balance_container: { links: [{ count: 8 }] },
};
const typeUnlim: MockMembershipType = {
  ...type8,
  id: 402,
  title: 'Безлимит месяц (Altegio)',
  cost: 45_000,
  is_united_balance: false,
  is_united_balance_unlimited: true,
  united_balance_services_count: 0,
  balance_container: { links: [] },
};
l.types = [type8, typeUnlim];

const memberships = [
  { id: 501, phone: '+77019990001', type: type8, left: 5 },
  { id: 502, phone: '+77019990002', type: typeUnlim, left: 0 },
  { id: 503, phone: '+77019990003', type: type8, left: 8 },
];
for (const m of memberships)
  mock.memberships.set(m.id, {
    id: m.id,
    number: `A-${m.id}`,
    phone: m.phone,
    is_frozen: false,
    freeze_period: 0,
    created_date: local(-10, 12),
    activated_date: local(-10, 12),
    expiration_date: local(20, 23, 59),
    is_united_balance: m.type.is_united_balance,
    is_united_balance_unlimited: m.type.is_united_balance_unlimited,
    united_balance_services_count: m.left,
    balance_container: structuredClone(m.type.balance_container),
    type: m.type,
  });

// late evening, so they do not collide with the seed schedule
l.events = [
  { id: 601, service_id: 101, staff_id: 201, date: local(7, 22, 30), length: 3300, capacity: 12 },
  { id: 602, service_id: 103, staff_id: 202, date: local(8, 22, 30), length: 3300, capacity: 10 },
];
l.appointments = [
  { id: 701, activity_id: 601, client: { id: 301 }, attendance: 0, date: local(7, 22, 30) },
];

await mock.start(PORT);
console.warn(`Altegio mock on ${mock.url}, location ${LOCATION}, chain ${MOCK_CHAIN}`);
console.warn(
  `ALTEGIO_BASE_URL=${mock.url} ALTEGIO_PARTNER_TOKEN=${MOCK_TOKENS.partner} ` +
    `ALTEGIO_USER_TOKEN=${MOCK_TOKENS.user} ALTEGIO_API_KEY=${MOCK_TOKENS.apiKey} ` +
    `ALTEGIO_CHAIN_ID=${MOCK_CHAIN}`,
);
