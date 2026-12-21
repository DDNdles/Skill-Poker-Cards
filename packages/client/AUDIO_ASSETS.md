# Audio Asset Ledger

The client bundles **116 local mono Ogg Vorbis recordings** at 44.1 kHz (~1.16 MB total). Vite copies `public/audio/` to the client build output, and runtime URLs use `import.meta.env.BASE_URL`.

All bundled recordings are **CC0 1.0 Universal (Public Domain)**, commercial-safe with zero royalty or attribution restrictions.

## Sources

1. **Kenney.nl CC0 Audio Packs** (*Casino Audio*, *Impact Sounds*, *RPG Audio*):
   - Studio-recorded poker cards (`card-place-01..04`, `card-shove-01..03`, `card-slide-01..04`, `card-fan-01..02`, `card-shuffle-01`)
   - Casino chips (`chip-lay-01..03`, `chip-stack-01..02`, `chip-collide-01..02`)
   - Tabletop wood, felt, book/cardstock, and clean metallic foley (`wood-knock-01..03`, `table-slam-01..02`, `impact-heavy-01..02`, `felt-pat-01..02`, `pass-brush-01..02`, `book-stamp-01..02`, `book-flip-01..02`, `blade-slice-01..02`, `metal-latch-01..02`)
2. **VSCO-2-CE** (`sgossner/VSCO-2-CE`, CC0 1.0 Universal):
   - Sampled real acoustic instruments: `harp` (5 notes), `brass` (7 notes), `pizzicato` (5 notes), `violin` spiccato (7 notes), `marimba` (5 notes), `bassoon` staccato (5 notes), `clarinet` staccato (5 notes)
   - Orchestral percussion one-shots: `timpani-lo/mid/hi`, `bdrum-heavy/med`, `cymbal-crash`, `gong-hit`, `tubular-g4/c5`, `glock-c5/g5`, `anvil-hit`, `claves-hit`, `bell-theatre-01`, `snare-roll-01`
3. **VCSL** (`sgossner/VCSL`, CC0 1.0 Universal):
   - Sampled real acoustic instruments: `harpsichord` (French Harpsichord, 7 notes), `vibes` (Soft-Mallet Vibraphone, 6 notes)
4. **Preserved Approved Hero Assets**:
   - `bell-theatre-01.ogg`, `snare-roll-01.ogg`, `rachel-slide-01.ogg`, `rachel-flick-01.ogg` retained specifically for approved hero cues (`lahire`, `c_q_argine`, `d_q_rachel`, `c_j_lancelot`, `harp`, `combo_airplane`).
5. **Freesound CC0 Interactive Prop Foley** (CC0 1.0 Universal):
   - Throw swish (`prop-whoosh-01`), real eggshell crack (`prop-egg-crack-01`), wet splat (`prop-egg-splat-01..02`), ceramic porcelain cup clink (`prop-cup-clink-01..02`), and hot coffee pouring into a mug (`prop-coffee-pour-01`).

## Processing Pipeline

All newly added CC0 files were processed via `ffmpeg-static`:
- Leading silence trimmed (`silenceremove=start_periods=1:start_threshold=-52dB:start_silence=0.005`)
- Gentle sub-rumble high-pass (`28–200 Hz` per instrument/foley class)
- Consistent peak normalization (`-3 dBFS` to `-9.5 dBFS`) with 3 ms fade-in and natural tail fade-out
- Encoded to 44.1 kHz mono Ogg Vorbis (`libvorbis -q:a 5`)

## Runtime Engine & Preview Export

- `InstrumentBank` (`packages/client/src/paper/audio/instrumentBank.ts`) feeds all 9 decoded acoustic instruments directly into `smplr` `Sampler` with a 4000 ms scheduler lookahead.
- `SynthBank` (`packages/client/src/paper/audio/synthBank.ts`) retains only the minimal `cardFlick` and `ceramic` buffers needed by the 3 approved classic procedural cues (`combo_straight`, `round_win`, `round_loss`).
- Re-export all 53 audition WAVs + `audio-preview/index.html` anytime with:
  ```bash
  node scripts/export-audio-preview.mjs
  ```
