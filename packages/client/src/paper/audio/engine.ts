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
import { InstrumentBank, type LocalInstrument } from "./instrumentBank.js";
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
    this.play(
      "card_play",
      {
        comboKind,
        cardCount,
        seat,
        coversTableCard,
      },
      priority,
    );
  }

  playBid(bid: number, seat: AudioSeat): void {
    const cue: PaperSoundName =
      bid >= 3 ? "bid_3" : bid === 2 ? "bid_2" : bid === 1 ? "bid_1" : "bid_0";
    this.play(cue, { seat, intensity: Math.max(0.35, Math.min(1.2, bid / 3)) });
  }

  playHeroStinger(characterId: CharacterId, seat: AudioSeat = "center", intensity = 1): void {
    if (!isHeroCue(characterId)) return;
    this.play("hero_stinger", { characterId, seat, intensity }, CUE_PRIORITY.hero_stinger);
  }

  playCaesarHesitation(seat: AudioSeat): void {
    if (!this.context || !this.buses || !this.isEnabled) return;
    const time = this.context.currentTime + 0.01;
    // Real pizzicato string double-pluck + subtle CC0 mechanical metal click
    this.playInstrumentNote("pizzicato", 329.63, time, 0.24, 0.14, "stinger", seat);
    this.playInstrumentNote("pizzicato", 311.13, time + 0.17, 0.22, 0.11, "stinger", seat);
    this.playAsset("metal_latch", "stinger", seat, 0.22, time + 0.01, 0.12, 1.08);
    this.playAsset("metal_latch", "stinger", seat, 0.15, time + 0.18, 0.12, 0.94);
  }

  playLowCardAlert(seat: AudioSeat, remaining: 1 | 2): void {
    this.play("low_card_alert", { seat, cardCount: remaining });
  }

  playRoundSettlement(won: boolean, seat: AudioSeat = "center"): void {
    this.play(won ? "round_win" : "round_loss", { seat, intensity: 1 });
  }

  playUnoReverse(seat: AudioSeat = "center", direction: 1 | -1 = -1): void {
    if (!this.context || !this.buses || !this.isEnabled) return;
    const now = this.context.currentTime + 0.008;
    // Crisp paper flip + directional swoosh + bright non-character 3-note chime
    this.playAsset("book_flip", "sfx", seat, 0.48, now, 0.08, direction === -1 ? 1.14 : 0.94);
    this.playAsset("prop_whoosh", "sfx", seat, 0.44, now + 0.025, 0.08, direction === -1 ? 1.18 : 0.88);
    const notes = direction === -1 ? [659.25, 523.25, 783.99] : [523.25, 659.25, 880.0];
    notes.forEach((freq, idx) => {
      this.playInstrumentNote("vibes", freq, now + 0.04 + idx * 0.068, 0.34, 0.14, "stinger", seat);
    });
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
      // --- Warm Soft-Mallet Vibraphone Bell (sound toggle) ---
      case "bell":
        this.playInstrumentNote("vibes", 392.0, now, 0.72, 0.22, "stinger", seat);
        this.playInstrumentNote("vibes", 587.33, now + 0.065, 0.78, 0.16, "stinger", seat);
        return;

      // --- Caesar Cut (Real Violin Spiccato + Pizzicato + CC0 Blade Slice) ---
      case "cut":
        this.playInstrumentNote("violin", 440.0, now, 0.28, 0.22, "stinger", seat);
        this.playInstrumentNote("pizzicato", 659.25, now + 0.012, 0.28, 0.16, "stinger", seat);
        this.playAsset("blade_slice", "sfx", seat, 0.42, now, 0.12, 1.04);
        this.playInstrumentNote("violin", 587.33, now + 0.075, 0.34, 0.24, "stinger", seat);
        this.playAsset("blade_slice", "sfx", seat, 0.34, now + 0.075, 0.12, 1.18);
        return;

      // --- CC0 Kenney Tabletop Impacts & Card Handling ---
      case "slam":
        this.playAsset("table_slam", "sfx", seat, 0.54, now, 0.12, 0.98);
        this.playAsset("card_shove", "sfx", seat, 0.34, now + 0.018, 0.1, 0.96);
        return;
      case "stamp":
        this.playAsset("book_stamp", "sfx", seat, 0.38, now, 0.12, 0.96);
        this.playAsset("wood_knock", "sfx", seat, 0.22, now + 0.024, 0.1, 0.85);
        return;
      case "riffle":
        this.playAsset("card_shuffle", "sfx", seat, 0.48, now, 0.1, 1.0);
        return;
      case "slide":
        this.playAsset("card_fan", "sfx", seat, 0.44, now, 0.1, 1.04);
        return;
      case "card_hover":
        this.playAsset("card_slide", "ui", seat, 0.24, now, 0.06, 1.14);
        return;
      case "card_select":
      case "card_deselect": {
        const pitch = selectionPitchRatio(options.selectedCount ?? 1, name === "card_deselect");
        const isSelect = name === "card_select";
        const naturalRate = isSelect
          ? Math.min(1.18, 0.98 + (pitch - 1) * 0.45)
          : 0.86;
        this.playAsset(
          "card_slide",
          "sfx",
          seat,
          isSelect ? 0.42 : 0.34,
          now,
          0.07,
          naturalRate,
        );
        return;
      }
      case "ui_tap":
        this.playAsset("chip_lay", "ui", seat, 0.62, now, 0.06, 1.18);
        return;
      case "ui_tab":
        this.playAsset("book_flip", "ui", seat, 0.36, now, 0.08, 1.08);
        return;
      case "ui_invalid":
        this.playAsset("wood_knock", "ui", seat, 0.36, now, 0.08, 0.84);
        this.playAsset("wood_knock", "ui", seat, 0.3, now + 0.11, 0.08, 0.76);
        return;
      case "ui_warn":
        this.playAsset("claves_hit", "ui", seat, 0.58, now, 0.08, 1.0);
        this.playAsset("claves_hit", "ui", seat, 0.46, now + 0.11, 0.08, 0.88);
        this.playInstrumentNote("marimba", 293.66, now + 0.015, 0.28, 0.16, "ui", seat);
        return;
      case "deal":
        this.playDealVoices(options.cardCount ?? 10, seat, now);
        return;
      case "card_play":
        this.playCardPlayVoices(options, now);
        return;
      case "paper_cover":
        this.playAsset("card_place", "sfx", seat, 0.38, now, 0.09, 1.14);
        return;
      case "pass":
        this.playAsset("felt_pat", "sfx", seat, 0.34, now, 0.08, 0.94);
        this.playAsset("pass_brush", "sfx", seat, 0.32, now + 0.018, 0.08, 0.98);
        return;
      case "countdown":
        this.playAsset("claves_hit", "ui", seat, 0.64, now, 0.06, 1.16);
        this.playAsset("metal_latch", "ui", seat, 0.24, now + 0.005, 0.06, 1.32);
        return;

      // --- Bidding, Landlord Fanfare & Multiplier Surge (CC0 Chips + Real Instruments) ---
      case "bid_0":
      case "bid_1":
      case "bid_2":
      case "bid_3":
        this.playBidVoices(name, seat, now, options.intensity ?? 0.7);
        return;
      case "landlord_fanfare":
        this.playAsset("timpani_mid", "stinger", seat, 0.46, now, 0.16, 1.0);
        this.playBrass([392.0, 523.25, 659.25, 783.99], now + 0.02, seat, 0.16, 0.065);
        this.playAsset("chip_stack", "sfx", seat, 0.34, now + 0.26, 0.14, 1.04);
        return;
      case "multiplier_surge": {
        const force = Math.min(1.25, 1 + Math.log2(Math.max(1, options.multiplier ?? 1)) * 0.06);
        this.playAsset("chip_stack", "sfx", seat, 0.42 * force, now, 0.14, 1.02);
        this.playInstrumentNote("marimba", 523.25, now + 0.02, 0.32, 0.15 * force, "stinger", seat);
        this.playInstrumentNote("vibes", 659.25, now + 0.085, 0.48, 0.17 * force, "stinger", seat);
        this.playInstrumentNote("vibes", 783.99, now + 0.15, 0.56, 0.18 * force, "stinger", seat);
        this.playAsset("glock_g5", "stinger", seat, 0.24 * force, now + 0.2, 0.18, 1.0);
        return;
      }
      case "low_card_alert":
        this.playAsset("tubular_g4", "stinger", seat, 0.3, now, 0.18, 1.0);
        this.playInstrumentNote("vibes", 523.25, now + 0.015, 0.46, 0.18, "stinger", seat);
        this.playInstrumentNote("vibes", 659.25, now + 0.16, 0.5, 0.19, "stinger", seat);
        if (options.cardCount === 1) {
          this.playAsset("tubular_c5", "stinger", seat, 0.32, now + 0.28, 0.2, 1.0);
          this.playAsset("glock_g5", "stinger", seat, 0.26, now + 0.31, 0.2, 1.0);
          this.playInstrumentNote("vibes", 783.99, now + 0.31, 0.56, 0.2, "stinger", seat);
        }
        return;

      // --- PRESERVED APPROVED CUES (DO NOT ALTER): straight, airplane, harp, win, loss ---
      case "straight":
      case "combo_straight":
        this.playOriginalStraightSequence(now, seat, options.cardCount ?? 6);
        return;
      case "harp":
        this.playDavidHarpSequence(now, seat, options.cardCount ?? 6);
        return;
      case "plane":
      case "combo_airplane":
        this.playAirplaneSound(now, options);
        return;
      case "round_win":
        this.playSynthBrass([392, 493.88, 587.33, 783.99], now, seat, 0.2);
        this.playSynthPluckSequence(
          [523.25, 659.25, 783.99, 1046.5, 1318.51],
          now + 0.11,
          seat,
          0.18,
          0.075,
        );
        this.playSynthTexture("ceramic", "stinger", seat, 0.36, now + 0.76, 0.24, 1);
        return;
      case "round_loss":
        this.playSynthPluckSequence([392, 369.99, 349.23, 311.13], now, seat, 0.22, 0.062);
        this.playSynthTexture("cardFlick", "sfx", seat, 0.32, now + 0.95, 0.11, 0.78);
        return;

      // --- Acoustic Orchestral Bomb & Rocket (Real Bass Drum + Timpani + Crash/Gong + Brass) ---
      case "bomb":
      case "combo_bomb":
        this.playBombSound(now, options.multiplier ?? 1, seat);
        return;
      case "rocket":
      case "combo_rocket":
        this.playRocketSound(now, seat);
        return;

      // --- Dramatic Orchestral Skill Cut-In ---
      case "cutin":
        this.playAsset("timpani_mid", "stinger", seat, 0.42, now, 0.15, 1.04);
        this.playAsset("book_flip", "sfx", seat, 0.32, now, 0.1, 1.12);
        this.playInstrumentNote("violin", 293.66, now + 0.015, 0.32, 0.22, "stinger", seat);
        this.playInstrumentNote("violin", 587.33, now + 0.032, 0.36, 0.22, "stinger", seat);
        this.playBrassChord([293.66, 440.0], now + 0.035, 0.32, 0.12, "stinger", seat, 0.18);
        return;

      case "hero_stinger":
        if (options.characterId && isHeroCue(options.characterId)) {
          this.playHeroSignature(options.characterId, now, seat, options.intensity ?? 1);
        }
        return;

      // --- Interactive Tabletop Props (Freesound CC0 Real Foley) ---
      case "prop_egg_throw":
        this.playAsset("prop_whoosh", "sfx", seat, 0.56, now, 0.08, 1.06);
        return;
      case "prop_egg_splat":
        this.playAsset("prop_egg_crack", "sfx", seat, 0.52, now, 0.08, 1.02);
        this.playAsset("prop_egg_splat", "sfx", seat, 0.72, now + 0.025, 0.1, 0.98);
        return;
      case "prop_cappuccino_throw":
        this.playAsset("prop_whoosh", "sfx", seat, 0.34, now, 0.08, 0.92);
        this.playAsset("prop_cup_clink", "sfx", seat, 0.44, now + 0.03, 0.08, 1.04);
        return;
      case "prop_cappuccino_pour":
        this.playAsset("prop_coffee_pour", "sfx", seat, 0.84, now, 0.14, 1.0);
        this.playAsset("prop_cup_clink", "sfx", seat, 0.36, now + 1.12, 0.1, 0.96);
        this.playInstrumentNote("vibes", 587.33, now + 1.16, 0.42, 0.1, "stinger", seat);
        return;

      // --- Tactical Shop Items ---
      case "shop_buy":
        this.playAsset("chip_stack", "ui", seat, 0.56, now, 0.06, 1.05);
        this.playAsset("glock_g5", "stinger", seat, 0.42, now + 0.05, 0.04, 1.0);
        return;
      case "item_fog":
        this.playAsset("pass_brush", "sfx", seat, 0.68, now, 0.08, 0.72);
        this.playAsset("gong_hit", "stinger", seat, 0.38, now + 0.06, 0.06, 0.86);
        this.playInstrumentNote("clarinet", 220.0, now + 0.08, 0.65, 0.16, "stinger", seat);
        this.playInstrumentNote("vibes", 261.63, now + 0.14, 0.55, 0.13, "stinger", seat);
        return;
      case "item_fog_miss":
        this.playAsset("pass_brush", "sfx", seat, 0.55, now, 0.08, 0.84);
        this.playAsset("wood_knock", "sfx", seat, 0.48, now + 0.03, 0.06, 0.78);
        this.playInstrumentNote("bassoon", 185.0, now + 0.06, 0.34, 0.22, "stinger", seat);
        this.playInstrumentNote("bassoon", 146.83, now + 0.2, 0.38, 0.2, "stinger", seat);
        return;
      case "item_fog_reveal":
        this.playAsset("card_fan", "sfx", seat, 0.42, now, 0.06, 1.12);
        this.playInstrumentNote("vibes", 523.25, now + 0.02, 0.36, 0.14, "stinger", seat);
        this.playInstrumentNote("vibes", 659.25, now + 0.1, 0.4, 0.14, "stinger", seat);
        return;
      case "item_dayun":
        // Heavy truck dual-tone brass horn -> roaring rumble -> massive crash!
        this.playBrassChord([196.0, 246.94], now, 0.38, 0.26, "stinger", seat, 0.04);
        this.playAsset("timpani_lo", "sfx", seat, 0.72, now + 0.14, 0.08, 0.86);
        this.playAsset("bdrum_heavy", "sfx", seat, 0.88, now + 0.34, 0.08, 0.9);
        this.playAsset("impact_heavy", "sfx", seat, 0.9, now + 0.36, 0.08, 0.92);
        this.playAsset("cymbal_crash", "stinger", seat, 0.54, now + 0.38, 0.08, 0.94);
        return;
      case "item_zhang_xuefeng":
        this.playAsset("bell_theatre", "stinger", seat, 0.58, now, 0.06, 1.14);
        this.playAsset("table_slam", "sfx", seat, 0.74, now + 0.06, 0.06, 1.0);
        this.playAsset("anvil_hit", "sfx", seat, 0.46, now + 0.12, 0.05, 1.08);
        this.playBrassChord([329.63, 440.0, 493.88], now + 0.12, 0.42, 0.2, "stinger", seat, 0.03);
        return;
      case "item_zxf_eliminate":
        this.playAsset("gong_hit", "stinger", seat, 0.86, now, 0.06, 0.82);
        this.playAsset("bdrum_heavy", "sfx", seat, 0.92, now + 0.02, 0.06, 0.82);
        this.playAsset("cymbal_crash", "stinger", seat, 0.68, now + 0.05, 0.08, 0.88);
        this.playBrassChord([146.83, 174.61, 220.0], now + 0.08, 0.72, 0.26, "stinger", seat, 0.05);
        return;
      case "item_troublemaker":
        this.playAsset("card_shuffle", "sfx", seat, 0.72, now, 0.08, 1.15);
        this.playInstrumentNote("pizzicato", 523.25, now + 0.04, 0.18, 0.22, "stinger", seat);
        this.playInstrumentNote("marimba", 392.0, now + 0.12, 0.18, 0.22, "stinger", seat);
        this.playInstrumentNote("pizzicato", 587.33, now + 0.2, 0.18, 0.22, "stinger", seat);
        this.playInstrumentNote("marimba", 329.63, now + 0.28, 0.24, 0.22, "stinger", seat);
        this.playAsset("card_fan", "sfx", seat, 0.56, now + 0.3, 0.08, 0.92);
        return;
    }
  }

  private playDealVoices(count: number, seat: AudioSeat, now: number): void {
    const safeCount = Math.max(8, Math.min(12, Math.trunc(count)));
    this.playAsset("card_fan", "sfx", seat, 0.32, now, 0.08, 1.02);
    for (let index = 0; index < safeCount; index += 1) {
      const time = now + 0.075 + index * 0.048;
      const pitch = 0.94 + index * 0.016;
      this.playAsset(
        index % 2 === 0 ? "card_slide" : "card_place",
        "sfx",
        seat,
        0.26,
        time,
        0.07,
        pitch,
      );
    }
  }

  private playCardPlayVoices(options: PaperSoundOptions, now: number): void {
    const seat = options.seat ?? "center";
    const count = Math.max(1, options.cardCount ?? 1);
    // Clean, noise-free, volume-balanced Kenney CC0 casino card recordings
    if (count === 1) {
      this.playAsset("card_place", "sfx", seat, 0.44, now, 0.09, 1.0);
    } else if (count === 2) {
      this.playAsset("card_place", "sfx", seat, 0.38, now, 0.09, 0.96);
      this.playAsset("card_place", "sfx", seat, 0.32, now + 0.038, 0.09, 1.08);
    } else if (count < 5) {
      this.playAsset("card_shove", "sfx", seat, 0.38, now, 0.1, 1.02);
      this.playAsset("card_place", "sfx", seat, 0.24, now + 0.032, 0.09, 1.06);
    } else {
      this.playAsset("card_shove", "sfx", seat, 0.4, now, 0.1, 0.96);
      this.playAsset("card_fan", "sfx", seat, 0.28, now + 0.028, 0.1, 1.05);
    }

    if (options.coversTableCard) {
      this.playAsset("card_place", "sfx", seat, 0.14, now + 0.028, 0.08, 1.16);
    }
  }

  private playBidVoices(
    cue: "bid_0" | "bid_1" | "bid_2" | "bid_3",
    seat: AudioSeat,
    now: number,
    intensity: number,
  ): void {
    if (cue === "bid_0") {
      this.playAsset("wood_knock", "sfx", seat, 0.34, now, 0.09, 0.95);
      return;
    }
    const level = Math.max(0.7, Math.min(1.15, intensity));
    if (cue === "bid_1") {
      this.playAsset("chip_lay", "sfx", seat, 0.42, now, 0.1, 1.0);
      this.playInstrumentNote("marimba", 392.0, now + 0.015, 0.28, 0.16 * level, "stinger", seat);
      return;
    }
    if (cue === "bid_2") {
      this.playAsset("chip_collide", "sfx", seat, 0.44, now, 0.12, 1.02);
      this.playInstrumentNote("marimba", 392.0, now + 0.01, 0.26, 0.15 * level, "stinger", seat);
      this.playInstrumentNote("marimba", 493.88, now + 0.075, 0.3, 0.18 * level, "stinger", seat);
      return;
    }
    this.playAsset("chip_stack", "sfx", seat, 0.46, now, 0.14, 1.04);
    this.playInstrumentNote("marimba", 493.88, now + 0.01, 0.26, 0.16 * level, "stinger", seat);
    this.playInstrumentNote("vibes", 587.33, now + 0.075, 0.42, 0.18 * level, "stinger", seat);
    this.playInstrumentNote("vibes", 783.99, now + 0.145, 0.48, 0.2 * level, "stinger", seat);
  }

  // --- PRESERVED APPROVED STRAIGHT ---
  private playOriginalStraightSequence(now: number, seat: AudioSeat, cardCount: number): void {
    const noteCount = Math.max(3, Math.min(12, cardCount));
    for (let index = 0; index < noteCount; index += 1) {
      const note = PENTATONIC[Math.min(PENTATONIC.length - 1, index)] ?? 1318.51;
      const time = now + index * 0.036;
      this.playKarplusStrong(note, time, 0.13, 0.07, "sfx", seat, 0.22);
      this.playSynthTexture("cardFlick", "sfx", seat, 0.12, time, 0.13, 0.88 + index * 0.035);
    }
  }

  // --- PRESERVED APPROVED DAVID HARP STRAIGHT ---
  private playDavidHarpSequence(now: number, seat: AudioSeat, cardCount: number): void {
    const noteCount = Math.max(3, Math.min(12, cardCount));
    for (let index = 0; index < noteCount; index += 1) {
      const note = HARP_NOTES[Math.min(HARP_NOTES.length - 1, index)] ?? 1318.51;
      const time = now + index * 0.046;
      this.playInstrumentNote("harp", note, time, 0.46, 0.12, "stinger", seat);
      this.playAsset("rachel_flick", "sfx", seat, 0.12, time, 0.13, 0.88 + index * 0.035);
    }
  }

  // --- PRESERVED APPROVED AIRPLANE ---
  private playAirplaneSound(now: number, options: PaperSoundOptions): void {
    const context = this.context;
    const buses = this.buses;
    const fromSeat = options.fromSeat ?? options.seat ?? "left";
    const toSeat = options.toSeat ?? oppositeSeat(fromSeat);
    const fromPan = seatPan(fromSeat);
    const toPan = seatPan(toSeat);

    // 1. Crisp paper-wing launch snap
    this.playAsset("rachel_flick", "sfx", fromSeat, 0.34, now, 0.14, 1.18, {
      from: fromPan,
      to: toPan,
      duration: 0.26,
    });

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

    // 3. Ascending turbine / jet-lift pitch whine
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
    const force = Math.min(1.18, 1 + Math.log2(Math.max(1, multiplier)) * 0.05);
    // Real orchestral percussion & brass bomb impact (zero electronic sine sweep)
    this.playAsset("timpani_hi", "stinger", seat, 0.26 * force, now, 0.14, 1.05);
    const impact = now + 0.045;
    this.playAsset("bdrum_heavy", "stinger", seat, 0.44 * force, impact, 0.18, 0.95);
    this.playAsset("timpani_lo", "stinger", seat, 0.36 * force, impact + 0.01, 0.18, 0.92);
    this.playAsset("impact_heavy", "sfx", seat, 0.32 * force, impact, 0.14, 0.92);
    this.playAsset("cymbal_crash", "stinger", seat, 0.2 * force, impact + 0.015, 0.22, 1.0);
    this.playBrassChord([130.81, 196.0, 261.63, 311.13], impact + 0.03, 0.48, 0.15 * force, "stinger", seat, 0.2);
  }

  private playRocketSound(now: number, seat: AudioSeat): void {
    // Grand double-strike Concert Bass Drum + Timpani + Crash + Gong + Heroic Brass fanfare
    this.playAsset("timpani_lo", "stinger", seat, 0.32, now, 0.16, 0.96);
    this.playAsset("timpani_hi", "stinger", seat, 0.36, now + 0.095, 0.16, 1.08);
    const impact = now + 0.17;
    this.playAsset("bdrum_heavy", "stinger", seat, 0.48, impact, 0.2, 0.92);
    this.playAsset("impact_heavy", "sfx", seat, 0.36, impact, 0.16, 0.88);
    this.playAsset("cymbal_crash", "stinger", seat, 0.28, impact + 0.012, 0.24, 1.0);
    this.playAsset("gong_hit", "stinger", seat, 0.34, impact + 0.03, 0.24, 0.98);
    this.playAsset("bdrum_med", "stinger", seat, 0.34, impact + 0.18, 0.2, 0.98);
    this.playBrassChord([130.81, 196.0, 261.63, 329.63, 523.25], impact + 0.04, 0.75, 0.16, "stinger", seat, 0.22);
  }

  private playHeroSignature(characterId: HeroCue, now: number, seat: AudioSeat, intensity: number): void {
    const level = Math.max(0.35, Math.min(1.25, intensity));
    switch (characterId) {
      // --- PRESERVED APPROVED HEROES (6): lahire, s_k_david, c_q_argine, d_q_rachel, c_j_lancelot (+ harp above) ---
      case "lahire":
        this.playAsset("snare_roll", "stinger", seat, 0.62 * level, now, 0.18);
        this.playBrass([392, 523.25, 659.25], now + 0.22, seat, 0.125 * level);
        return;
      case "s_k_david":
        this.playPluckSequence([523.25, 659.25, 783.99, 1046.5, 1318.51], now, seat, 0.17, 0.09);
        return;
      case "c_q_argine":
        this.playAsset("bell_theatre", "stinger", seat, 0.3 * level, now, 0.22, 1.0);
        this.playAsset("bell_theatre", "stinger", seat, 0.22 * level, now + 0.075, 0.22, 1.18);
        this.playPluckSequence([523.25, 783.99, 1046.5], now + 0.1, seat, 0.06, 0.085 * level);
        return;
      case "d_q_rachel":
        this.playAsset("rachel_slide", "stinger", seat, 0.37 * level, now, 0.19, 1.0);
        this.playAsset("rachel_flick", "stinger", seat, 0.31 * level, now + 0.09, 0.17, 1.0);
        this.playAsset("rachel_flick", "stinger", seat, 0.24 * level, now + 0.16, 0.16, 1.14);
        return;
      case "c_j_lancelot":
        this.playBrassChord([392, 493.88, 587.33], now, 0.48, 0.085 * level, "stinger", seat, 0.24);
        this.playAsset("bell_theatre", "stinger", seat, 0.22 * level, now + 0.22, 0.24, 1.0);
        return;

      // --- REDESIGNED REAL ACOUSTIC INSTRUMENT HERO SIGNATURES (9) ---
      case "caesar":
        // Imperial Roman division: Timpani + razor Violin Spiccato + Brass authority + clean CC0 blade snip
        this.playAsset("timpani_hi", "stinger", seat, 0.44 * level, now, 0.16, 1.02);
        this.playAsset("blade_slice", "sfx", seat, 0.36 * level, now + 0.02, 0.12, 1.08);
        this.playInstrumentNote("violin", 293.66, now + 0.02, 0.26, 0.2 * level, "stinger", seat);
        this.playInstrumentNote("violin", 440.0, now + 0.085, 0.28, 0.22 * level, "stinger", seat);
        this.playInstrumentNote("violin", 587.33, now + 0.15, 0.38, 0.24 * level, "stinger", seat);
        this.playBrassChord([293.66, 440.0], now + 0.14, 0.45, 0.13 * level, "stinger", seat, 0.2);
        return;

      case "h_k_charles":
        // Regal French Court Decree: French Harpsichord arpeggio + solemn Timpani + Tubular Bell
        this.playAsset("timpani_lo", "stinger", seat, 0.44 * level, now, 0.18, 0.96);
        this.playInstrumentSequence(
          "harpsichord",
          [261.63, 329.63, 392.0, 523.25, 659.25],
          now + 0.02,
          0.055,
          0.72,
          0.18 * level,
          seat,
        );
        this.playAsset("tubular_c5", "stinger", seat, 0.28 * level, now + 0.24, 0.22, 1.0);
        return;

      case "c_k_alexandre":
        // Gordian Knot Slash: Blazing Violin Spiccato ascending run + CC0 blade slice + Anvil & Timpani cleave
        this.playInstrumentSequence(
          "violin",
          [293.66, 369.99, 440.0, 587.33],
          now,
          0.042,
          0.26,
          0.22 * level,
          seat,
        );
        this.playAsset("blade_slice", "sfx", seat, 0.36 * level, now + 0.1, 0.12, 1.16);
        this.playAsset("anvil_hit", "stinger", seat, 0.28 * level, now + 0.145, 0.18, 1.06);
        this.playAsset("timpani_mid", "stinger", seat, 0.4 * level, now + 0.15, 0.16, 1.04);
        return;

      case "d_j_hector":
        // Trojan Burn & Ascend: Heroic Timpani double-beat + rising Brass fifth + bright Harpsichord flame flourish
        this.playAsset("timpani_lo", "stinger", seat, 0.42 * level, now, 0.16, 0.98);
        this.playAsset("timpani_hi", "stinger", seat, 0.44 * level, now + 0.12, 0.16, 1.06);
        this.playBrass([174.61, 261.63, 349.23], now + 0.13, seat, 0.145 * level, 0.055);
        this.playInstrumentSequence(
          "harpsichord",
          [349.23, 440.0, 523.25, 698.46],
          now + 0.16,
          0.048,
          0.55,
          0.16 * level,
          seat,
        );
        return;

      case "s_j_ogier":
        // Court Revolution Inversion: Descending French Harpsichord overturn + dark Brass reversal + Timpani
        this.playInstrumentSequence(
          "harpsichord",
          [783.99, 622.25, 523.25, 392.0, 261.63],
          now,
          0.052,
          0.58,
          0.19 * level,
          seat,
        );
        this.playAsset("timpani_lo", "stinger", seat, 0.44 * level, now + 0.18, 0.18, 0.92);
        this.playBrassChord([196.0, 261.63, 311.13], now + 0.18, 0.56, 0.13 * level, "stinger", seat, 0.22);
        return;

      case "s_q_pallas":
        // Tactical Opening Ambush: Stealthy Pizzicato motif + crisp CC0 mechanical latch + cool Vibraphone shimmer
        this.playInstrumentSequence(
          "pizzicato",
          [164.81, 246.94, 329.63],
          now,
          0.068,
          0.34,
          0.18 * level,
          seat,
        );
        this.playAsset("metal_latch", "sfx", seat, 0.34 * level, now + 0.14, 0.12, 1.04);
        this.playInstrumentNote("vibes", 329.63, now + 0.17, 0.65, 0.16 * level, "stinger", seat);
        this.playInstrumentNote("vibes", 493.88, now + 0.22, 0.68, 0.18 * level, "stinger", seat);
        return;

      case "h_q_judith":
        // Thorny Rose Counter-Riposte: Fierce Baroque Violin Spiccato + sharp Harpsichord minor sting
        this.playInstrumentSequence(
          "violin",
          [329.63, 392.0, 493.88, 659.25],
          now,
          0.05,
          0.3,
          0.22 * level,
          seat,
        );
        this.playInstrumentNote("harpsichord", 329.63, now + 0.16, 0.62, 0.17 * level, "stinger", seat);
        this.playInstrumentNote("harpsichord", 392.0, now + 0.18, 0.62, 0.16 * level, "stinger", seat);
        this.playInstrumentNote("harpsichord", 493.88, now + 0.2, 0.65, 0.18 * level, "stinger", seat);
        return;

      case "joker_red":
        // Shapeshifting Trickster Jester: Bouncing staccato Bassoon leap + playful Pizzicato & Marimba pop
        this.playInstrumentSequence(
          "bassoon",
          [130.81, 196.0, 164.81, 220.0, 261.63],
          now,
          0.075,
          0.28,
          0.22 * level,
          seat,
        );
        this.playInstrumentNote("pizzicato", 523.25, now + 0.24, 0.34, 0.16 * level, "stinger", seat);
        this.playInstrumentNote("marimba", 659.25, now + 0.31, 0.42, 0.18 * level, "stinger", seat);
        this.playAsset("glock_c5", "stinger", seat, 0.2 * level, now + 0.33, 0.16, 1.12);
        return;

      case "joker_black":
        // Schrödinger Enigmatic Bluff: Sneaking staccato Clarinet minor/tritone motif + eerie Vibraphone shimmer
        this.playInstrumentSequence(
          "clarinet",
          [293.66, 349.23, 415.3, 493.88],
          now,
          0.082,
          0.3,
          0.22 * level,
          seat,
        );
        this.playInstrumentNote("vibes", 293.66, now + 0.26, 0.72, 0.16 * level, "stinger", seat);
        this.playInstrumentNote("vibes", 415.3, now + 0.31, 0.76, 0.17 * level, "stinger", seat);
        return;
    }
  }

  private playInstrumentSequence(
    instrument: LocalInstrument,
    frequencies: readonly number[],
    time: number,
    stepSeconds: number,
    duration: number,
    level: number,
    seat: AudioSeat,
  ): void {
    frequencies.forEach((frequency, index) => {
      this.playInstrumentNote(
        instrument,
        frequency,
        time + index * stepSeconds,
        duration,
        level,
        "stinger",
        seat,
      );
    });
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
    instrument: LocalInstrument,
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
    stepSeconds = 0.018,
  ): void {
    frequencies.forEach((frequency, index) => {
      this.playInstrumentNote(
        "brass",
        frequency,
        time + index * stepSeconds,
        0.34,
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

  /** Preserved exclusively for approved round_win brass synthesis. */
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
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFrequency),
        time + duration,
      );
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

  /** Preserved exclusively for approved combo_straight, round_win, and round_loss textures. */
  private playSynthTexture(
    texture: PhysicalTexture,
    track: AudioTrack,
    seat: AudioSeat,
    level: number,
    time: number,
    wet: number,
    playbackRate = 1,
  ): void {
    const context = this.context;
    const buses = this.buses;
    if (!context || !buses || context.state !== "running") return;
    const variants = this.synthBank?.get(texture) ?? [];
    if (variants.length === 0) return;
    const previous = this.lastVariant.get(texture) ?? -1;
    const variantIndex = roundRobinIndex(variants.length, previous, this.random());
    this.lastVariant.set(texture, variantIndex);
    const buffer = variants[variantIndex];
    if (!buffer) return;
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
    panMotion?: { readonly from: number; readonly to: number; readonly duration: number },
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
    const rate = Math.max(0.5, Math.min(1.8, playbackRate * (0.98 + this.random() * 0.04)));
    const source = context.createBufferSource();
    const envelope = context.createGain();
    const scaledDuration = Math.min(buffer.duration / rate, 2.2);
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(rate, time);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(level, time + 0.003);
    envelope.gain.setValueAtTime(level, time + Math.max(0.008, scaledDuration * 0.82));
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
    return true;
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
