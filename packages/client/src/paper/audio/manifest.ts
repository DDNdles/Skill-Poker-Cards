import type { AudioAssetKey } from "./types.js";

export const AUDIO_ASSET_MANIFEST: Readonly<Partial<Record<AudioAssetKey, readonly string[]>>> =
  Object.freeze({
    card_hover: [
      "audio/sfx/card-hover-01.ogg",
      "audio/sfx/card-hover-02.ogg",
      "audio/sfx/card-hover-03.ogg",
    ],
    ui_tap: ["audio/sfx/ui-tap-01.ogg", "audio/sfx/ui-tap-02.ogg"],
    card_flick: [
      "audio/sfx/card-flick-01.ogg",
      "audio/sfx/card-flick-02.ogg",
      "audio/sfx/card-flick-03.ogg",
      "audio/sfx/card-flick-04.ogg",
    ],
    card_slide: [
      "audio/sfx/card-slide-01.ogg",
      "audio/sfx/card-slide-02.ogg",
      "audio/sfx/card-slide-03.ogg",
    ],
    card_slam: [
      "audio/sfx/card-slam-01.ogg",
      "audio/sfx/card-slam-02.ogg",
      "audio/sfx/card-slam-03.ogg",
    ],
    wood_knock: ["audio/sfx/wood-knock-01.ogg", "audio/sfx/wood-knock-02.ogg"],
    chip_clink: [
      "audio/sfx/chip-clink-01.ogg",
      "audio/sfx/chip-clink-02.ogg",
      "audio/sfx/chip-clink-03.ogg",
    ],
    tick_watch: [
      "audio/sfx/tick-watch-01.ogg",
      "audio/sfx/tick-watch-02.ogg",
    ],
    scissors_snip: [
      "audio/sfx/scissors-snip-01.ogg",
      "audio/sfx/scissors-snip-02.ogg",
    ],
    scissors_open: ["audio/sfx/scissors-open-01.ogg"],
    paper_rip: [
      "audio/sfx/paper-rip-01.ogg",
      "audio/sfx/paper-rip-02.ogg",
    ],
    wax_stamp: [
      "audio/sfx/wax-stamp-01.ogg",
      "audio/sfx/wax-stamp-02.ogg",
    ],
    latch_click: [
      "audio/sfx/latch-click-01.ogg",
      "audio/sfx/latch-click-02.ogg",
    ],
    bell_theatre: ["audio/sfx/bell-theatre-01.ogg"],
    snare_roll: ["audio/sfx/snare-roll-01.ogg"],
    bomb_impact: ["audio/sfx/bomb-impact-01.ogg"],
    rocket_impact: ["audio/sfx/rocket-impact-01.ogg"],
    harp_samples: [
      "audio/instruments/harp/C3.ogg",
      "audio/instruments/harp/E3.ogg",
      "audio/instruments/harp/G3.ogg",
      "audio/instruments/harp/C5.ogg",
      "audio/instruments/harp/E5.ogg",
    ],
    brass: [
      "audio/instruments/brass/C1.ogg",
      "audio/instruments/brass/D2.ogg",
      "audio/instruments/brass/F2.ogg",
      "audio/instruments/brass/A2.ogg",
      "audio/instruments/brass/C3.ogg",
      "audio/instruments/brass/D4.ogg",
      "audio/instruments/brass/F4.ogg",
    ],
    pizzicato: [
      "audio/instruments/pizzicato/C1.ogg",
      "audio/instruments/pizzicato/C3.ogg",
      "audio/instruments/pizzicato/D4.ogg",
      "audio/instruments/pizzicato/E3.ogg",
      "audio/instruments/pizzicato/G3.ogg",
    ],
  });

export function resolveAudioAssetUrl(assetPath: string): string {
  const normalizedPath = assetPath.replace(/^\/+/, "");
  return new URL(`${import.meta.env.BASE_URL}${normalizedPath}`, window.location.href).toString();
}
