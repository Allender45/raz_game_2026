/**
 * data.ts — загрузка карты и новогодние шаблоны заявок «Разгружаем».
 */

import type { JobTemplate, MapData } from "./types";

let mapCache: MapData | null = null;

export async function loadMap(): Promise<MapData> {
  if (mapCache) return mapCache;
  const res = await fetch("map/russia.json");
  if (!res.ok) throw new Error(`map fetch failed: ${res.status}`);
  mapCache = (await res.json()) as MapData;
  return mapCache;
}

/** mulberry32 — детерминированный PRNG (для повторяемых тестов можно подать seed). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const JOB_TEMPLATES: JobTemplate[] = [
  {
    id: "mandarins",
    icon: "🍊",
    title: "Разгрузить фуру с мандаринами",
    desc: "К Новому году пригнали фуру мандаринов. Склад ждёт, водитель нервничает, мандарины мёрзнут.",
    minWorkers: 3, maxWorkers: 4,
    truckChance: 0.1, toolsChance: 0.3, craneChance: 0,
    minPay: 900, maxPay: 1400,
    minWork: 22, maxWork: 34,
  },
  {
    id: "tree",
    icon: "🎄",
    title: "Занести ёлку на 9 этаж",
    desc: "Лифт, конечно, сломан. Ёлка трёхметровая, хорошая, пушистая. Бабушки на лавочке болеют за нас.",
    minWorkers: 2, maxWorkers: 3,
    truckChance: 0.3, toolsChance: 0.1, craneChance: 0,
    minPay: 700, maxPay: 1100,
    minWork: 18, maxWork: 28,
  },
  {
    id: "move",
    icon: "🛋️",
    title: "Переезд к бабушке",
    desc: "Диван, шкаф, сервант с хрусталём и кот в переноске. Хрусталь — страшнее всего.",
    minWorkers: 2, maxWorkers: 3,
    truckChance: 0.9, toolsChance: 0.2, craneChance: 0,
    minPay: 1100, maxPay: 1700,
    minWork: 26, maxWork: 40,
  },
  {
    id: "gifts",
    icon: "🎁",
    title: "Поднять подарки в офис",
    desc: "Компания заказала 40 коробок с подарками сотрудникам. Подъём на 4 этаж, лифт грузовой.",
    minWorkers: 2, maxWorkers: 4,
    truckChance: 0.2, toolsChance: 0.15, craneChance: 0,
    minPay: 800, maxPay: 1300,
    minWork: 20, maxWork: 32,
  },
  {
    id: "champagne",
    icon: "🍾",
    title: "Шампанское к корпоративу",
    desc: "Тридцать ящиков игристого для заводской ёлки. Осторожно: бьётся и стреляет пробками.",
    minWorkers: 2, maxWorkers: 3,
    truckChance: 0.25, toolsChance: 0.15, craneChance: 0,
    minPay: 750, maxPay: 1200,
    minWork: 18, maxWork: 30,
  },
  {
    id: "snow",
    icon: "❄️",
    title: "Убрать снег перед офисом",
    desc: "Ночью намело по колено. Директору к девяти нужен чистый вход и дорожка к гирлянде.",
    minWorkers: 2, maxWorkers: 4,
    truckChance: 0.1, toolsChance: 0.85, craneChance: 0,
    minPay: 600, maxPay: 1000,
    minWork: 20, maxWork: 34,
  },
  {
    id: "piano",
    icon: "🎹",
    title: "Перетащить пианино",
    desc: "Концертный рояль… ладно, пианино. Детская музшкола готовится к утреннику.",
    minWorkers: 4, maxWorkers: 4,
    truckChance: 0.85, toolsChance: 0.2, craneChance: 0.9,
    minPay: 1500, maxPay: 2200,
    minWork: 30, maxWork: 44,
  },
  {
    id: "fireworks",
    icon: "🎆",
    title: "Склад пиротехники",
    desc: "Разгрузить салюты для городской площади. Курить рядом строго запрещено, проверяют.",
    minWorkers: 3, maxWorkers: 4,
    truckChance: 0.5, toolsChance: 0.3, craneChance: 0,
    minPay: 1200, maxPay: 1800,
    minWork: 24, maxWork: 38,
  },
  {
    id: "stage",
    icon: "🎪",
    title: "Смонтировать сцену для ёлки",
    desc: "Городская площадь, главная ёлка района. Конструкции тяжёлые, мороз лёгкий, настроение отличное.",
    minWorkers: 4, maxWorkers: 4,
    truckChance: 0.7, toolsChance: 0.7, craneChance: 0.8,
    minPay: 1400, maxPay: 2000,
    minWork: 30, maxWork: 46,
  },
  {
    id: "slide",
    icon: "🛷",
    title: "Залить ледяную горку",
    desc: "Дворовая горка ждёт детей завтра утром. Воды привезли, нужны руки и лопаты.",
    minWorkers: 1, maxWorkers: 2,
    truckChance: 0.2, toolsChance: 0.5, craneChance: 0,
    minPay: 500, maxPay: 800,
    minWork: 16, maxWork: 26,
  },
  {
    id: "warehouse",
    icon: "📦",
    title: "Сортировка на складе Ozon… ой, на складе",
    desc: "Поток посылок перед праздниками не кончается. Сканер есть, нужны быстрые руки.",
    minWorkers: 2, maxWorkers: 4,
    truckChance: 0.05, toolsChance: 0.2, craneChance: 0,
    minPay: 700, maxPay: 1100,
    minWork: 22, maxWork: 36,
  },
  {
    id: "aquarium",
    icon: "🐠",
    title: "Перенести аквариум на 300 литров",
    desc: "Клиент переезжает и очень боится за рыбок. Рыбки, честно говоря, тоже переживают.",
    minWorkers: 3, maxWorkers: 3,
    truckChance: 0.8, toolsChance: 0.1, craneChance: 0.55,
    minPay: 1300, maxPay: 1900,
    minWork: 26, maxWork: 40,
  },
];

const CREW_NAMES = [
  "Бригада Михалыча",
  "Бригада Саныча",
  "Бригада Толика",
  "Бригада Гены",
  "Бригада Витёка",
  "Бригада Рустама",
  "Бригада Димыча",
  "Бригада Олега",
];

export function crewName(index: number): string {
  return CREW_NAMES[index % CREW_NAMES.length];
}

/** Забавные события, из-за которых бригада не доезжает. */
export const ACCIDENT_EVENTS: string[] = [
  "Застряли в сугробе у ТЦ «Мега» — сугроб, говорят, размером с микрорайон.",
  "Перебрали шампанского на заправке. Маршрут теперь пересчитывают хором и не сходятся.",
  "Навигатор повёл их по льду реки. Лёд оказался примерным.",
  "Встретили одноклассника. Уже двадцать минут выясняют, кто куда пропал на десять лет.",
  "Газель подала знак: масло кончилось, настроение — нет.",
  "Дворник-ракетчик снял зеркало и гордится уловом.",
  "Буран. Видимость — как в бане, бригада видит только гудок.",
  "Пончик с сиреневым верхом остановил их для сердечной беседы о правах.",
];

