/**
 * config.ts — настройки игрового баланса и рендера «Разгружаем».
 */

export const INPUT_CONFIG = {
  MOUSE_SENS_X: 0.0026,
  MOUSE_SENS_Y: 0.0022,
  INVERT_X: false,
  INVERT_Y: false,
} as const;

export const GAME = {
  /** Длительность смены, секунд реального времени. */
  SHIFT_SECONDS: 240,
  /** Игровые часы: старт и конец смены. */
  CLOCK_START_H: 22,
  CLOCK_END_H: 24,
  /** Стартовые деньги, ₽. */
  START_MONEY: 800,
  /** Стартовое число бригад и потолок. */
  START_CREWS: 2,
  MAX_CREWS: 5,
  /** Цена найма дополнительной бригады, ₽. */
  HIRE_COST: 1500,
  /** Появление заявок: интервал в секундах в начале и к концу смены. */
  SPAWN_INTERVAL_START: 11,
  SPAWN_INTERVAL_END: 5.5,
  /** Максимум одновременно открытых заявок. */
  MAX_OPEN_JOBS: 6,
  /** Сколько секунд заявка ждёт, прежде чем уйти. */
  JOB_LIFETIME: 45,
  /** Скорость бригады, единиц карты в секунду (карта ~1000×492). */
  CREW_SPEED: 65,
  /** Доля чаевых от оплаты при идеальном подборе. */
  TIP_RATE: 0.5,
  /** Рост цены найма каждой следующей бригады. */
  HIRE_GROWTH: 1.5,
  /** Шанс, что бригада не доедет до заявки. */
  ACCIDENT_CHANCE: 0.2,
  /** Сколько стоит «добавить чаевых» (доля от оплаты заказа, вычитается из выгоды). */
  TIP_BONUS_COST_RATE: 0.2,
  /** Дебаф неработоспособности после «отправить другую бригаду», сек. */
  REPAIR_TIME: 30,
  /** Глобальные кризисы: первая проверка, интервал, шанс, длительность. */
  CRISIS_FIRST_MIN: 45,
  CRISIS_FIRST_MAX: 75,
  CRISIS_GAP_MIN: 45,
  CRISIS_GAP_MAX: 80,
  /** Кризис гарантирован при каждой проверке — иначе в короткой смене он может не выпасть. */
  CRISIS_CHANCE: 1,
  CRISIS_DUR_MIN: 12,
  CRISIS_DUR_MAX: 18,
  /** После 23:00 (вторая половина смены) интервал между кризисами сокращается. */
  CRISIS_LATE_FACTOR: 0.7,
  /** Трезвый бригадир: множитель шанса аварии и бонус к чаевым. */
  FOREMAN_ACCIDENT_MULT: 0.4,
  FOREMAN_TIP_BONUS: 0.1,
} as const;

export const QUALITY = {
  PARTICLES_HIGH: 400,
  PARTICLES_LOW: 140,
  DEGRADE_FPS: 45,
} as const;

export const COLORS = {
  bg0: "#0a1428",
  bg1: "#0d1c36",
  land: "#16324f",
  landEdge: "#6fc7e8",
  city: "#ffd76a",
  marker: "#ffb020",
  markerHot: "#ff5340",
  crew: "#8df0c1",
} as const;
