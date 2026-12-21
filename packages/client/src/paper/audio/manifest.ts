import type { AudioAssetKey } from "./types.js";

export const AUDIO_ASSET_MANIFEST: Readonly<Partial<Record<AudioAssetKey, readonly string[]>>> =
  Object.freeze({
    // Kenney CC0 tabletop cards, chips, wood, book & blade foley
    card_place: [
      "audio/sfx/card-place-01.ogg",
      "audio/sfx/card-place-02.ogg",
      "audio/sfx/card-place-03.ogg",
      "audio/sfx/card-place-04.ogg",
    ],
    card_shove: [
      "audio/sfx/card-shove-01.ogg",
      "audio/sfx/card-shove-02.ogg",
      "audio/sfx/card-shove-03.ogg",
    ],
    card_slide: [
      "audio/sfx/card-slide-01.ogg",
      "audio/sfx/card-slide-02.ogg",
      "audio/sfx/card-slide-03.ogg",
      "audio/sfx/card-slide-04.ogg",
    ],
    card_fan: [
      "audio/sfx/card-fan-01.ogg",
      "audio/sfx/card-fan-02.ogg",
    ],
    card_shuffle: ["audio/sfx/card-shuffle-01.ogg"],
    chip_lay: [
      "audio/sfx/chip-lay-01.ogg",
      "audio/sfx/chip-lay-02.ogg",
      "audio/sfx/chip-lay-03.ogg",
    ],
    chip_stack: [
      "audio/sfx/chip-stack-01.ogg",
      "audio/sfx/chip-stack-02.ogg",
    ],
    chip_collide: [
      "audio/sfx/chip-collide-01.ogg",
      "audio/sfx/chip-collide-02.ogg",
    ],
    wood_knock: [
      "audio/sfx/wood-knock-01.ogg",
      "audio/sfx/wood-knock-02.ogg",
      "audio/sfx/wood-knock-03.ogg",
    ],
    table_slam: [
      "audio/sfx/table-slam-01.ogg",
      "audio/sfx/table-slam-02.ogg",
    ],
    impact_heavy: [
      "audio/sfx/impact-heavy-01.ogg",
      "audio/sfx/impact-heavy-02.ogg",
    ],
    book_stamp: [
      "audio/sfx/book-stamp-01.ogg",
      "audio/sfx/book-stamp-02.ogg",
    ],
    book_flip: [
      "audio/sfx/book-flip-01.ogg",
      "audio/sfx/book-flip-02.ogg",
    ],
    blade_slice: [
      "audio/sfx/blade-slice-01.ogg",
      "audio/sfx/blade-slice-02.ogg",
    ],
    metal_latch: [
      "audio/sfx/metal-latch-01.ogg",
      "audio/sfx/metal-latch-02.ogg",
    ],
    pass_brush: [
      "audio/sfx/pass-brush-01.ogg",
      "audio/sfx/pass-brush-02.ogg",
    ],
    felt_pat: [
      "audio/sfx/felt-pat-01.ogg",
      "audio/sfx/felt-pat-02.ogg",
    ],

    // VSCO-2-CE CC0 orchestral percussion one-shots
    timpani_lo: ["audio/sfx/timpani-lo.ogg"],
    timpani_mid: ["audio/sfx/timpani-mid.ogg"],
    timpani_hi: ["audio/sfx/timpani-hi.ogg"],
    bdrum_heavy: ["audio/sfx/bdrum-heavy.ogg"],
    bdrum_med: ["audio/sfx/bdrum-med.ogg"],
    cymbal_crash: ["audio/sfx/cymbal-crash.ogg"],
    gong_hit: ["audio/sfx/gong-hit.ogg"],
    tubular_g4: ["audio/sfx/tubular-g4.ogg"],
    tubular_c5: ["audio/sfx/tubular-c5.ogg"],
    glock_c5: ["audio/sfx/glock-c5.ogg"],
    glock_g5: ["audio/sfx/glock-g5.ogg"],
    anvil_hit: ["audio/sfx/anvil-hit.ogg"],
    claves_hit: ["audio/sfx/claves-hit.ogg"],

    // Preserved approved hero assets
    bell_theatre: ["audio/sfx/bell-theatre-01.ogg"],
    snare_roll: ["audio/sfx/snare-roll-01.ogg"],
    rachel_slide: ["audio/sfx/rachel-slide-01.ogg"],
    rachel_flick: ["audio/sfx/rachel-flick-01.ogg"],

    // Interactive tabletop prop foley (Freesound CC0)
    prop_whoosh: ["audio/sfx/prop-whoosh-01.ogg"],
    prop_egg_crack: ["audio/sfx/prop-egg-crack-01.ogg"],
    prop_egg_splat: [
      "audio/sfx/prop-egg-splat-01.ogg",
      "audio/sfx/prop-egg-splat-02.ogg",
    ],
    prop_cup_clink: [
      "audio/sfx/prop-cup-clink-01.ogg",
      "audio/sfx/prop-cup-clink-02.ogg",
    ],
    prop_coffee_pour: ["audio/sfx/prop-coffee-pour-01.ogg"],

    // Real CC0 acoustic orchestral instruments (VSCO-2-CE & VCSL)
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
    harpsichord: [
      "audio/instruments/harpsichord/C2.ogg",
      "audio/instruments/harpsichord/E2.ogg",
      "audio/instruments/harpsichord/C3.ogg",
      "audio/instruments/harpsichord/E3.ogg",
      "audio/instruments/harpsichord/C4.ogg",
      "audio/instruments/harpsichord/E4.ogg",
      "audio/instruments/harpsichord/C5.ogg",
    ],
    vibes: [
      "audio/instruments/vibes/F2.ogg",
      "audio/instruments/vibes/C3.ogg",
      "audio/instruments/vibes/G3.ogg",
      "audio/instruments/vibes/D4.ogg",
      "audio/instruments/vibes/A4.ogg",
      "audio/instruments/vibes/E5.ogg",
    ],
    violin: [
      "audio/instruments/violin/A2.ogg",
      "audio/instruments/violin/C3.ogg",
      "audio/instruments/violin/A3.ogg",
      "audio/instruments/violin/C4.ogg",
      "audio/instruments/violin/A4.ogg",
      "audio/instruments/violin/C5.ogg",
      "audio/instruments/violin/A5.ogg",
    ],
    marimba: [
      "audio/instruments/marimba/C2.ogg",
      "audio/instruments/marimba/G2.ogg",
      "audio/instruments/marimba/C4.ogg",
      "audio/instruments/marimba/G4.ogg",
      "audio/instruments/marimba/C6.ogg",
    ],
    bassoon: [
      "audio/instruments/bassoon/C2.ogg",
      "audio/instruments/bassoon/E2.ogg",
      "audio/instruments/bassoon/A2.ogg",
      "audio/instruments/bassoon/C3.ogg",
      "audio/instruments/bassoon/C4.ogg",
    ],
    clarinet: [
      "audio/instruments/clarinet/D2.ogg",
      "audio/instruments/clarinet/As2.ogg",
      "audio/instruments/clarinet/D3.ogg",
      "audio/instruments/clarinet/As3.ogg",
      "audio/instruments/clarinet/As4.ogg",
    ],
  });

export function resolveAudioAssetUrl(assetPath: string): string {
  const normalizedPath = assetPath.replace(/^\/+/, "");
  return new URL(`${import.meta.env.BASE_URL}${normalizedPath}`, window.location.href).toString();
}
