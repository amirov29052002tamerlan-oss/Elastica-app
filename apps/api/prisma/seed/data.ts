// Demo data for local development and staging. Not real people or prices.
// CLAUDE.md, stage 0: 2 trainers, 4 class types, 6 membership types, 14-day schedule, 20 clients.

export const BRANCH = {
  name: 'Elastica — Демо',
  address: 'г. Алматы, пр. Абая, 1 (демо)',
  timezone: 'Asia/Almaty',
  lat: 43.238949,
  lng: 76.889709,
};

export const ROOMS = [
  { key: 'big', name: 'Большой зал', defaultCapacity: 12 },
  { key: 'small', name: 'Малый зал', defaultCapacity: 8 },
] as const;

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

/** Client goals for class matching (codes are stable; names are edited in the admin). */
export const GOALS = [
  { code: 'flexibility', nameRu: 'Гибкость', nameKk: 'Икемділік', sort: 1 },
  { code: 'posture', nameRu: 'Осанка', nameKk: 'Дене қалпы', sort: 2 },
  { code: 'weight_loss', nameRu: 'Похудение', nameKk: 'Салмақ тастау', sort: 3 },
  { code: 'tone', nameRu: 'Тонус', nameKk: 'Тонус', sort: 4 },
  { code: 'relax', nameRu: 'Расслабление', nameKk: 'Демалу', sort: 5 },
] as const;

/** Which goals each class type serves (by class type key). */
export const CLASS_TYPE_GOALS: Record<string, Array<(typeof GOALS)[number]['code']>> = {
  stretch: ['flexibility', 'relax'],
  pilates: ['posture', 'tone'],
  functional: ['weight_loss', 'tone'],
  splits: ['flexibility'],
};

export const CLASS_TYPES = [
  {
    key: 'stretch',
    nameRu: 'Стретчинг',
    nameKk: 'Стретчинг',
    descriptionRu: 'Мягкая растяжка всего тела для гибкости и расслабления.',
    descriptionKk: 'Икемділік пен босаңсуға арналған бүкіл денені жұмсақ созу.',
    whatToBringRu: 'Удобная одежда, носки, вода',
    whatToBringKk: 'Ыңғайлы киім, шұлық, су',
    color: '#C98BA5',
    level: 'all',
  },
  {
    key: 'pilates',
    nameRu: 'Пилатес',
    nameKk: 'Пилатес',
    descriptionRu: 'Укрепление мышц кора, осанка и контроль дыхания.',
    descriptionKk: 'Кор бұлшықеттерін нығайту, мүсін және тыныс бақылау.',
    whatToBringRu: 'Удобная одежда, носки',
    whatToBringKk: 'Ыңғайлы киім, шұлық',
    color: '#8FA9C9',
    level: 'beginner',
  },
  {
    key: 'functional',
    nameRu: 'Функциональный тренинг',
    nameKk: 'Функционалдық жаттығу',
    descriptionRu: 'Силовая работа с весом тела и лёгким инвентарём.',
    descriptionKk: 'Дене салмағымен және жеңіл құралдармен күш жаттығуы.',
    whatToBringRu: 'Кроссовки, полотенце, вода',
    whatToBringKk: 'Кроссовка, сүлгі, су',
    color: '#D9A86C',
    level: 'intermediate',
  },
  {
    key: 'splits',
    nameRu: 'Шпагат',
    nameKk: 'Шпагат',
    descriptionRu: 'Глубокая растяжка ног и тазобедренных суставов.',
    descriptionKk: 'Аяқ пен жамбас буындарын терең созу.',
    whatToBringRu: 'Удобная одежда, гетры',
    whatToBringKk: 'Ыңғайлы киім, гетр',
    color: '#9CC5A1',
    level: 'intermediate',
  },
] as const;

export type ClassTypeKey = (typeof CLASS_TYPES)[number]['key'];

export const TRAINERS = [
  {
    key: 'aigerim',
    phone: '+77000000011',
    firstName: 'Айгерим',
    lastName: 'Демо',
    bioRu: 'Тренер по стретчингу и шпагату, 6 лет опыта.',
    bioKk: 'Стретчинг және шпагат жаттықтырушысы, 6 жыл тәжірибе.',
    classTypes: ['stretch', 'splits'] as ClassTypeKey[],
  },
  {
    key: 'dana',
    phone: '+77000000012',
    firstName: 'Дана',
    lastName: 'Демо',
    bioRu: 'Тренер по пилатесу и функциональному тренингу.',
    bioKk: 'Пилатес және функционалдық жаттығу жаттықтырушысы.',
    classTypes: ['pilates', 'functional'] as ClassTypeKey[],
  },
] as const;

const ALL: ClassTypeKey[] = ['stretch', 'pilates', 'functional', 'splits'];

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
    classTypes: ['stretch', 'splits'] as ClassTypeKey[],
    sort: 6,
  },
] as const;

export type MembershipTypeKey = (typeof MEMBERSHIP_TYPES)[number]['key'];

/**
 * Weekly template. Times are studio-local. Trainers and rooms never overlap
 * (the DB rejects overlaps with an EXCLUDE constraint).
 */
export const WEEKLY_TEMPLATE: Array<{
  weekdays: number[];
  time: string;
  durationMin: number;
  classType: ClassTypeKey;
  trainer: (typeof TRAINERS)[number]['key'];
  room: (typeof ROOMS)[number]['key'];
}> = [
  {
    weekdays: [1, 3, 5],
    time: '08:00',
    durationMin: 55,
    classType: 'pilates',
    trainer: 'dana',
    room: 'small',
  },
  {
    weekdays: [2, 4],
    time: '08:00',
    durationMin: 55,
    classType: 'stretch',
    trainer: 'aigerim',
    room: 'big',
  },
  {
    weekdays: [1, 2, 3, 4, 5],
    time: '10:00',
    durationMin: 55,
    classType: 'stretch',
    trainer: 'aigerim',
    room: 'big',
  },
  {
    weekdays: [1, 2, 3, 4, 5],
    time: '18:30',
    durationMin: 55,
    classType: 'functional',
    trainer: 'dana',
    room: 'big',
  },
  {
    weekdays: [1, 3, 5],
    time: '18:30',
    durationMin: 55,
    classType: 'splits',
    trainer: 'aigerim',
    room: 'small',
  },
  {
    weekdays: [2, 4],
    time: '19:45',
    durationMin: 55,
    classType: 'pilates',
    trainer: 'dana',
    room: 'small',
  },
  {
    weekdays: [1, 2, 3, 4, 5],
    time: '19:45',
    durationMin: 55,
    classType: 'stretch',
    trainer: 'aigerim',
    room: 'big',
  },
  {
    weekdays: [6, 7],
    time: '10:00',
    durationMin: 55,
    classType: 'stretch',
    trainer: 'aigerim',
    room: 'big',
  },
  {
    weekdays: [6],
    time: '11:15',
    durationMin: 55,
    classType: 'pilates',
    trainer: 'dana',
    room: 'small',
  },
  {
    weekdays: [7],
    time: '11:15',
    durationMin: 55,
    classType: 'splits',
    trainer: 'aigerim',
    room: 'big',
  },
];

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
