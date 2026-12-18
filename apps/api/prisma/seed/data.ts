// Seed data. Branches, trainers, class types and the weekly schedule are the studio's real ones
// (sent 2026-12-18). Membership types, prices, staff and clients are still demo data.

export const BRANCHES = [
  {
    key: 'nazh',
    name: 'Elastica — Нажимеденова',
    address: 'ул. Нажимеденова (точный адрес уточнить)',
    timezone: 'Asia/Almaty',
  },
  {
    key: 'bait',
    name: 'Elastica — Байтурсынова',
    address: 'ул. Байтурсынова, 49/1',
    timezone: 'Asia/Almaty',
  },
] as const;

export type BranchKey = (typeof BRANCHES)[number]['key'];

/** One hall per branch until the studio sends real halls and capacities. */
export const ROOMS: Array<{
  key: string;
  branch: BranchKey;
  name: string;
  defaultCapacity: number;
}> = [
  { key: 'nazh_main', branch: 'nazh', name: 'Зал', defaultCapacity: 12 },
  { key: 'bait_main', branch: 'bait', name: 'Зал', defaultCapacity: 12 },
];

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
  power_stretching: ['flexibility', 'tone'],
  aero_stretching: ['flexibility', 'relax'],
  light_stretching: ['flexibility', 'relax'],
  healthy_back: ['posture', 'relax'],
  brazilian_butt: ['tone', 'weight_loss'],
  functional: ['weight_loss', 'tone'],
  pilates_mat: ['posture', 'tone'],
  womens_health: ['posture', 'relax'],
  oriental_dance: ['tone', 'relax'],
  kamasutra_fitness: ['flexibility', 'tone'],
};

