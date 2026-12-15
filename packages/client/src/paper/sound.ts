export { PaperSoundEngine } from "./audio/engine.js";
export { bindAudioMixer } from "./audio/mixer.js";
export type {
  AudioEngineDiagnostics,
  AudioSeat,
  AudioTrack,
  BgmMood,
  PaperSoundName,
  PaperSoundOptions,
} from "./audio/types.js";

import { PaperSoundEngine } from "./audio/engine.js";

/**
 * Compatibility facade retained for existing paper UI and VFX callers.
 */
export const PaperSound = new PaperSoundEngine();
