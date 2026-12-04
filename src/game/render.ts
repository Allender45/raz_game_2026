/**
 * render.ts — отрисовка карты, маркеров заявок, бригад, снега и гирлянды.
 * Всё на 2D canvas; тяжёлые спрайты (свечение, гирлянда) предрендерены один раз.
 */

import { COLORS } from "./config";
import type { Crew, Job, MapData } from "./types";

export interface ViewTransform {
  scale: number;
  ox: number;
  oy: number;
}

interface Snowflake {
  x: number;
  y: number;
  r: number;
  speed: number;
  drift: number;
  phase: number;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private cw = 0;
  private ch = 0;
  private vt: ViewTransform = { scale: 1, ox: 0, oy: 0 };
  private landPaths: Path2D[] = [];
  private glowSprite: HTMLCanvasElement;
  private flakes: Snowflake[] = [];
  private stars: { x: number; y: number; r: number; tw: number }[] = [];
  private time = 0;

  constructor(private canvas: HTMLCanvasElement, private map: MapData, private rnd: () => number) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    this.ctx = ctx;
    for (const poly of map.polygons) {
      const p = new Path2D();
      poly.forEach(([x, y], i) => (i === 0 ? p.moveTo(x, y) : p.lineTo(x, y)));
      p.closePath();
      this.landPaths.push(p);
    }
    this.glowSprite = makeGlowSprite();
    this.resize();
  }

  resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.cw = this.canvas.width;
    this.ch = this.canvas.height;
    // карта занимает центр, с полями под HUD сверху
    const padX = this.cw * 0.045;
    const padTop = this.ch * 0.16;
    const padBot = this.ch * 0.06;
    const availW = this.cw - padX * 2;
    const availH = this.ch - padTop - padBot;
    const scale = Math.min(availW / this.map.w, availH / this.map.h);
    this.vt = {
      scale,
      ox: (this.cw - this.map.w * scale) / 2,
      oy: padTop + (availH - this.map.h * scale) / 2,
    };
    // звёзды и снег в экранных координатах
    this.stars = [];
    for (let i = 0; i < 90; i++) {
      this.stars.push({ x: this.rnd() * this.cw, y: this.rnd() * this.ch * 0.5, r: 0.5 + this.rnd() * 1.3, tw: this.rnd() * Math.PI * 2 });
    }
    const n = this.flakes.length || 260;
    this.flakes = [];
    for (let i = 0; i < n; i++) this.flakes.push(this.newFlake(true));
  }

  private newFlake(anywhere = false): Snowflake {
    return {
      x: this.rnd() * this.cw,
      y: anywhere ? this.rnd() * this.ch : -8,
      r: (0.8 + this.rnd() * 2.2) * (this.cw / 1280),
      speed: (18 + this.rnd() * 34) * (this.cw / 1280),
      drift: 10 + this.rnd() * 22,
      phase: this.rnd() * Math.PI * 2,
    };
  }

  setSnowCount(n: number): void {
    while (this.flakes.length > n) this.flakes.pop();
    while (this.flakes.length < n) this.flakes.push(this.newFlake(true));
  }

  toMap(sx: number, sy: number): { x: number; y: number } {
    const dpr = this.cw / (this.canvas.clientWidth || this.cw);
    return {
      x: (sx * dpr - this.vt.ox) / this.vt.scale,
      y: (sy * dpr - this.vt.oy) / this.vt.scale,
    };
  }

  toScreen(mx: number, my: number): { x: number; y: number } {
    return { x: mx * this.vt.scale + this.vt.ox, y: my * this.vt.scale + this.vt.oy };
  }

  render(
    dt: number,
    jobs: Job[],
    crews: Crew[],
    floats: { x: number; y: number; text: string; color: string; t: number }[],
    hoverJobId: number | null,
    crisisActive: boolean,
  ): void {
    this.time += dt;
    const { ctx, cw, ch } = this;

    // фон: ночное небо
    const g = ctx.createLinearGradient(0, 0, 0, ch);
    g.addColorStop(0, COLORS.bg0);
    g.addColorStop(1, COLORS.bg1);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);

    // звёзды
    for (const s of this.stars) {
      const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(this.time * 1.6 + s.tw));
      ctx.globalAlpha = a;
      ctx.fillStyle = "#cfe6ff";
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // земля
    ctx.save();
    ctx.setTransform(this.vt.scale, 0, 0, this.vt.scale, this.vt.ox, this.vt.oy);
    ctx.fillStyle = COLORS.land;
    for (const p of this.landPaths) ctx.fill(p);
    ctx.lineWidth = 1.6 / this.vt.scale;
    ctx.strokeStyle = COLORS.landEdge;
    ctx.globalAlpha = 0.9;
    for (const p of this.landPaths) ctx.stroke(p);
    ctx.globalAlpha = 1;
    ctx.restore();

    // города
    for (const c of this.map.cities) {
      const s = this.toScreen(c.x, c.y);
      const r = (1.6 + c.w * 0.35) * (cw / 1280);
      ctx.fillStyle = COLORS.city;
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(1.4, r), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // маршруты бригад (пунктирные дуги)
    ctx.save();
    ctx.setTransform(this.vt.scale, 0, 0, this.vt.scale, this.vt.ox, this.vt.oy);
    ctx.lineWidth = 1.6 / this.vt.scale;
    for (const c of crews) {
      if (c.state !== "travel") continue;
      ctx.strokeStyle = "rgba(141,240,193,0.55)";
      ctx.setLineDash([6 / this.vt.scale, 6 / this.vt.scale]);
      ctx.beginPath();
      ctx.moveTo(c.fromX, c.fromY);
      ctx.quadraticCurveTo(c.ctrlX, c.ctrlY, c.toX, c.toY);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    // маркеры заявок
    const baseR = cw / 1280;
    for (const job of jobs) {
      if (job.state !== "open") continue;
      const s = this.toScreen(job.city.x, job.city.y);
      const urgency = job.age / job.lifetime; // 0..1
      const hot = urgency > 0.66;
      const pulse = 1 + 0.16 * Math.sin(this.time * (hot ? 9 : 5));
      const r = 15 * baseR * pulse * (hoverJobId === job.id ? 1.25 : 1);
      const color = hot ? COLORS.markerHot : COLORS.marker;

      // свечение
      const glowR = r * 3.2;
      ctx.globalAlpha = 0.5 + 0.3 * Math.sin(this.time * 5);
      ctx.drawImage(this.glowSprite, s.x - glowR, s.y - glowR, glowR * 2, glowR * 2);
      ctx.globalAlpha = 1;

      // тело маркера
      ctx.fillStyle = color;
      ctx.strokeStyle = "#fff8";
      ctx.lineWidth = Math.max(1.5, 2 * baseR);
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // иконка
      ctx.font = `${Math.round(r * 1.15)}px "Segoe UI Emoji", system-ui`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(job.tpl.icon, s.x, s.y + r * 0.05);

      // подпись города
      ctx.font = `${Math.round(12 * baseR)}px system-ui, sans-serif`;
      ctx.fillStyle = "#eaf4ff";
      ctx.shadowColor = "#000a";
      ctx.shadowBlur = 4;
      ctx.fillText(job.city.name, s.x, s.y + r + 11 * baseR);
      ctx.shadowBlur = 0;

      // кольцо «сгорающего» времени
      ctx.strokeStyle = hot ? "#ff5340" : "#ffffff55";
      ctx.lineWidth = Math.max(1.5, 2.5 * baseR);
      ctx.beginPath();
      ctx.arc(s.x, s.y, r + 4 * baseR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - urgency));
      ctx.stroke();
    }

    // бригады
    for (const c of crews) {
      const s = this.toScreen(c.x, c.y);
      if (c.state === "work") {
        // прогресс-ринг работы
        const p = 1 - c.workLeft / c.workTotal;
        const r = 13 * baseR;
        ctx.strokeStyle = "#ffffff30";
        ctx.lineWidth = 3.5 * baseR;
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = COLORS.crew;
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
        ctx.stroke();
        ctx.font = `${Math.round(13 * baseR)}px "Segoe UI Emoji", system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("👷", s.x, s.y);
      } else if (c.state === "accident") {
        // авария: пульсирующая красная рамка и иконка — кликабельно
        const pulse = 1 + 0.18 * Math.sin(this.time * 8);
        const gr = 22 * baseR * pulse;
        ctx.globalAlpha = 0.7;
        ctx.drawImage(this.glowSprite, s.x - gr, s.y - gr, gr * 2, gr * 2);
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#ff5340";
        ctx.strokeStyle = "#ffffffcc";
        ctx.lineWidth = Math.max(1.5, 2 * baseR);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 13 * baseR * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = `${Math.round(15 * baseR)}px "Segoe UI Emoji", system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("💥", s.x, s.y);
        ctx.font = `${Math.round(10.5 * baseR)}px system-ui, sans-serif`;
        ctx.fillStyle = "#ffc4bc";
        ctx.shadowColor = "#000a";
        ctx.shadowBlur = 3;
        ctx.fillText(c.name.replace("Бригада ", ""), s.x, s.y + 20 * baseR);
        ctx.shadowBlur = 0;
      } else if (c.state === "repair") {
        // дебаф неработоспособности: прогресс-ринг ремонта
        const p = 1 - c.repairLeft / 30;
        const r = 12 * baseR;
        ctx.strokeStyle = "#ffffff30";
        ctx.lineWidth = 3 * baseR;
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = "#ffb020";
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
        ctx.stroke();
        ctx.font = `${Math.round(13 * baseR)}px "Segoe UI Emoji", system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("🔧", s.x, s.y);
      } else {
        const bounce = c.state === "travel" ? Math.sin(this.time * 12) * 1.8 * baseR : 0;
        // свечение фар в пути
        if (c.state === "travel") {
          const gr = 16 * baseR;
          ctx.globalAlpha = 0.5;
          ctx.drawImage(this.glowSprite, s.x - gr, s.y - 8 * baseR - gr + bounce, gr * 2, gr * 2);
          ctx.globalAlpha = 1;
        }
        ctx.font = `${Math.round(21 * baseR)}px "Segoe UI Emoji", system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        // грузовичок, едущий влево — зеркалим
        const flip = c.state === "travel" && c.toX < c.fromX ? -1 : 1;
        ctx.save();
        ctx.translate(s.x, s.y - 7 * baseR + bounce);
        ctx.scale(flip, 1);
        ctx.fillText("🚐", 0, 0);
        ctx.restore();
        // имя бригады
        ctx.font = `${Math.round(10.5 * baseR)}px system-ui, sans-serif`;
        ctx.fillStyle = "#bfe9d8";
        ctx.shadowColor = "#000a";
        ctx.shadowBlur = 3;
        const short = c.name.replace("Бригада ", "");
        ctx.fillText(short, s.x, s.y + 8 * baseR);
        ctx.shadowBlur = 0;
      }
    }

    // всплывающие надписи
    for (const f of floats) {
      const s = this.toScreen(f.x, f.y);
      const y = s.y - 26 * baseR - f.t * 34 * baseR;
      ctx.globalAlpha = 1 - f.t;
      ctx.font = `bold ${Math.round(15 * baseR)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = f.color;
      ctx.shadowColor = "#000";
      ctx.shadowBlur = 4;
      ctx.fillText(f.text, s.x, y);
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;

    // глобальный кризис: карта сереет и неактивна
    if (crisisActive) {
      ctx.fillStyle = "rgba(140,150,165,0.42)";
      ctx.fillRect(0, 0, cw, ch);
    }

    // гирлянда по верхнему краю
    this.renderGarland();

    // снег
    ctx.fillStyle = "#ffffff";
    for (const f of this.flakes) {
      f.y += f.speed * dt;
      f.x += Math.sin(this.time * 0.9 + f.phase) * f.drift * dt;
      if (f.y > this.ch + 8) Object.assign(f, this.newFlake());
      if (f.x < -8) f.x = this.cw + 8;
      if (f.x > this.cw + 8) f.x = -8;
      ctx.globalAlpha = 0.35 + 0.45 * (f.r / (3 * (this.cw / 1280)));
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private renderGarland(): void {
    const { ctx, cw } = this;
    const y0 = 6;
    const colors = ["#ff5d5d", "#ffd76a", "#6aff9e", "#6ab8ff", "#ff8ae2"];
    const spacing = 46 * (cw / 1280);
    const sag = 16 * (cw / 1280);
    ctx.strokeStyle = "#ffffff22";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= cw + spacing; x += spacing) {
      ctx.quadraticCurveTo(x + spacing / 2, y0 + sag, x + spacing, y0);
    }
    ctx.stroke();
    let i = 0;
    for (let x = spacing / 2; x < cw; x += spacing) {
      const y = y0 + sag * 0.75;
      const tw = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(this.time * 2.2 + i * 1.7));
      ctx.globalAlpha = tw;
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.arc(x, y + 4, 3.2 * (cw / 1280), 0, Math.PI * 2);
      ctx.fill();
      const gr = 10 * (cw / 1280);
      ctx.globalAlpha = tw * 0.35;
      ctx.drawImage(this.glowSprite, x - gr, y + 4 - gr, gr * 2, gr * 2);
      i++;
    }
    ctx.globalAlpha = 1;
  }
}

function makeGlowSprite(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,200,90,0.9)");
  g.addColorStop(0.4, "rgba(255,180,60,0.35)");
  g.addColorStop(1, "rgba(255,180,60,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return c;
}
