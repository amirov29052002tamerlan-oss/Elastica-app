// Demo data of the seed: staff, membership types with prices, clients. The studio's real branches,
// trainers, class types and schedule are in src/studio/studio-data.ts.
import {
  CLASS_TYPES,
  type ClassTypeKey,
  TRAINERS as STUDIO_TRAINERS,
} from '../../src/studio/studio-data.js';

export * from '../../src/studio/studio-data.js';

/** Placeholder phones, so trainers can sign in to the demo. */
export const TRAINERS = STUDIO_TRAINERS.map((t, i) => ({
  ...t,
  phone: `+770000000${String(11 + i).padStart(2, '0')}`,
}));

export const STAFF = [
  {
    key: 'owner',
    phone: '+77000000001',
    firstName: 'Демо',
    lastName: 'Владелец',
    roles: ['owner', 'admin'],
  },
  {
    key: 'admin',
    phone: '+77000000002',
    firstName: 'Демо',
    lastName: 'Администратор',
    roles: ['admin'],
  },
] as const;

const ALL: ClassTypeKey[] = CLASS_TYPES.map((c) => c.key);
const STRETCHING: ClassTypeKey[] = ['power_stretching', 'aero_stretching', 'light_stretching'];

export const MEMBERSHIP_TYPES = [
  {
    key: 'trial',
    nameRu: 'Пробное занятие',
    nameKk: 'Сынақ сабақ',
    visitsCount: 1,
    validityDays: 7,
    priceKzt: 3000,
    isTrial: true,
    freezeDaysAllowed: 0,
    activation: 'on_purchase',
    classTypes: ALL,
    sort: 1,
  },
  {
    key: 'single',
    nameRu: 'Разовое занятие',
    nameKk: 'Бір реттік сабақ',
    visitsCount: 1,
    validityDays: 14,
    priceKzt: 5000,
    freezeDaysAllowed: 0,
    activation: 'on_purchase',
    classTypes: ALL,
    sort: 2,
  },
  {
    key: 'p4',
    nameRu: '4 занятия',
    nameKk: '4 сабақ',
    visitsCount: 4,
    validityDays: 30,
    priceKzt: 16000,
    freezeDaysAllowed: 0,
    activation: 'on_purchase',
    classTypes: ALL,
    sort: 3,
  },
  {
    key: 'p8',
    nameRu: '8 занятий',
    nameKk: '8 сабақ',
    visitsCount: 8,
    validityDays: 30,
    priceKzt: 28000,
    freezeDaysAllowed: 7,
    activation: 'on_purchase',
    classTypes: ALL,
    badge: 'hit',
    sort: 4,
  },
  {
    key: 'p12',
    nameRu: '12 занятий',
    nameKk: '12 сабақ',
    visitsCount: 12,
    validityDays: 45,
    priceKzt: 36000,
    freezeDaysAllowed: 14,
    activation: 'on_first_visit',
    classTypes: ALL,
    badge: 'best_value',
    sort: 5,
  },
  {
    key: 'unlim',
    nameRu: 'Безлимит на месяц (растяжка)',
    nameKk: 'Бір айлық шексіз (созылу)',
    visitsCount: null,
    validityDays: 30,
    priceKzt: 45000,
    freezeDaysAllowed: 7,
    maxPerDay: 1,
    activation: 'on_purchase',
    classTypes: STRETCHING,
    sort: 6,
  },
] as const;

export type MembershipTypeKey = (typeof MEMBERSHIP_TYPES)[number]['key'];

const FIRST = [
  'Анна',
  'Алия',
  'Мадина',
  'Асель',
  'Динара',
  'Камила',
  'Жанна',
  'Сабина',
  'Аружан',
  'Мария',
  'Томирис',
  'Айым',
  'Екатерина',
  'Гульнара',
  'Ләззат',
  'Әсем',
  'Ольга',
  'Индира',
  'Дильназ',
  'Сауле',
];
const LAST = [
  'К.',
  'Б.',
  'С.',
  'Н.',
  'Т.',
  'М.',
  'Ж.',
  'А.',
  'Е.',
  'О.',
  'Р.',
  'Д.',
  'Л.',
  'Ғ.',
  'Қ.',
  'И.',
  'В.',
  'Ш.',
  'У.',
  'П.',
];

/**
 * 20 clients. `membership` describes the demo state; 6 clients have none
 * (new sign-ups or Altegio imports without an active pass).
 */
export const CLIENTS: Array<{
  phone: string;
  firstName: string;
  lastName: string;
  locale: 'ru' | 'kk';
  membership?: {
    type: MembershipTypeKey;
    state: 'active' | 'frozen' | 'pending_activation' | 'expiring';
    pastVisits: number;
  };
}> = FIRST.map((firstName, i) => {
  const plan: Array<NonNullable<(typeof CLIENTS)[number]['membership']> | undefined> = [
    { type: 'p12', state: 'active', pastVisits: 5 },
    { type: 'p8', state: 'active', pastVisits: 3 },
    { type: 'unlim', state: 'active', pastVisits: 6 },
    { type: 'p4', state: 'active', pastVisits: 1 },
    { type: 'p8', state: 'frozen', pastVisits: 2 },
    { type: 'p12', state: 'pending_activation', pastVisits: 0 },
    { type: 'p8', state: 'expiring', pastVisits: 6 },
    { type: 'p12', state: 'active', pastVisits: 2 },
    { type: 'trial', state: 'active', pastVisits: 0 },
    { type: 'single', state: 'active', pastVisits: 0 },
    { type: 'p8', state: 'active', pastVisits: 4 },
    { type: 'unlim', state: 'active', pastVisits: 3 },
    { type: 'p4', state: 'active', pastVisits: 2 },
    { type: 'p12', state: 'active', pastVisits: 7 },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ];
  return {
    phone: `+7701000${String(i + 1).padStart(4, '0')}`,
    firstName,
    lastName: LAST[i] ?? 'Д.',
    locale: i % 5 === 4 ? 'kk' : 'ru',
    membership: plan[i],
  };
});
