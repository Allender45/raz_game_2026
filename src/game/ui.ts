/**
 * ui.ts — весь DOM-интерфейс игры: титул, HUD, карточка заявки, пауза, итоги смены.
 * Строится один раз поверх canvas в #ui-overlay; текст обновляется только при изменении.
 */

import { SHOP_ITEMS } from "./data";
import { Sim } from "./sim";
import type { Crew, Job, MapCrisis, Stats } from "./types";

export interface UICallbacks {
  onStart: () => void;
  onRestart: () => void;
  onPause: () => void;
  onResume: () => void;
  onToTitle: () => void;
  onHire: () => void;
  onShop: () => void;
  onBuyShopItem: (id: string) => void;
  onAssign: (jobId: number, workers: number, truck: boolean, tools: boolean, crane: boolean, foreman: boolean) => void;
  onResolveCrisis: (crewId: number, action: "kick" | "tip" | "rescue") => void;
  onBuyUpgrade: () => void;
  onMuteToggle: () => boolean; // возвращает новое состояние muted
}

function el(tag: string, cls: string, parent: HTMLElement, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent.appendChild(e);
  return e;
}

function setText(e: HTMLElement, v: string): void {
  if (e.dataset.v !== v) {
    e.dataset.v = v;
    e.textContent = v;
  }
}

export class UI {
  private hud!: HTMLElement;
  private hudMoney!: HTMLElement;
  private hudClock!: HTMLElement;
  private hudCrews!: HTMLElement;
  private hudTips!: HTMLElement;
  private hireBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private screens = new Map<string, HTMLElement>();
  private modal: HTMLElement | null = null;
  private modalJobId: number | null = null;
  private toastBox!: HTMLElement;

  constructor(private root: HTMLElement, private cb: UICallbacks) {
    this.buildHud();
    this.buildTitle();
    this.buildPause();
    this.toastBox = el("div", "toast-box", this.root);
  }

  // ─── HUD ────────────────────────────────────────────────────────────────
  private buildHud(): void {
    this.hud = el("div", "hud hidden", this.root);
    const left = el("div", "hud-group", this.hud);
    el("span", "hud-label", left, "💰");
    this.hudMoney = el("span", "hud-value", left, "0");
    el("span", "hud-label", left, "🕐");
    this.hudClock = el("span", "hud-value", left, "22:00");
    el("span", "hud-label", left, "👷");
    this.hudCrews = el("span", "hud-value", left, "");
    el("span", "hud-label", left, "✨ чаевые");
    this.hudTips = el("span", "hud-value", left, "0");

    const right = el("div", "hud-group", this.hud);
    const shopBtn = el("button", "btn btn-small", right, "🛒 Магазин") as HTMLButtonElement;
    shopBtn.addEventListener("click", () => this.cb.onShop());
    this.hireBtn = el("button", "btn btn-small", right, "Нанять бригаду") as HTMLButtonElement;
    this.hireBtn.addEventListener("click", () => this.cb.onHire());
    const pauseBtn = el("button", "btn btn-small", right, "⏸") as HTMLButtonElement;
    pauseBtn.title = "Пауза (Esc)";
    pauseBtn.addEventListener("click", () => this.cb.onPause());
    this.muteBtn = el("button", "btn btn-small", right, "🔊") as HTMLButtonElement;
    this.muteBtn.title = "Звук (M)";
    this.muteBtn.addEventListener("click", () => {
      const muted = this.cb.onMuteToggle();
      this.muteBtn.textContent = muted ? "🔇" : "🔊";
    });
  }

  syncHud(money: number, clock: string, freeCrews: number, totalCrews: number, tips: number, canHire: boolean, hireCost: number, hireMaxed: boolean): void {
    setText(this.hudMoney, `${money.toLocaleString("ru-RU")} ₽`);
    setText(this.hudClock, clock);
    setText(this.hudCrews, `${freeCrews}/${totalCrews} своб.`);
    setText(this.hudTips, `${tips.toLocaleString("ru-RU")} ₽`);
    setText(this.hireBtn, hireMaxed ? "Все бригады наняты" : `Нанять бригаду · ${hireCost.toLocaleString("ru-RU")} ₽`);
    const dis = !canHire;
    if (this.hireBtn.disabled !== dis) this.hireBtn.disabled = dis;
  }

