import { Sampler } from "smplr";
import type { AudioBusSystem } from "./bus.js";
import type { SampleLoader } from "./sampleLoader.js";
import type { AudioSeat } from "./types.js";

export type LocalInstrument = "harp" | "brass" | "pizzicato";
type SeatSampler = ReturnType<typeof Sampler>;

const MIDI_ANCHORS: Readonly<Record<LocalInstrument, readonly number[]>> = {
  harp: [48, 52, 55, 72, 76],
  brass: [24, 38, 41, 45, 48, 62, 65],
  pizzicato: [24, 48, 62, 52, 55],
};

const MIDI_BOUNDS: Readonly<Record<LocalInstrument, readonly [number, number]>> = {
  harp: [36, 92],
  brass: [20, 77],
  pizzicato: [24, 76],
};

const SAMPLE_KEYS = {
  harp: "harp_samples",
  brass: "brass",
  pizzicato: "pizzicato",
} as const;

export class InstrumentBank {
  private readonly samplers = new Map<
    LocalInstrument,
    Readonly<Record<"left" | "player" | "right", SeatSampler>>
  >();

  constructor(private readonly samples: SampleLoader) {}

  async prepare(context: AudioContext, buses: AudioBusSystem): Promise<void> {
    const instruments: readonly LocalInstrument[] = ["harp", "brass", "pizzicato"];
    await Promise.all(
      instruments.map(async (instrument) => {
        const buffers = this.samples.get(SAMPLE_KEYS[instrument]);
        const anchors = MIDI_ANCHORS[instrument];
        if (buffers.length === 0) return;
        const localBuffers: Record<string, AudioBuffer> = {};
        for (let index = 0; index < buffers.length; index += 1) {
          const buffer = buffers[index];
          const note = anchors[index];
          if (buffer && note !== undefined) localBuffers[String(note)] = buffer;
        }

        const samplers = {
          left: Sampler(context, {
            buffers: localBuffers,
            destination: buses.createVoiceRoute("stinger", "left", 0.08).panner,
            velocity: 54,
          }),
          player: Sampler(context, {
            buffers: localBuffers,
            destination: buses.createVoiceRoute("stinger", "player", 0.08).panner,
            velocity: 54,
          }),
          right: Sampler(context, {
            buffers: localBuffers,
            destination: buses.createVoiceRoute("stinger", "right", 0.08).panner,
            velocity: 54,
          }),
        };
        this.samplers.set(instrument, samplers);
        await Promise.all([
          samplers.left.ready,
          samplers.player.ready,
          samplers.right.ready,
        ]);
      }),
    );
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
