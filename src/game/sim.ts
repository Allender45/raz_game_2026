/**
 * sim.ts — симуляция смены диспетчера: заявки, бригады, деньги, рейтинг.
 * Никакого DOM и canvas — только чистая логика; наружу события через колбэки.
 */

import { GAME } from "./config";
import { ACCIDENT_EVENTS, crewName, FAIL_REBUKES, JOB_TEMPLATES, MAP_CRISES, mulberry32, SHOP_ITEMS } from "./data";
import type { City, Crew, FloatText, Job, MapCrisis, MapData, Stats } from "./types";

export interface SimEvents {
  onJobSpawn: (job: Job) => void;
  onJobExpired: (job: Job) => void;
  onCrewArrived: (crew: Crew, job: Job) => void;
  onJobDone: (job: Job, crew: Crew, total: number, tip: number, quality: number) => void;
  onJobFailed: (job: Job, crew: Crew, rebuke: string) => void;
  onShiftEnd: (stats: Stats) => void;
  onAccident: (crew: Crew, job: Job) => void;
  onCrisisStart: (crisis: MapCrisis) => void;
  onCrisisEnd: (mode: "wait" | "buy") => void;
}

export interface Assignment {
  workers: number;
  truck: boolean;
  tools: boolean;
  crane: boolean;
  foreman: boolean;
}

export class Sim {
  readonly rnd: () => number;
  readonly map: MapData;

  time = 0; // секунд с начала смены
  money = GAME.START_MONEY;
  jobs: Job[] = [];
  crews: Crew[] = [];
  floats: FloatText[] = [];
  stats: Stats = { earned: 0, tips: 0, done: 0, missed: 0, failed: 0, qualitySum: 0 };

  private spawnTimer = 2.2; // первая заявка почти сразу
  private nextJobId = 1;
  private over = false;

  constructor(map: MapData, seed = (Date.now() % 2147483647) | 0) {
    this.map = map;
    this.rnd = mulberry32(seed === 0 ? 1 : seed);
    this.crisisTimer = GAME.CRISIS_FIRST_MIN + this.rnd() * (GAME.CRISIS_FIRST_MAX - GAME.CRISIS_FIRST_MIN);
    // стартовые бригады базируются в разных концах страны
    const bases = this.pickBases(GAME.START_CREWS);
    for (let i = 0; i < GAME.START_CREWS; i++) {
      this.crews.push(this.makeCrew(i, bases[i]));
    }
  }

  private pickBases(n: number): City[] {
    // самые «весёлые» города, разнесённые по карте
    const sorted = [...this.map.cities].sort((a, b) => b.w - a.w);
    const picked: City[] = [];
    for (const c of sorted) {
      if (picked.length >= n) break;
      if (picked.every((p) => dist(p.x, p.y, c.x, c.y) > 250)) picked.push(c);
    }
    while (picked.length < n) picked.push(sorted[picked.length]);
    return picked;
  }

  private makeCrew(index: number, city: City): Crew {
    return {
      id: index + 1,
      name: crewName(index),
      x: city.x, y: city.y,
      state: "idle",
      jobId: null,
      fromX: 0, fromY: 0, toX: 0, toY: 0, ctrlX: 0, ctrlY: 0,
      t: 0, dur: 0,
      workLeft: 0, workTotal: 0,
      workers: 0, truck: false, tools: false, crane: false, foreman: false,
      tipEligible: false,
      accidentAt: -1, crisisEvent: "", crisisCost: 0, qualityPenalty: 1, repairLeft: 0,
    };
  }

  get shiftProgress(): number {
    return Math.min(1, this.time / GAME.SHIFT_SECONDS);
  }

  /** Игровые часы 21:00 → 24:00. */
  get clock(): string {
    const h = GAME.CLOCK_START_H + this.shiftProgress * (GAME.CLOCK_END_H - GAME.CLOCK_START_H);
    const hh = Math.floor(h) % 24;
    const mm = Math.floor((h % 1) * 60);
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  }

