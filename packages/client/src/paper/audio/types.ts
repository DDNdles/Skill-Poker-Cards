export type AudioSeat = "left" | "player" | "right" | "center";

export type AudioTrack = "sfx" | "ui" | "stinger" | "bgm";

export type BgmMood = "lobby" | "table" | "tension";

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
  | "stamp"
  | "card_hover"
  | "card_select"
  | "card_deselect"
  | "ui_tap"
  | "ui_tab"
  | "ui_invalid"
  | "ui_warn"
  | "deal"
  | "card_play"
  | "paper_cover"
  | "bid_0"
  | "bid_1"
  | "bid_2"
  | "bid_3"
  | "landlord_fanfare"
  | "multiplier_surge"
  | "combo_straight"
  | "combo_airplane"
  | "combo_bomb"
  | "combo_rocket"
  | "low_card_alert"
  | "countdown"
  | "round_win"
  | "round_loss"
  | "hero_stinger";

export type AudioAssetKey =
  | PaperSoundName
  | "card_flick"
  | "card_slide"
  | "card_slam"
  | "wood_knock"
  | "chip_clink"
  | "tick_watch"
  | "scissors_snip"
  | "scissors_open"
  | "paper_rip"
  | "wax_stamp"
  | "latch_click"
  | "bell_theatre"
  | "snare_roll"
  | "harp_gliss"
  | "bomb_impact"
  | "rocket_impact"
  | "fanfare_landlord"
  | "pizzicato"
  | "brass"
  | "harp_samples";

export interface PaperSoundOptions {
  readonly seat?: AudioSeat;
  readonly selectedCount?: number;
  readonly multiplier?: number;
  readonly characterId?: string;
  readonly fromSeat?: AudioSeat;
  readonly toSeat?: AudioSeat;
  readonly cardCount?: number;
  readonly comboKind?: string;
  readonly coversTableCard?: boolean;
  readonly intensity?: number;
  readonly pitchRatio?: number;
}

export interface AudioTrackPreference {
  readonly volume: number;
  readonly muted: boolean;
}

export interface AudioPreferences {
  readonly masterVolume: number;
  readonly masterMuted: boolean;
  readonly tracks: Readonly<Record<AudioTrack, AudioTrackPreference>>;
}

export interface AudioEngineDiagnostics {
  readonly state: AudioContextState | "unavailable";
  readonly activeVoices: number;
  readonly mood: BgmMood;
  readonly masterMuted: boolean;
  readonly preferences: AudioPreferences;
  readonly registeredSamples: number;
  readonly loadedSamples: number;
}

export type PhysicalTexture =
  | "cardFlick"
  | "feltSlide"
  | "woodTap"
  | "scissors"
  | "ceramic"
  | "waxSeal"
  | "brushSnare"
  | "paperTear";
