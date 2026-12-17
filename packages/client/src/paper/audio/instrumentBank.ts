import { Sampler, Scheduler } from "smplr";
import type { AudioBusSystem } from "./bus.js";
import type { SampleLoader } from "./sampleLoader.js";
import type { AudioAssetKey, AudioSeat } from "./types.js";

export type LocalInstrument =
  | "harp"
  | "brass"
  | "pizzicato"
  | "harpsichord"
  | "vibes"
  | "violin"
  | "marimba"
  | "bassoon"
  | "clarinet";

type SeatSampler = ReturnType<typeof Sampler>;

const ALL_INSTRUMENTS: readonly LocalInstrument[] = [
  "harp",
  "brass",
  "pizzicato",
  "harpsichord",
  "vibes",
  "violin",
  "marimba",
  "bassoon",
  "clarinet",
];

const NOTE_ANCHORS: Readonly<Record<LocalInstrument, readonly string[]>> = {
  harp: ["C3", "E3", "G3", "C5", "E5"],
  brass: ["C1", "D2", "F2", "A2", "C3", "D4", "F4"],
  pizzicato: ["C1", "C3", "D4", "E3", "G3"],
  harpsichord: ["C2", "E2", "C3", "E3", "C4", "E4", "C5"],
  vibes: ["F2", "C3", "G3", "D4", "A4", "E5"],
  violin: ["A2", "C3", "A3", "C4", "A4", "C5", "A5"],
  marimba: ["C2", "G2", "C4", "G4", "C6"],
  bassoon: ["C2", "E2", "A2", "C3", "C4"],
  clarinet: ["D2", "A#2", "D3", "A#3", "A#4"],
};

const MIDI_BOUNDS: Readonly<Record<LocalInstrument, readonly [number, number]>> = {
  harp: [36, 92],
  brass: [20, 77],
  pizzicato: [24, 76],
  harpsichord: [36, 84],
  vibes: [41, 88],
  violin: [45, 93],
  marimba: [36, 96],
  bassoon: [36, 72],
  clarinet: [38, 82],
};

const SAMPLE_KEYS: Readonly<Record<LocalInstrument, AudioAssetKey>> = {
  harp: "harp_samples",
  brass: "brass",
  pizzicato: "pizzicato",
  harpsichord: "harpsichord",
  vibes: "vibes",
  violin: "violin",
  marimba: "marimba",
  bassoon: "bassoon",
  clarinet: "clarinet",
};

function yieldToMain(): Promise<void> {
  const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sched && typeof sched.yield === "function") {
    return sched.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export class InstrumentBank {
  private readonly samplers = new Map<
    LocalInstrument,
    Readonly<Record<"left" | "player" | "right", SeatSampler>>
  >();

  constructor(private readonly samples: SampleLoader) {}

  async prepare(context: BaseAudioContext, buses: AudioBusSystem): Promise<void> {
    const scheduler = Scheduler(context, { lookaheadMs: 4000 });
    for (const instrument of ALL_INSTRUMENTS) {
      const buffers = this.samples.get(SAMPLE_KEYS[instrument]);
      const anchors = NOTE_ANCHORS[instrument];
      if (buffers.length === 0) continue;
      const localBuffers: Record<string, AudioBuffer> = {};
      for (let index = 0; index < buffers.length; index += 1) {
        const buffer = buffers[index];
        const noteName = anchors[index];
        if (buffer && noteName !== undefined) localBuffers[noteName] = buffer;
      }

      const samplers = {
        left: Sampler(context, {
          buffers: localBuffers,
          destination: buses.createVoiceRoute("stinger", "left", 0.08).panner,
          velocity: 54,
          scheduler,
        }),
        player: Sampler(context, {
          buffers: localBuffers,
          destination: buses.createVoiceRoute("stinger", "player", 0.08).panner,
          velocity: 54,
          scheduler,
        }),
        right: Sampler(context, {
          buffers: localBuffers,
          destination: buses.createVoiceRoute("stinger", "right", 0.08).panner,
          velocity: 54,
          scheduler,
        }),
      };
      this.samplers.set(instrument, samplers);
      await Promise.all([
        samplers.left.ready,
        samplers.player.ready,
        samplers.right.ready,
      ]);
      await yieldToMain();
    }
  }

  play(
    instrument: LocalInstrument,
    frequency: number,
    time: number,
    duration: number,
    level: number,
    seat: AudioSeat,
  ): void {
    const samplers = this.samplers.get(instrument);
    if (!samplers) return;
    const targetMidi = 69 + 12 * Math.log2(frequency / 440);
    const [minMidi, maxMidi] = MIDI_BOUNDS[instrument];
    const clampedMidi = Math.max(minMidi, Math.min(maxMidi, Math.round(targetMidi)));
    const seatSampler =
      seat === "left" ? samplers.left : seat === "right" ? samplers.right : samplers.player;
    seatSampler.start({
      note: clampedMidi,
      time,
      duration,
      velocity: Math.max(1, Math.min(127, Math.round(Math.sqrt(level) * 127))),
    });
  }
}