  openJobs(): Job[] {
    return this.jobs.filter((j) => j.state === "open");
  }

  idleCrews(): Crew[] {
    return this.crews.filter((c) => c.state === "idle");
  }

  canHire(): boolean {
    return this.crews.length < GAME.MAX_CREWS && this.money >= this.hireCost();
  }

  /** Цена следующей бригады: каждая дороже предыдущей. */
  hireCost(): number {
    const n = this.crews.length - GAME.START_CREWS;
    return Math.round(GAME.HIRE_COST * Math.pow(GAME.HIRE_GROWTH, n) / 10) * 10;
  }

  hire(): Crew | null {
    if (!this.canHire()) return null;
    this.money -= this.hireCost();
    // новая бригада появляется в самом крупном городе без бригады
    const busy = new Set(this.crews.map((c) => nearestCity(this.map, c.x, c.y).name));
    const spot = [...this.map.cities].sort((a, b) => b.w - a.w).find((c) => !busy.has(c.name))
      ?? this.map.cities[(this.rnd() * this.map.cities.length) | 0];
    const crew = this.makeCrew(this.crews.length, spot);
    this.crews.push(crew);
    this.addFloat(spot.x, spot.y, `+ ${crew.name}`, "#8df0c1");
    return crew;
  }

  /** Хватает ли комплектации, чтобы вообще выполнить заявку. */
  static canFulfill(job: Job, a: Assignment): boolean {
    return a.workers >= job.needWorkers
      && (!job.needTruck || a.truck)
      && (!job.needTools || a.tools)
      && (!job.needCrane || a.crane);
  }

  /** Оценка подбора (0..1+): −20% к награде за каждого лишнего грузчика и каждую ненужную опцию. Вызывается только для выполнимых заявок. */
  static evaluate(job: Job, a: Assignment): { quality: number; workTime: number } {
    let q = 1;
    for (let i = job.needWorkers; i < a.workers; i++) q *= GAME.EXCESS_PENALTY; // лишние руки — перерасход
    if (a.truck && !job.needTruck) q *= GAME.EXCESS_PENALTY; // зря жжём бензин
    if (a.tools && !job.needTools) q *= GAME.EXCESS_PENALTY;
    if (a.crane && !job.needCrane) q *= GAME.EXCESS_PENALTY;
    const wt = job.workTime * (job.needWorkers / a.workers);
    return { quality: q, workTime: wt };
  }

  /** Назначить бригаду на заявку. Возвращает false, если слот уже занят. */
  assign(jobId: number, a: Assignment): boolean {
    const job = this.jobs.find((j) => j.id === jobId && j.state === "open");
    if (!job) return false;
    // ближайшая свободная бригада
    const free = this.idleCrews();
    if (free.length === 0) return false;
    let crew = free[0];
    let best = dist(crew.x, crew.y, job.city.x, job.city.y);
    for (const c of free) {
      const d = dist(c.x, c.y, job.city.x, job.city.y);
      if (d < best) { best = d; crew = c; }
    }
    job.state = "assigned";
    crew.state = "travel";
    crew.jobId = job.id;
    crew.workers = a.workers;
    crew.truck = a.truck;
    crew.tools = a.tools;
    crew.crane = a.crane;
    crew.foreman = a.foreman;
    // чаевые — только если отреагировали быстро (до половины времени жизни заявки)
    crew.tipEligible = job.age <= job.lifetime * GAME.TIP_AGE_LIMIT;
    crew.fromX = crew.x; crew.fromY = crew.y;
    crew.toX = job.city.x; crew.toY = job.city.y;
    // дуга: контрольная точка выше середины
    const mx = (crew.fromX + crew.toX) / 2;
    const my = (crew.fromY + crew.toY) / 2;
    const lift = Math.min(60, best * 0.18) + 14;
    crew.ctrlX = mx; crew.ctrlY = my - lift;
    crew.t = 0;
    crew.dur = Math.max(0.8, best / GAME.CREW_SPEED);
    const ev = Sim.evaluate(job, a);
    crew.workTotal = ev.workTime;
    crew.workLeft = ev.workTime;
    // шанс кризиса в пути: где-то на 30–65% маршрута; трезвый бригадир резко снижает риск
    const chance = GAME.ACCIDENT_CHANCE * (a.foreman ? GAME.FOREMAN_ACCIDENT_MULT : 1);
    crew.accidentAt = this.rnd() < chance ? 0.3 + this.rnd() * 0.35 : -1;
    crew.crisisEvent = "";
    crew.crisisCost = 0;
    crew.qualityPenalty = 1;
    return true;
  }

