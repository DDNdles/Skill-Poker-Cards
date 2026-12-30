import type { AudioPreferences, AudioTrack, AudioTrackPreference, PaperSoundName } from "./types.js";

export const AUDIO_PREFERENCES_KEY = "skill-poker-audio-v2";

export const DEFAULT_AUDIO_PREFERENCES: AudioPreferences = {
  masterVolume: 0.72,
  masterMuted: false,
  tracks: {
    sfx: { volume: 0.76, muted: false },
    ui: { volume: 0.48, muted: false },
    stinger: { volume: 0.72, muted: false },
    bgm: { volume: 0.3, muted: false },
  },
};

export const CUE_PRIORITY: Readonly<Record<PaperSoundName, number>> = {
  rocket: 100,
  bomb: 96,
  combo_rocket: 100,
  combo_bomb: 96,
  round_win: 92,
  round_loss: 92,
  landlord_fanfare: 88,
  multiplier_surge: 78,
  hero_stinger: 84,
  cutin: 72,
  combo_airplane: 70,
  combo_straight: 68,
  harp: 68,
  plane: 68,
  straight: 66,
  stamp: 64,
  cut: 62,
  slam: 52,
  card_play: 50,
  paper_cover: 48,
  deal: 46,
  riffle: 40,
  bell: 38,
  pass: 36,
  low_card_alert: 34,
  countdown: 30,
  card_select: 24,
  card_deselect: 24,
  ui_warn: 23,
  ui_invalid: 22,
  ui_tab: 18,
  ui_tap: 18,
  card_hover: 10,
  slide: 18,
  bid_0: 36,
  bid_1: 38,
  bid_2: 40,
  bid_3: 44,
  prop_egg_throw: 42,
  prop_egg_splat: 58,
  prop_cappuccino_throw: 44,
  prop_cappuccino_pour: 60,
  shop_buy: 48,
  item_fog: 68,
  item_fog_miss: 64,
  item_fog_reveal: 56,
  item_dayun: 86,
  item_zhang_xuefeng: 82,
  item_zxf_eliminate: 96,
  item_troublemaker: 74,
};

export interface PendingCue<TOptions> {
  readonly name: PaperSoundName;
  readonly options: TOptions;
  readonly priority: number;
}

export function chooseArbitratedCue<TOptions>(
  current: PendingCue<TOptions> | null,
  incoming: PendingCue<TOptions>,
): PendingCue<TOptions> {
  if (!current || incoming.priority >= current.priority) return incoming;
  return current;
}

export function selectionPitchRatio(selectedCount: number, descending = false): number {
  const scaleSemitones = [0, 2, 4, 7, 9, 12, 14, 16] as const;
  const index = Math.max(0, Math.min(scaleSemitones.length - 1, Math.trunc(selectedCount) - 1));
  const semitones = scaleSemitones[index] ?? 0;
  return 2 ** ((descending ? -semitones : semitones) / 12);
}

export function roundRobinIndex(
  variantCount: number,
  previousIndex: number,
  randomValue: number,
): number {
  if (variantCount <= 1) return 0;
  const boundedRandom = Math.max(0, Math.min(0.999999, randomValue));
  const candidate = Math.floor(boundedRandom * variantCount);
  const normalizedPrevious = ((previousIndex % variantCount) + variantCount) % variantCount;
  return candidate === normalizedPrevious ? (candidate + 1) % variantCount : candidate;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNumber(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readTrackPreference(
  raw: unknown,
  fallback: AudioTrackPreference,
): AudioTrackPreference {
  if (!isRecord(raw)) return fallback;
  return {
    volume: readNumber(raw.volume, fallback.volume),
    muted: readBoolean(raw.muted, fallback.muted),
  };
}

export function sanitizeAudioPreferences(raw: unknown): AudioPreferences {
  if (!isRecord(raw)) return DEFAULT_AUDIO_PREFERENCES;
  const tracks = isRecord(raw.tracks) ? raw.tracks : {};
  const trackPreference = (track: AudioTrack): AudioTrackPreference =>
    readTrackPreference(tracks[track], DEFAULT_AUDIO_PREFERENCES.tracks[track]);
  return {
    masterVolume: readNumber(raw.masterVolume, DEFAULT_AUDIO_PREFERENCES.masterVolume),
    masterMuted: readBoolean(raw.masterMuted, DEFAULT_AUDIO_PREFERENCES.masterMuted),
    tracks: {
      sfx: trackPreference("sfx"),
      ui: trackPreference("ui"),
      stinger: trackPreference("stinger"),
      bgm: trackPreference("bgm"),
    },
  };
}

export function loadAudioPreferences(): AudioPreferences {
  try {
    const serialized = window.localStorage.getItem(AUDIO_PREFERENCES_KEY);
    if (!serialized) return DEFAULT_AUDIO_PREFERENCES;
    const parsed: unknown = JSON.parse(serialized);
    return sanitizeAudioPreferences(parsed);
  } catch {
    return DEFAULT_AUDIO_PREFERENCES;
  }
}

export function saveAudioPreferences(preferences: AudioPreferences): void {
  try {
    window.localStorage.setItem(AUDIO_PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // Storage may be unavailable in private browsing or under a restricted origin.
  }
}

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