// Names come from the studio schedule (2026-12-18). Descriptions are drafts for the studio to edit.
export const CLASS_TYPES = [
  {
    key: 'power_stretching',
    nameRu: 'Power Stretching',
    nameKk: 'Power Stretching',
    descriptionRu: 'Силовая растяжка: гибкость вместе с укреплением мышц.',
    descriptionKk: 'Күш созылуы: икемділік пен бұлшықетті нығайту бірге.',
    whatToBringRu: 'Удобная одежда, носки, вода',
    whatToBringKk: 'Ыңғайлы киім, шұлық, су',
    color: '#C98BA5',
    level: 'all',
  },
  {
    key: 'aero_stretching',
    nameRu: 'Aero Stretching',
    nameKk: 'Aero Stretching',
    descriptionRu: 'Растяжка в гамаках: глубже тянемся, мягче нагрузка на суставы.',
    descriptionKk: 'Гамактағы созылу: тереңірек созыламыз, буындарға жүктеме жұмсақ.',
    whatToBringRu: 'Закрытая облегающая одежда с длинными рукавами, носки',
    whatToBringKk: 'Ұзын жеңді жабық тығыз киім, шұлық',
    color: '#B9A3D6',
    level: 'all',
  },
  {
    key: 'light_stretching',
    nameRu: 'Light Stretching',
    nameKk: 'Light Stretching',
    descriptionRu: 'Мягкая растяжка в спокойном темпе, подходит новичкам.',
    descriptionKk: 'Баяу қарқынды жұмсақ созылу, жаңадан бастаушыларға лайық.',
    whatToBringRu: 'Удобная одежда, носки',
    whatToBringKk: 'Ыңғайлы киім, шұлық',
    color: '#E3B7C8',
    level: 'beginner',
  },
  {
    key: 'healthy_back',
    nameRu: 'Здоровая спина',
    nameKk: 'Сау арқа',
    descriptionRu: 'Упражнения для осанки, подвижности позвоночника и мышц спины.',
    descriptionKk:
      'Дене қалпына, омыртқа қозғалғыштығына және арқа бұлшықеттеріне арналған жаттығулар.',
    whatToBringRu: 'Удобная одежда, носки',
    whatToBringKk: 'Ыңғайлы киім, шұлық',
    color: '#8FA9C9',
    level: 'all',
  },
  {
    key: 'brazilian_butt',
    nameRu: 'Бразильская попа',
    nameKk: 'Бразилиялық бөксе',
    descriptionRu: 'Тренировка ягодиц и ног с весом тела и резинками.',
    descriptionKk: 'Дене салмағымен және резеңкелермен бөксе мен аяқ жаттығуы.',
    whatToBringRu: 'Кроссовки, полотенце, вода',
    whatToBringKk: 'Кроссовка, сүлгі, су',
    color: '#D98C7A',
    level: 'all',
  },
  {
    key: 'functional',
    nameRu: 'Functional',
    nameKk: 'Functional',
    descriptionRu: 'Функциональная тренировка с весом тела и лёгким инвентарём.',
    descriptionKk: 'Дене салмағымен және жеңіл құралдармен функционалдық жаттығу.',
    whatToBringRu: 'Кроссовки, полотенце, вода',
    whatToBringKk: 'Кроссовка, сүлгі, су',
    color: '#D9A86C',
    level: 'intermediate',
  },
  {
    key: 'pilates_mat',
    nameRu: 'Pilates Mat',
    nameKk: 'Pilates Mat',
    descriptionRu: 'Пилатес на коврике: мышцы кора, осанка и контроль дыхания.',
    descriptionKk: 'Кілемшедегі пилатес: кор бұлшықеттері, дене қалпы және тыныс бақылау.',
    whatToBringRu: 'Удобная одежда, носки',
    whatToBringKk: 'Ыңғайлы киім, шұлық',
    color: '#9CC5A1',
    level: 'all',
  },
  {
    key: 'womens_health',
    nameRu: 'Женское здоровье',
    nameKk: 'Әйел денсаулығы',
    descriptionRu: 'Мягкие упражнения для мышц тазового дна, дыхания и самочувствия.',
    descriptionKk:
      'Жамбас түбі бұлшықеттеріне, тынысқа және көңіл-күйге арналған жұмсақ жаттығулар.',
    whatToBringRu: 'Удобная одежда, носки',
    whatToBringKk: 'Ыңғайлы киім, шұлық',
    color: '#E0A9A0',
    level: 'all',
  },
  {
    key: 'oriental_dance',
    nameRu: 'Восточные танцы',
    nameKk: 'Шығыс билері',
    descriptionRu: 'Пластика, работа бёдер и рук под восточную музыку.',
    descriptionKk: 'Шығыс әуенімен икемділік, жамбас пен қол қимылдары.',
    whatToBringRu: 'Удобная одежда, платок на бёдра (по желанию)',
    whatToBringKk: 'Ыңғайлы киім, белге орамал (қалауыңызша)',
    color: '#C9A56B',
    level: 'all',
  },
  {
    key: 'kamasutra_fitness',
    nameRu: 'Камасутра фитнес',
    nameKk: 'Камасутра фитнес',
    descriptionRu: 'Пластика, гибкость и мышцы тазового дна в спокойном темпе.',
    descriptionKk: 'Баяу қарқынмен икемділік, пластика және жамбас түбі бұлшықеттері.',
    whatToBringRu: 'Удобная одежда, носки',
    whatToBringKk: 'Ыңғайлы киім, шұлық',
    color: '#B5838D',
    level: 'all',
  },
] as const;

export type ClassTypeKey = (typeof CLASS_TYPES)[number]['key'];

const trainer = (
  key: string,
  n: number,
  firstName: string,
  classTypes: ClassTypeKey[],
  lastName: string | null = null,
) => ({
  key,
  phone: `+770000000${String(10 + n).padStart(2, '0')}`,
  firstName,
  lastName,
  // Real bios and photos come from the studio; until then the list of classes.
  bioRu: null as string | null,
  bioKk: null as string | null,
  classTypes,
});

