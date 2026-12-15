import type { CharacterId, ComboKind } from "@skill-poker/game-core";
import { CueArbiter, type CueRequest } from "./arbiter.js";
import { AudioBusSystem } from "./bus.js";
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
import { InstrumentBank } from "./instrumentBank.js";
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

const HARP_NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51] as const;
const PENTATONIC = HARP_NOTES;
export class PaperSoundEngine {
  private context: AudioContext | null = null;
  private buses: AudioBusSystem | null = null;
  private synthBank: SynthBank | null = null;
  private sampleLoader: SampleLoader | null = null;
  private instrumentBank: InstrumentBank | null = null;
  private readonly arbiter = new CueArbiter<PaperSoundOptions>((request) =>
    this.dispatch(request),
  );
  private readonly lastVariant = new Map<PhysicalTexture, number>();
  private readonly assetLastVariant = new Map<AudioAssetKey, number>();
  private readonly reversedBuffers = new WeakMap<AudioBuffer, AudioBuffer>();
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

  prefetchSamples(): void {
    if (!this.sampleLoader) this.sampleLoader = new SampleLoader();
    void this.sampleLoader.prefetchBytes();
  }

  toggle(): boolean {
    this.unlock();
    const enabled = this.buses?.toggleMasterMuted() ?? true;
    if (enabled) {
      this.onContextRunning();
      this.play("bell");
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
    return true;
  }

  setBgmMuted(_muted: boolean): void {
    // Background music removed by design; only tabletop SFX remain active.
  }

  setBgmMood(mood: BgmMood): void {
    this.mood = mood;
  }

  updateGameState(_state: {
    readonly phase: string;
    readonly multiplier: number;
    readonly handCounts: readonly number[];
    readonly revolutionActive: boolean;
    readonly responseWindowActive: boolean;
  }): void {
    // Background music removed by design.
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
    if (this.playAsset("scissors_open", "stinger", seat, 0.34, time, 0.16, 0.96)) {
      this.playAsset("scissors_open", "stinger", seat, 0.2, time + 0.19, 0.14, 0.84);
      return;
    }
    this.playTexture("scissors", "stinger", seat, 0.22, time, false, 0.18, 0.86);
    this.playTexture("scissors", "stinger", seat, 0.13, time + 0.19, false, 0.16, 0.72);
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
      const buses = new AudioBusSystem(context);
      this.buses = buses;
      this.initialPreferences = this.buses.currentPreferences;
      this.synthBank = new SynthBank(context);
      this.sampleLoader ??= new SampleLoader();
      const sampleLoader = this.sampleLoader;
      const instrumentBank = new InstrumentBank(sampleLoader);
      this.instrumentBank = instrumentBank;
      void this.synthBank.prepare().catch(() => {});
      void sampleLoader
        .decodeAll(context)
        .then(() => instrumentBank.prepare(context, buses))
        .catch(() => {});
      this.bindVisibility();
    } catch {
      this.context = null;
      this.buses = null;
      this.synthBank = null;
      this.sampleLoader = null;
      this.instrumentBank = null;
    }
  }

  private bindVisibility(): void {
    if (this.visibilityListenerBound) return;
    this.visibilityListenerBound = true;
    document.addEventListener("visibilitychange", () => this.onVisibilityChange());
  }

  private onVisibilityChange(): void {
    const context = this.context;
    if (!context) return;
    if (this.visibilityTimer !== null) window.clearTimeout(this.visibilityTimer);
    this.visibilityTimer = null;

    if (document.hidden) {
      this.visibilityTimer = window.setTimeout(() => {
        if (context.state === "running") void context.suspend().catch(() => {});
        this.visibilityTimer = null;
      }, 200);
      return;
    }

    void context.resume().catch(() => {});
  }

  private onContextRunning(): void {
    // Tabletop SFX play on demand; no background music loop.
  }

