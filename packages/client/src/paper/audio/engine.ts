import type { CharacterId, ComboKind } from "@skill-poker/game-core";
import { CueArbiter, type CueRequest } from "./arbiter.js";
import { AudioBusSystem } from "./bus.js";
import { BgmScheduler } from "./bgmScheduler.js";
import {
  clampVolume,
  CUE_PRIORITY,
  DEFAULT_AUDIO_PREFERENCES,
  loadAudioPreferences,
  roundRobinIndex,
  saveAudioPreferences,
  selectionPitchRatio,
} from "./logic.js";
import { SampleLoader } from "./sampleLoader.js";
import { SynthBank } from "./synthBank.js";
import type {
  AudioAssetKey,
  AudioEngineDiagnostics,
  AudioSeat,
  AudioTrack,
  BgmMood,
  PaperSoundName,
  PaperSoundOptions,
  PhysicalTexture,
} from "./types.js";

type HeroCue = CharacterId;

interface ExternalBgmVoice {
  readonly buffer: AudioBuffer;
  readonly mood: BgmMood;
  readonly source: AudioBufferSourceNode;
  readonly envelope: GainNode;
}

const HERO_CUES: Readonly<Record<HeroCue, true>> = {
  caesar: true,
  lahire: true,
  h_k_charles: true,
  c_k_alexandre: true,
  d_j_hector: true,
  s_j_ogier: true,
  s_k_david: true,
  c_q_argine: true,
  d_q_rachel: true,
  c_j_lancelot: true,
  s_q_pallas: true,
  h_q_judith: true,
  joker_red: true,
  joker_black: true,
};

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51] as const;
export class PaperSoundEngine {
  private context: AudioContext | null = null;
  private buses: AudioBusSystem | null = null;
  private synthBank: SynthBank | null = null;
  private sampleLoader: SampleLoader | null = null;
  private bgmScheduler: BgmScheduler | null = null;
  private readonly arbiter = new CueArbiter<PaperSoundOptions>((request) =>
    this.dispatch(request),
  );
  private readonly lastVariant = new Map<PhysicalTexture, number>();
  private readonly externalLastVariant = new Map<PaperSoundName, number>();
  private readonly reversedBuffers = new WeakMap<AudioBuffer, AudioBuffer>();
  private externalBgmVoice: ExternalBgmVoice | null = null;
  private mood: BgmMood = "lobby";
  private initialPreferences = loadAudioPreferences();
  private activeVoices = 0;
  private randomState = 0x6d2b79f5;
  private lastHoverAt = -1;
  private visibilityTimer: number | null = null;
  private visibilityListenerBound = false;

  unlock = (): void => {
    if (typeof window === "undefined" || typeof window.AudioContext === "undefined") return;
    if (!this.context) this.createContext();
    const context = this.context;
    if (!context) return;
    if (context.state === "suspended") {
      void context.resume().then(() => this.onContextRunning()).catch(() => {});
    } else if (context.state === "running") {
      this.onContextRunning();
    }
  };

  get isEnabled(): boolean {
    return !(this.buses?.currentPreferences.masterMuted ?? this.initialPreferences.masterMuted);
  }

  get audioState(): AudioContextState | "unavailable" {
    return this.context?.state ?? "unavailable";
  }

  play(name: PaperSoundName, options: PaperSoundOptions = {}, priority?: number): void {
    if (!this.isEnabled) return;
    if (name === "card_hover" && this.context) {
      const now = this.context.currentTime;
      if (this.lastHoverAt >= 0 && now - this.lastHoverAt < 0.055) return;
      this.lastHoverAt = now;
    }
    this.arbiter.request(name, options, priority);
  }

  toggle(): boolean {
    this.unlock();
    const enabled = this.buses?.toggleMasterMuted() ?? true;
    if (enabled) {
      this.onContextRunning();
      this.play("bell");
    } else {
      this.bgmScheduler?.stop();
      this.stopExternalBgmLoop(0.025);
    }
    return enabled;
  }

  setVolume(track: "master" | AudioTrack, volume: number): void {
    const clamped = clampVolume(volume);
    if (this.buses) {
      if (track === "master") this.buses.setMasterVolume(clamped);
      else this.buses.setTrackVolume(track, clamped);
      this.initialPreferences = this.buses.currentPreferences;
      return;
    }
    this.initialPreferences =
      track === "master"
        ? { ...this.initialPreferences, masterVolume: clamped }
        : {
            ...this.initialPreferences,
            tracks: {
              ...this.initialPreferences.tracks,
              [track]: { ...this.initialPreferences.tracks[track], volume: clamped },
            },
          };
    saveAudioPreferences(this.initialPreferences);
  }

  setEffectsVolume(volume: number): void {
    const sfxVolume = clampVolume(volume);
    const defaultSfx = DEFAULT_AUDIO_PREFERENCES.tracks.sfx.volume;
    const stingerRatio = DEFAULT_AUDIO_PREFERENCES.tracks.stinger.volume / defaultSfx;
    const uiRatio = DEFAULT_AUDIO_PREFERENCES.tracks.ui.volume / defaultSfx;
    this.setVolume("sfx", sfxVolume);
    this.setVolume("stinger", clampVolume(sfxVolume * stingerRatio));
    this.setVolume("ui", clampVolume(sfxVolume * uiRatio));
  }