  /** Разрешить кризис бригады: пнуть / добавить чаевых / отправить другую. */
  resolveCrisis(crewId: number, action: "kick" | "tip" | "rescue"): { ok: boolean; cost?: number } {
    const crew = this.crews.find((c) => c.id === crewId);
    if (!crew || crew.state !== "accident") return { ok: false };
    const job = this.jobs.find((j) => j.id === crew.jobId);
    if (!job) return { ok: false };
    if (action === "kick") {
      crew.qualityPenalty = 0.9; // ворчат всю оставшуюся дорогу
      crew.state = "travel";
      return { ok: true };
    }
    if (action === "tip") {
      crew.crisisCost = Math.round(job.pay * GAME.TIP_BONUS_COST_RATE);
      crew.state = "travel";
      return { ok: true, cost: crew.crisisCost };
    }
    // rescue: эта бригада уходит на «ремонт», заявка снова открыта
    job.state = "open";
    crew.jobId = null;
    crew.state = "repair";
    crew.repairLeft = GAME.REPAIR_TIME;
    return { ok: true };
  }

  /** Купить улучшение: кризис снимается и больше не возвращается в этой смене. */
  buyUpgrade(): boolean {
    const c = this.crisis;
    if (!c || this.money < c.cost) return false;
    this.money -= c.cost;
    this.ownedUpgrades.push(c.id);
    this.crisis = null;
    // следующий кризис проверяем не раньше обычного интервала — без наложений
    this.crisisTimer = this.nextCrisisGap();
    return true;
  }

  crisis: MapCrisis | null = null;
  ownedUpgrades: string[] = [];
  ownedShop: string[] = [];
  private crisisTimer = 0;

  /** Купить опцию в магазине (инструменты / кран / бригадир). Разово на смену. */
  buyShopItem(id: string): boolean {
    if (this.ownedShop.includes(id)) return false;
    const item = SHOP_ITEMS.find((s) => s.id === id);
    if (!item || this.money < item.cost) return false;
    this.money -= item.cost;
    this.ownedShop.push(id);
    return true;
  }

  /** Интервал до следующего кризиса; после 23:00 кризисы чаще. */
  private nextCrisisGap(): number {
    const base = GAME.CRISIS_GAP_MIN + this.rnd() * (GAME.CRISIS_GAP_MAX - GAME.CRISIS_GAP_MIN);
    const lateFrom = (GAME.LATE_HOUR - GAME.CLOCK_START_H) / (GAME.CLOCK_END_H - GAME.CLOCK_START_H);
    return base * (this.shiftProgress >= lateFrom ? GAME.CRISIS_LATE_FACTOR : 1);
  }

