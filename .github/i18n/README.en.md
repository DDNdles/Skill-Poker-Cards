<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/hero-en-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/hero-en.svg" />
  <img alt="Skill-Poker-Cards — Layered Paper-Cut Banner" src="../assets/hero-en.svg" width="100%" />
</picture>

<p>
  <a href="https://skill-poker-cards.vercel.app"><img alt="Play Live" src="https://img.shields.io/badge/Play%20Free-Live%20Demo-E14E3B?style=flat-square&labelColor=24292F" /></a>
  <a href="#all-14-paris-court-heroes"><img alt="14 Playable Heroes" src="https://img.shields.io/badge/Heroes-14%20Playable-294E8F?style=flat-square&labelColor=24292F" /></a>
  <a href="../../package.json"><img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-294E8F?style=flat-square&labelColor=24292F&logo=typescript&logoColor=white" /></a>
  <a href="../../packages/server/package.json"><img alt="Colyseus 0.16" src="https://img.shields.io/badge/Colyseus-0.16-294E8F?style=flat-square&labelColor=24292F" /></a>
  <a href="../../packages/game-core/package.json"><img alt="62/62 Tests Passing" src="https://img.shields.io/badge/tests-62%2F62%20passing-294E8F?style=flat-square&labelColor=24292F&logo=vitest&logoColor=white" /></a>
  <a href="../../research/poker-lore.md"><img alt="Portrait de Paris" src="https://img.shields.io/badge/canon-Portrait%20de%20Paris-294E8F?style=flat-square&labelColor=24292F" /></a>
</p>

<p>
  <a href="../../README.md">简体中文</a> ·
  <strong>English</strong>
</p>

<p>
  <a href="#why-it-is-so-much-fun">♠ 01 Why It's Fun</a> &nbsp;&nbsp;
  <a href="#all-14-paris-court-heroes">♥ 02 14 Heroes</a> &nbsp;&nbsp;
  <a href="#play-now-and-quick-start">♦ 03 Play &amp; Quick Start</a> &nbsp;&nbsp;
  <a href="#multiplayer-and-ai-broadcast-studio">♣ 04 Online &amp; AI Studio</a> &nbsp;&nbsp;
  <a href="#architecture-and-repository">★ 05 Tech &amp; Repo</a>
</p>
</div>

**Skill-Poker-Cards** turns classic 54-card 3-player Dou Dizhu into an **explosive, laugh-out-loud layered paper-cut mind game**. All **14 historical figures from the French Paris Pattern (*Portrait de Paris*)** enter the table with distinct, double-edged powers: slice cards right out of an opponent's straight mid-play, flip the entire deck hierarchy so `3` beats `2`, bluff an open-face bomb and dare anyone to call you out, or force allies and enemies alike to play two beating hands in a row.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/highlights-en-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/highlights-en.svg" />
  <img alt="Four Highlights of Skill-Poker-Cards" src="../assets/highlights-en.svg" width="100%" />
</picture>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img alt="Paper-Cut Home Menu Screenshot" src="../assets/preview-home.png" width="100%" /><br/>
      <sub><b>Handcrafted Paper-Cut Home</b> · 5/10/20-Round Standard Matches &amp; Daily Chips</sub>
    </td>
    <td width="50%" align="center">
      <img alt="Active Paper-Cut Tabletop Screenshot" src="../assets/preview-table.png" width="100%" /><br/>
      <sub><b>Octagonal Blue-Felt Tabletop</b> · Die-Cut Standees · Per-Seat Alarm Clocks · P5 VFX</sub>
    </td>
  </tr>
</table>

> **Design Pillars & Historical Canon**: Zero pay-to-win stats or gacha leveling — every round starts with a fair 3-pick-1 random hero draft. All 14 characters strictly follow the French Paris Pattern (4 Kings, 4 Queens, 4 Jacks, 2 Jokers). Every power is intentionally **double-edged**: pull off a genius comeback or accidentally sabotage your own table! See [TECH_STACK.md](../../TECH_STACK.md) and [Paris Pattern Poker Lore](../../research/poker-lore.md).

<img alt="01 WHY IT'S FUN" src="../assets/route-01.svg" width="100%" />

## Why It Is So Much Fun

### 6 Unforgettable Tabletop Moments