  toggleBgmMuted(): boolean {
    const muted = this.buses
      ? this.buses.toggleTrackMuted("bgm")
      : !this.initialPreferences.tracks.bgm.muted;
    if (this.buses) {
      this.initialPreferences = this.buses.currentPreferences;
    } else {
      this.initialPreferences = {
        ...this.initialPreferences,
        tracks: {
          ...this.initialPreferences.tracks,
          bgm: { ...this.initialPreferences.tracks.bgm, muted },
        },
      };
      saveAudioPreferences(this.initialPreferences);
    }
    if (muted) {
      this.bgmScheduler?.stop();
      this.stopExternalBgmLoop(0.025);
    } else {
      this.syncBgmSource();
    }
    return muted;
  }

  setBgmMuted(muted: boolean): void {
    if (this.buses) {
      this.buses.setTrackMuted("bgm", muted);
      this.initialPreferences = this.buses.currentPreferences;
    } else {
      this.initialPreferences = {
        ...this.initialPreferences,
        tracks: {
          ...this.initialPreferences.tracks,
          bgm: { ...this.initialPreferences.tracks.bgm, muted },
        },
      };
      saveAudioPreferences(this.initialPreferences);
    }
    if (muted) {
      this.bgmScheduler?.stop();
      this.stopExternalBgmLoop(0.025);
    } else {
      this.syncBgmSource();
    }
  }

  setBgmMood(mood: BgmMood): void {
    this.mood = mood;
    this.bgmScheduler?.setMood(mood);
    this.buses?.setBgmMood(mood);
    this.syncBgmSource();
  }

  updateGameState(state: {
    readonly phase: string;
    readonly multiplier: number;
    readonly handCounts: readonly number[];
    readonly revolutionActive: boolean;
    readonly responseWindowActive: boolean;
  }): void {
    const tense =
      state.handCounts.some((count) => count <= 3) ||
      state.multiplier >= 8 ||
      state.revolutionActive ||
      state.responseWindowActive;
    const mood: BgmMood =
      state.phase === "character_select" ? "lobby" : tense ? "tension" : "table";
    if (mood !== this.mood) this.setBgmMood(mood);
  }

  playDealSequence(count = 10, seat: AudioSeat = "player"): void {
    this.play("deal", { cardCount: Math.max(8, Math.min(12, Math.trunc(count))), seat });
  }

  playCardSelection(selected: boolean, selectedCount: number, seat: AudioSeat = "player"): void {
    this.play(selected ? "card_select" : "card_deselect", { selectedCount, seat });
  }

  playCardPlay(
    comboKind: ComboKind,
    cardCount: number,
    seat: AudioSeat,
    coversTableCard: boolean,
  ): void {
    const priority =
      comboKind === "four_two_singles" || comboKind === "four_two_pairs" ? 68 : undefined;
    this.play("card_play", {
      comboKind,
      cardCount,
      seat,
      coversTableCard,
    }, priority);
  }

  playBid(bid: number, seat: AudioSeat): void {
    const cue: PaperSoundName = bid >= 3 ? "bid_3" : bid === 2 ? "bid_2" : bid === 1 ? "bid_1" : "bid_0";
    this.play(cue, { seat, intensity: Math.max(0.35, Math.min(1.2, bid / 3)) });
  }

  playHeroStinger(characterId: CharacterId, seat: AudioSeat = "center", intensity = 1): void {
    if (!isHeroCue(characterId)) return;
    this.play("hero_stinger", { characterId, seat, intensity }, CUE_PRIORITY.hero_stinger);
  }

  playCaesarHesitation(seat: AudioSeat): void {
    if (!this.context || !this.buses || !this.isEnabled) return;
    const time = this.context.currentTime + 0.01;
    this.playTexture("scissors", "stinger", seat, 0.22, time, false, 0.86);
    this.playTexture("scissors", "stinger", seat, 0.13, time + 0.19, false, 0.72);
    this.playTone(time + 0.31, 0.14, 1760, 1710, 0.055, "sine", "stinger", seat, 0.17);
  }

  playLowCardAlert(seat: AudioSeat, remaining: 1 | 2): void {
    this.play("low_card_alert", { seat, cardCount: remaining });
  }

  playRoundSettlement(won: boolean, seat: AudioSeat = "center"): void {
    this.play(won ? "round_win" : "round_loss", { seat, intensity: 1 });
  }

  getDiagnostics(): AudioEngineDiagnostics {
    const preferences = this.buses?.currentPreferences ?? this.initialPreferences;
    return {
      state: this.context?.state ?? "unavailable",
      activeVoices: this.activeVoices,
      mood: this.mood,
      masterMuted: preferences.masterMuted,
      preferences,
      registeredSamples: this.sampleLoader?.registeredCount ?? 0,
      loadedSamples: this.sampleLoader?.loadedCount ?? 0,
    };
  }

  private createContext(): void {
    try {
      const context = new AudioContext();
      this.context = context;
      this.buses = new AudioBusSystem(context);
      this.initialPreferences = this.buses.currentPreferences;
      this.synthBank = new SynthBank(context);
      this.sampleLoader = new SampleLoader(context);
      this.bgmScheduler = new BgmScheduler(context, {
        playBass: (frequency, time, mood) => this.playPluck(frequency, time, mood),
        playChord: (frequencies, time, mood) => this.playBgmChord(frequencies, time, mood),
        playBrush: (time, mood, accent) => this.playBgmBrush(time, mood, accent),
      });
      this.bgmScheduler.setMood(this.mood);
      this.buses.setBgmMood(this.mood);
      void this.synthBank.prepare().catch(() => {});
      void this.sampleLoader
        .loadRegisteredSamples()
        .then(() => this.syncBgmSource())
        .catch(() => {});
      this.bindVisibility();
    } catch {
      this.context = null;
      this.buses = null;
      this.synthBank = null;
      this.sampleLoader = null;
      this.bgmScheduler = null;
    }
  }