  setHudVisible(v: boolean): void {
    this.hud.classList.toggle("hidden", !v);
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? "🔇" : "🔊";
  }

  // ─── Титул ──────────────────────────────────────────────────────────────
  private buildTitle(): void {
    const s = this.screen("title");
    const card = el("div", "card title-card", s);
    el("div", "title-emoji", card, "🎄");
    el("h1", "title", card, "РАЗГРУЖАЕМ");
    el("div", "subtitle", card, "Новогодняя смена диспетчера");
    const rules = el("div", "rules", card);
    rules.innerHTML =
      `<p>По стране загораются заявки — кликайте на маркер.</p>` +
      `<p>Читайте, что нужно клиенту, и отправляйте бригаду: выберите число грузчиков и снаряжение.</p>` +
      `<p>Каждый лишний грузчик или опция — минус 20% награды. Чаевые — только если отреагировали быстро. Успейте до полуночи!</p>`;
    const btn = el("button", "btn btn-big", card, "🎅 Начать смену") as HTMLButtonElement;
    btn.addEventListener("click", () => this.cb.onStart());
    el("div", "hint", card, "или нажмите Пробел");
  }

  showTitle(best: number): void {
    this.showScreen("title");
    this.setHudVisible(false);
    const card = this.screens.get("title")!.querySelector(".title-card")!;
    let bestEl = card.querySelector<HTMLElement>(".best");
    if (best > 0) {
      if (!bestEl) bestEl = el("div", "best", card as HTMLElement);
      bestEl.textContent = `🏆 Рекорд: ${best.toLocaleString("ru-RU")} ₽`;
    } else if (bestEl) {
      bestEl.remove();
    }
  }

  // ─── Пауза ──────────────────────────────────────────────────────────────
  private buildPause(): void {
    const s = this.screen("pause");
    const card = el("div", "card", s);
    el("h2", "card-title", card, "⏸ Пауза");
    el("div", "subtitle", card, "Заявки подождут… чуть-чуть");
    const resume = el("button", "btn btn-big", card, "▶ Продолжить (Esc)") as HTMLButtonElement;
    resume.addEventListener("click", () => this.cb.onResume());
    const quit = el("button", "btn", card, "Завершить смену досрочно") as HTMLButtonElement;
    quit.addEventListener("click", () => this.cb.onToTitle());
  }

  showPause(v: boolean): void {
    if (v) this.showScreen("pause");
    else this.hideScreens();
  }

  // ─── Итоги смены ────────────────────────────────────────────────────────
  showSummary(stats: Stats, money: number, best: number, isRecord: boolean): void {
    let s = this.screens.get("summary");
    if (s) s.remove();
    s = this.screen("summary");
    const card = el("div", "card", s);
    el("div", "title-emoji", card, "🎆");
    el("h2", "card-title", card, "Полночь! Смена окончена");
    const rows = el("div", "summary-rows", card);
    // упущенные и проваленные заявки — это нули в рейтинге, а не «не считаются»
    const rated = stats.done + stats.missed + stats.failed;
    const avgQ = rated > 0 ? stats.qualitySum / rated : 0;
    const stars = rated > 0 ? ("★★★★★".slice(0, Math.round(avgQ * 5)) || "☆") : "—";
    const row = (k: string, v: string) => {
      const r = el("div", "summary-row", rows);
      el("span", "summary-key", r, k);
      el("span", "summary-val", r, v);
    };
    row("Заявок выполнено", String(stats.done));
    row("Заявок упущено", String(stats.missed));
    row("Заявок провалено", String(stats.failed));
    row("Заработано всего", `${stats.earned.toLocaleString("ru-RU")} ₽`);
    row("…из них чаевые", `${stats.tips.toLocaleString("ru-RU")} ₽`);
    row("Рейтинг диспетчера", `${stars} ${(avgQ * 100).toFixed(0)}%`);
    if (isRecord) el("div", "record", card, `🏆 Новый рекорд: ${money.toLocaleString("ru-RU")} ₽!`);
    else el("div", "subtitle", card, `Рекорд: ${best.toLocaleString("ru-RU")} ₽`);
    const again = el("button", "btn btn-big", card, "🎅 Ещё одну смену") as HTMLButtonElement;
    again.addEventListener("click", () => this.cb.onRestart());
    this.showScreen("summary");
    this.setHudVisible(false);
  }

