# Audio assets

The client ships with an offline procedural sound bank. `src/paper/audio/manifest.ts` starts with an empty manifest, so a clean checkout makes no audio fetch requests. Built-in sounds remain available until a matching local file is registered.

## Add a local sample

Put files under `packages/client/public/audio/`. Vite copies that directory into the production output. The manifest paths are relative to the Vite base path and support `.opus`, `.webm`, `.mp3`, and `.wav`.

```text
packages/client/public/audio/
  sfx/
    card-hover-01.ogg
    card-hover-02.ogg
    card-hover-03.ogg
    card-hover-04.ogg
    wax-seal-01.ogg
  bgm/
    paris-lobby-loop.ogg
    paris-table-loop.ogg
    paris-tension-loop.ogg
```

Register one or more paths for a cue in `src/paper/audio/manifest.ts`.

```ts
export const AUDIO_ASSET_MANIFEST = Object.freeze({
  card_hover: [
    "audio/sfx/card-hover-01.ogg",
    "audio/sfx/card-hover-02.ogg",
    "audio/sfx/card-hover-03.ogg",
    "audio/sfx/card-hover-04.ogg",
  ],
  stamp: ["audio/sfx/wax-seal-01.ogg"],
  bgm_lobby: ["audio/bgm/paris-lobby-loop.ogg"],
  bgm_table: ["audio/bgm/paris-table-loop.ogg"],
  bgm_tension: ["audio/bgm/paris-tension-loop.ogg"],
});
```

Use `satisfies Readonly<Partial<Record<AudioAssetKey, readonly string[]>>>` on the object if you want the compiler to check cue names while editing. Register only files that exist. The loader fetches registered paths after the first audio gesture, decodes what it can, and uses the procedural version when a file is absent or cannot be decoded. Registered one-shots use the same seat panning, small playback-rate and gain variation, bus gain, and theatre reverb as the built-in sounds.

`bgm_loop` registers one general seamless loop. Mood-specific `bgm_lobby`, `bgm_table`, and `bgm_tension` loops take precedence when present. The synth scheduler continues to provide any mood without a registered loop. Keep loop files free of leading silence and export them with a clean loop point.

The client uses `import.meta.env.BASE_URL` when resolving paths. Check both the normal `/` base and `VITE_BASE_PATH="./"` production build when adding assets.

## Cue names

| Cue | Use |
| --- | --- |
| `card_hover` | Soft card-edge air flick, throttled to one sound per 55 ms |
| `card_select`, `card_deselect` | Rising and falling hand-card lift |
| `ui_tap`, `ui_tab`, `ui_invalid`, `ui_warn` | Buttons, tabs, rejected actions, and confirmation prompts |
| `deal` | Short prelude and 8–12 staggered dealing flicks |
| `card_play`, `paper_cover`, `slam` | Card placement, cover accent, and legacy impact |
| `riffle`, `slide`, `pass`, `cut`, `stamp`, `bell` | Legacy-compatible table and interface cues |
| `bid_0`–`bid_3` | Pass and rising bid responses |
| `landlord_fanfare` | Landlord coronation |
| `multiplier_surge` | Long-combo multiplier rise and chip accents |
| `combo_straight`, `harp`, `combo_airplane` | Ascending card run, David's plucked harp, and airplane pass |
| `bomb`, `combo_bomb`, `rocket`, `combo_rocket` | Bomb and rocket hit-stop impacts |
| `low_card_alert`, `countdown` | One- or two-card warning and final two-second response pulse |
| `round_win`, `round_loss` | Victory and defeat endings |
| `hero_stinger` | Character-specific signature selected from the active VFX cut-in |
| `bgm_loop`, `bgm_lobby`, `bgm_table`, `bgm_tension` | General and mood-specific background loops |

The procedural signatures cover all 14 character IDs. Caesar uses scissors and cut paper, Charles uses a wax seal and brass, Alexandre uses a blade sweep and metallic release, Lahire uses a brush roll and short brass call, Hector uses burning paper and a low impact, Ogier uses a reversed paper sweep and descending chord, David uses Karplus–Strong plucks, Argine uses clockwork-like ceramic clicks and chimes, Rachel uses fan-like paper movement, Lancelot uses a three-note heraldic chime, Pallas uses a concealed mechanical click, Judith and the Red Joker use thorn-string plucks, and the Black Joker uses muted plucks and a whispered slide.

Keep short effects near 80–500 ms. Normalize recordings so their peaks leave headroom for overlapping sounds. The output compressor and soft limiter protect the shared output, while the 45 ms cue arbiter chooses the highest-priority event when several visual systems request a sound together.

## Free sound sources

- [Kenney Casino Audio](https://kenney.nl/assets/casino-audio) is a candidate source for card, dice, and chip foley. Kenney states that assets on its asset pages use CC0. Check the downloaded pack's included license file before shipping it.
- [Freesound](https://freesound.org/) contains recordings under different Creative Commons licenses. Select CC0 and verify the license shown on each sound page before adding a file. See the [Freesound license FAQ](https://freesound.org/help/faq/).

Keep a local note with each downloaded filename, source page, creator, and license. The runtime manifest stores paths only and does not fetch either source website.

## Generation prompts

### ElevenLabs sound effect prompt

> Create a close-miked, dry studio recording of [one physical action: thick playing cards flicking onto wool felt / a small brass wax seal landing on oak / heavy iron scissors cutting layered cardstock]. The action lasts [duration] seconds and has one clear transient followed by a short natural material resonance. French salon theatre, tactile paper and wood detail, restrained dynamics, no speech, no music, no synthetic electronic beep, no white-noise hiss, no huge cinematic sub impact. Deliver a clean seamless tail with low background noise.

### Suno background music prompt

> Instrumental loop for a refined Paris tabletop card theatre. 108 BPM, warm pizzicato upright bass walking gently, very soft brushed snare and cymbal swishes, sparse harpsichord or celesta syncopations, occasional restrained French cornet color. Elegant, playful, intimate, matte and woody. Leave clear midrange space for card foley and dialogue. No vocals, no modern synth lead, no loud drums, no dramatic trailer hits. Create a seamless loop with a stable tempo and a clean loop point. Mood: [relaxed character-select lobby / buoyant turn-play table / lightly tense endgame].
