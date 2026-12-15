/// <reference types="vite/client" />

import type {
  AudioEngineDiagnostics,
  BgmMood,
  PaperSoundName,
  PaperSoundOptions,
} from "./paper/audio/types.js";

interface ImportMetaEnv {
  readonly VITE_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare global {
  interface Window {
    __SKILL_POKER_ONLINE__?: "same-origin" | string;
    __SKILL_POKER_AUDIO__?: Readonly<{
      play: (cue: PaperSoundName, options?: PaperSoundOptions) => void;
      setBgmMood: (mood: BgmMood) => void;
      getDiagnostics: () => AudioEngineDiagnostics;
    }>;
    COURT_ART_MANIFEST?: Readonly<Record<string, string>>;
    SkillPoker?: Readonly<{
      getState: () => Record<string, unknown>;
      triggerVfxDemo: (name: string) => boolean;
    }>;
  }
}

export {};
