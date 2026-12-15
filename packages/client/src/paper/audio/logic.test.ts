import { describe, expect, it } from "vitest";
import {
  chooseArbitratedCue,
  CUE_PRIORITY,
  DEFAULT_AUDIO_PREFERENCES,
  roundRobinIndex,
  sanitizeAudioPreferences,
  selectionPitchRatio,
} from "./logic.js";

describe("cue arbitration", () => {
  it("keeps the highest priority cue inside a shared window", () => {
    const slam = {
      name: "slam" as const,
      options: {},
      priority: CUE_PRIORITY.slam,
    };
    const cutin = {
      name: "cutin" as const,
      options: {},
      priority: CUE_PRIORITY.cutin,
    };
    const bomb = {
      name: "bomb" as const,
      options: {},
      priority: CUE_PRIORITY.bomb,
    };

    const afterCutIn = chooseArbitratedCue(slam, cutin);
    const afterBomb = chooseArbitratedCue(afterCutIn, bomb);

    expect(afterCutIn.name).toBe("cutin");
    expect(afterBomb.name).toBe("bomb");
  });
});

describe("physical sound variation", () => {
  it("avoids choosing the previous variant and keeps indices in range", () => {
    expect(roundRobinIndex(4, 2, 0.51)).toBe(3);
    expect(roundRobinIndex(4, 3, 0.999999)).toBe(0);
    expect(roundRobinIndex(4, 1, 0)).toBe(0);
    expect(roundRobinIndex(1, 0, 0.7)).toBe(0);
  });

  it("raises card selection pitch across the supported hand count", () => {
    const pitches = Array.from({ length: 8 }, (_, index) =>
      selectionPitchRatio(index + 1),
    );
    expect(pitches.every((pitch, index) => index === 0 || pitch > (pitches[index - 1] ?? 0))).toBe(true);
    expect(selectionPitchRatio(8)).toBeGreaterThan(selectionPitchRatio(1));
    expect(selectionPitchRatio(8, true)).toBeLessThan(1);
  });
});

describe("stored audio preferences", () => {
  it("falls back safely for damaged data and clamps stored ranges", () => {
    expect(sanitizeAudioPreferences("{broken")).toEqual(DEFAULT_AUDIO_PREFERENCES);

    const sanitized = sanitizeAudioPreferences({
      masterVolume: 1.7,
      masterMuted: "yes",
      tracks: {
        sfx: { volume: -0.5, muted: true },
        bgm: { volume: Number.NaN, muted: false },
      },
    });

    expect(sanitized.masterVolume).toBe(1);
    expect(sanitized.masterMuted).toBe(false);
    expect(sanitized.tracks.sfx).toEqual({ volume: 0, muted: true });
    expect(sanitized.tracks.bgm).toEqual(DEFAULT_AUDIO_PREFERENCES.tracks.bgm);
    expect(sanitized.tracks.ui).toEqual(DEFAULT_AUDIO_PREFERENCES.tracks.ui);
  });
});
