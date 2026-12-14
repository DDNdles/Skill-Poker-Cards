/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  __SKILL_POKER_ONLINE__?: "same-origin" | string;
  COURT_ART_MANIFEST?: Readonly<Record<string, string>>;
  SkillPoker?: Readonly<{
    getState: () => Record<string, unknown>;
    triggerVfxDemo: (name: string) => boolean;
  }>;
}