  private bindVisibility(): void {
    if (this.visibilityListenerBound) return;
    this.visibilityListenerBound = true;
    document.addEventListener("visibilitychange", () => this.onVisibilityChange());
  }

  private onVisibilityChange(): void {
    const context = this.context;
    const buses = this.buses;
    if (!context || !buses) return;
    if (this.visibilityTimer !== null) window.clearTimeout(this.visibilityTimer);
    this.visibilityTimer = null;

    if (document.hidden) {
      buses.rampBgmVisibility(false, 0.3);
      this.visibilityTimer = window.setTimeout(() => {
        this.bgmScheduler?.stop();
        this.stopExternalBgmLoop(0.025);
        if (context.state === "running") void context.suspend().catch(() => {});
        this.visibilityTimer = null;
      }, 300);
      return;
    }

    void context.resume().then(() => {
      buses.rampBgmVisibility(true, 0.72);
      this.syncBgmSource();
    }).catch(() => {});
  }

  private onContextRunning(): void {
    if (!this.context || !this.buses) return;
    if (
      this.context.state === "running" &&
      !this.buses.currentPreferences.masterMuted &&
      !this.buses.currentPreferences.tracks.bgm.muted &&
      !document.hidden
    ) {
      this.syncBgmSource();
    }
  }

  private syncBgmSource(): void {
    const context = this.context;
    const buses = this.buses;
    const loader = this.sampleLoader;
    const scheduler = this.bgmScheduler;
    if (!context || !buses || !loader || !scheduler) return;

    const preferences = buses.currentPreferences;
    if (
      context.state !== "running" ||
      document.hidden ||
      preferences.masterMuted ||
      preferences.tracks.bgm.muted
    ) {
      scheduler.stop();
      this.stopExternalBgmLoop(0.025);
      return;
    }

    const moodBuffer = loader.get(bgmAssetKey(this.mood))[0];
    const sharedBuffer = loader.get("bgm_loop")[0];
    const selectedBuffer = moodBuffer ?? sharedBuffer;
    if (selectedBuffer) {
      scheduler.stop();
      if (this.externalBgmVoice?.buffer === selectedBuffer) return;
      this.startExternalBgmLoop(selectedBuffer, this.mood);
      return;
    }

    this.stopExternalBgmLoop(0.35);
    scheduler.setMood(this.mood);
    scheduler.start();
  }

  private startExternalBgmLoop(buffer: AudioBuffer, mood: BgmMood): void {
    const context = this.context;
    const buses = this.buses;
    if (!context || !buses) return;
    this.stopExternalBgmLoop(0.42);

    const source = context.createBufferSource();
    const envelope = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    envelope.gain.setValueAtTime(0.0001, context.currentTime);
    envelope.gain.linearRampToValueAtTime(0.62, context.currentTime + 0.42);
    source.connect(envelope);
    const route = buses.createVoiceRoute("bgm", "center", 0.22);
    envelope.connect(route.panner);

    const voice: ExternalBgmVoice = { buffer, mood, source, envelope };
    this.externalBgmVoice = voice;
    this.trackVoice(source, [envelope], route, Number.POSITIVE_INFINITY, () => {
      if (this.externalBgmVoice === voice) this.externalBgmVoice = null;
    });
    source.start(context.currentTime);
  }

  private stopExternalBgmLoop(duration: number): void {
    const context = this.context;
    const voice = this.externalBgmVoice;
    if (!context || !voice) return;
    this.externalBgmVoice = null;
    const now = context.currentTime;
    const fadeDuration = Math.max(0.008, duration);
    voice.envelope.gain.cancelScheduledValues(now);
    voice.envelope.gain.setValueAtTime(voice.envelope.gain.value, now);
    voice.envelope.gain.linearRampToValueAtTime(0.0001, now + fadeDuration);
    try {
      voice.source.stop(now + fadeDuration + 0.01);
    } catch {
      // A loop may already have ended while its fade was being scheduled.
    }
  }