  private dispatch(request: CueRequest<PaperSoundOptions>): void {
    if (!this.context || !this.buses || this.context.state !== "running" || !this.isEnabled) return;
    const { name, options } = request;
    const seat = options.seat ?? "center";
    const now = this.context.currentTime + 0.012;

    switch (name) {
      case "bell":
        this.playModal([1244, 1864, 2490], now, 0.5, 0.095, "stinger", seat, 0.22);
        return;
      case "cut":
        // Caesar skill: keep new scissors + theatre bell recordings
        this.playTexture("scissors", "sfx", seat, 0.64, now, false, 0.13);
        this.playTexture("scissors", "sfx", seat, 0.5, now + 0.047, false, 0.13, 1.08);
        this.playAsset("bell_theatre", "sfx", seat, 0.14, now + 0.052, 0.12, 1.35);
        return;
      case "slam":
      case "stamp":
        this.playTexture("waxSeal", "sfx", seat, name === "slam" ? 0.82 : 0.74, now, false, 0.13, 1, undefined, true);
        this.playTexture("cardFlick", "sfx", seat, 0.26, now + 0.026, false, 0.1, 1, undefined, true);
        return;
      case "riffle":
      case "slide":
        this.playTexture(
          name === "riffle" ? "feltSlide" : "cardFlick",
          "sfx",
          seat,
          0.44,
          now,
          false,
          0.1,
          1,
          undefined,
          true,
        );
        return;
      case "card_hover":
        this.playTexture("cardFlick", "ui", seat, 0.12, now, false, 0.08, 1, undefined, true);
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
          undefined,
          true,
        );
        const note =
          PENTATONIC[Math.max(0, Math.min(PENTATONIC.length - 1, (options.selectedCount ?? 1) - 1))] ??
          523.25;
        this.playTone(
          now,
          0.12,
          name === "card_select" ? note : note * 0.78,
          note * 0.995,
          0.042,
          "triangle",
          "ui",
          seat,
          0.12,
        );
        return;
      }
      case "ui_tap":
        this.playTexture("cardFlick", "ui", seat, 0.3, now, false, 0.08, 1, undefined, true);
        return;
      case "ui_tab":
        this.playTexture("feltSlide", "ui", seat, 0.23, now, false, 0.08, 1, undefined, true);
        return;
      case "ui_invalid":
        this.playTexture("woodTap", "ui", seat, 0.33, now, false, 0.1, 1, undefined, true);
        this.playTexture("woodTap", "ui", seat, 0.27, now + 0.105, false, 0.1, 1, undefined, true);
        return;
      case "ui_warn":
        this.playTexture("woodTap", "ui", seat, 0.34, now, false, 0.11, 1, undefined, true);
        return;
      case "deal":
        this.playDealVoices(options.cardCount ?? 10, seat, now);
        return;
      case "card_play":
        this.playCardPlayVoices(options, now);
        return;
      case "paper_cover":
        this.playTexture("cardFlick", "sfx", seat, 0.28, now, false, 0.11, 1.18, undefined, false);
        return;
      case "bid_0":
      case "bid_1":
      case "bid_2":
      case "bid_3":
        this.playBidVoices(name, seat, now, options.intensity ?? 0.7);
        return;
      case "landlord_fanfare":
        this.duckBgm();
        this.playSynthBrass([392, 523.25, 659.25, 783.99], now, seat, 0.16);
        this.playModal([1046.5, 1318.51, 1567.98], now + 0.12, 0.56, 0.055, "stinger", seat, 0.24);
        this.playTexture("ceramic", "stinger", seat, 0.3, now + 0.25, false, 0.24, 1, undefined, true);
        return;
      case "multiplier_surge": {
        const force = Math.min(1.45, 1 + Math.log2(Math.max(1, options.multiplier ?? 1)) * 0.08);
        this.duckBgm(0.34);
        this.playTexture("ceramic", "stinger", seat, 0.32 * force, now, false, 0.22, 1, undefined, true);
        this.playTexture("ceramic", "stinger", seat, 0.27 * force, now + 0.08, false, 0.22, 1.13, undefined, true);
        this.playModal([659.25, 783.99, 987.77], now + 0.05, 0.4, 0.05 * force, "stinger", seat, 0.22);
        return;
      }
      case "straight":
      case "combo_straight":
        this.playOriginalStraightSequence(now, seat, options.cardCount ?? 6);
        return;
      case "harp":
        // David skill: keep new recorded harp sequence
        this.playDavidHarpSequence(now, seat, options.cardCount ?? 6);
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
        // Hero skill cut-in: keep new paper-rip + brass recordings
        this.playTexture("paperTear", "stinger", seat, 0.3, now, false, 0.18);
        this.playBrassChord([523.25, 659.25], now + 0.018, 0.18, 0.065, "stinger", seat, 0.18);
        this.duckBgm();
        return;
      case "pass":
        this.playTexture("woodTap", "sfx", seat, 0.48, now, false, 0.1, 1, undefined, true);
        this.playTone(now, 0.1, 215, 88, 0.12, "sine", "sfx", seat, 0.1);
        return;
      case "low_card_alert":
        this.playModal([1046.5, 1318.51], now, 0.46, 0.06, "stinger", seat, 0.22);
        if (options.cardCount === 1) {
          this.playTone(now + 0.17, 0.36, 1567.98, 1555, 0.065, "sine", "stinger", seat, 0.22);
        }
        return;
      case "countdown":
        this.playTexture("woodTap", "ui", seat, 0.22, now, false, 0.1, 1, undefined, true);
        this.playTone(now, 0.12, 132, 94, 0.07, "sine", "ui", seat, 0.1);
        return;
      case "round_win":
        this.duckBgm();
        this.playSynthBrass([392, 493.88, 587.33, 783.99], now, seat, 0.2);
        this.playSynthPluckSequence([523.25, 659.25, 783.99, 1046.5, 1318.51], now + 0.11, seat, 0.18, 0.075);
        this.playTexture("ceramic", "stinger", seat, 0.36, now + 0.76, false, 0.24, 1, undefined, true);
        return;
      case "round_loss":
        this.duckBgm();
        this.playSynthPluckSequence([392, 369.99, 349.23, 311.13], now, seat, 0.22, 0.062);
        this.playTexture("cardFlick", "sfx", seat, 0.32, now + 0.95, false, 0.11, 0.78, undefined, true);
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
    this.playTexture("feltSlide", "sfx", seat, 0.28, now, false, 0.1, 1, undefined, true);
    for (let index = 0; index < safeCount; index += 1) {
      const time = now + 0.07 + index * 0.043;
      const pitch = 0.92 + index * 0.018;
      this.playTexture("cardFlick", "sfx", seat, 0.27, time, false, 0.1, pitch, undefined, true);
      if (index % 3 === 2) {
        const frequency = PENTATONIC[Math.min(PENTATONIC.length - 1, index)] ?? 783.99;
        this.playTone(time, 0.07, frequency, frequency * 0.985, 0.025, "triangle", "sfx", seat, 0.1);
      }
    }
  }

  private playCardPlayVoices(options: PaperSoundOptions, now: number): void {
    const seat = options.seat ?? "center";
    const count = Math.max(1, options.cardCount ?? 1);
    // Crisp physical paper/cardstock sounds (recorded card_flick & card_slam samples, no wood knock)
    if (count === 1) {
      this.playTexture("cardFlick", "sfx", seat, 0.48, now, false, 0.12, 1, undefined, false);
    } else if (count === 2) {
      this.playTexture("cardFlick", "sfx", seat, 0.46, now, false, 0.12, 0.96, undefined, false);
      this.playTexture("cardFlick", "sfx", seat, 0.34, now + 0.022, false, 0.12, 1.12, undefined, false);
    } else if (count < 5) {
      this.playTexture("waxSeal", "sfx", seat, 0.54, now, false, 0.13, 1.04, undefined, false);
      this.playTexture("cardFlick", "sfx", seat, 0.32, now + 0.024, false, 0.12, 1.08, undefined, false);
    } else {
      this.playTexture("waxSeal", "sfx", seat, 0.66, now, false, 0.14, 0.96, undefined, false);
      this.playTexture("cardFlick", "sfx", seat, 0.32, now + 0.026, false, 0.12, 1.04, undefined, false);
      this.playTexture("cardFlick", "sfx", seat, 0.26, now + 0.056, false, 0.12, 1.16, undefined, false);
    }

    if (options.coversTableCard) {
      this.playTexture("cardFlick", "sfx", seat, 0.18, now + 0.026, false, 0.1, 1.24, undefined, false);
    }
  }

  private playBidVoices(
    cue: "bid_0" | "bid_1" | "bid_2" | "bid_3",
    seat: AudioSeat,
    now: number,
    intensity: number,
  ): void {
    if (cue === "bid_0") {
      this.playTexture("woodTap", "sfx", seat, 0.27, now, false, 0.12, 1, undefined, true);
      return;
    }
    const step = cue === "bid_1" ? 0 : cue === "bid_2" ? 1 : 2;
    const notes = [392, 493.88, 587.33] as const;
    const frequency = notes[step] ?? 392;
    this.playTexture("cardFlick", "sfx", seat, 0.26 + intensity * 0.08, now, false, 0.14, 1, undefined, true);
    this.playModal([frequency, frequency * 1.25, frequency * 1.5], now + 0.014, 0.19, 0.045, "stinger", seat, 0.17);
  }

  private playOriginalStraightSequence(now: number, seat: AudioSeat, cardCount: number): void {
    const noteCount = Math.max(3, Math.min(12, cardCount));
    for (let index = 0; index < noteCount; index += 1) {
      const note = PENTATONIC[Math.min(PENTATONIC.length - 1, index)] ?? 1318.51;
      const time = now + index * 0.036;
      this.playKarplusStrong(note, time, 0.13, 0.07, "sfx", seat, 0.22);
      this.playTexture("cardFlick", "sfx", seat, 0.12, time, false, 0.13, 0.88 + index * 0.035, undefined, true);
    }
  }

  private playDavidHarpSequence(now: number, seat: AudioSeat, cardCount: number): void {
    const noteCount = Math.max(3, Math.min(12, cardCount));
    for (let index = 0; index < noteCount; index += 1) {
      const note = HARP_NOTES[Math.min(HARP_NOTES.length - 1, index)] ?? 1318.51;
      const time = now + index * 0.046;
      this.playInstrumentNote("harp", note, time, 0.46, 0.12, "stinger", seat);
      this.playTexture("cardFlick", "sfx", seat, 0.12, time, false, 0.13, 0.88 + index * 0.035);
    }
  }

  private playAirplaneSound(now: number, options: PaperSoundOptions): void {
    const context = this.context;
    const buses = this.buses;
    const fromSeat = options.fromSeat ?? options.seat ?? "left";
    const toSeat = options.toSeat ?? oppositeSeat(fromSeat);
    const fromPan = seatPan(fromSeat);
    const toPan = seatPan(toSeat);

    // 1. Crisp paper-wing launch snap
    this.playTexture(
      "cardFlick",
      "sfx",
      fromSeat,
      0.34,
      now,
      false,
      0.14,
      1.18,
      { from: fromPan, to: toPan, duration: 0.26 },
      false,
    );

    if (!context || !buses || context.state !== "running") return;

    // 2. Supersonic takeoff & air-slice wind whoosh (起飞破空声)
    const duration = 0.72;
    const sampleRate = context.sampleRate;
    const frameCount = Math.ceil(sampleRate * duration);
    const noiseBuffer = context.createBuffer(1, frameCount, sampleRate);
    const samples = noiseBuffer.getChannelData(0);
    let seed = (this.randomUint32() || 1) >>> 0;
    let pink = 0;
    for (let i = 0; i < frameCount; i += 1) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const white = (seed / 0xffffffff) * 2 - 1;
      pink = pink * 0.68 + white * 0.32;
      samples[i] = pink * 0.75 + white * 0.25;
    }

    const noiseSrc = context.createBufferSource();
    noiseSrc.buffer = noiseBuffer;

    const bodyBand = context.createBiquadFilter();
    bodyBand.type = "bandpass";
    bodyBand.Q.setValueAtTime(2.6, now);
    bodyBand.frequency.setValueAtTime(240, now);
    bodyBand.frequency.exponentialRampToValueAtTime(2550, now + 0.34);
    bodyBand.frequency.exponentialRampToValueAtTime(520, now + duration);

    const airSlice = context.createBiquadFilter();
    airSlice.type = "bandpass";
    airSlice.Q.setValueAtTime(4.8, now);
    airSlice.frequency.setValueAtTime(950, now);
    airSlice.frequency.exponentialRampToValueAtTime(4800, now + 0.32);
    airSlice.frequency.exponentialRampToValueAtTime(1100, now + duration);

    const whooshGain = context.createGain();
    whooshGain.gain.setValueAtTime(0.0001, now);
    whooshGain.gain.exponentialRampToValueAtTime(0.46, now + 0.16);
    whooshGain.gain.linearRampToValueAtTime(0.56, now + 0.34);
    whooshGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const sliceGain = context.createGain();
    sliceGain.gain.setValueAtTime(0.0001, now);
    sliceGain.gain.exponentialRampToValueAtTime(0.32, now + 0.24);
    sliceGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.92);

    const route = buses.createVoiceRoute("stinger", fromSeat, 0.2);
    route.panner.pan.setValueAtTime(fromPan, now);
    route.panner.pan.linearRampToValueAtTime(toPan, now + duration * 0.9);

    noiseSrc.connect(bodyBand);
    bodyBand.connect(whooshGain);
    whooshGain.connect(route.panner);

    noiseSrc.connect(airSlice);
    airSlice.connect(sliceGain);
    sliceGain.connect(route.panner);

    this.trackVoice(noiseSrc, [bodyBand, airSlice, whooshGain, sliceGain], route, now + duration + 0.02);
    noiseSrc.start(now);
    noiseSrc.stop(now + duration + 0.02);

    // 3. Ascending turbine / jet-lift pitch whine (accelerating upward into the sky)
    const jetOsc = context.createOscillator();
    const jetHarmonic = context.createOscillator();
    const jetFilter = context.createBiquadFilter();
    const jetGain = context.createGain();
    jetOsc.type = "sawtooth";
    jetHarmonic.type = "triangle";
    jetOsc.frequency.setValueAtTime(170, now);
    jetOsc.frequency.exponentialRampToValueAtTime(760, now + 0.42);
    jetOsc.frequency.exponentialRampToValueAtTime(440, now + 0.64);
    jetHarmonic.frequency.setValueAtTime(340, now);
    jetHarmonic.frequency.exponentialRampToValueAtTime(1520, now + 0.42);
    jetHarmonic.frequency.exponentialRampToValueAtTime(880, now + 0.64);

    jetFilter.type = "bandpass";
    jetFilter.Q.setValueAtTime(2.0, now);
    jetFilter.frequency.setValueAtTime(420, now);
    jetFilter.frequency.exponentialRampToValueAtTime(2200, now + 0.42);

    jetGain.gain.setValueAtTime(0.0001, now);
    jetGain.gain.linearRampToValueAtTime(0.11, now + 0.14);
    jetGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.64);

    const jetRoute = buses.createVoiceRoute("stinger", fromSeat, 0.18);
    jetRoute.panner.pan.setValueAtTime(fromPan, now);
    jetRoute.panner.pan.linearRampToValueAtTime(toPan, now + 0.62);

    jetOsc.connect(jetFilter);
    jetHarmonic.connect(jetFilter);
    jetFilter.connect(jetGain);
    jetGain.connect(jetRoute.panner);

    this.trackVoice(jetOsc, [jetHarmonic, jetFilter, jetGain], jetRoute, now + 0.66);
    jetOsc.start(now);
    jetHarmonic.start(now);
    jetOsc.stop(now + 0.66);
    jetHarmonic.stop(now + 0.66);
  }

  private playBombSound(now: number, multiplier: number, seat: AudioSeat): void {
    this.duckBgm(0.39);
    const force = Math.min(1.5, 1 + Math.log2(Math.max(1, multiplier)) * 0.085);
    this.playTexture("paperTear", "stinger", seat, 0.18, now, true, 0.14, 0.88, undefined, true);
    const impact = now + 0.05;
    this.playTone(impact, 0.37, 152, 32, 0.32 * force, "sine", "stinger", seat, 0.16);
    this.playTone(impact + 0.005, 0.29, 84, 29, 0.15 * force, "triangle", "stinger", seat, 0.14);
    this.playTexture("waxSeal", "stinger", seat, 0.74 * force, impact, false, 0.15, 1, undefined, true);
    this.playTexture("paperTear", "stinger", seat, 0.45 * force, impact + 0.012, false, 0.18, 1, undefined, true);
    this.playTexture("ceramic", "stinger", seat, Math.min(0.6, 0.22 * force), impact + 0.075, false, 0.22, 1, undefined, true);
    this.playSynthBrass([523.25, 622.25, 739.99, 987.77], impact + 0.035, seat, 0.085 * force);
  }

  private playRocketSound(now: number, seat: AudioSeat): void {
    this.duckBgm(0.46);
    this.playTexture("paperTear", "stinger", seat, 0.34, now, true, 0.18, 0.9, undefined, true);
    this.playTone(now, 0.09, 300, 1170, 0.095, "triangle", "stinger", seat, 0.17);
    const impact = now + 0.08;
    this.playTone(impact, 0.4, 160, 28, 0.38, "sine", "stinger", seat, 0.17);
    this.playTone(impact + 0.07, 0.4, 134, 25, 0.3, "sine", "stinger", seat, 0.17);
    this.playTexture("waxSeal", "stinger", seat, 0.78, impact, false, 0.16, 1, undefined, true);
    this.playTexture("paperTear", "stinger", seat, 0.6, impact + 0.012, false, 0.18, 1, undefined, true);
    this.playSynthBrass([523.25, 622.25, 739.99, 987.77], impact + 0.035, seat, 0.12);
  }

  private playHeroSignature(characterId: HeroCue, now: number, seat: AudioSeat, intensity: number): void {
    const level = Math.max(0.35, Math.min(1.3, intensity));
    switch (characterId) {
      case "caesar":
        this.playTexture("scissors", "stinger", seat, 0.53 * level, now, false, 0.18);
        this.playTexture("paperTear", "stinger", seat, 0.34 * level, now + 0.065, false, 0.17);
        this.playAsset("bell_theatre", "stinger", seat, 0.22 * level, now + 0.1, 0.2, 1.32);
        return;
      case "h_k_charles":
        if (!this.playAsset("wax_stamp", "stinger", seat, 0.68 * level, now, 0.2)) {
          this.playTexture("waxSeal", "stinger", seat, 0.65 * level, now, false, 0.22);
        }
        this.playBrass([392, 523.25, 587.33], now + 0.04, seat, 0.125 * level);
        return;
      case "c_k_alexandre":
        this.playTexture("scissors", "stinger", seat, 0.54 * level, now, true, 0.18);
        this.playTexture("ceramic", "stinger", seat, 0.34 * level, now + 0.08, false, 0.22);
        return;
      case "lahire":
        if (!this.playAsset("snare_roll", "stinger", seat, 0.62 * level, now, 0.18)) {
          for (let index = 0; index < 4; index += 1) {
            this.playTexture("brushSnare", "stinger", seat, 0.26 * level, now + index * 0.048, false, 0.2);
          }
        }
        this.playBrass([392, 523.25, 659.25], now + 0.22, seat, 0.125 * level);
        return;
      case "d_j_hector":
        this.playTexture("paperTear", "stinger", seat, 0.6 * level, now, false, 0.17);
        return;
      case "s_j_ogier":
        this.playTexture("paperTear", "stinger", seat, 0.43 * level, now, true, 0.18);
        this.playBrassChord([587.33, 440, 293.66], now + 0.045, 0.34, 0.08 * level, "stinger", seat, 0.2);
        return;
      case "s_k_david":
        this.playPluckSequence([523.25, 659.25, 783.99, 1046.5, 1318.51], now, seat, 0.17, 0.09);
        return;
      case "c_q_argine":
        this.playTexture("ceramic", "stinger", seat, 0.3 * level, now, false, 0.22);
        this.playTexture("ceramic", "stinger", seat, 0.22 * level, now + 0.075, false, 0.22, 1.18);
        this.playPluckSequence([523.25, 783.99, 1046.5], now + 0.1, seat, 0.06, 0.085 * level);
        return;
      case "d_q_rachel":
        this.playTexture("feltSlide", "stinger", seat, 0.37 * level, now, false, 0.19);
        this.playTexture("cardFlick", "stinger", seat, 0.31 * level, now + 0.09, false, 0.17);
        this.playTexture("cardFlick", "stinger", seat, 0.24 * level, now + 0.16, false, 0.16, 1.14);
        return;
      case "c_j_lancelot":
        this.playBrassChord([392, 493.88, 587.33], now, 0.48, 0.085 * level, "stinger", seat, 0.24);
        this.playTexture("ceramic", "stinger", seat, 0.22 * level, now + 0.22, false, 0.24);
        return;
      case "s_q_pallas":
        if (!this.playAsset("latch_click", "stinger", seat, 0.42 * level, now, 0.16)) {
          this.playTexture("woodTap", "stinger", seat, 0.23 * level, now, false, 0.16);
        }
        this.playTexture("scissors", "stinger", seat, 0.22 * level, now + 0.15, false, 0.15);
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

  private playSynthPluckSequence(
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

  private playSynthBrass(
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
    frequencies.forEach((frequency) => {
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
      samples[index] = (next + nextNeighbor) * 0.4975;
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

  private playPluckSequence(
    frequencies: readonly number[],
    time: number,
    seat: AudioSeat,
    stepSeconds: number,
    level: number,
  ): void {
    frequencies.forEach((frequency, index) => {
      this.playInstrumentNote(
        "harp",
        frequency,
        time + index * stepSeconds,
        0.62,
        level,
        "stinger",
        seat,
      );
    });
  }

  private playInstrumentNote(
    instrument: "harp" | "brass" | "pizzicato",
    frequency: number,
    time: number,
    duration: number,
    level: number,
    _track: AudioTrack,
    seat: AudioSeat,
  ): void {
    this.instrumentBank?.play(instrument, frequency, time, duration, level, seat);
  }

  private playBrass(
    frequencies: readonly number[],
    time: number,
    seat: AudioSeat,
    level: number,
  ): void {
    frequencies.forEach((frequency, index) => {
      this.playInstrumentNote(
        "brass",
        frequency,
        time + index * 0.018,
        0.3,
        level / Math.sqrt(index + 1),
        "stinger",
        seat,
      );
    });
  }

  private playBrassChord(
    frequencies: readonly number[],
    time: number,
    duration: number,
    level: number,
    track: AudioTrack,
    seat: AudioSeat,
    _wet: number,
  ): void {
    frequencies.forEach((frequency, index) => {
      this.playInstrumentNote(
        "brass",
        frequency,
        time + index * 0.018,
        duration,
        level / Math.sqrt(index + 1),
        track,
        seat,
      );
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
    preferSynth = false,
  ): void {
    const context = this.context;
    const buses = this.buses;
    if (!context || !buses || context.state !== "running") return;

    const external = this.sampleLoader?.get(textureCueFor(texture)) ?? [];
    const builtIn = this.synthBank?.get(texture) ?? [];
    const variants = preferSynth
      ? builtIn.length > 0
        ? builtIn
        : external
      : external.length > 0
        ? external
        : builtIn;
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
    const scaledDuration = buffer.duration / randomizedRate;
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(randomizedRate, time);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(randomizedLevel, time + 0.003);
    envelope.gain.setValueAtTime(randomizedLevel, time + Math.max(0.008, scaledDuration * 0.72));
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + scaledDuration);
    source.connect(envelope);
    const route = buses.createVoiceRoute(track, seat, wet);
    envelope.connect(route.panner);
    if (panMotion) {
      route.panner.pan.setValueAtTime(panMotion.from, time);
      route.panner.pan.linearRampToValueAtTime(panMotion.to, time + panMotion.duration);
    }
    const endTime = time + scaledDuration + 0.015;
    this.trackVoice(source, [envelope], route, endTime);
    source.start(time);
    source.stop(endTime);
  }

  private playAsset(
    name: AudioAssetKey,
    track: AudioTrack,
    seat: AudioSeat,
    level: number,
    time: number,
    wet: number,
    playbackRate = 1,
  ): boolean {
    const context = this.context;
    const buses = this.buses;
    const buffers = this.sampleLoader?.get(name) ?? [];
    if (!context || !buses || buffers.length === 0 || context.state !== "running") return false;
    const previous = this.assetLastVariant.get(name) ?? -1;
    const index = roundRobinIndex(buffers.length, previous, this.random());
    const buffer = buffers[index];
    if (!buffer) return false;
    this.assetLastVariant.set(name, index);
    const rate = Math.max(0.5, Math.min(1.8, playbackRate));
    const source = context.createBufferSource();
    const envelope = context.createGain();
    const scaledDuration = Math.min(buffer.duration / rate, 1.4);
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(rate, time);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(level, time + 0.003);
    envelope.gain.setValueAtTime(level, time + Math.max(0.008, scaledDuration * 0.78));
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + scaledDuration);
    source.connect(envelope);
    const route = buses.createVoiceRoute(track, seat, wet);
    envelope.connect(route.panner);
    const endTime = time + scaledDuration + 0.015;
    this.trackVoice(source, [envelope], route, endTime);
    source.start(time);
    source.stop(endTime);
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

  private duckBgm(_duration = 0.38): void {
    // No background music track to duck.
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

function textureCueFor(texture: PhysicalTexture): AudioAssetKey {
  switch (texture) {
    case "cardFlick":
      return "card_flick";
    case "feltSlide":
      return "card_slide";
    case "woodTap":
      return "wood_knock";
    case "scissors":
      return "scissors_snip";
    case "ceramic":
      return "bell_theatre";
    case "waxSeal":
      return "card_slam";
    case "brushSnare":
      return "snare_roll";
    case "paperTear":
      return "paper_rip";
  }
}
