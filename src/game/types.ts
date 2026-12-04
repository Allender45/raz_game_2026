/**
 * types.ts — доменные типы игры «Разгружаем».
 */

export interface City {
  name: string;
  x: number; // координаты в пространстве карты (0..mapW)
  y: number;
  w: number; // вес: частота заявок и надбавка к оплате
}

export interface MapData {
  w: number;
  h: number;
  polygons: [number, number][][];
  cities: City[];
}

/** Шаблон заявки: текст и диапазоны требований. */
export interface JobTemplate {
  id: string;
  icon: string;
  title: string;
  desc: string;
  minWorkers: number;
  maxWorkers: number;
  truckChance: number; // вероятность, что нужна газель
  toolsChance: number; // вероятность, что нужны инструменты (если куплены)
  craneChance: number; // вероятность, что нужен кран (если куплен)
  minPay: number;
  maxPay: number;
  minWork: number; // секунды работы при точном числе грузчиков
  maxWork: number;
}

export type JobState = "open" | "assigned";

export interface Job {
  id: number;
  city: City;
  tpl: JobTemplate;
  needWorkers: number;
  needTruck: boolean;
  needTools: boolean;
  needCrane: boolean;
  pay: number;
  workTime: number; // сек при точном числе грузчиков
  age: number; // сек с появления
  lifetime: number; // сколько висит, пока не уйдёт
  state: JobState;
}

export type CrewState = "idle" | "travel" | "work" | "accident" | "repair";

export interface Crew {
  id: number;
  name: string;
  x: number;
  y: number;
  state: CrewState;
  jobId: number | null;
  // travel
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  ctrlX: number; // точка изгиба дуги
  ctrlY: number;
  t: number;
  dur: number;
  // work
  workLeft: number;
  workTotal: number;
  // выбранная комплектация на текущую заявку
  workers: number;
  truck: boolean;
  tools: boolean;
  crane: boolean;
  foreman: boolean; // трезвый бригадир
  // назначена ли бригада вовремя для чаевых (до 50% времени жизни заявки)
  tipEligible: boolean;
  // кризис бригады
  accidentAt: number; // доля маршрута (0..1), где случится авария; -1 = без аварии
  crisisEvent: string; // текст события при аварии
  crisisCost: number; // сколько вычесть из выгоды заказа (чаевые водителю)
  qualityPenalty: number; // множитель настроения (пнуть → ворчат)
  repairLeft: number; // дебаф неработоспособности после «отправить другую»
}

/** Глобальный кризис, блокирующий карту. */
export interface MapCrisis {
  id: string;
  title: string;
  desc: string;
  upgrade: string; // название улучшения
  cost: number;
  left: number; // сек до конца
  dur: number; // всего сек
}

export interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  t: number; // 0..1
}

export interface Stats {
  earned: number;
  tips: number;
  done: number;
  missed: number;
  failed: number;
  qualitySum: number; // для среднего рейтинга
}