  private dispatch(request: CueRequest<PaperSoundOptions>): void {
    if (!this.context || !this.buses || this.context.state !== "running" || !this.isEnabled) return;
    const { name, options } = request;
    const seat = options.seat ?? "center";
    const now = this.context.currentTime + 0.012;
    if (this.playRegisteredCue(name, options, seat, now)) return;

    switch (name) {
      case "bell":
        this.playModal([1244, 1864, 2490], now, 0.5, 0.095, "stinger", seat, 0.22);
        return;
      case "cut":
        this.playTexture("scissors", "sfx", seat, 0.64, now, false, 0.13);
        this.playTexture("scissors", "sfx", seat, 0.5, now + 0.047, false, 0.13);
        this.playModal([1740, 2620, 4510], now + 0.052, 0.15, 0.037, "sfx", seat, 0.13);
        return;
      case "slam":
      case "stamp":
        this.playTexture("waxSeal", "sfx", seat, name === "slam" ? 0.82 : 0.74, now, false, 0.13);
        this.playTexture("cardFlick", "sfx", seat, 0.26, now + 0.026, false, 0.1);
        return;
      case "riffle":
      case "slide":
        this.playTexture(name === "riffle" ? "feltSlide" : "cardFlick", "sfx", seat, 0.44, now, false, 0.1);
        return;
      case "card_hover":
        this.playTexture("cardFlick", "ui", seat, 0.12, now, false, 0.08);
        return;
      case "card_select":
      case "card_deselect": {
        const pitch = selectionPitchRatio(options.selectedCount ?? 1, name === "card_deselect");
        const basePitch = name === "card_select" ? 1 : 0.9;
        this.playTexture(
          "cardFlick",
          "sfx",
          seat,
          0.35,
          now,
          false,
          0.11,
          pitch * basePitch,
        );
        const note = PENTATONIC[Math.max(0, Math.min(PENTATONIC.length - 1, (options.selectedCount ?? 1) - 1))] ?? 523.25;
        this.playTone(now, 0.12, name === "card_select" ? note : note * 0.78, note * 0.995, 0.042, "triangle", "ui", seat, 0.12);
        return;
      }
      case "ui_tap":
        this.playTexture("cardFlick", "ui", seat, 0.3, now, false, 0.08);
        return;
      case "ui_tab":
        this.playTexture("feltSlide", "ui", seat, 0.23, now, false, 0.08);
        return;
      case "ui_invalid":
        this.playTexture("woodTap", "ui", seat, 0.33, now, false, 0.1);
        this.playTexture("woodTap", "ui", seat, 0.27, now + 0.105, false, 0.1);
        return;
      case "ui_warn":
        this.playTexture("woodTap", "ui", seat, 0.34, now, false, 0.11);
        return;
      case "deal":
        this.playDealVoices(options.cardCount ?? 10, seat, now);
        return;
      case "card_play":
        this.playCardPlayVoices(options, now);
        return;
      case "paper_cover":
        this.playTexture("cardFlick", "sfx", seat, 0.24, now, false, 0.11, 1.22);
        return;
      case "bid_0":
      case "bid_1":
      case "bid_2":
      case "bid_3":
        this.playBidVoices(name, seat, now, options.intensity ?? 0.7);
        return;
      case "landlord_fanfare":
        this.duckBgm();
        this.playBrass([392, 523.25, 659.25, 783.99], now, seat, 0.16);
        this.playModal([1046.5, 1318.51, 1567.98], now + 0.12, 0.56, 0.055, "stinger", seat, 0.24);
        this.playTexture("ceramic", "stinger", seat, 0.3, now + 0.25, false, 0.24);
        return;
      case "multiplier_surge": {
        const force = Math.min(1.45, 1 + Math.log2(Math.max(1, options.multiplier ?? 1)) * 0.08);
        this.duckBgm(0.34);
        this.playTexture("ceramic", "stinger", seat, 0.32 * force, now, false, 0.22);
        this.playTexture("ceramic", "stinger", seat, 0.27 * force, now + 0.08, false, 0.22, 1.13);
        this.playModal([659.25, 783.99, 987.77], now + 0.05, 0.4, 0.05 * force, "stinger", seat, 0.22);
        return;
      }
      case "straight":
      case "combo_straight":
      case "harp":
        this.playStraightSequence(now, seat, options.cardCount ?? 6, name === "harp");
        return;
      case "plane":
      case "combo_airplane":
        this.playAirplaneSound(now, options);
        return;
      case "bomb":
      case "combo_bomb":
        this.playBombSound(now, options.multiplier ?? 1, seat);
        return;
      case "rocket":
      case "combo_rocket":
        this.playRocketSound(now, seat);
        return;
      case "cutin":
        this.playTexture("paperTear", "stinger", seat, 0.3, now, false, 0.18);
        this.playModal([783.99, 987.77], now + 0.018, 0.18, 0.045, "stinger", seat, 0.18);
        this.duckBgm();
        return;
      case "pass":
        this.playTexture("woodTap", "sfx", seat, 0.48, now, false, 0.1);
        this.playTone(now, 0.1, 215, 88, 0.12, "sine", "sfx", seat, 0.1);
        return;
      case "low_card_alert":
        this.playModal([1046.5, 1318.51], now, 0.46, 0.06, "stinger", seat, 0.22);
        if (options.cardCount === 1) this.playTone(now + 0.17, 0.36, 1567.98, 1555, 0.065, "sine", "stinger", seat, 0.22);
        return;
      case "countdown":
        this.playTexture("woodTap", "ui", seat, 0.22, now, false, 0.1);
        this.playTone(now, 0.12, 132, 94, 0.07, "sine", "ui", seat, 0.1);
        return;
      case "round_win":
        this.duckBgm();
        this.playBrass([392, 493.88, 587.33, 783.99], now, seat, 0.2);
        this.playPluckSequence([523.25, 659.25, 783.99, 1046.5, 1318.51], now + 0.11, seat, 0.18, 0.075);
        this.playTexture("ceramic", "stinger", seat, 0.36, now + 0.76, false, 0.24);
        return;
      case "round_loss":
        this.duckBgm();
        this.playPluckSequence([392, 369.99, 349.23, 311.13], now, seat, 0.22, 0.062);
        this.playTexture("cardFlick", "sfx", seat, 0.32, now + 0.95, false, 0.11, 0.78);
        return;
      case "hero_stinger":
        if (options.characterId && isHeroCue(options.characterId)) {
          this.playHeroSignature(options.characterId, now, seat, options.intensity ?? 1);
        }
        this.duckBgm();
        return;
    }
  }

  private playDealVoices(count: number, seat: AudioSeat, now: number): void {
    const safeCount = Math.max(8, Math.min(12, Math.trunc(count)));
    this.playTexture("feltSlide", "sfx", seat, 0.28, now, false, 0.1);
    for (let index = 0; index < safeCount; index += 1) {
      const time = now + 0.07 + index * 0.043;
      const pitch = 0.92 + index * 0.018;
      this.playTexture("cardFlick", "sfx", seat, 0.27, time, false, 0.1, pitch);
      if (index % 3 === 2) {
        const frequency = PENTATONIC[Math.min(PENTATONIC.length - 1, index)] ?? 783.99;
        this.playTone(time, 0.07, frequency, frequency * 0.985, 0.025, "triangle", "sfx", seat, 0.1);
      }
    }
  }