  update(dt: number, ev: SimEvents): void {
    if (this.over) return;
    this.time += dt;

    // спавн заявок: темп растёт к концу смены; во время глобального кризиса заявки не доходят
    if (!this.crisis) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const p = this.shiftProgress;
        this.spawnTimer = GAME.SPAWN_INTERVAL_START + (GAME.SPAWN_INTERVAL_END - GAME.SPAWN_INTERVAL_START) * p;
        this.spawnTimer *= 0.75 + this.rnd() * 0.5;
        if (this.openJobs().length < GAME.MAX_OPEN_JOBS) this.spawnJob(ev);
      }
    }

    // глобальный кризис: планирование и отсчёт
    if (this.crisis) {
      this.crisis.left -= dt;
      if (this.crisis.left <= 0) {
        this.crisis = null;
        ev.onCrisisEnd("wait");
      }
    } else {
      this.crisisTimer -= dt;
      if (this.crisisTimer <= 0) {
        this.crisisTimer = this.nextCrisisGap();
        const available = MAP_CRISES.filter((d) => !this.ownedUpgrades.includes(d.id));
        if (available.length > 0 && this.rnd() < GAME.CRISIS_CHANCE) {
          const def = available[(this.rnd() * available.length) | 0];
          const dur = GAME.CRISIS_DUR_MIN + this.rnd() * (GAME.CRISIS_DUR_MAX - GAME.CRISIS_DUR_MIN);
          this.crisis = { ...def, left: dur, dur };
          ev.onCrisisStart(this.crisis);
        }
      }
    }

    // старение и уход заявок
    for (const job of this.jobs) {
      if (job.state !== "open") continue;
      job.age += dt;
      if (job.age >= job.lifetime) {
        job.state = "assigned"; // чтобы не переиспользовать; удалим ниже
        this.jobs = this.jobs.filter((j) => j !== job);
        this.stats.missed++;
        this.addFloat(job.city.x, job.city.y, "заявка ушла…", "#ff8f80");
        ev.onJobExpired(job);
      }
    }

    // бригады: дорога, аварии, ремонт и работа
    for (const crew of this.crews) {
      if (crew.state === "travel") {
        crew.t += dt / crew.dur;
        // кризис в пути: останавливаемся и ждём решения диспетчера
        if (crew.accidentAt >= 0 && crew.t >= crew.accidentAt) {
          crew.accidentAt = -1;
          crew.crisisEvent = ACCIDENT_EVENTS[(this.rnd() * ACCIDENT_EVENTS.length) | 0];
          crew.state = "accident";
          const job = this.jobs.find((j) => j.id === crew.jobId);
          if (job) ev.onAccident(crew, job);
        }
        if (crew.state !== "travel") continue;
        if (crew.t >= 1) {
          crew.t = 1;
          crew.x = crew.toX; crew.y = crew.toY;
          const job = this.jobs.find((j) => j.id === crew.jobId);
          if (job) {
            // проверка комплектации на месте: не хватило людей или опций — заявка провалена
            const arrived: Assignment = {
              workers: crew.workers, truck: crew.truck,
              tools: crew.tools, crane: crew.crane, foreman: crew.foreman,
            };
            if (!Sim.canFulfill(job, arrived)) {
              const rebuke = FAIL_REBUKES[(this.rnd() * FAIL_REBUKES.length) | 0];
              this.stats.failed++;
              this.addFloat(job.city.x, job.city.y, rebuke, "#ff5340");
              this.jobs = this.jobs.filter((j) => j !== job);
              crew.state = "idle";
              crew.jobId = null;
              crew.crisisCost = 0;
              crew.qualityPenalty = 1;
              ev.onJobFailed(job, crew, rebuke);
              continue;
            }
            crew.state = "work";
            ev.onCrewArrived(crew, job);
          } else {
            crew.state = "work";
          }
        } else {
          const p = bez(crew.fromX, crew.ctrlX, crew.toX, crew.t);
          const q = bez(crew.fromY, crew.ctrlY, crew.toY, crew.t);
          crew.x = p; crew.y = q;
        }
      } else if (crew.state === "repair") {
        crew.repairLeft -= dt;
        if (crew.repairLeft <= 0) {
          crew.repairLeft = 0;
          crew.state = "idle";
        }
      } else if (crew.state === "work") {
        crew.workLeft -= dt;
        if (crew.workLeft <= 0) {
          const job = this.jobs.find((j) => j.id === crew.jobId);
          if (job) {
            const ev0 = Sim.evaluate(job, {
              workers: crew.workers, truck: crew.truck,
              tools: crew.tools, crane: crew.crane, foreman: crew.foreman,
            });
            const quality = ev0.quality * crew.qualityPenalty;
            // чаевые — только за быструю реакцию; трезвый бригадир добавляет к ним +10%
            const tip = crew.tipEligible
              ? Math.round(job.pay * GAME.TIP_RATE * (crew.foreman ? 1 + GAME.FOREMAN_TIP_BONUS : 1))
              : 0;
            const total = Math.max(0, Math.round((job.pay + tip) * quality) - crew.crisisCost);
            this.money += total;
            this.stats.earned += total;
            this.stats.tips += tip;
            this.stats.done++;
            this.stats.qualitySum += quality;
            this.addFloat(job.city.x, job.city.y, `+${total}₽`, quality > 0.85 ? "#8df0c1" : quality > 0.6 ? "#ffd76a" : "#ff8f80");
            this.jobs = this.jobs.filter((j) => j !== job);
            ev.onJobDone(job, crew, total, tip, quality);
          }
          crew.state = "idle";
          crew.jobId = null;
          crew.crisisCost = 0;
          crew.qualityPenalty = 1;
        }
      }
    }

    // всплывающий текст
    for (const f of this.floats) f.t += dt * 0.6;
    this.floats = this.floats.filter((f) => f.t < 1);

    // конец смены
    if (this.time >= GAME.SHIFT_SECONDS) {
      this.over = true;
      ev.onShiftEnd(this.stats);
    }
  }

  private spawnJob(ev: SimEvents): void {
    const tpl = JOB_TEMPLATES[(this.rnd() * JOB_TEMPLATES.length) | 0];
    // город по весу, но не там, где уже 2+ заявки
    const busy = new Map<string, number>();
    for (const j of this.jobs) busy.set(j.city.name, (busy.get(j.city.name) ?? 0) + 1);
    const pool = this.map.cities.filter((c) => (busy.get(c.name) ?? 0) < 2);
    const totalW = pool.reduce((s, c) => s + c.w, 0);
    let roll = this.rnd() * totalW;
    let city = pool[0];
    for (const c of pool) {
      roll -= c.w;
      if (roll <= 0) { city = c; break; }
    }
    const lerp = (a: number, b: number) => a + (b - a) * this.rnd();
    // первые 15 игровых минут — только грузчики, без снаряжения
    const earlyLimit = GAME.EARLY_SIMPLE_MIN / ((GAME.CLOCK_END_H - GAME.CLOCK_START_H) * 60);
    const simple = this.shiftProgress < earlyLimit;
    const job: Job = {
      id: this.nextJobId++,
      city,
      tpl,
      needWorkers: Math.round(lerp(tpl.minWorkers, tpl.maxWorkers)),
      // инструменты и кран требуются независимо от покупок: не купил — такие заявки провалишь
      needTruck: !simple && this.rnd() < tpl.truckChance,
      needTools: !simple && this.rnd() < tpl.toolsChance,
      needCrane: !simple && this.rnd() < tpl.craneChance,
      pay: Math.round(lerp(tpl.minPay, tpl.maxPay) * (1 + city.w * 0.04)),
      workTime: lerp(tpl.minWork, tpl.maxWork),
      age: 0,
      lifetime: GAME.JOB_LIFETIME * (0.9 + this.rnd() * 0.3),
      state: "open",
    };
    this.jobs.push(job);
    ev.onJobSpawn(job);
  }

  private addFloat(x: number, y: number, text: string, color: string): void {
    this.floats.push({ x, y, text, color, t: 0 });
  }
}

function dist(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

function bez(a: number, c: number, b: number, t: number): number {
  const u = 1 - t;
  return u * u * a + 2 * u * t * c + t * t * b;
}

function nearestCity(map: MapData, x: number, y: number): City {
  let best = map.cities[0];
  let bd = Infinity;
  for (const c of map.cities) {
    const d = dist(x, y, c.x, c.y);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