/** Trainers from the studio schedule. Phones are placeholders until the studio sends real ones. */
export const TRAINERS = [
  trainer('ekaterina', 1, 'Екатерина', [
    'power_stretching',
    'brazilian_butt',
    'healthy_back',
    'aero_stretching',
  ]),
  trainer('amina', 2, 'Амина', [
    'power_stretching',
    'functional',
    'healthy_back',
    'aero_stretching',
  ]),
  trainer('alina', 3, 'Алина', ['functional', 'power_stretching']),
  trainer('dilshad', 4, 'Дильшад', ['oriental_dance']),
  trainer('daniala', 5, 'Даниала', [
    'power_stretching',
    'healthy_back',
    'pilates_mat',
    'functional',
  ]),
  trainer('viktoria', 6, 'Виктория', [
    'womens_health',
    'aero_stretching',
    'functional',
    'light_stretching',
  ]),
  trainer('gaukhar', 7, 'Гаухар', ['kamasutra_fitness']),
  trainer('ayana', 8, 'Аяна', ['womens_health', 'functional', 'light_stretching']),
  trainer('rabiga', 9, 'Рабига', [
    'healthy_back',
    'light_stretching',
    'womens_health',
    'functional',
  ]),
  trainer('sabina', 10, 'Сабина', [
    'healthy_back',
    'functional',
    'power_stretching',
    'aero_stretching',
  ]),
  trainer('arailym', 11, 'Арайлым', [
    'healthy_back',
    'aero_stretching',
    'kamasutra_fitness',
    'womens_health',
    'power_stretching',
    'functional',
  ]),
];

export type TrainerKey = (typeof TRAINERS)[number]['key'];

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

const MWF = [1, 3, 5];
const TT = [2, 4];
const SAT = [6];
const SUN = [7];
const PS: ClassTypeKey = 'power_stretching';
const AS: ClassTypeKey = 'aero_stretching';
const LS: ClassTypeKey = 'light_stretching';
const HB: ClassTypeKey = 'healthy_back';
const FN: ClassTypeKey = 'functional';
const WH: ClassTypeKey = 'womens_health';
const KF: ClassTypeKey = 'kamasutra_fitness';

/**
 * Real weekly schedule sent by the studio on 2026-12-18, studio-local times.
 * Each block: branch room, weekdays (ISO, 1 = Monday), trainer, [time, class] pairs.
 * Baitursynova classes come from the studio poster; trainers there are matched by the hours
 * in the studio's text. Sunday 12:00 Kamasutra at Baitursynova falls to Arailym by those
 * hours: awaiting confirmation from the studio.
 */
