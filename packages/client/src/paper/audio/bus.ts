import {
  clampVolume,
  DEFAULT_AUDIO_PREFERENCES,
  loadAudioPreferences,
  saveAudioPreferences,
} from "./logic.js";
import type { AudioPreferences, AudioSeat, AudioTrack } from "./types.js";

const SEAT_PAN: Readonly<Record<AudioSeat, number>> = {
  left: -0.52,
  player: 0,
  right: 0.52,
  center: 0,
};

const TRACK_WET: Readonly<Record<AudioTrack, number>> = {
  sfx: 0.06,
  ui: 0.03,
  stinger: 0.12,
  bgm: 0.22,
};

export interface VoiceRoute {
  readonly panner: StereoPannerNode;
  readonly disconnect: () => void;
}

export class AudioBusSystem {
  readonly masterGain: GainNode;
  readonly compressor: DynamicsCompressorNode;
  readonly limiter: WaveShaperNode;
  readonly convolver: ConvolverNode;
  readonly reverbReturn: GainNode;
  readonly bgmFilter: BiquadFilterNode;
  readonly trackInputs: Readonly<Record<AudioTrack, GainNode>>;
  readonly trackSends: Readonly<Record<AudioTrack, GainNode>>;

  private preferences: AudioPreferences;

  constructor(readonly context: AudioContext) {
    this.preferences = loadAudioPreferences();
    this.masterGain = context.createGain();
    this.compressor = context.createDynamicsCompressor();
    this.limiter = context.createWaveShaper();
    this.convolver = context.createConvolver();
    this.reverbReturn = context.createGain();
    this.bgmFilter = context.createBiquadFilter();

    this.trackInputs = {
      sfx: context.createGain(),
      ui: context.createGain(),
      stinger: context.createGain(),
      bgm: context.createGain(),
    };
    this.trackSends = {
      sfx: context.createGain(),
      ui: context.createGain(),
      stinger: context.createGain(),
      bgm: context.createGain(),
    };

    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.16;
    this.limiter.curve = createSoftLimiterCurve();
    this.limiter.oversample = "2x";
    this.convolver.buffer = createTheatreImpulse(context);
    this.reverbReturn.gain.value = 0.42;
    this.bgmFilter.type = "lowpass";
    this.bgmFilter.frequency.value = 4200;
    this.bgmFilter.Q.value = 0.48;

    this.masterGain.connect(this.compressor);
    this.compressor.connect(this.limiter);
    this.limiter.connect(context.destination);
    this.reverbReturn.connect(this.masterGain);
    this.bgmFilter.connect(this.trackInputs.bgm);

    for (const track of ["sfx", "ui", "stinger"] as const) {
      this.trackInputs[track].connect(this.masterGain);
    }
    this.trackInputs.bgm.connect(this.masterGain);

    for (const track of ["sfx", "ui", "stinger", "bgm"] as const) {
      this.trackSends[track].connect(this.convolver);
    }
    this.convolver.connect(this.reverbReturn);
    this.applyPreferences();
  }

  get currentPreferences(): AudioPreferences {
    return {
      ...this.preferences,
      tracks: {
        sfx: { ...this.preferences.tracks.sfx },
        ui: { ...this.preferences.tracks.ui },
        stinger: { ...this.preferences.tracks.stinger },
        bgm: { ...this.preferences.tracks.bgm },
      },
    };
  }

  createVoiceRoute(track: AudioTrack, seat: AudioSeat, wet = TRACK_WET[track]): VoiceRoute {
    const panner = this.context.createStereoPanner();
    panner.pan.value = SEAT_PAN[seat];
    if (track === "bgm") {
      panner.connect(this.bgmFilter);
    } else {
      panner.connect(this.trackInputs[track]);
    }
    const send = this.context.createGain();
    send.gain.value = Math.max(0, Math.min(0.35, wet));
    panner.connect(send);
    send.connect(this.trackSends[track]);
    return {
      panner,
      disconnect: () => {
        panner.disconnect();
        send.disconnect();
      },
    };
  }

  setMasterVolume(volume: number): void {
    this.preferences = { ...this.preferences, masterVolume: clampVolume(volume) };
    this.applyPreferences();
    this.persist();
  }

  setTrackVolume(track: AudioTrack, volume: number): void {
    this.preferences = {
      ...this.preferences,
      tracks: {
        ...this.preferences.tracks,
        [track]: { ...this.preferences.tracks[track], volume: clampVolume(volume) },
      },
    };
    this.applyPreferences();
    this.persist();
  }