| Moment | Hero | What Happens on the Felt |
| :--- | :---: | :--- |
| **"Nice Straight — Let Me Snip That"** | **♦K Caesar** | An opponent slams down a 7-card straight to close the round. Inside the 10-second reactive window, Caesar **clicks table cards directly to slice them away**, rewriting the combo on the spot. |
| **"Awful Hand? Viva la Revolution!"** | **♠J Ogier** | Stuck holding nothing but `3`, `4`, and `5`? Ogier declares a global **Revolution** at any moment — normal card ranks invert so **`3` becomes king and `2` drops to the bottom**. |
| **"Four Cards. I Call Bomb. Dare to Doubt?"** | **Black Joker** | Black Joker plays 1–5 cards **face-up as any declared legal combo** — truth or pure lie! Catch a bluff and Black Joker swallows two hands; challenge the truth and you are locked out of the trick. |
| **"Even My Teammate Must Double-Play!"** | **♥J La Hire** | Once awakened, every play forces the next responder (foe or ally!) to beat it with **two consecutive plays** — only a Bomb or Rocket can shatter the charge in one shot. |
| **"Who Says Straights Cannot Skip?"** | **♠K David** | While everyone else needs consecutive ranks, David's harp lets straights, pair chains, and airplanes **leap by step-2** (`33-55-77`, `3-5-7-9-J`, `333-555`) on top of all normal plays. |
| **"I Rewrite the Table Laws Mid-Game"** | **♥K Charles** | Carves a global Royal Decree at round start and can switch laws up to 3 times on his turn: **4-card straights (with 2)**, **2-pair chains**, **play K to skip next seat**, or **2× multiplier on 5+ card combos**. |

### Fast, High-Stakes Round Flow

1. **30s 3-Pick-1 Hero Draft**: Every round deals 3 random heroes per player (duplicates allowed — mirror matches like double Caesar or triple Ogier are pure chaos).
2. **3-Seat Roster Reveal**: All three chosen heroes and their skills display together; bidding begins the moment all three seats confirm.
3. **Simultaneous `0–6×` Bidding & Doubling**: No click-speed race — all three seats bid simultaneously (`Pass` to `6×`). Tied top bids trigger multiplying runoffs, followed by bottom-card reveal and `1× / 2× / 4×` doubling.
4. **Per-Remaining-Card Chip Settlement**: Every unplayed card left in a losing hand multiplies into the final chip swing, making every last card shed matter until the final trick.

### Standard Mode, Chips & History

- Pick **5, 10, or 20 rounds** from the paper-cut home screen and toggle seamlessly between **Local RL-Trained AI** and **Online Multiplayer** (6-character friend rooms or round-matched quick play).
- Device accounts start with **1,000 chips** and can claim **+1,000 daily check-in chips** (you can always keep playing even at zero or negative chips). Full match breakdowns are saved locally in IndexedDB.

<img alt="02 14 PARIS HEROES" src="../assets/route-02.svg" width="100%" />

## All 14 Paris Court Heroes

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/cast-lineup-en-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/cast-lineup-en.svg" />
  <img alt="All 14 Playable Paris-Pattern Court Heroes" src="../assets/cast-lineup-en.svg" width="100%" />
</picture>
</p>

> Every single one of the 14 heroes features full `400×600` layered paper-cut art, live orchestral instrument SFX, Persona-5-style full-screen skill cut-ins, and dedicated RL-trained AI policies — **all 14 playable today**.