/** Магазин опций: разовые покупки на смену. */
export interface ShopItem {
  id: "tools" | "crane" | "foreman";
  icon: string;
  name: string;
  desc: string;
  cost: number;
}

export const SHOP_ITEMS: ShopItem[] = [
  {
    id: "tools",
    icon: "🛠️",
    name: "Инструменты",
    desc: "Ломы, шуруповёрты и доброе слово. Без них заявки «с инструментами» клиенты развернут на пороге.",
    cost: 1000,
  },
  {
    id: "crane",
    icon: "🏗️",
    name: "Кран",
    desc: "Для пианино, сцен и прочих «лёгких» конструкций. Нет крана — нет тяжёлых заявок, клиент не поймёт.",
    cost: 3000,
  },
  {
    id: "foreman",
    icon: "🧑‍✈️",
    name: "Трезвый бригадир",
    desc: "Смотрит на команду осуждающе. В 2,5 раза меньше кризисов в пути и +10% к чаевым.",
    cost: 1600,
  },
];

/** Реплики клиента при провале заявки. */
export const FAIL_REBUKES: string[] = [
  "Балбесы!",
  "Недотёпы!",
  "Горе-грузчики!",
  "Чем вы думали?!",
  "Руки не из того места!",
  "Клиент позвал дедов с лопатами — те справились быстрее.",
  "Ёлка так и стоит в подъезде. С девятым этажом вас, товарищи.",
];

/** Глобальные кризисы, блокирующие карту. */
export interface MapCrisisDef {
  id: string;
  title: string;
  desc: string;
  upgrade: string;
  cost: number;
}

export const MAP_CRISES: MapCrisisDef[] = [
  {
    id: "rkn",
    title: "РКН блокировал, блокировал да не выблокировал",
    desc: "Заявки не доходят до сервера. По сети гуляет страшный звук — тишина.",
    upgrade: "Купить крутой ВПН с дельфином",
    cost: 5500,
  },
  {
    id: "operator",
    title: "Мобильный оператор звезду словил",
    desc: "Связь упала красиво, как северное сияние. Клиенты набирают и слышат только мороз.",
    upgrade: "Прокачать собственную АТС",
    cost: 6500,
  },
  {
    id: "piglets",
    title: "Поросята интернет взорвали",
    desc: "Кабель похож на салат «Оливье» — кто-то явно копал под Новый год. Подозреваемые розовые и с пятаками.",
    upgrade: "Проложить бронированный резервный кабель",
    cost: 5000,
  },
  {
    id: "gruzovid",
    title: "Новый вирус «ГрузоВИД-19»",
    desc: "Бригады объявили самоизоляцию и работают удалённо — диван несут мысленно, результат честный: тоже мысленный.",
    upgrade: "Купить антивирус «Доктор Пельмень»",
    cost: 5000,
  },
  {
    id: "power",
    title: "Электросеть сдалась без боя",
    desc: "Аварийное отключение: мониторы погасли, чайник стоит, диспетчерская погружается в палеолит.",
    upgrade: "Купить дизель-генератор с иллюминацией",
    cost: 7000,
  },
];
