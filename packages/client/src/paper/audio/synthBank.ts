import type { PhysicalTexture } from "./types.js";

const TEXTURE_PRESETS: readonly {
  readonly name: PhysicalTexture;
  readonly centerHz: number;
  readonly q: number;
  readonly duration: number;
  readonly bodyHz: number;
  readonly bodyLevel: number;
}[] = [
  { name: "cardFlick", centerHz: 2350, q: 0.92, duration: 0.12, bodyHz: 148, bodyLevel: 0.12 },
  { name: "feltSlide", centerHz: 940, q: 0.62, duration: 0.25, bodyHz: 112, bodyLevel: 0.06 },
  { name: "woodTap", centerHz: 490, q: 1.9, duration: 0.19, bodyHz: 132, bodyLevel: 0.36 },
  { name: "scissors", centerHz: 4100, q: 2.7, duration: 0.23, bodyHz: 510, bodyLevel: 0.16 },
  { name: "ceramic", centerHz: 5900, q: 3.1, duration: 0.32, bodyHz: 930, bodyLevel: 0.21 },
  { name: "waxSeal", centerHz: 540, q: 1.1, duration: 0.25, bodyHz: 116, bodyLevel: 0.42 },
  { name: "brushSnare", centerHz: 1700, q: 0.56, duration: 0.31, bodyHz: 178, bodyLevel: 0.05 },
  { name: "paperTear", centerHz: 3150, q: 0.78, duration: 0.3, bodyHz: 174, bodyLevel: 0.09 },
];

const VARIANT_COUNT = 4;
const GAP_SECONDS = 0.075;

/**
 * Sample-first fallback bank: external recordings registered in manifest.ts always take
 * priority in PaperSoundEngine.playTexture(), while unregistered Foley slots (such as
 * scissors or paperTear before local recordings are dropped in) stay audible and crisp.
 */
export class SynthBank {
  private readonly buffers = new Map<PhysicalTexture, readonly AudioBuffer[]>();
  private preparation: Promise<void> | null = null;

  constructor(private readonly context: AudioContext) {}

  async prepare(): Promise<void> {
    if (this.preparation) return this.preparation;
    this.preparation = this.bake();
    return this.preparation;
  }

  get(name: PhysicalTexture): readonly AudioBuffer[] {
    return this.buffers.get(name) ?? [];
  }

  private async bake(): Promise<void> {
    const sampleRate = this.context.sampleRate;
    const slotLength = Math.max(
      ...TEXTURE_PRESETS.map((preset) => preset.duration + GAP_SECONDS),
    );
    const totalSeconds = TEXTURE_PRESETS.length * VARIANT_COUNT * slotLength;
    const offline = new OfflineAudioContext(
      1,
      Math.ceil(sampleRate * totalSeconds),
      sampleRate,
    );
    const renderJobs: {
      readonly name: PhysicalTexture;
      readonly startFrame: number;
      readonly frameCount: number;
    }[] = [];

    for (let presetIndex = 0; presetIndex < TEXTURE_PRESETS.length; presetIndex += 1) {
      const preset = TEXTURE_PRESETS[presetIndex];
      if (!preset) continue;
      const variants: AudioBuffer[] = [];

      for (let variant = 0; variant < VARIANT_COUNT; variant += 1) {
        const slot = presetIndex * VARIANT_COUNT + variant;
        const startTime = slot * slotLength;
        const startFrame = Math.floor(startTime * sampleRate);
        const frameCount = Math.ceil(preset.duration * sampleRate);
        const noise = offline.createBuffer(1, frameCount, sampleRate);
        fillColoredNoise(noise.getChannelData(0), 0x7f4a7c15 + slot * 7919);

        const source = offline.createBufferSource();
        source.buffer = noise;
        const lowPass = offline.createBiquadFilter();
        lowPass.type = "lowpass";
        lowPass.frequency.value = preset.name === "feltSlide" ? 4400 : 9800;
        lowPass.Q.value = 0.48;
        const resonator = offline.createBiquadFilter();
        resonator.type = "bandpass";
        resonator.frequency.value = preset.centerHz * (0.96 + variant * 0.026);
        resonator.Q.value = preset.q;
        const noiseEnvelope = offline.createGain();
        const peak = 0.18 + (variant % 2) * 0.025;
        noiseEnvelope.gain.setValueAtTime(0.0001, startTime);
        noiseEnvelope.gain.linearRampToValueAtTime(peak, startTime + 0.0025);
        noiseEnvelope.gain.exponentialRampToValueAtTime(
          0.0001,
          startTime + preset.duration,
        );
        source.connect(lowPass).connect(resonator).connect(noiseEnvelope).connect(offline.destination);
        source.start(startTime);
        source.stop(startTime + preset.duration);

        if (preset.bodyLevel > 0) {
          const body = offline.createOscillator();
          const bodyEnvelope = offline.createGain();
          body.type = preset.name === "scissors" || preset.name === "ceramic" ? "triangle" : "sine";
          body.frequency.setValueAtTime(
            preset.bodyHz * (0.98 + variant * 0.014),
            startTime,
          );
          body.frequency.exponentialRampToValueAtTime(
            Math.max(28, preset.bodyHz * 0.68),
            startTime + preset.duration,
          );
          bodyEnvelope.gain.setValueAtTime(0.0001, startTime);
          bodyEnvelope.gain.linearRampToValueAtTime(
            preset.bodyLevel,
            startTime + 0.0018,
          );
          bodyEnvelope.gain.exponentialRampToValueAtTime(
            0.0001,
            startTime + preset.duration,
          );
          body.connect(bodyEnvelope).connect(offline.destination);
          body.start(startTime);
          body.stop(startTime + preset.duration);
        }

        renderJobs.push({
          name: preset.name,
          startFrame,
          frameCount,
        });
        variants.push(offline.createBuffer(1, frameCount, sampleRate));
      }
      this.buffers.set(preset.name, variants);
    }

    const rendered = await offline.startRendering();
    const renderedChannel = rendered.getChannelData(0);
    let jobIndex = 0;
    for (const preset of TEXTURE_PRESETS) {
      const variants = this.buffers.get(preset.name) ?? [];
      const completedVariants: AudioBuffer[] = [];
      for (let variant = 0; variant < variants.length; variant += 1) {
        const target = variants[variant];
        const job = renderJobs[jobIndex];
        if (!target || !job) {
          jobIndex += 1;
          continue;
        }
        const renderedSamples = renderedChannel.slice(
          job.startFrame,
          job.startFrame + job.frameCount,
        );
        target.copyToChannel(renderedSamples, 0);
        completedVariants.push(target);
        jobIndex += 1;
      }
      this.buffers.set(preset.name, completedVariants);
    }
  }
}

function fillColoredNoise(samples: Float32Array, initialSeed: number): void {
  let seed = initialSeed >>> 0;
  let pinkState = 0;
  let brownState = 0;
  for (let index = 0; index < samples.length; index += 1) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const white = (seed / 0xffffffff) * 2 - 1;
    pinkState = pinkState * 0.86 + white * 0.14;
    brownState = (brownState + white * 0.018) / 1.018;
    const pinkBrownMix = pinkState * 0.82 + brownState * 0.18;
    samples[index] = white * 0.36 + pinkBrownMix * 0.64;
  }
}
