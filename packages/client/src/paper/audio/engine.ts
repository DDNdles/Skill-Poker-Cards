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
  private readonly externalLastVariant = new Map<PaperSoundName, number>();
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
    if (
      name !== "card_hover" &&
      name !== "card_select" &&
      name !== "card_deselect" &&
      name !== "card_play" &&
      name !== "paper_cover" &&
      name !== "slide" &&
      this.playRegisteredCue(name, options, seat, now)
    ) {
      return;
    }

    switch (name) {
      case "bell":
        this.playTexture("ceramic", "stinger", seat, 0.56, now, false, 0.2);
        return;
      case "cut":
        this.playTexture("scissors", "sfx", seat, 0.64, now, false, 0.13);
        this.playTexture("scissors", "sfx", seat, 0.5, now + 0.047, false, 0.13, 1.08);
        this.playAsset("bell_theatre", "sfx", seat, 0.14, now + 0.052, 0.12, 1.35);
        return;
      case "slam":
      case "stamp":
        if (!this.playAsset("wax_stamp", "sfx", seat, name === "slam" ? 0.82 : 0.74, now, 0.14)) {
          this.playTexture("waxSeal", "sfx", seat, name === "slam" ? 0.82 : 0.74, now, false, 0.13);
        }
        this.playTexture("cardFlick", "sfx", seat, 0.26, now + 0.026, false, 0.1);
        return;
      case "riffle":
        this.playTexture("feltSlide", "sfx", seat, 0.44, now, false, 0.1);
        return;
      case "slide":
        this.playTexture("cardFlick", "sfx", seat, 0.44, now, false, 0.1, 1, undefined, true);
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
        this.playTexture("cardFlick", "sfx", seat, 0.24, now, false, 0.11, 1.22, undefined, true);
        return;
      case "bid_0":
      case "bid_1":
      case "bid_2":
      case "bid_3":
        this.playBidVoices(name, seat, now, options.intensity ?? 0.7);
        return;
      case "landlord_fanfare":
        this.duckBgm();
        this.playBrass([392, 523.25, 659.25, 783.99], now, seat, 0.17);
        this.playPluckSequence([523.25, 659.25, 783.99, 1046.5], now + 0.12, seat, 0.055, 0.095);
        this.playTexture("ceramic", "stinger", seat, 0.34, now + 0.25, false, 0.22);
        return;
      case "multiplier_surge": {
        const force = Math.min(1.45, 1 + Math.log2(Math.max(1, options.multiplier ?? 1)) * 0.08);
        this.duckBgm(0.34);
        this.playTexture("ceramic", "stinger", seat, 0.34 * force, now, false, 0.2);
        this.playTexture("ceramic", "stinger", seat, 0.28 * force, now + 0.08, false, 0.2, 1.13);
        this.playBrassChord([392, 493.88, 587.33], now + 0.05, 0.38, 0.075 * force, "stinger", seat, 0.2);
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
        this.playBrassChord([523.25, 659.25], now + 0.018, 0.18, 0.065, "stinger", seat, 0.18);
        this.duckBgm();
        return;
      case "pass":
        this.playTexture("woodTap", "sfx", seat, 0.48, now, false, 0.1);
        return;
      case "low_card_alert":
        this.playTexture("ceramic", "stinger", seat, 0.36, now, false, 0.2, 1.06);
        this.playPluckSequence([659.25, 880], now + 0.04, seat, 0.09, 0.085);
        return;
      case "countdown":
        if (!this.playAsset("tick_watch", "ui", seat, 0.26, now, 0.06)) {
          this.playTexture("woodTap", "ui", seat, 0.22, now, false, 0.08, 1.28);
        }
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
    const seats: readonly AudioSeat[] = ["left", "player", "right"];
    for (let index = 0; index < safeCount; index += 1) {
      const time = now + 0.07 + index * 0.043;
      const pitch = 0.94 + (0.18 * index) / Math.max(1, safeCount - 1);
      const targetSeat = seats[Math.min(2, Math.floor((index * 3) / safeCount))] ?? seat;
      this.playTexture("cardFlick", "sfx", targetSeat, 0.27, time, false, 0.1, pitch);
    }
  }

  private playCardPlayVoices(options: PaperSoundOptions, now: number): void {
    const seat = options.seat ?? "center";
    const count = Math.max(1, options.cardCount ?? 1);
    if (count === 1) {
      this.playTexture("cardFlick", "sfx", seat, 0.43, now, false, 0.12, 1, undefined, true);
    } else if (count === 2) {
      this.playTexture("woodTap", "sfx", seat, 0.42, now, false, 0.13, 1, undefined, true);
      this.playTexture("cardFlick", "sfx", seat, 0.25, now + 0.018, false, 0.12, 1.12, undefined, true);
    } else if (count < 5) {
      this.playTexture("waxSeal", "sfx", seat, 0.56, now, false, 0.13, 1, undefined, true);
      this.playTexture("cardFlick", "sfx", seat, 0.21, now + 0.028, false, 0.12, 1, undefined, true);
    } else {
      this.playTexture("waxSeal", "sfx", seat, 0.68, now, false, 0.14, 1, undefined, true);
      this.playTexture("woodTap", "sfx", seat, 0.33, now + 0.035, false, 0.13, 1, undefined, true);
    }

    if (options.coversTableCard) {
      this.playTexture("cardFlick", "sfx", seat, 0.1, now + 0.024, false, 0.1, 1.32, undefined, true);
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
    const dropCount = step === 0 ? 1 : step === 1 ? 2 : 3;
    for (let index = 0; index < dropCount; index += 1) {
      this.playAsset("chip_clink", "sfx", seat, 0.2 + intensity * 0.08, now + index * 0.055, 0.06);
    }
  }

  private playStraightSequence(now: number, seat: AudioSeat, cardCount: number, harp: boolean): void {
    const noteCount = Math.max(3, Math.min(12, cardCount));
    const duration = harp ? 0.46 : 0.13;
    const pluckTrack: AudioTrack = harp ? "stinger" : "sfx";
    for (let index = 0; index < noteCount; index += 1) {
      const note = HARP_NOTES[Math.min(HARP_NOTES.length - 1, index)] ?? 1318.51;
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
    const force = Math.min(1.45, 1 + Math.log2(Math.max(1, multiplier)) * 0.085);
    this.playTexture("paperTear", "stinger", seat, 0.18, now, true, 0.14, 0.88);
    const impact = now + 0.05;
    this.playAsset("bomb_impact", "stinger", seat, Math.min(0.95, 0.78 * force), impact, 0.18);
    this.playTexture("waxSeal", "stinger", seat, 0.46 * force, impact, false, 0.14);
    this.playTexture("paperTear", "stinger", seat, 0.36 * force, impact + 0.014, false, 0.16);
    this.playTexture("ceramic", "stinger", seat, Math.min(0.45, 0.2 * force), impact + 0.075, false, 0.2);
    this.playBrass([261.63, 311.13, 369.99, 493.88], impact + 0.035, seat, 0.11 * force);
  }

  private playRocketSound(now: number, seat: AudioSeat): void {
    this.duckBgm(0.46);
    this.playTexture("paperTear", "stinger", seat, 0.32, now, true, 0.18, 0.9);
    const impact = now + 0.08;
    this.playAsset("rocket_impact", "stinger", seat, 0.92, impact, 0.22);
    this.playTexture("waxSeal", "stinger", seat, 0.5, impact, false, 0.15);
    this.playTexture("paperTear", "stinger", seat, 0.44, impact + 0.014, false, 0.18);
    this.playBrass([261.63, 311.13, 392, 523.25], impact + 0.04, seat, 0.15);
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

  private playPluck(
    frequency: number,
    time: number,
    mood: BgmMood,
    seat: AudioSeat = "center",
    level?: number,
    duration?: number,
    track: AudioTrack = "sfx",
  ): void {
    const volume = level ?? (mood === "lobby" ? 0.1 : mood === "tension" ? 0.145 : 0.125);
    this.playInstrumentNote("pizzicato", frequency, time, duration ?? 0.44, volume, track, seat);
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
    track: AudioTrack,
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
    wet: number,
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
    if (variants.length === 0) return;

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
    const scaledDuration = buffer.duration / randomizedRate;
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(randomizedRate, time);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(level, time + 0.003);
    envelope.gain.setValueAtTime(level, time + Math.max(0.008, scaledDuration * 0.72));
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + scaledDuration);
    source.connect(envelope);
    const wet = track === "stinger" || track === "bgm" ? 0.22 : track === "sfx" ? 0.13 : 0.08;
    const route = this.buses?.createVoiceRoute(track, seat, wet);
    if (!route) return false;
    if (name === "plane" || name === "combo_airplane") {
      route.panner.pan.setValueAtTime(seatPan(options.fromSeat ?? seat), time);
      route.panner.pan.linearRampToValueAtTime(
        seatPan(options.toSeat ?? oppositeSeat(seat)),
        time + Math.min(0.42, scaledDuration),
      );
    }
    envelope.connect(route.panner);
    const endTime = time + scaledDuration + 0.015;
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