const SCHEDULE: Array<{
  room: string;
  weekdays: number[];
  trainer: TrainerKey;
  classes: Array<[string, ClassTypeKey]>;
}> = [
  // ---- Nazhimedenova ----
  {
    room: 'nazh_main',
    weekdays: MWF,
    trainer: 'ekaterina',
    classes: [
      ['09:00', PS],
      ['10:00', PS],
      ['11:00', 'brazilian_butt'],
      ['12:00', HB],
      ['13:00', AS],
      ['14:00', HB],
    ],
  },
  {
    room: 'nazh_main',
    weekdays: MWF,
    trainer: 'amina',
    classes: [
      ['15:00', PS],
      ['16:00', PS],
      ['17:00', FN],
      ['18:00', PS],
    ],
  },
  {
    room: 'nazh_main',
    weekdays: MWF,
    trainer: 'alina',
    classes: [
      ['19:00', FN],
      ['20:00', PS],
      ['21:00', PS],
    ],
  },
  {
    room: 'nazh_main',
    weekdays: TT,
    trainer: 'amina',
    classes: [
      ['08:00', PS],
      ['09:00', PS],
      ['10:00', HB],
      ['11:00', AS],
      ['15:00', PS],
      ['16:00', PS],
    ],
  },
  {
    room: 'nazh_main',
    weekdays: TT,
    trainer: 'dilshad',
    classes: [
      ['18:00', 'oriental_dance'],
      ['19:00', 'oriental_dance'],
    ],
  },
  {
    room: 'nazh_main',
    weekdays: TT,
    trainer: 'daniala',
    classes: [
      ['20:00', PS],
      ['21:00', HB],
    ],
  },
  {
    room: 'nazh_main',
    weekdays: SAT,
    trainer: 'amina',
    classes: [
      ['10:00', HB],
      ['11:00', HB],
      ['12:00', HB],
    ],
  },
  {
    room: 'nazh_main',
    weekdays: SAT,
    trainer: 'viktoria',
    classes: [
      ['16:00', WH],
      ['17:00', AS],
      ['18:00', AS],
    ],
  },
  { room: 'nazh_main', weekdays: SAT, trainer: 'gaukhar', classes: [['19:00', KF]] },
  {
    room: 'nazh_main',
    weekdays: SUN,
    trainer: 'ayana',
    classes: [
      ['09:00', WH],
      ['10:00', FN],
      ['11:00', LS],
    ],
  },
  {
    room: 'nazh_main',
    weekdays: SUN,
    trainer: 'rabiga',
    classes: [
      ['12:00', HB],
      ['13:00', LS],
    ],
  },
  {
    room: 'nazh_main',
    weekdays: SUN,
    trainer: 'viktoria',
    classes: [
      ['16:00', AS],
      ['17:00', FN],
      ['18:00', LS],
    ],
  },
  { room: 'nazh_main', weekdays: SUN, trainer: 'gaukhar', classes: [['19:00', KF]] },
  // ---- Baitursynova 49/1 ----
  {
    room: 'bait_main',
    weekdays: MWF,
    trainer: 'amina',
    classes: [
      ['08:00', PS],
      ['09:00', PS],
      ['10:00', FN],
      ['11:00', PS],
    ],
  },
  {
    room: 'bait_main',
    weekdays: MWF,
    trainer: 'daniala',
    classes: [
      ['18:00', 'pilates_mat'],
      ['19:00', FN],
      ['20:00', PS],
    ],
  },
  {
    room: 'bait_main',
    weekdays: TT,
    trainer: 'sabina',
    classes: [
      ['18:00', HB],
      ['19:00', FN],
      ['20:00', PS],
      ['21:00', AS],
    ],
  },
  {
    room: 'bait_main',
    weekdays: SAT,
    trainer: 'arailym',
    classes: [
      ['10:00', HB],
      ['11:00', AS],
    ],
  },
  { room: 'bait_main', weekdays: SAT, trainer: 'gaukhar', classes: [['12:00', KF]] },
  {
    room: 'bait_main',
    weekdays: SAT,
    trainer: 'rabiga',
    classes: [
      ['13:00', HB],
      ['14:00', WH],
      ['15:00', FN],
    ],
  },
  {
    room: 'bait_main',
    weekdays: SUN,
    trainer: 'arailym',
    classes: [
      ['12:00', KF],
      ['13:00', WH],
      ['14:00', PS],
      ['15:00', FN],
    ],
  },
];

/** Class length until the studio confirms it; hourly slots leave 5 minutes between classes. */
export const CLASS_DURATION_MIN = 55;

/**
 * Weekly template, flattened. Trainers and rooms never overlap
 * (the DB rejects overlaps with an EXCLUDE constraint).
 */
export const WEEKLY_TEMPLATE: Array<{
  weekdays: number[];
  time: string;
  durationMin: number;
  classType: ClassTypeKey;
  trainer: TrainerKey;
  room: string;
}> = SCHEDULE.flatMap((b) =>
  b.classes.map(([time, classType]) => ({
    weekdays: b.weekdays,
    time,
    durationMin: CLASS_DURATION_MIN,
    classType,
    trainer: b.trainer,
    room: b.room,
  })),
);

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