  setMasterMuted(muted: boolean): void {
    this.preferences = { ...this.preferences, masterMuted: muted };
    this.applyPreferences();
    this.persist();
  }

  toggleMasterMuted(): boolean {
    const muted = !this.preferences.masterMuted;
    this.setMasterMuted(muted);
    return !muted;
  }

  setTrackMuted(track: AudioTrack, muted: boolean): void {
    this.preferences = {
      ...this.preferences,
      tracks: {
        ...this.preferences.tracks,
        [track]: { ...this.preferences.tracks[track], muted },
      },
    };
    this.applyPreferences();
    this.persist();
  }

  toggleTrackMuted(track: AudioTrack): boolean {
    const muted = !this.preferences.tracks[track].muted;
    this.setTrackMuted(track, muted);
    return muted;
  }

  rampBgmVisibility(visible: boolean, duration = 0.3): void {
    const track = this.preferences.tracks.bgm;
    const gain = track.muted ? 0 : track.volume;
    rampParam(
      this.trackInputs.bgm.gain,
      visible && !this.preferences.masterMuted ? gain : 0,
      this.context.currentTime,
      duration,
    );
    rampParam(
      this.trackSends.bgm.gain,
      visible && !this.preferences.masterMuted ? gain : 0,
      this.context.currentTime,
      duration,
    );
  }

  setBgmMood(mood: "lobby" | "table" | "tension"): void {
    const cutoff = mood === "lobby" ? 2500 : mood === "tension" ? 7200 : 4400;
    rampParam(this.bgmFilter.frequency, cutoff, this.context.currentTime, 0.72);
  }

  private applyPreferences(): void {
    const now = this.context.currentTime;
    const masterVolume = this.preferences.masterMuted ? 0 : this.preferences.masterVolume;
    rampParam(this.masterGain.gain, masterVolume, now, 0.025);

    for (const track of ["sfx", "ui", "stinger", "bgm"] as const) {
      const preference = this.preferences.tracks[track];
      const baseVolume = preference.muted ? 0 : preference.volume;
      const effectiveVolume = track === "bgm" && document.hidden ? 0 : baseVolume;
      rampParam(this.trackInputs[track].gain, effectiveVolume, now, 0.025);
      rampParam(this.trackSends[track].gain, effectiveVolume, now, 0.025);
    }
  }

  private persist(): void {
    saveAudioPreferences(this.preferences);
  }
}

function rampParam(param: AudioParam, value: number, now: number, duration: number): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(value, now + duration);
}

function createSoftLimiterCurve(): Float32Array<ArrayBuffer> {
  const sampleCount = 4096;
  const curve = new Float32Array(sampleCount);
  for (let index = 0; index < sampleCount; index += 1) {
    const input = (index / (sampleCount - 1)) * 2 - 1;
    curve[index] = Math.tanh(input * 1.45) / Math.tanh(1.45);
  }
  return curve;
}

function createTheatreImpulse(context: AudioContext): AudioBuffer {
  const duration = 0.21;
  const length = Math.max(1, Math.floor(context.sampleRate * duration));
  const impulse = context.createBuffer(2, length, context.sampleRate);
  let seed = 0x27d4eb2d;
  for (let channel = 0; channel < 2; channel += 1) {
    const samples = impulse.getChannelData(channel);
    let lowPass = 0;
    for (let index = 0; index < length; index += 1) {
      const time = index / context.sampleRate;
      const random = nextNoiseValue(seed);
      seed = random.seed;
      const highDamping = Math.exp(-time * (channel === 0 ? 10.8 : 11.6));
      const lowDamping = Math.exp(-time * 6.2);
      lowPass = lowPass * 0.94 + random.value * 0.06;
      const earlyReflection =
        index === Math.round(context.sampleRate * 0.007) ||
        index === Math.round(context.sampleRate * 0.013) ||
        index === Math.round(context.sampleRate * 0.021)
          ? 0.16
          : 0;
      samples[index] =
        random.value * highDamping * 0.13 +
        lowPass * lowDamping * 0.18 +
        earlyReflection * (channel === 0 ? 1 : 0.82);
    }
  }
  return impulse;
}

function nextNoiseValue(seed: number): { readonly seed: number; readonly value: number } {
  let next = seed >>> 0;
  next ^= next << 13;
  next ^= next >>> 17;
  next ^= next << 5;
  return { seed: next >>> 0, value: (next / 0xffffffff) * 2 - 1 };
}
