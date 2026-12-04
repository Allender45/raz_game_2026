/**
 * boot.ts — точка входа игры «Разгружаем». Связывает симуляцию, рендер, UI, звук и ввод.
 * Контракт с оболочкой: startGame(canvas)/stopGame(); флаг window.__GAME_READY__ на первом кадре.
 */

import { AudioSystem } from "./audio";
import { loadMap, SHOP_ITEMS } from "./data";
import { GameLoop } from "./engine";
import { QUALITY } from "./config";
import { Renderer } from "./render";
import { Sim, type SimEvents } from "./sim";
import { GameStateMachine } from "./state";
import { highScore } from "./storage";
import { UI } from "./ui";

declare global {
  interface Window {
    __GAME_READY__?: boolean;
    __gameDebug?: {
      openJobs: () => { id: number; city: { x: number; y: number }; tpl: { title: string } }[];
      crews: () => { id: number; state: string }[];
      money: () => number;
      state: () => string;
      toScreen: (x: number, y: number) => { x: number; y: number };
      dpr: () => number;
      fastForward: () => void;
      // для автотестов кризисов
      rawSim: () => unknown;
    };
  }
}

interface Session {
  stop: () => void;
}

let current: Session | null = null;
let sessionToken = 0;

export async function startGame(canvas: HTMLCanvasElement): Promise<void> {
  stopGame();
  const token = ++sessionToken;
  const overlay = document.getElementById("ui-overlay") as HTMLElement | null;
  if (!overlay) throw new Error("#ui-overlay not found");
  overlay.innerHTML = "";

  const map = await loadMap();
  // за время загрузки карты могла стартовать новая сессия (StrictMode перезапускает эффект) —
  // эту, устаревшую, просто бросаем, не строя второй интерфейс
  if (token !== sessionToken) return;

  const audio = new AudioSystem();
  const fsm = new GameStateMachine();
  let seed = (Date.now() % 2147483647) | 0;
  let sim = new Sim(map, seed);
  const renderer = new Renderer(canvas, map, sim.rnd);

  // ── события симуляции → звук и тосты ────────────────────────────────────
  const events: SimEvents = {
    onJobSpawn: (job) => {
      audio.sfx("ring");
      if (fsm.is("playing")) ui.toast(`${job.tpl.icon} ${job.city.name}: ${job.tpl.title}`, "info");
    },
    onJobExpired: () => audio.sfx("missed"),
    onCrewArrived: (crew) => ui.toast(`${crew.name} на месте, работаем`, "info"),
    onJobFailed: (job, _crew, rebuke) => {
      audio.sfx("fail");
      ui.toast(`😤 ${rebuke} ${job.city.name}: заявка провалена — не хватило рук или снаряжения`, "warn");
    },
    onJobDone: (_job, _crew, total, tip, quality) => {
      audio.sfx("cash");
      if (tip > 0 && quality > 0.85) ui.toast(`Клиент доволен! +${total.toLocaleString("ru-RU")} ₽`, "good");
    },
    onShiftEnd: () => {
      audio.sfx("midnight");
      const money = sim.money;
      const best = highScore.get();
      const isRecord = money > best;
      if (isRecord) highScore.set(money);
      fsm.transition("gameover");
      audio.startMusic("bells");
      ui.hideCrisis();
      ui.closeCrisisModal();
      ui.closeShopModal();
      ui.showSummary(sim.stats, money, Math.max(best, money), isRecord);
    },
    onAccident: (crew) => {
      audio.sfx("accident");
      ui.toast(`💥 ${crew.name}: кризис в пути! Кликните на иконку`, "warn");
    },
    onCrisisStart: (crisis) => {
      audio.sfx("alarm");
      ui.closeJobModal();
      ui.closeShopModal();
      ui.showCrisis(crisis, sim.money);
    },
    onCrisisEnd: (mode) => {
      audio.sfx("fix");
      ui.hideCrisis();
      if (mode === "wait") ui.toast("Кризис миновал — несём дальше!", "good");
    },
  };

  // ── UI и его колбэки ────────────────────────────────────────────────────
  const ui = new UI(overlay, {
    onStart: () => startPlaying(),
    onRestart: () => {
      seed = (seed * 48271 + 12345) % 2147483647 || 1;
      sim = new Sim(map, seed);
      ui.hideScreens();
      startPlaying();
    },
    onPause: () => {
      if (fsm.is("playing")) {
        audio.sfx("click");
        fsm.transition("paused");
        ui.showPause(true);
      }
    },
    onResume: () => {
      if (fsm.is("paused")) {
        audio.sfx("click");
        fsm.transition("playing");
        ui.showPause(false);
      }
    },
    onToTitle: () => {
      // досрочное завершение смены = подвести итоги
      if (fsm.is("paused")) fsm.transition("playing");
      sim.time = Number.MAX_SAFE_INTEGER; // пусть симуляция сама закроет смену
    },
    onHire: () => {
      const crew = sim.hire();
      if (crew) {
        audio.sfx("hire");
        ui.toast(`${crew.name} выходит на смену!`, "good");
      } else {
        audio.sfx("click");
        ui.toast(
          sim.crews.length >= 5 ? "Больше бригад нет — все уже работают" : `Не хватает денег (нужно ${sim.hireCost().toLocaleString("ru-RU")} ₽)`,
          "warn",
        );
      }
    },
    onShop: () => {
      audio.sfx("click");
      ui.openShop(sim);
    },
    onBuyShopItem: (id) => {
      if (sim.buyShopItem(id)) {
        audio.sfx("hire");
        const item = SHOP_ITEMS.find((s) => s.id === id);
        ui.toast(`${item?.icon ?? "🛒"} ${item?.name ?? "Опция"} куплено!`, "good");
        ui.openShop(sim); // перерисовать магазин: кнопки и цены обновились
      } else {
        audio.sfx("click");
        ui.toast("Не хватает денег на покупку", "warn");
      }
    },
    onAssign: (jobId, workers, truck, tools, crane, foreman) => {
      if (sim.assign(jobId, { workers, truck, tools, crane, foreman })) {
        audio.sfx("send");
      } else {
        audio.sfx("click");
        ui.toast("Нет свободных бригад — дождитесь, пока кто-то освободится", "warn");
      }
    },
    onResolveCrisis: (crewId, action) => {
      const r = sim.resolveCrisis(crewId, action);
      if (!r.ok) return;
      audio.sfx("fix");
      if (action === "kick") ui.toast("Пнуть помогло. Бригада ворчит, но едет", "info");
      if (action === "tip") ui.toast(`Чаевые мотивируют: −${(r.cost ?? 0).toLocaleString("ru-RU")} ₽ от выгоды заказа`, "info");
      if (action === "rescue") ui.toast("Заявка снова открыта — отправьте другую бригаду", "warn");
    },
    onBuyUpgrade: () => {
      if (sim.buyUpgrade()) {
        audio.sfx("fix");
        ui.hideCrisis();
        ui.toast("Улучшение куплено — этот кризис больше не вернётся", "good");
      } else {
        audio.sfx("click");
        ui.toast("Не хватает денег на улучшение", "warn");
      }
    },
    onMuteToggle: () => audio.toggleMute(),
  });

  function startPlaying(): void {
    ui.hideScreens();
    ui.setHudVisible(true);
    audio.startMusic("shift"); // в смене — тихий фон вместо тишины
    audio.sfx("click");
    if (!fsm.is("playing")) fsm.transition("playing");
  }

  ui.setMuted(audio.muted);
  ui.showTitle(highScore.get());
  audio.startMusic("bells"); // на титуле — Jingle Bells (зазвучит после первого клика)

  // ── ввод: мышь/тач по маркерам, клавиши ────────────────────────────────
  let mouseX = -1, mouseY = -1;
  let hoverJobId: number | null = null;

  const onMove = (e: PointerEvent) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
  };
  const onClick = (e: PointerEvent) => {
    if (!fsm.is("playing")) return;
    if (sim.crisis) return; // глобальный кризис: карта заблокирована
    const hitR = 34; // экранных px
    // 1) аварийная бригада — приоритетнее заявок
    let bestD = hitR;
    let accidentCrew: number | null = null;
    for (const c of sim.crews) {
      if (c.state !== "accident") continue;
      const s = renderer.toScreen(c.x, c.y);
      const dpr = canvas.width / (canvas.clientWidth || canvas.width);
      const d = Math.hypot(s.x / dpr - e.clientX, s.y / dpr - e.clientY);
      if (d < bestD) { bestD = d; accidentCrew = c.id; }
    }
    if (accidentCrew !== null) {
      const crew = sim.crews.find((c) => c.id === accidentCrew)!;
      const job = sim.jobs.find((j) => j.id === crew.jobId);
      if (job) {
        audio.sfx("click");
        ui.closeJobModal();
        ui.openCrisisModal(crew, job.tpl.title, Math.round(job.pay * 0.2));
        return;
      }
    }
    // 2) ближайший открытый маркер
    let best: number | null = null;
    bestD = hitR;
    for (const job of sim.openJobs()) {
      const s = renderer.toScreen(job.city.x, job.city.y);
      const dpr = canvas.width / (canvas.clientWidth || canvas.width);
      const d = Math.hypot(s.x / dpr - e.clientX, s.y / dpr - e.clientY);
      if (d < bestD) { bestD = d; best = job.id; }
    }
    if (best !== null) {
      const job = sim.openJobs().find((j) => j.id === best);
      if (job) {
        audio.sfx("click");
        ui.openJobModal(job, sim);
      }
    } else {
      ui.closeJobModal();
      ui.closeCrisisModal();
      ui.closeShopModal();
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.code === "Space") {
      if (fsm.is("title") || fsm.is("gameover")) {
        e.preventDefault();
        if (fsm.is("gameover")) {
          seed = (seed * 48271 + 12345) % 2147483647 || 1;
          sim = new Sim(map, seed);
        }
        startPlaying();
      }
    } else if (e.code === "Escape") {
      if (fsm.is("playing")) {
        if (ui.modalJob() !== null) ui.closeJobModal();
        else if (ui.shopOpen()) ui.closeShopModal();
        else { fsm.transition("paused"); ui.showPause(true); }
      } else if (fsm.is("paused")) {
        fsm.transition("playing");
        ui.showPause(false);
      }
    } else if (e.code === "KeyM") {
      ui.setMuted(audio.toggleMute());
    }
  };
  const onResize = () => renderer.resize();

  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerdown", onClick);
  window.addEventListener("keydown", onKey);
  window.addEventListener("resize", onResize);

  // ── авто-пауза при потере фокуса ─────────────────────────────────────────
  const onHide = () => {
    if (fsm.is("playing")) { fsm.transition("paused"); ui.showPause(true); }
  };
  document.addEventListener("visibilitychange", onHide);

  // ── цикл ─────────────────────────────────────────────────────────────────
  let fpsAcc = 0, fpsN = 0, degraded = false;
  const loop = new GameLoop({
    update: (dt) => {
      if (fsm.is("playing")) {
        sim.update(dt, events);
        ui.syncHud(
          sim.money, sim.clock,
          sim.idleCrews().length, sim.crews.length,
          sim.stats.tips, sim.canHire(),
          sim.hireCost(), sim.crews.length >= 5,
        );
        // обратный отсчёт глобального кризиса
        if (sim.crisis) ui.syncCrisis(sim.crisis.left, sim.money, sim.crisis.cost);
        // если заявка из открытой карточки ушла — закрыть карточку
        const openId = ui.modalJob();
        if (openId !== null && !sim.openJobs().some((j) => j.id === openId)) ui.closeJobModal();
        // если аварийная бригада из открытой карточки решена — закрыть
        const crisisId = ui.crisisCrew();
        if (crisisId !== null && !sim.crews.some((c) => c.id === crisisId && c.state === "accident")) ui.closeCrisisModal();
        // hover-подсветка (только когда карта активна)
        hoverJobId = null;
        if (mouseX >= 0 && !sim.crisis) {
          let bestD = 34;
          for (const job of sim.openJobs()) {
            const s = renderer.toScreen(job.city.x, job.city.y);
            const dpr = canvas.width / (canvas.clientWidth || canvas.width);
            const d = Math.hypot(s.x / dpr - mouseX, s.y / dpr - mouseY);
            if (d < bestD) { bestD = d; hoverJobId = job.id; }
          }
        }
        canvas.style.cursor = hoverJobId !== null ? "pointer" : "default";
      }
      // авто-снижение качества
      fpsAcc += dt; fpsN++;
      if (fpsAcc >= 2) {
        const fps = fpsN / fpsAcc;
        if (!degraded && fps < QUALITY.DEGRADE_FPS) {
          degraded = true;
          renderer.setSnowCount(QUALITY.PARTICLES_LOW);
        }
        fpsAcc = 0; fpsN = 0;
      }
    },
    render: () => {
      renderer.render(1 / 60, sim.jobs, sim.crews, sim.floats, hoverJobId, sim.crisis !== null);
      if (!window.__GAME_READY__) window.__GAME_READY__ = true;
    },
  });
  loop.start();

  // отладочный хук для автотестов (не влияет на игру)
  window.__gameDebug = {
    openJobs: () => sim.openJobs().map((j) => ({ id: j.id, city: { x: j.city.x, y: j.city.y }, tpl: { title: j.tpl.title } })),
    crews: () => sim.crews.map((c) => ({ id: c.id, state: c.state as string })),
    money: () => sim.money,
    state: () => fsm.state,
    toScreen: (x, y) => renderer.toScreen(x, y),
    dpr: () => canvas.width / (canvas.clientWidth || canvas.width || 1),
    fastForward: () => { sim.time = 239.5; },
    rawSim: () => sim,
  };

  current = {
    stop: () => {
      loop.stop();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onClick);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onHide);
      audio.dispose();
      overlay.innerHTML = "";
      window.__GAME_READY__ = false;
    },
  };
}

export function stopGame(): void {
  sessionToken++; // любая стартовавшая, но не достроенная сессия оборвётся на токене
  current?.stop();
  current = null;
}
