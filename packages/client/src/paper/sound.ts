export type PaperSoundName =
  | "bell"
  | "cut"
  | "slam"
  | "riffle"
  | "slide"
  | "bomb"
  | "rocket"
  | "straight"
  | "harp"
  | "plane"
  | "cutin"
  | "pass"
  | "stamp";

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
      gain.gain.value = 0.5;
      gain.connect(ctx.destination);
      const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.95), ctx.sampleRate);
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
        Math.max(24, frequency * (frequency > 500 ? 0.96 : 0.44)),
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

    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(level, time + 0.003);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    envelope.connect(this.output);
    source.start(time);
    source.stop(time + duration + 0.01);
    source.onended = () => envelope.disconnect();
  }

  private synthTone(
    time: number,
    duration: number,
    startFreq: number,
    endFreq: number,
    level: number,
    type: OscillatorType = "sine",
    attack = 0.004,
  ): void {
    if (!this.context || !this.output) return;
    const osc = this.context.createOscillator();
    const env = this.context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), time);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), time + duration);
    }
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(level, time + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(env).connect(this.output);
    osc.start(time);
    osc.stop(time + duration + 0.01);
    osc.onended = () => env.disconnect();
  }

  private sweepNoise(
    time: number,
    duration: number,
    startFreq: number,
    endFreq: number,
    q: number,
    level: number,
    filterType: BiquadFilterType = "bandpass",
    attack = 0.005,
  ): void {
    if (!this.context || !this.output || !this.noise) return;
    const src = this.context.createBufferSource();
    src.buffer = this.noise;
    const filter = this.context.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, startFreq), time);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), time + duration);
    }
    const env = this.context.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(level, time + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    src.connect(filter).connect(env).connect(this.output);
    src.start(time);
    src.stop(time + duration + 0.01);
    src.onended = () => env.disconnect();
  }

  play(name: PaperSoundName): void {
    if (!this.enabled || !this.context || this.context.state !== "running") return;
    const now = this.context.currentTime;

    switch (name) {
      case "bell":
        this.pulse(now, 0.48, 1244, 0.28, true);
        this.pulse(now, 0.24, 2490, 0.1, true);
        this.pulse(now + 0.085, 0.62, 1864, 0.18, true);
        break;

      case "cut":
        this.pulse(now, 0.11, 5800, 0.44);
        this.pulse(now + 0.047, 0.09, 3700, 0.53);
        for (const pitch of [1740, 2620, 4510]) {
          this.pulse(now + 0.049, 0.14, pitch, 0.075, true);
        }
        break;

      case "slam":
        this.pulse(now, 0.12, 1450, 0.68);
        this.pulse(now + 0.007, 0.15, 165, 0.47, true);
        this.pulse(now + 0.016, 0.11, 4400, 0.32);
        break;

      case "riffle":
        this.pulse(now, 0.052, 1000 + Math.random() * 3900, 0.29);
        this.pulse(now, 0.03, 320 + Math.random() * 170, 0.08, true);
        break;

      case "slide":
        if (now - this.lastSlide > 0.027) {
          this.pulse(now, 0.13, 3300, 0.16);
          this.pulse(now + 0.018, 0.07, 1600, 0.13);
          this.lastSlide = now;
        }
        break;

      case "bomb": {
        // 50ms hit-stop tension click, then heavy paper-drum + tearing white noise + wax-seal bell
        this.sweepNoise(now, 0.048, 3600, 1200, 1.4, 0.22, "bandpass", 0.002);
        const drop = now + 0.048;
        this.synthTone(drop, 0.3, 142, 34, 0.72, "sine", 0.002);
        this.synthTone(drop, 0.22, 84, 28, 0.4, "triangle", 0.003);
        this.sweepNoise(drop, 0.26, 2100, 380, 0.75, 0.62, "bandpass", 0.003);
        this.sweepNoise(drop + 0.012, 0.14, 4800, 1900, 0.9, 0.36, "highpass", 0.002);
        this.synthTone(drop + 0.055, 0.46, 987.77, 962, 0.16, "sine", 0.005);
        this.synthTone(drop + 0.058, 0.32, 1479.98, 1455, 0.1, "triangle", 0.005);
        break;
      }

      case "rocket": {
        // Dual rising paper-rip whistle -> 80ms hit-stop -> twin bass hammers + P5 noir tension chord
        this.sweepNoise(now, 0.11, 680, 5200, 2.1, 0.38, "bandpass", 0.008);
        this.synthTone(now, 0.095, 310, 1180, 0.16, "sawtooth", 0.006);
        this.synthTone(now + 0.018, 0.08, 465, 1640, 0.12, "triangle", 0.006);

        const slam1 = now + 0.08;
        this.synthTone(slam1, 0.34, 158, 30, 0.78, "sine", 0.002);
        this.sweepNoise(slam1, 0.34, 2600, 320, 0.68, 0.68, "bandpass", 0.003);
        this.sweepNoise(slam1 + 0.01, 0.18, 5200, 1600, 0.85, 0.42, "highpass", 0.002);

        const slam2 = now + 0.165;
        this.synthTone(slam2, 0.38, 134, 28, 0.68, "sine", 0.002);
        this.sweepNoise(slam2, 0.28, 1900, 280, 0.72, 0.54, "bandpass", 0.003);

        // Persona-style high-tension minor-major7 stinger chord
        const chordAt = now + 0.12;
        for (const freq of [523.25, 622.25, 739.99, 987.77]) {
          this.synthTone(chordAt, 0.52, freq, freq * 0.992, 0.11, "triangle", 0.006);
        }
        break;
      }

      case "straight": {
        // Rapid ascending pentatonic cardstock flick arpeggio
        const notes = [587.33, 659.25, 783.99, 880, 1046.5, 1174.66];
        notes.forEach((freq, idx) => {
          const t = now + idx * 0.036;
          this.sweepNoise(t, 0.045, 2200 + idx * 450, 4200, 1.4, 0.22, "bandpass", 0.002);
          this.synthTone(t, 0.14, freq, freq * 1.01, 0.15, "triangle", 0.003);
        });
        break;
      }

      case "harp": {
        // David's step-straight crisp plucked harp chord in airy wide intervals
        const strings = [523.25, 659.25, 880, 1046.5, 1318.51];
        strings.forEach((freq, idx) => {
          const t = now + idx * 0.046;
          this.synthTone(t, 0.46, freq, freq * 0.998, 0.17, "triangle", 0.002);
          this.synthTone(t, 0.26, freq * 2, freq * 1.995, 0.075, "sine", 0.002);
          this.sweepNoise(t, 0.032, 3600 + idx * 320, 2400, 2.2, 0.11, "bandpass", 0.001);
        });
        break;
      }

      case "plane": {
        // Bandpass Doppler air swoosh + crisp folded paper wing flutter
        if (!this.context || !this.output || !this.noise) break;
        const src = this.context.createBufferSource();
        src.buffer = this.noise;
        const filter = this.context.createBiquadFilter();
        filter.type = "bandpass";
        filter.Q.value = 2.3;
        filter.frequency.setValueAtTime(340, now);
        filter.frequency.exponentialRampToValueAtTime(2400, now + 0.21);
        filter.frequency.exponentialRampToValueAtTime(480, now + 0.54);
        const env = this.context.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.46, now + 0.18);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);
        src.connect(filter).connect(env).connect(this.output);
        src.start(now);
        src.stop(now + 0.58);
        src.onended = () => env.disconnect();

        this.sweepNoise(now + 0.06, 0.09, 3200, 1800, 1.5, 0.2, "highpass", 0.004);
        this.sweepNoise(now + 0.17, 0.11, 4100, 1500, 1.4, 0.24, "highpass", 0.004);
        this.synthTone(now + 0.04, 0.34, 420, 210, 0.1, "sine", 0.05);
        break;
      }

      case "cutin": {
        // P5 razor-sharp paper whip-slash + rimshot snap + stylish metallic chime
        this.sweepNoise(now, 0.095, 2400, 6800, 1.5, 0.5, "highpass", 0.002);
        this.synthTone(now + 0.01, 0.075, 460, 125, 0.44, "triangle", 0.002);
        this.sweepNoise(now + 0.012, 0.07, 1950, 1100, 2.1, 0.48, "bandpass", 0.002);
        this.synthTone(now + 0.025, 0.2, 1567.98, 1550, 0.13, "sine", 0.003);
        this.synthTone(now + 0.032, 0.18, 2093, 2070, 0.07, "triangle", 0.003);
        break;
      }

      case "pass": {
        // Crisp muted cardstock palm-slap / stamp onto table
        this.sweepNoise(now, 0.07, 1050, 480, 0.9, 0.5, "lowpass", 0.002);
        this.synthTone(now, 0.08, 215, 88, 0.36, "sine", 0.002);
        this.sweepNoise(now + 0.014, 0.045, 2900, 1600, 1.2, 0.2, "bandpass", 0.002);
        break;
      }

      case "stamp": {
        // Heavy imperial wax-seal / high-bid cardstock thud
        this.synthTone(now, 0.17, 178, 54, 0.58, "sine", 0.002);
        this.sweepNoise(now, 0.09, 1400, 520, 0.85, 0.46, "bandpass", 0.002);
        this.sweepNoise(now + 0.026, 0.06, 3600, 1900, 1.2, 0.22, "bandpass", 0.002);
        break;
      }
    }
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    this.unlock();
    if (this.output) this.output.gain.value = this.enabled ? 0.5 : 0;
    if (this.enabled) this.play("bell");
    return this.enabled;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }
}

export const PaperSound = new PaperSoundEngine();