  private playCardPlayVoices(options: PaperSoundOptions, now: number): void {
    const seat = options.seat ?? "center";
    const count = Math.max(1, options.cardCount ?? 1);
    if (count === 1) {
      this.playTexture("cardFlick", "sfx", seat, 0.43, now, false, 0.12);
    } else if (count === 2) {
      this.playTexture("woodTap", "sfx", seat, 0.42, now, false, 0.13);
      this.playTexture("cardFlick", "sfx", seat, 0.25, now + 0.018, false, 0.12, 1.12);
    } else if (count < 5) {
      this.playTexture("waxSeal", "sfx", seat, 0.56, now, false, 0.13);
      this.playTexture("cardFlick", "sfx", seat, 0.21, now + 0.028, false, 0.12);
    } else {
      this.playTexture("waxSeal", "sfx", seat, 0.68, now, false, 0.14);
      this.playTexture("woodTap", "sfx", seat, 0.33, now + 0.035, false, 0.13);
    }

    if (options.coversTableCard) {
      this.playTexture("cardFlick", "sfx", seat, 0.1, now + 0.024, false, 0.1, 1.32);
    }

    if (
      options.comboKind === "straight" ||
      options.comboKind === "double_straight"
    ) {
      this.playStraightSequence(now + 0.04, seat, count, false);
    } else if (
      options.comboKind === "airplane" ||
      options.comboKind === "airplane_single" ||
      options.comboKind === "airplane_pair"
    ) {
      this.playAirplaneSound(now + 0.035, options);
    }
  }

  private playBidVoices(
    cue: "bid_0" | "bid_1" | "bid_2" | "bid_3",
    seat: AudioSeat,
    now: number,
    intensity: number,
  ): void {
    if (cue === "bid_0") {
      this.playTexture("woodTap", "sfx", seat, 0.27, now, false, 0.12);
      return;
    }
    const step = cue === "bid_1" ? 0 : cue === "bid_2" ? 1 : 2;
    const notes = [392, 493.88, 587.33] as const;
    const frequency = notes[step] ?? 392;
    this.playTexture("cardFlick", "sfx", seat, 0.26 + intensity * 0.08, now, false, 0.14);
    this.playModal([frequency, frequency * 1.25, frequency * 1.5], now + 0.014, 0.19, 0.045, "stinger", seat, 0.17);
  }

  private playStraightSequence(now: number, seat: AudioSeat, cardCount: number, harp: boolean): void {
    const noteCount = Math.max(3, Math.min(12, cardCount));
    const duration = harp ? 0.46 : 0.13;
    const pluckTrack: AudioTrack = harp ? "stinger" : "sfx";
    for (let index = 0; index < noteCount; index += 1) {
      const note = PENTATONIC[Math.min(PENTATONIC.length - 1, index)] ?? 1318.51;
      const time = now + index * (harp ? 0.046 : 0.036);
      this.playPluck(note, time, this.mood, seat, harp ? 0.12 : 0.07, duration, pluckTrack);
      this.playTexture("cardFlick", "sfx", seat, 0.12, time, false, 0.13, 0.88 + index * 0.035);
    }
  }

  private playAirplaneSound(now: number, options: PaperSoundOptions): void {
    const fromSeat = options.fromSeat ?? options.seat ?? "left";
    const toSeat = options.toSeat ?? oppositeSeat(fromSeat);
    const fromPan = seatPan(fromSeat);
    const toPan = seatPan(toSeat);
    this.playTexture("paperTear", "sfx", fromSeat, 0.43, now, false, 0.18, 1.05, {
      from: fromPan,
      to: toPan,
      duration: 0.42,
    });
    this.playTexture("cardFlick", "sfx", fromSeat, 0.21, now + 0.09, false, 0.16, 1.16, {
      from: fromPan,
      to: toPan,
      duration: 0.2,
    });
  }

  private playBombSound(now: number, multiplier: number, seat: AudioSeat): void {
    this.duckBgm(0.39);
    const force = Math.min(1.5, 1 + Math.log2(Math.max(1, multiplier)) * 0.085);
    this.playTexture("paperTear", "stinger", seat, 0.18, now, true, 0.14, 0.88);
    const impact = now + 0.05;
    this.playTone(impact, 0.37, 152, 32, 0.32 * force, "sine", "stinger", seat, 0.16);
    this.playTone(impact + 0.005, 0.29, 84, 29, 0.15 * force, "triangle", "stinger", seat, 0.14);
    this.playTexture("waxSeal", "stinger", seat, 0.74 * force, impact, false, 0.15);
    this.playTexture("paperTear", "stinger", seat, 0.45 * force, impact + 0.012, false, 0.18);
    this.playTexture("ceramic", "stinger", seat, Math.min(0.6, 0.22 * force), impact + 0.075, false, 0.22);
    this.playBrass([523.25, 622.25, 739.99, 987.77], impact + 0.035, seat, 0.085 * force);
  }

  private playRocketSound(now: number, seat: AudioSeat): void {
    this.duckBgm(0.46);
    this.playTexture("paperTear", "stinger", seat, 0.34, now, true, 0.18, 0.9);
    this.playTone(now, 0.09, 300, 1170, 0.095, "triangle", "stinger", seat, 0.17);
    const impact = now + 0.08;
    this.playTone(impact, 0.4, 160, 28, 0.38, "sine", "stinger", seat, 0.17);
    this.playTone(impact + 0.07, 0.4, 134, 25, 0.3, "sine", "stinger", seat, 0.17);
    this.playTexture("waxSeal", "stinger", seat, 0.78, impact, false, 0.16);
    this.playTexture("paperTear", "stinger", seat, 0.6, impact + 0.012, false, 0.18);
    this.playBrass([523.25, 622.25, 739.99, 987.77], impact + 0.035, seat, 0.12);
  }

