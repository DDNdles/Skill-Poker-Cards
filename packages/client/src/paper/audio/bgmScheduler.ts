import type { BgmMood } from "./types.js";

export interface BgmSchedulerHooks {
  readonly playBass: (frequency: number, time: number, mood: BgmMood) => void;
  readonly playChord: (frequencies: readonly number[], time: number, mood: BgmMood) => void;
  readonly playBrush: (time: number, mood: BgmMood, accent: number) => void;
}

const BPM = 108;
const LOOKAHEAD_SECONDS = 0.12;
const TIMER_INTERVAL_MS = 25;
const ROOTS = [110, 130.81, 98, 146.83, 116.54, 130.81, 87.31, 98] as const;
const BASS_STEPS = [1, 1.5, 1.25, 1.5, 1.12, 1.5, 1.25, 1.5] as const;
const CHORD_INTERVALS = [
  [1, 1.25, 1.5],
  [1, 1.2, 1.5],
  [1, 1.25, 1.5],
  [1, 1.2, 1.5],
] as const;

export class BgmScheduler {
  private timer: number | null = null;
  private mood: BgmMood = "lobby";
  private nextStepTime = 0;
  private stepIndex = 0;

  constructor(
    private readonly context: AudioContext,
    private readonly hooks: BgmSchedulerHooks,
  ) {}

  get currentMood(): BgmMood {
    return this.mood;
  }

  setMood(mood: BgmMood): void {
    this.mood = mood;
  }

  start(): void {
    if (this.timer !== null) return;
    this.nextStepTime = this.context.currentTime + 0.04;
    this.timer = window.setInterval(() => this.scheduleAhead(), TIMER_INTERVAL_MS);
    this.scheduleAhead();
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  private scheduleAhead(): void {
    const horizon = this.context.currentTime + LOOKAHEAD_SECONDS;
    const eighthNote = 60 / BPM / 2;
    while (this.nextStepTime < horizon) {
      this.scheduleStep(this.stepIndex, this.nextStepTime);
      this.stepIndex += 1;
      this.nextStepTime += eighthNote;
    }
  }

  private scheduleStep(step: number, time: number): void {
    const beat = Math.floor(step / 2) % 16;
    const root = ROOTS[Math.floor(beat / 2) % ROOTS.length] ?? 110;
    const isBeat = step % 2 === 0;

    if (isBeat) {
      const walkingStep = BASS_STEPS[beat % BASS_STEPS.length] ?? 1;
      this.hooks.playBass(root * walkingStep, time, this.mood);
    }

    if (isBeat && (beat === 0 || beat === 2 || beat === 6 || beat === 8 || beat === 10 || beat === 14)) {
      const intervals = CHORD_INTERVALS[Math.floor(beat / 4) % CHORD_INTERVALS.length] ?? CHORD_INTERVALS[0];
      const octave = this.mood === "lobby" ? 4 : 5;
      const rootFrequency = root * octave;
      this.hooks.playChord(
        intervals.map((interval) => rootFrequency * interval),
        time + 0.006,
        this.mood,
      );
    }

    if (isBeat && (beat === 1 || beat === 3 || beat === 5 || beat === 7 || beat === 9 || beat === 11 || beat === 13 || beat === 15)) {
      this.hooks.playBrush(time, this.mood, this.mood === "tension" ? 0.18 : 0.1);
    } else if (!isBeat && this.mood === "tension" && (beat === 1 || beat === 5 || beat === 9 || beat === 13)) {
      this.hooks.playBrush(time, this.mood, 0.065);
    }
  }
}