  // ─── Карточка заявки ────────────────────────────────────────────────────
  openJobModal(job: Job, sim: Sim): void {
    this.closeJobModal();
    this.closeCrisisModal(); // одно модальное окно на экране
    this.closeShopModal();
    this.modalJobId = job.id;
    const m = el("div", "job-modal", this.root);
    this.modal = m;

    const head = el("div", "job-head", m);
    el("span", "job-icon", head, job.tpl.icon);
    const ht = el("div", "job-head-text", head);
    el("div", "job-title", ht, job.tpl.title);
    el("div", "job-city", ht, `📍 ${job.city.name}`);
    el("p", "job-desc", m, job.tpl.desc);

    const req = el("div", "job-req", m);
    req.innerHTML =
      `<span>Клиент говорит: <b>${workersWord(job.needWorkers)}</b></span>` +
      (job.needTruck ? `<span>🚐 нужна газель</span>` : "") +
      (job.needTools ? `<span>🛠️ нужны инструменты</span>` : "") +
      (job.needCrane ? `<span>🏗️ нужен кран</span>` : "") +
      `<span>💰 оплата <b>${job.pay.toLocaleString("ru-RU")} ₽</b>` +
      (job.age > job.lifetime / 2 ? ` — ⏰ чаевые упущены` : ` + чаевые`) + `</span>`;

    // минимальная комплектация по умолчанию — диспетчер сам решает, во что вложиться,
    // и отвечает за ошибки: не угадал людей или опции — заявка провалена
    let workers = 1;
    let truck = false;
    let tools = false;
    let crane = false;
    let foreman = false;

    const rowW = el("div", "job-row", m);
    el("span", "job-row-label", rowW, "👷 Грузчики");
    const stepper = el("div", "stepper", rowW);
    const minus = el("button", "btn btn-step", stepper, "−") as HTMLButtonElement;
    const wVal = el("span", "stepper-val", stepper, String(workers));
    const plus = el("button", "btn btn-step", stepper, "+") as HTMLButtonElement;

    const rowT = el("div", "job-row", m);
    const truckBtn = toggle(rowT, "🚐 Газель", truck);
    // опции доступны, только если куплены в магазине
    const toolsBtn = sim.ownedShop.includes("tools") ? toggle(rowT, "🛠️ Инструменты", tools) : null;
    const craneBtn = sim.ownedShop.includes("crane") ? toggle(rowT, "🏗️ Кран", crane) : null;
    const foremanBtn = sim.ownedShop.includes("foreman") ? toggle(rowT, "🧑‍✈️ Трезвый бригадир", foreman) : null;

    const refresh = () => {
      setText(wVal, String(workers));
      send.disabled = sim.idleCrews().length === 0;
    };
    minus.addEventListener("click", () => { if (workers > 1) { workers--; refresh(); } });
    plus.addEventListener("click", () => { if (workers < 4) { workers++; refresh(); } });
    truckBtn.addEventListener("click", () => { truck = !truck; truckBtn.classList.toggle("on", truck); });
    toolsBtn?.addEventListener("click", () => { tools = !tools; toolsBtn.classList.toggle("on", tools); });
    craneBtn?.addEventListener("click", () => { crane = !crane; craneBtn.classList.toggle("on", crane); });
    foremanBtn?.addEventListener("click", () => { foreman = !foreman; foremanBtn.classList.toggle("on", foreman); });

    const actions = el("div", "job-actions", m);
    const send = el("button", "btn btn-big", actions, "🚐 Отправить бригаду") as HTMLButtonElement;
    const later = el("button", "btn", actions, "Позже") as HTMLButtonElement;
    send.addEventListener("click", () => {
      this.cb.onAssign(job.id, workers, truck, tools, crane, foreman);
      this.closeJobModal();
    });
    later.addEventListener("click", () => this.closeJobModal());
    refresh();
  }

