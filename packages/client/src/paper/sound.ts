export type PaperSoundName = "bell" | "cut" | "slam" | "riffle" | "slide";

class PaperSoundEngine {
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private enabled = true;
  private lastSlide = 0;

  unlock = (): void => {
    if (!this.enabled || typeof window.AudioContext === "undefined") return;
    if (!this.context) {
      const ctx = new AudioContext();
      const gain = ctx.createGain();
      gain.gain.value = 0.48;
      gain.connect(ctx.destination);
      const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.33), ctx.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i += 1) {
        samples[i] = Math.random() * 2 - 1;
      }
      this.context = ctx;
      this.output = gain;
      this.noise = buffer;
    }
    if (this.context.state === "suspended") {
      void this.context.resume().catch(() => {});
    }
  };

  private pulse(
    time: number,
    duration: number,
    frequency: number,
    level: number,
    tone = false,
  ): void {
    if (!this.context || !this.output || !this.noise) return;
    const envelope = this.context.createGain();
    let source: OscillatorNode | AudioBufferSourceNode;

    if (tone) {
      const osc = this.context.createOscillator();
      osc.frequency.setValueAtTime(frequency, time);
      osc.frequency.exponentialRampToValueAtTime(
        frequency * (frequency > 500 ? 0.96 : 0.44),
        time + duration,
      );
      osc.connect(envelope);
      source = osc;
    } else {
      const noiseSrc = this.context.createBufferSource();
      noiseSrc.buffer = this.noise;
      const filter = this.context.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = frequency;
      filter.Q.value = 0.78;
      noiseSrc.connect(filter).connect(envelope);
      source = noiseSrc;
    }

    envelope.gain.setValueAtTime(0, time);
    envelope.gain.linearRampToValueAtTime(level, time + 0.003);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    envelope.connect(this.output);
    source.start(time);
    source.stop(time + duration);
    source.onended = () => envelope.disconnect();
  }

  play(name: PaperSoundName): void {
    if (!this.enabled || !this.context || this.context.state !== "running") return;
    const now = this.context.currentTime;
    if (name === "bell") {
      this.pulse(now, 0.48, 1244, 0.28, true);
      this.pulse(now, 0.24, 2490, 0.1, true);
      this.pulse(now + 0.085, 0.62, 1864, 0.18, true);
    } else if (name === "cut") {
      this.pulse(now, 0.11, 5800, 0.44);
      this.pulse(now + 0.047, 0.09, 3700, 0.53);
      for (const pitch of [1740, 2620, 4510]) {
        this.pulse(now + 0.049, 0.14, pitch, 0.075, true);
      }
    } else if (name === "slam") {
      this.pulse(now, 0.12, 1450, 0.68);
      this.pulse(now + 0.007, 0.15, 165, 0.47, true);
      this.pulse(now + 0.016, 0.11, 4400, 0.32);
    } else if (name === "riffle") {
      this.pulse(now, 0.052, 1000 + Math.random() * 3900, 0.29);
      this.pulse(now, 0.03, 320 + Math.random() * 170, 0.08, true);
    } else if (now - this.lastSlide > 0.027) {
      this.pulse(now, 0.13, 3300, 0.16);
      this.pulse(now + 0.018, 0.07, 1600, 0.13);
      this.lastSlide = now;
    }
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    this.unlock();
    if (this.output) this.output.gain.value = this.enabled ? 0.48 : 0;
    if (this.enabled) this.play("bell");
    return this.enabled;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }
}

export const PaperSound = new PaperSoundEngine();