  private playHeroSignature(characterId: HeroCue, now: number, seat: AudioSeat, intensity: number): void {
    const level = Math.max(0.35, Math.min(1.3, intensity));
    switch (characterId) {
      case "caesar":
        this.playTexture("scissors", "stinger", seat, 0.53 * level, now, false, 0.18);
        this.playTexture("paperTear", "stinger", seat, 0.34 * level, now + 0.065, false, 0.17);
        this.playModal([1750, 2620, 3540], now + 0.1, 0.18, 0.05 * level, "stinger", seat, 0.22);
        return;
      case "h_k_charles":
        this.playTexture("waxSeal", "stinger", seat, 0.65 * level, now, false, 0.22);
        this.playBrass([392, 523.25, 587.33], now + 0.04, seat, 0.115 * level);
        return;
      case "c_k_alexandre":
        this.playTexture("scissors", "stinger", seat, 0.54 * level, now, true, 0.18);
        this.playTexture("ceramic", "stinger", seat, 0.31 * level, now + 0.08, false, 0.24);
        return;
      case "lahire":
        for (let index = 0; index < 4; index += 1) {
          this.playTexture("brushSnare", "stinger", seat, 0.26 * level, now + index * 0.048, false, 0.2);
        }
        this.playBrass([392, 523.25, 659.25], now + 0.2, seat, 0.105 * level);
        return;
      case "d_j_hector":
        this.playTexture("paperTear", "stinger", seat, 0.6 * level, now, false, 0.17);
        this.playTone(now + 0.035, 0.32, 138, 35, 0.21 * level, "sine", "stinger", seat, 0.15);
        return;
      case "s_j_ogier":
        this.playTexture("paperTear", "stinger", seat, 0.43 * level, now, true, 0.18);
        this.playModal([783.99, 587.33, 392], now + 0.045, 0.32, 0.052 * level, "stinger", seat, 0.2);
        return;
      case "s_k_david":
        this.playPluckSequence([523.25, 659.25, 783.99, 1046.5, 1318.51], now, seat, 0.17, 0.09);
        return;
      case "c_q_argine":
        this.playTexture("ceramic", "stinger", seat, 0.28 * level, now, false, 0.23);
        this.playTexture("ceramic", "stinger", seat, 0.2 * level, now + 0.075, false, 0.22, 1.2);
        this.playModal([1046.5, 1567.98, 2093], now + 0.1, 0.36, 0.048 * level, "stinger", seat, 0.24);
        return;
      case "d_q_rachel":
        this.playTexture("feltSlide", "stinger", seat, 0.37 * level, now, false, 0.19);
        this.playTexture("cardFlick", "stinger", seat, 0.31 * level, now + 0.09, false, 0.17);
        this.playTexture("cardFlick", "stinger", seat, 0.24 * level, now + 0.16, false, 0.16, 1.14);
        return;
      case "c_j_lancelot":
        this.playModal([523.25, 659.25, 783.99], now, 0.48, 0.052 * level, "stinger", seat, 0.25);
        this.playTexture("ceramic", "stinger", seat, 0.18 * level, now + 0.22, false, 0.25);
        return;
      case "s_q_pallas":
        this.playTexture("woodTap", "stinger", seat, 0.23 * level, now, false, 0.16);
        this.playTexture("scissors", "stinger", seat, 0.2 * level, now + 0.15, false, 0.15);
        return;
      case "h_q_judith":
      case "joker_red":
        this.playPluckSequence([392, 523.25, 659.25], now, seat, 0.28, 0.065);
        this.playTexture("paperTear", "stinger", seat, 0.2 * level, now + 0.06, false, 0.18);
        return;
      case "joker_black":
        this.playPluckSequence([311.13, 392, 587.33], now, seat, 0.25, 0.048);
        this.playTexture("feltSlide", "stinger", seat, 0.2 * level, now + 0.045, false, 0.16);
        return;
    }
  }

  private playBgmChord(frequencies: readonly number[], time: number, mood: BgmMood): void {
    const level = mood === "lobby" ? 0.028 : mood === "tension" ? 0.034 : 0.031;
    this.playModal(frequencies, time, 0.34, level, "bgm", "center", 0.23);
  }

  private playBgmBrush(time: number, mood: BgmMood, accent: number): void {
    const level = mood === "lobby" ? accent * 0.78 : mood === "tension" ? accent * 0.92 : accent;
    this.playTexture("brushSnare", "bgm", "center", level, time, false, 0.22);
  }

  private playPluck(
    frequency: number,
    time: number,
    mood: BgmMood,
    seat: AudioSeat = "center",
    level?: number,
    duration?: number,
    track: AudioTrack = "bgm",
  ): void {
    const volume = level ?? (mood === "lobby" ? 0.1 : mood === "tension" ? 0.145 : 0.125);
    this.playKarplusStrong(frequency, time, duration ?? 0.44, volume, track, seat, 0.22);
  }

  private playPluckSequence(
    frequencies: readonly number[],
    time: number,
    seat: AudioSeat,
    stepSeconds: number,
    level: number,
  ): void {
    frequencies.forEach((frequency, index) => {
      this.playKarplusStrong(
        frequency,
        time + index * stepSeconds,
        0.62,
        level,
        "stinger",
        seat,
        0.24,
      );
    });
  }

  private playBrass(
    frequencies: readonly number[],
    time: number,
    seat: AudioSeat,
    level: number,
  ): void {
    frequencies.forEach((frequency, index) => {
      this.playTone(
        time + index * 0.018,
        0.38,
        frequency,
        frequency * 0.996,
        level / Math.sqrt(index + 1),
        index % 2 === 0 ? "sawtooth" : "triangle",
        "stinger",
        seat,
        0.22,
      );
    });
  }

