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
  | "hero_stinger"
  | "prop_egg_throw"
  | "prop_egg_splat"
  | "prop_cappuccino_throw"
  | "prop_cappuccino_pour"
  | "shop_buy"
  | "item_fog"
  | "item_fog_miss"
  | "item_fog_reveal"
  | "item_dayun"
  | "item_zhang_xuefeng"
  | "item_zxf_eliminate"
  | "item_troublemaker";

export type AudioAssetKey =
  // Kenney CC0 tabletop cards, chips, impacts & foley
  | "card_place"
  | "card_shove"
  | "card_slide"
  | "card_fan"
  | "card_shuffle"
  | "chip_lay"
  | "chip_stack"
  | "chip_collide"
  | "wood_knock"
  | "table_slam"
  | "impact_heavy"
  | "book_stamp"
  | "book_flip"
  | "blade_slice"
  | "metal_latch"
  | "pass_brush"
  | "felt_pat"
  // VSCO-2-CE / VCSL CC0 orchestral percussion one-shots
  | "timpani_lo"
  | "timpani_mid"
  | "timpani_hi"
  | "bdrum_heavy"
  | "bdrum_med"
  | "cymbal_crash"
  | "gong_hit"
  | "tubular_g4"
  | "tubular_c5"
  | "glock_c5"
  | "glock_g5"
  | "anvil_hit"
  | "claves_hit"
  // Preserved approved hero assets (Argine, Lancelot, La Hire, Rachel, Airplane/David accent)
  | "bell_theatre"
  | "snare_roll"
  | "rachel_slide"
  | "rachel_flick"
  // Interactive tabletop prop foley (Freesound CC0)
  | "prop_whoosh"
  | "prop_egg_crack"
  | "prop_egg_splat"
  | "prop_cup_clink"
  | "prop_coffee_pour"
  // Real sampled acoustic instruments (VSCO-2-CE & VCSL CC0)
  | "harp_samples"
  | "brass"
  | "pizzicato"
  | "harpsichord"
  | "vibes"
  | "violin"
  | "marimba"
  | "bassoon"
  | "clarinet";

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

/** Preserved solely for the 3 approved procedural cues (combo_straight, round_win, round_loss). */
export type PhysicalTexture = "cardFlick" | "ceramic";
