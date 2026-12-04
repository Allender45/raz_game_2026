/**
 * audio.ts — Web Audio: синтезированные звуки + новогодняя мелодия (Jingle Bells, народная).
 * Файлов нет — всё синтезируется на лету. Mute запоминается в localStorage.
 */

export type SfxId =
  | "ring"    // новая заявка
  | "send"    // бригада выехала
  | "cash"    // деньги за заявку
  | "missed"  // заявка ушла
  | "hire"    // наняли бригаду
  | "click"   // клик по интерфейсу
  | "midnight" // бой курантов в конце смены
  | "accident" // бригада не доехала
  | "alarm"   // глобальный кризис
  | "fail"    // заявка провалена из-за неверной комплектации
  | "fix";    // кризис решён

const MUTE_KEY = "game.muted";

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}
function writeMuted(v: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, v ? "1" : "0");
  } catch {
    /* хранилище недоступно — живём без сохранения */
  }
}

/** Jingle Bells, припев: ноты [частота, доля такта]. Народная песня, public domain. */
const E5 = 659.25, G5 = 783.99, C5 = 523.25, D5 = 587.33, F5 = 698.46;
const MELODY: [number, number][] = [
  [E5, 1], [E5, 1], [E5, 2],
  [E5, 1], [E5, 1], [E5, 2],
  [E5, 1], [G5, 1], [C5, 1.5], [D5, 0.5], [E5, 4],
  [F5, 1], [F5, 1], [F5, 1.5], [F5, 0.5], [F5, 1], [E5, 1], [E5, 1], [E5, 0.5], [E5, 0.5],
  [E5, 1], [D5, 1], [D5, 1], [E5, 1], [D5, 2], [G5, 2],
];
const BEAT = 0.24;

/** Игровой фон: тихие «колокольчики» по пентатонике + редкий мягкий бас. Генеративно, без повторов. */
const SHIFT_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]; // C5 D5 E5 G5 A5 C6
const SHIFT_BASS = [130.81, 196.0]; // C3, G3

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicTimer: number | null = null;
  private musicMode: "bells" | "shift" | null = null;
  private shiftNote = 2; // позиция в пентатонике для генеративного фона
  private disposed = false;
  muted = false;

  private readonly unlock = () => {
    this.ensureCtx();
    this.detachUnlock();
  };

  constructor() {
    this.muted = readMuted();
    window.addEventListener("pointerdown", this.unlock);
    window.addEventListener("keydown", this.unlock);
  }

  private detachUnlock(): void {
    window.removeEventListener("pointerdown", this.unlock);
    window.removeEventListener("keydown", this.unlock);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detachUnlock();
    this.stopMusic();
    this.master?.disconnect();
    this.master = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== "closed") void ctx.close();
  }

  private ensureCtx(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    writeMuted(this.muted);
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  private tone(type: OscillatorType, f0: number, f1: number, at: number, dur: number, gain: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), at + dur);
    env.gain.setValueAtTime(gain, at);
    env.gain.exponentialRampToValueAtTime(0.001, at + dur);
    osc.connect(env).connect(this.master);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  sfx(id: SfxId): void {
    if (this.disposed || this.muted) return;
    const ctx = this.ensureCtx();
    const t = ctx.currentTime;
    switch (id) {
      case "ring": // телефонная трель: два звонка
        for (const off of [0, 0.28]) {
          this.tone("sine", 1046, 1046, t + off, 0.09, 0.22);
          this.tone("sine", 1318, 1318, t + off + 0.1, 0.09, 0.22);
        }
        break;
      case "send":
        this.tone("triangle", 300, 900, t, 0.18, 0.2);
        break;
      case "cash": // кассовый «дзынь»
        this.tone("sine", 1568, 1568, t, 0.1, 0.25);
        this.tone("sine", 2093, 2093, t + 0.09, 0.28, 0.22);
        break;
      case "missed":
        this.tone("sine", 420, 190, t, 0.3, 0.18);
        break;
      case "hire":
        this.tone("triangle", 523, 523, t, 0.08, 0.2);
        this.tone("triangle", 659, 659, t + 0.08, 0.08, 0.2);
        this.tone("triangle", 784, 784, t + 0.16, 0.14, 0.22);
        break;
      case "click":
        this.tone("sine", 700, 760, t, 0.04, 0.12);
        break;
      case "midnight": // куранты: 3 удара
        for (let i = 0; i < 3; i++) {
          this.tone("sine", 196, 196, t + i * 0.9, 0.8, 0.4);
          this.tone("sine", 392, 392, t + i * 0.9, 0.5, 0.15);
        }
        break;
      case "accident": // удар и скрежет
        this.tone("sawtooth", 140, 40, t, 0.25, 0.3);
        this.tone("square", 90, 60, t + 0.12, 0.2, 0.2);
        break;
      case "alarm": // тревожная сирена, два гудка
        for (const off of [0, 0.5]) {
          this.tone("sawtooth", 440, 620, t + off, 0.4, 0.16);
        }
        break;
      case "fix": // всё починили — подъёмная фанфара
        this.tone("triangle", 392, 392, t, 0.09, 0.18);
        this.tone("triangle", 523, 523, t + 0.09, 0.09, 0.18);
        this.tone("triangle", 659, 659, t + 0.18, 0.16, 0.2);
        break;
      case "fail": // облажались — два нисходящих «бу-бу»
        this.tone("sawtooth", 400, 150, t, 0.3, 0.2);
        this.tone("sawtooth", 320, 110, t + 0.22, 0.35, 0.18);
        break;
    }
  }

  /** Музыка: "bells" — Jingle Bells на титуле и итогах, "shift" — тихий генеративный фон в игре. */
  startMusic(mode: "bells" | "shift" = "bells"): void {
    if (this.disposed) return;
    if (this.musicTimer !== null) {
      if (this.musicMode === mode) return; // уже играет нужная
      this.stopMusic();
    }
    this.musicMode = mode;
    const ctx = this.ensureCtx();
    let step = 0;
    let nextAt = ctx.currentTime + 0.1;
    const tick = () => {
      if (this.disposed || this.musicTimer === null) return;
      const now = ctx.currentTime;
      while (nextAt < now + 0.6) {
        if (this.musicMode === "bells") {
          const [freq, beats] = MELODY[step % MELODY.length];
          if (!this.muted) this.tone("triangle", freq, freq, nextAt, beats * BEAT * 0.92, 0.09);
          nextAt += beats * BEAT;
        } else {
          // смена: редкие колокольчики, гуляющие по пентатонике вверх-вниз
          if (!this.muted) {
            if (Math.random() < 0.72) {
              this.shiftNote = Math.max(0, Math.min(SHIFT_SCALE.length - 1, this.shiftNote + [-2, -1, -1, 1, 1, 2][(Math.random() * 6) | 0]));
              this.tone("sine", SHIFT_SCALE[this.shiftNote], SHIFT_SCALE[this.shiftNote], nextAt, 0.5, 0.055);
            }
            if (step % 8 === 0) {
              this.tone("sine", SHIFT_BASS[(step / 8) % 2 | 0], SHIFT_BASS[(step / 8) % 2 | 0], nextAt, 1.1, 0.05);
            }
          }
          nextAt += 0.34;
        }
        step++;
      }
      this.musicTimer = window.setTimeout(tick, 200);
    };
    this.musicTimer = window.setTimeout(tick, 0);
  }

  stopMusic(): void {
    if (this.musicTimer !== null) {
      clearTimeout(this.musicTimer);
      this.musicTimer = null;
    }
    this.musicMode = null;
  }
}