| Card | Hero | Skill | Type | Core Mechanic (Double-Edged) | Spec |
| :-: | :--- | :--- | :-: | :--- | :---: |
| **♠K** | **David** | **Harp Leap** | Passive | All straights, pair chains, and airplanes may skip by step-2 (`33-55-77`, `3-5-7-9-J`) while keeping all standard legal plays | [david.md](../../characters/david.md) |
| **♥K** | **Charles** | **Royal Decree** | Active | Picks 1 of 3 table-wide laws at start, plus 3 switches on turn (4-card straight w/ 2, 2-pair chain, K skips next seat, 5+ combo ×2) | [charles.md](../../characters/charles.md) |
| **♦K** | **Caesar** | **Divide & Conquer** | Active Interrupt | 2 uses & 4 total card-cut charges per round: click table cards in the 10s window to slice and rewrite the active combo | [caesar.md](../../characters/caesar.md) |
| **♣K** | **Alexandre** | **Sacred Clear** | Passive | Up to 2× per round: playing a legal hand summing to a multiple of 3 (A=1, no Jokers) or containing an `8` instantly clears the table for a free lead (no single next) | [alexandre.md](../../characters/alexandre.md) |
| **♠Q** | **Pallas** | **Trap Ambush** | Active | Secretly traps up to 2 cards at round start; whenever anyone (even an ally) beats a trapped play, Pallas steals the lead immediately | [pallas.md](../../characters/pallas.md) |
| **♥Q** | **Judith** | **Thorny Rose** | Passive | 3× per round: when crushed by a card `≥4` ranks higher or a Bomb, pick one: steal 1 random card from the opponent or force 1 of your cards into their hand | [judith.md](../../characters/judith.md) |
| **♦Q** | **Rachel** | **Paper Draft** | Active | Lead-only (2× per round): conjure 3 preview cards, take `0/1/2/3` of them, and play every taken card in the same turn | [rachel.md](../../characters/rachel.md) |
| **♣Q** | **Argine** | **Cipher Forge** | Passive Awaken | Completes a round-start mission from your hand to unlock 6 forges: each play copies 1 existing court/Ace rank (`J/Q/K/A`) into hand | [argine.md](../../characters/argine.md) |
| **♠J** | **Ogier** | **Revolution** | Active | 2× per round at any instant: invert normal card rank order globally (**3 highest, 2 lowest**, Jokers unchanged); trigger again to restore | [ogier.md](../../characters/ogier.md) |
| **♥J** | **La Hire** | **Frenzied Charge** | Passive Awaken | Awakens after 13 Farmer cards or 10 Landlord cards played; forces the next responder (ally or foe) to beat your play with 2 consecutive hands (Bombs bypass) | [la-hire.md](../../characters/la-hire.md) |
| **♦J** | **Hector** | **Burn & Boost** | Active | 2× per round: openly discard 1–2 extra junk cards to boost your main combo's effective rank by `+2` per card (max `2`) | [hector.md](../../characters/hector.md) |
| **♣J** | **Lancelot** | **Suit Lock** | Passive Awaken | Unlimited passive: awakens once you have played both red and black cards; every non-bomb response must match your play's color composition | [lancelot.md](../../characters/lancelot.md) |
| **Red Joker** | **Red Joker** | **Wild Morph** | Active | 2× per round: disguise 1 normal card in hand as any rank (`3–2`) to complete straights, pair chains, triples, or airplanes (no Bombs) | [joker-red.md](../../characters/joker-red.md) |
| **Black Joker** | **Black Joker** | **Open Bluff** | Active | 2× per round: play 1–5 cards face-up under any declared legal combo (truth or bluff); opponents choose Pass or Doubt | [joker-black.md](../../characters/joker-black.md) |

<img alt="03 PLAY & QUICK START" src="../assets/route-03.svg" width="100%" />

## Play Now and Quick Start

### Option 1: Play Directly in Your Browser (Zero Install)