  /** Если заявка из открытой карточки исчезла — закрыть. Возвращает id открытой заявки. */
  modalJob(): number | null {
    return this.modalJobId;
  }

  closeJobModal(): void {
    this.modal?.remove();
    this.modal = null;
    this.modalJobId = null;
  }

  // ─── Карточка кризиса бригады ───────────────────────────────────────────
  private crisisCrewId: number | null = null;

  openCrisisModal(crew: Crew, jobTitle: string, tipCost: number): void {
    this.closeCrisisModal();
    this.closeJobModal(); // одно модальное окно на экране
    this.closeShopModal();
    this.crisisCrewId = crew.id;
    const m = el("div", "job-modal crisis-modal", this.root);
    this.crisisModalEl = m;
    const head = el("div", "job-head", m);
    el("span", "job-icon", head, "💥");
    const ht = el("div", "job-head-text", head);
    el("div", "job-title", ht, "Кризис в пути!");
    el("div", "job-city", ht, `${crew.name} · заявка «${jobTitle}»`);
    el("p", "job-desc", m, crew.crisisEvent);

    const actions = el("div", "crisis-actions", m);
    const kick = el("button", "btn", actions, "🦶 Пнуть — бесплатно, но −настроение") as HTMLButtonElement;
    const tip = el("button", "btn", actions, `💸 Добавить чаевых — минус ${tipCost.toLocaleString("ru-RU")} ₽ выгоды`) as HTMLButtonElement;
    const rescue = el("button", "btn btn-big", actions, "🚐 Отправить другую бригаду (эта чинится 30 сек)") as HTMLButtonElement;
    kick.addEventListener("click", () => { this.cb.onResolveCrisis(crew.id, "kick"); this.closeCrisisModal(); });
    tip.addEventListener("click", () => { this.cb.onResolveCrisis(crew.id, "tip"); this.closeCrisisModal(); });
    rescue.addEventListener("click", () => { this.cb.onResolveCrisis(crew.id, "rescue"); this.closeCrisisModal(); });
  }

  private crisisModalEl: HTMLElement | null = null;

  crisisCrew(): number | null {
    return this.crisisCrewId;
  }

  closeCrisisModal(): void {
    this.crisisModalEl?.remove();
    this.crisisModalEl = null;
    this.crisisCrewId = null;
  }

  // ─── Магазин опций ──────────────────────────────────────────────────────
  private shopModalEl: HTMLElement | null = null;

  openShop(sim: Sim): void {
    this.closeShopModal();
    this.closeJobModal(); // одно модальное окно на экране
    this.closeCrisisModal();
    const m = el("div", "job-modal shop-modal", this.root);
    this.shopModalEl = m;
    const head = el("div", "job-head", m);
    el("span", "job-icon", head, "🛒");
    const ht = el("div", "job-head-text", head);
    el("div", "job-title", ht, "Магазин снаряжения");
    el("div", "job-city", ht, "Покупки действуют до конца смены");
    el("p", "job-desc", m, "Заявки могут требовать инструменты или кран — без нужного снаряжения клиенты прогонят бригаду ни с чем. Трезвый бригадир снижает кризисы в пути и повышает чаевые.");

    for (const item of SHOP_ITEMS) {
      const row = el("div", "shop-row", m);
      el("span", "shop-icon", row, item.icon);
      const txt = el("div", "shop-text", row);
      el("div", "shop-name", txt, item.name);
      el("div", "shop-desc", txt, item.desc);
      const owned = sim.ownedShop.includes(item.id);
      const btn = el(
        "button",
        "btn btn-small",
        row,
        owned ? "Куплено ✓" : `${item.cost.toLocaleString("ru-RU")} ₽`,
      ) as HTMLButtonElement;
      btn.disabled = owned || sim.money < item.cost;
      btn.addEventListener("click", () => this.cb.onBuyShopItem(item.id));
    }

    const actions = el("div", "job-actions", m);
    const close = el("button", "btn", actions, "Закрыть") as HTMLButtonElement;
    close.addEventListener("click", () => this.closeShopModal());
  }