  private playModal(
    frequencies: readonly number[],
    time: number,
    duration: number,
    level: number,
    track: AudioTrack,
    seat: AudioSeat,
    wet: number,
  ): void {
    frequencies.forEach((frequency, index) => {
      const partials = [1, 2.01, 3.94];
      partials.forEach((partial, partialIndex) => {
        const partialLevel = level / ((partialIndex + 1) ** 1.45 * Math.sqrt(frequencies.length));
        this.playTone(
          time,
          duration * (1 - partialIndex * 0.12),
          frequency * partial,
          frequency * partial * (1 - 0.002 * (partialIndex + 1)),
          partialLevel,
          partialIndex === 0 ? "triangle" : "sine",
          track,
          seat,
          wet,
        );
      });
    });
  }

  private playTone(
    time: number,
    duration: number,
    startFrequency: number,
    endFrequency: number,
    level: number,
    type: OscillatorType,
    track: AudioTrack,
    seat: AudioSeat,
    wet: number,
  ): void {
    const context = this.context;
    const buses = this.buses;
    if (!context || !buses || context.state !== "running") return;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, startFrequency), time);
    if (startFrequency !== endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), time + duration);
    }
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(level, time + Math.min(0.01, duration * 0.18));
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    oscillator.connect(envelope);
    const route = buses.createVoiceRoute(track, seat, wet);
    envelope.connect(route.panner);
    this.trackVoice(oscillator, [envelope], route, time + duration + 0.012);
    oscillator.start(time);
    oscillator.stop(time + duration + 0.012);
  }

  private playKarplusStrong(
    frequency: number,
    time: number,
    duration: number,
    level: number,
    track: AudioTrack,
    seat: AudioSeat,
    wet: number,
  ): void {
    const context = this.context;
    const buses = this.buses;
    if (!context || !buses || context.state !== "running") return;
    const sampleRate = context.sampleRate;
    const period = Math.max(2, Math.floor(sampleRate / Math.max(28, frequency)));
    const frameCount = Math.max(period + 1, Math.ceil(sampleRate * duration));
    const samples = new Float32Array(frameCount);
    let seed = (this.randomUint32() || 1) >>> 0;
    for (let index = 0; index < period; index += 1) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      samples[index] = (seed / 0xffffffff) * 2 - 1;
    }
    for (let index = period; index < frameCount; index += 1) {
      const next = samples[index - period] ?? 0;
      const nextNeighbor = samples[index - period + 1] ?? 0;
      samples[index] = ((next + nextNeighbor) * 0.4975);
    }

    const buffer = context.createBuffer(1, frameCount, sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    const envelope = context.createGain();
    source.buffer = buffer;
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(level, time + 0.003);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(envelope);
    const route = buses.createVoiceRoute(track, seat, wet);
    envelope.connect(route.panner);
    this.trackVoice(source, [envelope], route, time + duration + 0.012);
    source.start(time);
    source.stop(time + duration + 0.012);
  }

  private playTexture(
    texture: PhysicalTexture,
    track: AudioTrack,
    seat: AudioSeat,
    level: number,
    time: number,
    reversed: boolean,
    wet: number,
    playbackRate = 1,
    panMotion?: { readonly from: number; readonly to: number; readonly duration: number },
  ): void {
    const context = this.context;
    const buses = this.buses;
    if (!context || !buses || context.state !== "running") return;

    const external = this.sampleLoader?.get(textureCueFor(texture)) ?? [];
    const builtIn = this.synthBank?.get(texture) ?? [];
    const variants = external.length > 0 ? external : builtIn;
    if (variants.length === 0) {
      const fallback = texture === "woodTap" || texture === "waxSeal" ? 142 : 840;
      this.playTone(time, 0.11, fallback, fallback * 0.62, level * 0.09, "triangle", track, seat, wet);
      return;
    }

    const previous = this.lastVariant.get(texture) ?? -1;
    const variantIndex = roundRobinIndex(variants.length, previous, this.random());
    this.lastVariant.set(texture, variantIndex);
    const selected = variants[variantIndex];
    if (!selected) return;
    const buffer = reversed ? this.getReversedBuffer(selected) : selected;
    const source = context.createBufferSource();
    const envelope = context.createGain();
    const randomizedRate = playbackRate * (0.96 + this.random() * 0.08);
    const randomizedLevel = level * (0.94 + this.random() * 0.12);
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(randomizedRate, time);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(randomizedLevel, time + 0.003);
    envelope.gain.setValueAtTime(randomizedLevel, time + Math.max(0.008, buffer.duration * 0.72));
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + buffer.duration / randomizedRate);
    source.connect(envelope);
    const route = buses.createVoiceRoute(track, seat, wet);
    envelope.connect(route.panner);
    if (panMotion) {
      route.panner.pan.setValueAtTime(panMotion.from, time);
      route.panner.pan.linearRampToValueAtTime(panMotion.to, time + panMotion.duration);
    }
    const endTime = time + buffer.duration / randomizedRate + 0.015;
    this.trackVoice(source, [envelope], route, endTime);
    source.start(time);
    source.stop(endTime);
  }

  private playRegisteredCue(
    name: PaperSoundName,
    options: PaperSoundOptions,
    seat: AudioSeat,
    time: number,
  ): boolean {
    const context = this.context;
    const buffers = this.sampleLoader?.get(name) ?? [];
    if (!context || buffers.length === 0) return false;

    const track = trackForCue(name);
    const previous = this.externalLastVariant.get(name) ?? -1;
    const variantIndex = roundRobinIndex(buffers.length, previous, this.random());
    this.externalLastVariant.set(name, variantIndex);
    const buffer = buffers[variantIndex];
    if (!buffer) return false;
    const source = context.createBufferSource();
    const envelope = context.createGain();
    const defaultPitch =
      name === "card_select"
        ? selectionPitchRatio(options.selectedCount ?? 1)
        : name === "card_deselect"
          ? selectionPitchRatio(options.selectedCount ?? 1, true)
          : 1;
    const randomizedRate = (options.pitchRatio ?? defaultPitch) * (0.96 + this.random() * 0.08);
    const level = 0.94 + this.random() * 0.12;
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(randomizedRate, time);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(level, time + 0.003);
    envelope.gain.setValueAtTime(level, time + Math.max(0.008, buffer.duration * 0.72));
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + buffer.duration / randomizedRate);
    source.connect(envelope);
    const wet = track === "stinger" || track === "bgm" ? 0.22 : track === "sfx" ? 0.13 : 0.08;
    const route = this.buses?.createVoiceRoute(track, seat, wet);
    if (!route) return false;
    if (name === "plane" || name === "combo_airplane") {
      route.panner.pan.setValueAtTime(seatPan(options.fromSeat ?? seat), time);
      route.panner.pan.linearRampToValueAtTime(
        seatPan(options.toSeat ?? oppositeSeat(seat)),
        time + Math.min(0.42, buffer.duration),
      );
    }
    envelope.connect(route.panner);
    const endTime = time + buffer.duration / randomizedRate + 0.015;
    this.trackVoice(source, [envelope], route, endTime);
    source.start(time);
    source.stop(endTime);

    if (
      name === "bomb" ||
      name === "rocket" ||
      name === "combo_bomb" ||
      name === "combo_rocket" ||
      name === "hero_stinger" ||
      name === "landlord_fanfare" ||
      name === "multiplier_surge" ||
      name === "round_win" ||
      name === "round_loss"
    ) {
      this.duckBgm();
    }
    return true;
  }

  private getReversedBuffer(buffer: AudioBuffer): AudioBuffer {
    const existing = this.reversedBuffers.get(buffer);
    if (existing) return existing;
    const context = this.context;
    if (!context) return buffer;
    const reversed = context.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const source = buffer.getChannelData(channel);
      const destination = reversed.getChannelData(channel);
      for (let index = 0; index < source.length; index += 1) {
        destination[index] = source[source.length - index - 1] ?? 0;
      }
    }
    this.reversedBuffers.set(buffer, reversed);
    return reversed;
  }

  private trackVoice(
    source: AudioScheduledSourceNode,
    nodes: readonly AudioNode[],
    route: ReturnType<AudioBusSystem["createVoiceRoute"]>,
    endTime: number,
    onEnded?: () => void,
  ): void {
    this.activeVoices += 1;
    let disconnected = false;
    const disconnect = (): void => {
      if (disconnected) return;
      disconnected = true;
      source.disconnect();
      for (const node of nodes) node.disconnect();
      route.disconnect();
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      onEnded?.();
    };
    source.onended = disconnect;
    if (this.context && endTime <= this.context.currentTime) disconnect();
  }

  private duckBgm(duration = 0.38): void {
    const context = this.context;
    const buses = this.buses;
    if (!context || !buses) return;
    const preference = buses.currentPreferences.tracks.bgm;
    const base = preference.muted || document.hidden ? 0 : preference.volume;
    const param = buses.trackInputs.bgm.gain;
    const now = context.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(base * 0.4467, now + 0.03);
    param.setValueAtTime(base * 0.4467, now + duration);
    param.linearRampToValueAtTime(base, now + duration + 0.24);
  }

  private random(): number {
    this.randomState ^= this.randomState << 13;
    this.randomState ^= this.randomState >>> 17;
    this.randomState ^= this.randomState << 5;
    return (this.randomState >>> 0) / 0xffffffff;
  }

  private randomUint32(): number {
    this.random();
    return this.randomState >>> 0;
  }
}

