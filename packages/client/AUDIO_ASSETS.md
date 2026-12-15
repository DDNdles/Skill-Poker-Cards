# Audio asset ledger

The client bundles 41 local mono Ogg Vorbis recordings at 44.1 kHz. Vite copies
`public/audio/` to the client output, and runtime URLs use
`import.meta.env.BASE_URL`. Current files total 320,531 bytes.

## Sources and processing

Card and chip recordings are from Kenney Casino Audio 1.1 by Kenney Vleugels.
Its included `License.txt` identifies the pack as CC0 1.0. Individual source
paths below refer to that pack's `Audio/` directory.

Instrument and percussion recordings are from
[VSCO-2-CE](https://github.com/sgossner/VSCO-2-CE), licensed CC0 1.0 Universal.
Only the named individual WAV files were fetched to a system temporary
directory. No source WAVs or full source repositories are in the client.

FFmpeg from the existing `video/node_modules/ffmpeg-static` installation
performed the conversions. All files were trimmed at the head with a -55 dB
threshold, resampled to 44.1 kHz mono, faded over their final 15–20 ms, and
encoded with libvorbis quality 4. Loudness normalization set approximate peaks
to the targets below. Short Foley targets are:

| Files | Duration | Target peak | Kenney Casino Audio source |
| --- | ---: | ---: | --- |
| `sfx/card-hover-01..03.ogg` | 85 ms | -18 dBFS | `Audio/card-fan-1.ogg`, `Audio/card-fan-2.ogg`, `Audio/card-slide-1.ogg` |
| `sfx/ui-tap-01..02.ogg` | 65 ms | -18 dBFS | `Audio/card-place-2.ogg`, `Audio/card-place-4.ogg` |
| `sfx/card-flick-01..04.ogg` | 160 ms | -11 dBFS | `Audio/card-place-1.ogg` through `Audio/card-place-4.ogg` |
| `sfx/card-slide-01..03.ogg` | 260 ms | -11 dBFS | `Audio/card-slide-1.ogg`, `Audio/card-slide-3.ogg`, `Audio/card-slide-5.ogg` |
| `sfx/card-slam-01..03.ogg` | 220 ms | -10 dBFS | `Audio/card-place-1.ogg`, `Audio/card-place-3.ogg`, `Audio/card-place-4.ogg` |
| `sfx/chip-clink-01..03.ogg` | 220 ms | -7 dBFS | `Audio/chips-collide-1.ogg`, `Audio/chips-collide-2.ogg`, `Audio/chips-collide-4.ogg` |

The VSCO-2-CE assets use the same trim, sample-rate, channel, fade, and Vorbis
settings. Their target peak is -6 dBFS.

| Client file | Cue or instrument | Original VSCO-2-CE path | Duration |
| --- | --- | --- | ---: |
| `sfx/wood-knock-01.ogg` | `wood_knock` first variation, claves strike | `Percussion/Claves1_Hit_v1_rr1_Sum.wav` | 220 ms |
| `sfx/wood-knock-02.ogg` | `wood_knock` second variation, claves strike | `Percussion/Claves1_Hit_v1_rr2_Sum.wav` | 220 ms |
| `sfx/bell-theatre-01.ogg` | `bell_theatre`, metallic theatre bell strike (-7 dBFS) | `Percussion/Glock/glock_medium_G5.wav` | 500 ms |
| `sfx/snare-roll-01.ogg` | `snare_roll`, acoustic snare roll (-3 dBFS) | `Percussion/Snare2-rollSN_v3_rr1_Sum.wav` | 650 ms |
| `sfx/bomb-impact-01.ogg` | `bomb_impact`, low orchestral timpani hit (-3 dBFS) | `Percussion/Timpani/Timpani1_Hit_v3_rr1_Sum.wav` | 700 ms |
| `sfx/rocket-impact-01.ogg` | `rocket_impact`, timpani + short cymbal crash mix (-3 dBFS) | `Percussion/Timpani/Timpani2_Hit_v4_rr1_Sum.wav` + `Percussion/cymbal-crashshort_v1.wav` | 950 ms |
| `instruments/harp/C3.ogg` | Harp C3 anchor | `Strings/Harp/KSHarp_C3_mf.wav` | 1.20 s |
| `instruments/harp/E3.ogg` | Harp E3 anchor | `Strings/Harp/KSHarp_E3_mf.wav` | 1.20 s |
| `instruments/harp/G3.ogg` | Harp G3 anchor | `Strings/Harp/KSHarp_G3_mf.wav` | 1.20 s |
| `instruments/harp/C5.ogg` | Harp C5 anchor | `Strings/Harp/KSHarp_C5_mf.wav` | 1.20 s |
| `instruments/harp/E5.ogg` | Harp E5 anchor | `Strings/Harp/KSHarp_E5_mf.wav` | 1.20 s |
| `instruments/brass/C1.ogg` | French horn C1 anchor | `Brass/F Horn/stac/MOHorn_stac_C1_v1_rr1.wav` | 800 ms |
| `instruments/brass/D2.ogg` | French horn D2 anchor | `Brass/F Horn/stac/MOHorn_stac_D2_v1_rr1.wav` | 800 ms |
| `instruments/brass/F2.ogg` | French horn F2 anchor | `Brass/F Horn/stac/MOHorn_stac_F2_v1_rr1.wav` | 800 ms |
| `instruments/brass/A2.ogg` | French horn A2 anchor | `Brass/F Horn/stac/MOHorn_stac_A2_v1_rr1.wav` | 800 ms |
| `instruments/brass/C3.ogg` | French horn C3 anchor | `Brass/F Horn/stac/MOHorn_stac_C3_v1_rr1.wav` | 800 ms |
| `instruments/brass/D4.ogg` | French horn D4 anchor | `Brass/F Horn/stac/MOHorn_stac_D4_v1_rr1.wav` | 800 ms |
| `instruments/brass/F4.ogg` | French horn F4 anchor | `Brass/F Horn/stac/MOHorn_stac_F4_v1_rr1.wav` | 800 ms |
| `instruments/pizzicato/C1.ogg` | Cello pizzicato C1 anchor | `Strings/Cello Section/pizzT/pizzT_C1_v1_RR1.wav` | 800 ms |
| `instruments/pizzicato/C3.ogg` | Cello pizzicato C3 anchor | `Strings/Cello Section/pizzT/pizzT_C3_v1_RR1.wav` | 800 ms |
| `instruments/pizzicato/D4.ogg` | Cello pizzicato D4 anchor | `Strings/Cello Section/pizzT/pizzT_D4_v1_RR1.wav` | 800 ms |
| `instruments/pizzicato/E3.ogg` | Cello pizzicato E3 anchor | `Strings/Cello Section/pizzT/pizzT_E3_v1_RR1.wav` | 800 ms |
| `instruments/pizzicato/G3.ogg` | Cello pizzicato G3 anchor | `Strings/Cello Section/pizzT/pizzT_G3_v1_RR1.wav` | 800 ms |

## Manifest and remaining Foley

`manifest.ts` registers all hover, tap, card flick, card slide, card slam, chip
clink, wood knock, theatre bell, snare roll, bomb/rocket impact, and instrument
files. The loader prefetches local bytes before audio unlock and decodes them
after the first user gesture. `smplr` receives the decoded harp, horn, and
pizzicato anchor buffers directly and routes its output through the stinger bus
and seat panners. No preset URL or remote soundfont is used. `SynthBank` stays
as an offline sample-first fallback only for unregistered Foley textures so no
gameplay cue goes silent while remaining physical recordings are prepared.

These 6 remaining physical Foley groups were not present in Kenney or VSCO-2-CE
and remain unregistered (drop-in ready in `engine.ts` once added to `manifest.ts`):

| Required filename | Duration | Target peak | Freesound CC0 search terms |
| --- | ---: | ---: | --- |
| `tick-watch-01..02.ogg` | 45–90 ms | -19 dBFS | `mechanical pocket watch tick isolated` |
| `scissors-snip-01..02.ogg` | 80–180 ms | -7 dBFS | `iron scissors cut thick paper close` |
| `scissors-open-01.ogg` | 100–180 ms | -7 dBFS | `old metal scissors open close` |
| `paper-rip-01..02.ogg` | 180–450 ms | -7 dBFS | `thick cardstock tear close dry` |
| `wax-stamp-01..02.ogg` | 120–350 ms | -7 dBFS | `brass seal stamp wood desk impact` |
| `latch-click-01..02.ogg` | 80–180 ms | -7 dBFS | `small metal latch click mechanism` |

ElevenLabs prompts for the remaining 6 physical recordings:

- Pocket watch: `Isolated close-miked mechanical pocket watch tick, one warm small clockwork tick, 0.06 seconds, quiet background, no music or electronic beep.`
- Scissors: `Close-miked dry recording of old iron scissors cutting one layer of thick cardstock, then opening once. Crisp metal hinge and paper cut, under 0.2 seconds, no voice, music, or added reverb.`
- Torn paper: `Close-miked dry recording of a single thick cardstock sheet tearing by hand. One continuous fibrous rip lasting 0.35 seconds, no voice, music, synthesized tone, or added reverb.`
- Wax seal: `Close-miked dry recording of a brass wax seal press striking a wooden desk once. Compact wood and metal impact with a short natural decay, 0.25 seconds, no voice, music, or added reverb.`
- Latch: `Close-miked dry recording of a small antique brass latch clicking open and closed. Two short mechanical ticks with a 0.1 second gap, no voice, music, or added reverb.`

No background music assets or music playback are included. The existing master
and effects volume controls remain the only audio mixer controls.