  closeShopModal(): void {
    this.shopModalEl?.remove();
    this.shopModalEl = null;
  }

  shopOpen(): boolean {
    return this.shopModalEl !== null;
  }

  // ─── Глобальный кризис (карта заблокирована) ────────────────────────────
  private crisisOverlay: HTMLElement | null = null;
  private crisisCountdown: HTMLElement | null = null;
  private crisisBuyBtn: HTMLButtonElement | null = null;

  showCrisis(c: MapCrisis, money: number): void {
    this.hideCrisis();
    const o = el("div", "crisis-overlay", this.root);
    this.crisisOverlay = o;
    const card = el("div", "crisis-card", o);
    el("div", "title-emoji", card, "🚨");
    el("h2", "crisis-title", card, c.title);
    el("p", "crisis-desc", card, c.desc);
    this.crisisCountdown = el("div", "crisis-countdown", card, "");
    const actions = el("div", "crisis-actions", card);
    const wait = el("button", "btn", actions, "☕ Подождать, авось пронесёт") as HTMLButtonElement;
    wait.disabled = true;
    this.crisisBuyBtn = el("button", "btn btn-big", actions, `💳 ${c.upgrade} — ${c.cost.toLocaleString("ru-RU")} ₽`) as HTMLButtonElement;
    this.crisisBuyBtn.addEventListener("click", () => this.cb.onBuyUpgrade());
    el("div", "hint", card, "Улучшение снимает этот кризис навсегда — до конца смены его больше не будет.");
    this.syncCrisis(c.left, money, c.cost);
  }

  syncCrisis(left: number, money: number, cost: number): void {
    if (this.crisisCountdown) setText(this.crisisCountdown, `Связь восстановится через ${Math.ceil(left)} сек`);
    if (this.crisisBuyBtn && this.crisisBuyBtn.disabled !== money < cost) {
      this.crisisBuyBtn.disabled = money < cost;
    }
  }

  hideCrisis(): void {
    this.crisisOverlay?.remove();
    this.crisisOverlay = null;
    this.crisisCountdown = null;
    this.crisisBuyBtn = null;
  }

  // ─── Тосты ──────────────────────────────────────────────────────────────
  toast(text: string, kind: "info" | "good" | "warn" = "info"): void {
    const t = el("div", `toast ${kind}`, this.toastBox, text);
    window.setTimeout(() => t.classList.add("show"), 16);
    window.setTimeout(() => {
      t.classList.remove("show");
      window.setTimeout(() => t.remove(), 400);
    }, 3200);
  }

  // ─── Экраны ─────────────────────────────────────────────────────────────
  private screen(name: string): HTMLElement {
    const s = el("div", "screen", this.root);
    this.screens.set(name, s);
    return s;
  }

  private showScreen(name: string): void {
    this.hideScreens();
    this.screens.get(name)?.classList.add("visible");
  }

  hideScreens(): void {
    for (const s of this.screens.values()) s.classList.remove("visible");
  }
}

function toggle(parent: HTMLElement, label: string, on: boolean): HTMLButtonElement {
  const b = el("button", `btn btn-toggle${on ? " on" : ""}`, parent, label) as HTMLButtonElement;
  return b;
}

function workersWord(n: number): string {
  return n === 1 ? "1 грузчик" : `${n} грузчика`;
}