function isHeroCue(value: string): value is HeroCue {
  return Object.hasOwn(HERO_CUES, value);
}

function seatPan(seat: AudioSeat): number {
  if (seat === "left") return -0.52;
  if (seat === "right") return 0.52;
  return 0;
}

function oppositeSeat(seat: AudioSeat): AudioSeat {
  if (seat === "left") return "right";
  if (seat === "right") return "left";
  return "center";
}

function textureCueFor(texture: PhysicalTexture): PaperSoundName {
  switch (texture) {
    case "cardFlick":
      return "card_play";
    case "feltSlide":
      return "riffle";
    case "woodTap":
      return "slam";
    case "scissors":
      return "cut";
    case "ceramic":
      return "bell";
    case "waxSeal":
      return "stamp";
    case "brushSnare":
      return "slide";
    case "paperTear":
      return "cutin";
  }
}

function bgmAssetKey(mood: BgmMood): AudioAssetKey {
  switch (mood) {
    case "lobby":
      return "bgm_lobby";
    case "table":
      return "bgm_table";
    case "tension":
      return "bgm_tension";
  }
}

function trackForCue(name: PaperSoundName): AudioTrack {
  switch (name) {
    case "card_hover":
    case "card_select":
    case "card_deselect":
    case "ui_tap":
    case "ui_tab":
    case "ui_invalid":
    case "ui_warn":
    case "countdown":
      return "ui";
    case "bomb":
    case "rocket":
    case "combo_bomb":
    case "combo_rocket":
    case "round_win":
    case "round_loss":
    case "landlord_fanfare":
    case "multiplier_surge":
    case "hero_stinger":
    case "cutin":
      return "stinger";
    default:
      return "sfx";
  }
}
