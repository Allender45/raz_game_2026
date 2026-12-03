/**
 * sim.ts — симуляция смены диспетчера: заявки, бригады, деньги, рейтинг.
 * Никакого DOM и canvas — только чистая логика; наружу события через колбэки.
 */

import { GAME } from "./config";
import { crewName, JOB_TEMPLATES, mulberry32 } from "./data";
import type { City, Crew, FloatText, Job, MapData, Stats } from "./types";

export interface SimEvents {
  onJobSpawn: (job: Job) => void;
  onJobExpired: (job: Job) => void;
  onCrewArrived: (crew: Crew, job: Job) => void;
  onJobDone: (job: Job, crew: Crew, total: number, tip: number, quality: number) => void;
  onShiftEnd: (stats: Stats) => void;
}

export interface Assignment {
  workers: number;
  truck: boolean;
  cart: boolean;
}

export class Sim {
  readonly rnd: () => number;
  readonly map: MapData;

  time = 0; // секунд с начала смены
  money = GAME.START_MONEY;
  jobs: Job[] = [];
  crews: Crew[] = [];
  floats: FloatText[] = [];
  stats: Stats = { earned: 0, tips: 0, done: 0, missed: 0, qualitySum: 0 };

  private spawnTimer = 2.2; // первая заявка почти сразу
  private nextJobId = 1;
  private over = false;

  constructor(map: MapData, seed = (Date.now() % 2147483647) | 0) {
    this.map = map;
    this.rnd = mulberry32(seed === 0 ? 1 : seed);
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
      workers: 0, truck: false, cart: false,
    };
  }

  get shiftProgress(): number {
    return Math.min(1, this.time / GAME.SHIFT_SECONDS);
  }

  /** Игровые часы 22:00 → 24:00. */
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
    return this.crews.length < GAME.MAX_CREWS && this.money >= GAME.HIRE_COST;
  }

  hire(): Crew | null {
    if (!this.canHire()) return null;
    this.money -= GAME.HIRE_COST;
    // новая бригада появляется в самом крупном городе без бригады
    const busy = new Set(this.crews.map((c) => nearestCity(this.map, c.x, c.y).name));
    const spot = [...this.map.cities].sort((a, b) => b.w - a.w).find((c) => !busy.has(c.name))
      ?? this.map.cities[(this.rnd() * this.map.cities.length) | 0];
    const crew = this.makeCrew(this.crews.length, spot);
    this.crews.push(crew);
    this.addFloat(spot.x, spot.y, `+ ${crew.name}`, "#8df0c1");
    return crew;
  }

  /** Оценка качества подбора (0..1+) и фактическое время работы. */
  static evaluate(job: Job, a: Assignment): { quality: number; workTime: number } {
    let q = 1;
    if (a.workers < job.needWorkers) {
      q *= 0.4 + 0.6 * (a.workers / job.needWorkers); // нехватка — главный штраф
    } else if (a.workers > job.needWorkers) {
      q *= Math.max(0.75, 1 - 0.08 * (a.workers - job.needWorkers)); // лишние руки — перерасход
    }
    if (job.needTruck && !a.truck) q *= 0.6;
    if (job.needCart && !a.cart) q *= 0.75;
    if (a.truck && !job.needTruck) q *= 0.96; // зря жжём бензин
    if (a.cart && !job.needCart) q *= 0.98;
    const slow = job.needWorkers / a.workers;
    let wt = job.workTime * slow;
    if (job.needTruck && !a.truck) wt *= 1.4;
    if (job.needCart && !a.cart) wt *= 1.2;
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
    crew.cart = a.cart;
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
    return true;
  }

  update(dt: number, ev: SimEvents): void {
    if (this.over) return;
    this.time += dt;

    // спавн заявок: темп растёт к концу смены
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const p = this.shiftProgress;
      this.spawnTimer = GAME.SPAWN_INTERVAL_START + (GAME.SPAWN_INTERVAL_END - GAME.SPAWN_INTERVAL_START) * p;
      this.spawnTimer *= 0.75 + this.rnd() * 0.5;
      if (this.openJobs().length < GAME.MAX_OPEN_JOBS) this.spawnJob(ev);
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

    // бригады: дорога и работа
    for (const crew of this.crews) {
      if (crew.state === "travel") {
        crew.t += dt / crew.dur;
        if (crew.t >= 1) {
          crew.t = 1;
          crew.x = crew.toX; crew.y = crew.toY;
          crew.state = "work";
          const job = this.jobs.find((j) => j.id === crew.jobId);
          if (job) ev.onCrewArrived(crew, job);
        } else {
          const p = bez(crew.fromX, crew.ctrlX, crew.toX, crew.t);
          const q = bez(crew.fromY, crew.ctrlY, crew.toY, crew.t);
          crew.x = p; crew.y = q;
        }
      } else if (crew.state === "work") {
        crew.workLeft -= dt;
        if (crew.workLeft <= 0) {
          const job = this.jobs.find((j) => j.id === crew.jobId);
          if (job) {
            const { quality } = Sim.evaluate(job, { workers: crew.workers, truck: crew.truck, cart: crew.cart });
            const tip = Math.round(job.pay * GAME.TIP_RATE * quality);
            const total = job.pay + tip;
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
    const job: Job = {
      id: this.nextJobId++,
      city,
      tpl,
      needWorkers: Math.round(lerp(tpl.minWorkers, tpl.maxWorkers)),
      needTruck: this.rnd() < tpl.truckChance,
      needCart: this.rnd() < tpl.cartChance,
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