Visit **[skill-poker-cards.vercel.app](https://skill-poker-cards.vercel.app)**:
- Instant solo matches against RL-trained character AI, or flip to **Online Multiplayer** to host/join 6-character rooms.
- **Automatic mobile landscape adaptation** — open on your phone for an instant tabletop view.

### Option 2: Run Locally (with LAN Multiplayer Support)

| Requirement | Minimum | Notes |
| :--- | :--- | :--- |
| **Node.js** | `>= 20` | Runs Colyseus server, Vite build, and Vitest suites |
| **pnpm** | `>= 10` | Manages monorepo workspace (`pnpm@11.18.0`) |

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Launch the paper-cut client (Local AI works with no server)
pnpm dev:client

# 3. Optional: start the authoritative Colyseus server (default port 2567)
pnpm dev:server

# 4. One-command campus / home LAN multiplayer host
pnpm lan
```

```bash
# Workspace verification scripts
pnpm --filter @skill-poker/game-core build   # Build shared rule engine
pnpm typecheck                                # Strict TypeScript across all packages
pnpm test                                     # Full unit + server integration test suite
pnpm build                                    # Build all packages
```

<img alt="04 ONLINE & AI STUDIO" src="../assets/route-04.svg" width="100%" />

## Multiplayer and AI Broadcast Studio

### Four-Layer Architecture

| Layer | Path | Responsibility |
| :--- | :--- | :--- |
| **Pure Rule Core** | `packages/game-core` | Deterministic 54-card TS engine: 14 combo types, 14-hero 7-hook skill state machine, `pending_resolve` interrupts, `Zod` validation, anti-cheat seat projection, and RL-trained per-character AI |
| **Authoritative Server** | `packages/server` | `Node.js` + `Colyseus 0.16`: 6-char friend rooms, round-matched quick play, AI backfill, hidden-hand isolation, 30s turn & 10s Caesar cut timers, and reconnect recovery |
| **Paper-Cut Client** | `packages/client` | 5-color Pantone paper-cut UI, spring card physics, Persona-5-style VFX (`1× / 2×` speed toggle), 109 CC0 acoustic & orchestral `.ogg` cues, and mobile forced-landscape layout |
| **Local LLM Arena** | `video/` | Zero-API-key local `stdio` MCP arena host + God-View open-hand broadcast studio + 1080p 60fps audio-synced MP4 video exporter synced directly to the main game |

### Local Zero-API-Key LLM Arena & Video Studio (`video/`)

Want to pit **Gemini, GPT, Claude, and DeepSeek** against each other at the exact same table? The local `video/` studio connects any MCP-capable agent with **zero API keys**:
- **Human-Parity Fairness**: Models receive only their own cards and plain-text skill descriptions, press the exact same buttons as human players, and get unlimited thinking time.
- **One-Click Broadcast Export**: Watch all three hands open-face in the studio, edit inner-monologue subtitles, mark highlight moments, and export 1080p 60fps MP4 with full sound effects. See [video/README.md](../../video/README.md).

<img alt="05 TECH & REPOSITORY" src="../assets/route-05.svg" width="100%" />

## Architecture and Repository

- **Anti-Cheat Projection**: `projectStateForSeat()` strips opponent card IDs, hidden Pallas traps, and reaction toggles at both the Colyseus wire boundary and the AI decision boundary.
- **Verified Quality Gates**: **62/62 passing automated tests** (`game-core` 47 + `client` 10 + `server` 5) backed by **364 unique-triple + 42 mirror-triple adversarial fuzzers** verifying strict 54-card conservation and zero deadlocks.
- **Continuous Deployment**: Pushes to `main` automatically run full CI verification and deploy the frontend to Vercel and the authoritative server to cloud infrastructure.

```text
Skill-Poker-Cards/
├── .github/
│   ├── assets/                 # Light/dark paper-cut Hero, Highlights, 14-Hero Cast, Routes & previews
│   ├── i18n/                   # English mirror README.en.md
│   └── workflows/              # CI verification + Vercel & server auto-deployment
├── packages/
│   ├── game-core/              # Pure TS rules, 14-hero skills, RL AI policies & Vitest suites
│   ├── server/                 # Colyseus authoritative multiplayer server & integration tests
│   └── client/                 # Vite + TS paper-cut client, spring physics, P5 VFX & 109 acoustic cues
├── video/                      # Local zero-API-key LLM MCP arena, God-View studio & MP4 exporter
├── design/                     # Paper-cut design system, 14 full-body 400×600 character SVGs & court art
├── characters/                 # Complete design specs for all 14 Paris-pattern characters
├── research/                   # Competitor analysis & Paris-pattern poker lore
├── scripts/                    # Reproducible paper-cut README SVG generator & LAN helpers
└── package.json                # pnpm Workspace root scripts
```

<details>
<summary><strong>References & Reproducible Paper-Cut SVG Pipeline</strong></summary>

- **Docs & Lore**: [TECH_STACK.md](../../TECH_STACK.md) · [Gameplay Competitors](../../research/gameplay-competitors.md) · [Paris Pattern Poker Lore](../../research/poker-lore.md) · [Local Broadcast Studio](../../video/README.md)
- **Zero-Drift Vector Art**: Every light/dark Hero banner, 4-card Highlight strip, 14-Hero Cast gallery, and suit-rail divider in this README is generated reproducibly by [`scripts/generate_readme_art.py`](../../scripts/generate_readme_art.py) directly from the game's real character SVGs with 100% `fontTools`-outlined `<path>` typography (zero raw `<text>`). Run `python scripts/generate_readme_art.py` to regenerate.

</details>
