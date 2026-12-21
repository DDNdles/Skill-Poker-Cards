<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/hero-en-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/hero-en.svg" />
  <img alt="Skill-Poker-Cards — Layered Paper-Cut Banner" src="../assets/hero-en.svg" width="100%" />
</picture>

<p>
  <a href="https://skill-poker-cards.vercel.app"><img alt="Play Live" src="https://img.shields.io/badge/Play%20Free-Live%20Demo-E14E3B?style=flat-square&labelColor=24292F" /></a>
  <a href="https://ddndles.github.io/Skill-Poker-Cards/"><img alt="GitHub Pages" src="https://img.shields.io/badge/GitHub%20Pages-Live-294E8F?style=flat-square&labelColor=24292F&logo=githubpages&logoColor=white" /></a>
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
  <a href="#gameplay">♠ 01 Gameplay</a> &nbsp;&nbsp;
  <a href="#all-14-paris-court-heroes">♥ 02 14 Heroes</a> &nbsp;&nbsp;
  <a href="#play-now-and-quick-start">♦ 03 Play &amp; Quick Start</a> &nbsp;&nbsp;
  <a href="#architecture-and-craft">♣ 04 Architecture &amp; Craft</a> &nbsp;&nbsp;
  <a href="#repository-and-copyright">★ 05 Repo &amp; Copyright</a>
</p>
</div>

**Skill-Poker-Cards** adds **character skills and post-play reactive interrupts** to classic 54-card 3-player Dou Dizhu. All 14 playable characters come from the French Paris Pattern (*Portrait de Paris* — 12 historical court cards plus both Jokers), and each brings a skill that bends tabletop rules: cutting cards straight off an opponent's played straight, reversing rank order so `3` beats `2`, playing an open-face bluff and daring others to doubt it, or rewriting straight and pair-chain rules mid-round.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/highlights-en-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/highlights-en.svg" />
  <img alt="Core Highlights of Skill-Poker-Cards" src="../assets/highlights-en.svg" width="100%" />
</picture>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img alt="Paper-Cut Home Menu Screenshot" src="../assets/preview-home.png" width="100%" /><br/>
      <sub><b>Home Menu</b> · Layered Paper-Cut UI · 5/10/20-Round Standard Matches &amp; Daily Chips</sub>
    </td>
    <td width="50%" align="center">
      <img alt="Active Paper-Cut Tabletop Screenshot" src="../assets/preview-table.png" width="100%" /><br/>
      <sub><b>Live Tabletop</b> · Paper-Cut Standees · Per-Seat Alarm Clocks · Combo &amp; Skill VFX</sub>
    </td>
  </tr>
</table>

> **Design Principles**: No pay-to-win stats or leveling — every round starts with a fair 3-pick-1 random hero draft. All 14 characters follow the French Paris Pattern (4 Kings, 4 Queens, 4 Jacks, 2 Jokers), and most skills carry **double-edged constraints** that can backfire on you or your teammate if mistimed. See [TECH_STACK.md](../../TECH_STACK.md) and [Paris Pattern Poker Lore](../../research/poker-lore.md).

<img alt="01 GAMEPLAY" src="../assets/route-01.svg" width="100%" />

## Gameplay

### How a Round Plays Out

1. **3-Pick-1 Hero Draft (30s)**: Each round deals 3 random heroes per player (duplicates allowed, so mirror setups like double Caesar or double Ogier can happen).
2. **Roster Reveal**: All three selected heroes and their skill rules are revealed together; cards deal once all three seats confirm.
3. **Simultaneous `0–6×` Bidding & Doubling**: All three seats bid simultaneously from `Pass` to `6×` (no click-speed race). Tied top bids trigger a runoff whose multiplier multiplies with the previous round. After the Landlord claims the 3 bottom cards, seats may choose `1× / 2× / 4×`.
4. **Skill Play & Per-Card Settlement**: Alongside all 14 classic Dou Dizhu combos, reactive skills can interrupt right after a play (such as Caesar's 10-second card cut or Black Joker's doubt check). At settlement, **every remaining card in a losing hand is multiplied by the final table multiplier**, so shedding extra cards before a loss still saves chips.

### Tactical Interactions at the Table

| Mechanic | Hero | How It Works in Play |
| :--- | :---: | :--- |
| **Post-Play Card Slicing** | **♦K Caesar** | When someone plays a long straight, airplane, or heavy triple, Caesar can click 1–2 cards on the table inside a 10s window to cut them away and reshape the active combo (as long as the remaining cards stay legal). |
| **On-Demand Rank Inversion** | **♠J Ogier** | Stuck with low `3`s, `4`s, and `5`s? Ogier can trigger Revolution at any point to flip normal card order (**`3` highest, `2` lowest**), and use his second charge later to restore normal order. |
| **Open-Face Bluff & Doubt** | **Black Joker** | Black Joker plays 1–5 cards face-up under any declared legal combo — truth or bluff. Opponents either let it pass or doubt it: catching a bluff forces Black Joker to take back both hands, while a wrong doubt locks the doubter out of the trick. |
| **Friendly-Fire Double Beat** | **♥J La Hire** | Once awakened, every play forces the next responder to beat it with two consecutive plays (bypassable only by a Bomb or Rocket). It applies to allies as well as opponents. |
| **Step-2 Skipping Chains** | **♠K David** | While standard straights and pair chains require adjacent ranks, David can chain cards separated by 2 steps (`33-55-77`, `3-5-7-9-J`, `333-555`) in addition to all normal combos. |
| **Live Table Law Changes** | **♥K Charles** | Picks 1 of 3 decrees at round start and can switch up to 3 times on his turn: 4-card straights (including `2`), 2-pair chains, playing `K` skips the next seat, or 5+ non-bomb combos double the multiplier. Laws apply to everyone. |

### Standard Mode & Local Save

- Choose **5, 10, or 20 rounds** on the home screen and switch between **Local AI** (per-hero trained policies) and **Online Multiplayer** (6-character friend rooms or round-matched quick play).
- Device accounts start with **1,000 chips** and can claim **+1,000 daily check-in chips**; you can keep playing at zero or negative balance. Completed match logs are stored locally in IndexedDB.

<img alt="02 14 PARIS HEROES" src="../assets/route-02.svg" width="100%" />

## All 14 Paris Court Heroes

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/cast-lineup-en-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/cast-lineup-en.svg" />
  <img alt="All 14 Playable Paris-Pattern Court Heroes" src="../assets/cast-lineup-en.svg" width="100%" />
</picture>
</p>

> All 14 characters ship with full skill logic, `400×600` layered paper-cut standees, sampled orchestral instrument SFX, full-screen skill VFX, and dedicated AI policies.

| Card | Hero | Skill | Type | Rule Summary (Double-Edged) | Spec |
| :-: | :--- | :--- | :-: | :--- | :---: |
| **♠K** | **David** | **Harp Leap** | Passive | Straights, pair chains, and airplanes may skip by step-2 (`33-55-77`, `3-5-7-9-J`) while keeping all standard legal plays | [david.md](../../characters/david.md) |
| **♥K** | **Charles** | **Royal Decree** | Active | Picks 1 of 3 table-wide laws at start, plus 3 switches on turn (4-card straight w/ 2, 2-pair chain, K skips next seat, 5+ combo ×2) | [charles.md](../../characters/charles.md) |
| **♦K** | **Caesar** | **Divide & Conquer** | Active Interrupt | 2 uses & 4 total card-cut charges per round: click table cards in the 10s window to slice and rewrite the active combo | [caesar.md](../../characters/caesar.md) |
| **♣K** | **Alexandre** | **Sacred Clear** | Passive | Up to 2× per round: playing a legal hand summing to a multiple of 3 (A=1, no Jokers) or containing an `8` clears the table for a free lead (no single next) | [alexandre.md](../../characters/alexandre.md) |
| **♠Q** | **Pallas** | **Trap Ambush** | Active | Secretly traps up to 2 cards at round start; whenever anyone (including an ally) beats a trapped play, Pallas takes the lead immediately | [pallas.md](../../characters/pallas.md) |
| **♥Q** | **Judith** | **Thorny Rose** | Passive | 3× per round: when beaten by a play `≥4` ranks higher or a Bomb, pick one: draw 1 random card from the opponent or give them 1 card from your hand | [judith.md](../../characters/judith.md) |
| **♦Q** | **Rachel** | **Paper Draft** | Active | Lead-only (2× per round): preview 3 generated cards, take `0/1/2/3` of them, and play every taken card in the same turn | [rachel.md](../../characters/rachel.md) |
| **♣Q** | **Argine** | **Cipher Forge** | Passive Awaken | Completes a round-start mission from hand to unlock 6 forges: each play copies 1 existing court/Ace rank (`J/Q/K/A`) into hand | [argine.md](../../characters/argine.md) |
| **♠J** | **Ogier** | **Revolution** | Active | 2× per round at any instant: invert normal card rank order globally (**3 highest, 2 lowest**, Jokers unchanged); trigger again to restore | [ogier.md](../../characters/ogier.md) |
| **♥J** | **La Hire** | **Frenzied Charge** | Passive Awaken | Awakens after 13 Farmer cards or 10 Landlord cards played; forces the next responder (ally or foe) to beat your play with 2 consecutive hands (Bombs bypass) | [la-hire.md](../../characters/la-hire.md) |
| **♦J** | **Hector** | **Burn & Boost** | Active | 2× per round: openly discard 1–2 extra junk cards to boost your main combo's effective rank by `+2` per card (max `2`) | [hector.md](../../characters/hector.md) |
| **♣J** | **Lancelot** | **Suit Lock** | Passive Awaken | Unlimited passive: awakens once you have played both red and black cards; every non-bomb response must match your play's color composition | [lancelot.md](../../characters/lancelot.md) |
| **Red Joker** | **Red Joker** | **Wild Morph** | Active | 2× per round: disguise 1 normal card in hand as any rank (`3–2`) to complete straights, pair chains, triples, or airplanes (no Bombs) | [joker-red.md](../../characters/joker-red.md) |
| **Black Joker** | **Black Joker** | **Open Bluff** | Active | 2× per round: play 1–5 cards face-up under any declared legal combo (truth or bluff); opponents choose Pass or Doubt | [joker-black.md](../../characters/joker-black.md) |

<img alt="03 PLAY & QUICK START" src="../assets/route-03.svg" width="100%" />

## Play Now and Quick Start

### Option 1: Play in Browser

Visit **[skill-poker-cards.vercel.app](https://skill-poker-cards.vercel.app)** or the GitHub Pages mirror **[ddndles.github.io/Skill-Poker-Cards](https://ddndles.github.io/Skill-Poker-Cards/)**:
- Starts in Local AI mode with no sign-up required, or switch to Online Multiplayer from the home menu.
- Automatically adapts to a landscape tabletop layout on mobile devices.

### Option 2: Run Locally

| Requirement | Minimum | Notes |
| :--- | :--- | :--- |
| **Node.js** | `>= 20` | Runs Colyseus server, Vite build, and Vitest suites |
| **pnpm** | `>= 10` | Manages monorepo workspace (`pnpm@11.18.0`) |

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Launch the client (Local AI works without a server)
pnpm dev:client

# 3. Optional: start the authoritative Colyseus server (default port 2567)
pnpm dev:server

# 4. One-command LAN multiplayer host
pnpm lan
```

```bash
# Development & verification scripts
pnpm --filter @skill-poker/game-core build   # Build shared rule engine
pnpm typecheck                                # Strict TypeScript across all packages
pnpm test                                     # Unit + server integration test suite
pnpm build                                    # Build all packages
```

<img alt="04 ARCHITECTURE & CRAFT" src="../assets/route-04.svg" width="100%" />

## Architecture and Craft

### Three-Layer Architecture

| Layer | Path | Responsibility |
| :--- | :--- | :--- |
| **Pure Rule Core** | `packages/game-core` | Deterministic 54-card TS engine: 14 combo types, 14-hero 7-hook skill state machine, `pending_resolve` interrupts, `Zod` validation, anti-cheat seat projection, and RL-trained per-character AI |
| **Authoritative Server** | `packages/server` | `Node.js` + `Colyseus 0.16`: 6-char friend rooms, round-matched quick play, AI backfill, hidden-hand isolation, 30s turn & 10s Caesar cut timers, and reconnect recovery |
| **Paper-Cut Client** | `packages/client` | 5-color Pantone paper-cut UI, spring card physics, skill VFX (`1× / 2×` speed toggle), 109 acoustic & orchestral `.ogg` cues, and mobile landscape layout |

### Art & Audio Craft

- **5-Color Layered Paper-Cut**: Built around drafting-grid paper (`#F6F7F5`), cardstock (`#FDFDFB`), royal navy (`#294E8F`), vermilion (`#E14E3B`), and sage mint (`#A4C9B8`) with die-cut sticker outlines and multi-layer shadows.
- **Acoustic Foley & Instruments**: Card dealing, sliding, and plays use recorded paper foley, while hero skills pair with sampled orchestral instruments. Bombs, airplanes, straights, and skills have dedicated tabletop/full-screen VFX with a `1× / 2×` skill speed toggle.

<img alt="05 REPO & COPYRIGHT" src="../assets/route-05.svg" width="100%" />

## Repository and Copyright

- **Anti-Cheat Projection**: `projectStateForSeat()` strips opponent card IDs, hidden Pallas traps, and reaction toggles at both the Colyseus wire boundary and the AI decision boundary.
- **Tests & Fuzzing**: **62/62 passing automated tests** (`game-core` 47 + `client` 10 + `server` 5) plus **364 unique-triple and 42 mirror-triple fuzzers** checking strict 54-card conservation and zero deadlocks.
- **Automated Deployment**: Pushes to `main` run GitHub Actions verification and deploy the Vercel frontend, GitHub Pages site, and multiplayer server.

```text
Skill-Poker-Cards/
├── .github/
│   ├── assets/                 # Light/dark paper-cut Hero, Highlights, 14-Hero Cast, Routes & previews
│   ├── i18n/                   # English mirror README.en.md
│   └── workflows/              # CI verification & automated deployment
├── packages/
│   ├── game-core/              # Pure TS rules, 14-hero skills, RL AI policies & Vitest suites
│   ├── server/                 # Colyseus authoritative multiplayer server & integration tests
│   └── client/                 # Vite + TS paper-cut client, spring physics, VFX & 109 acoustic cues
├── design/                     # Paper-cut UI prototype, 14 full-body 400×600 character SVGs & court art
├── characters/                 # Design specs for all 14 Paris-pattern characters
├── research/                   # Competitor analysis & Paris-pattern poker lore
├── scripts/                    # Reproducible paper-cut README SVG generator & LAN scripts
└── package.json                # pnpm Workspace root scripts
```

### Copyright & Open-Source Scope

- **Art Assets — All Rights Reserved**: All original and custom visual assets in this project — including the 14 Paris-pattern paper-cut character standees, court card illustrations, UI graphics, icons, tabletop artwork, and README vector banners (`design/`, `packages/client/public/assets/`, `.github/assets/`, etc.) — are **All Rights Reserved**. Commercial use, redistribution, asset extraction/reuse in other projects, or generative AI training is prohibited without explicit written permission from the author.
- **Audio & Sound Effects — All Rights Reserved**: All compiled, mixed, and customized game audio assets (`.ogg` / `.wav` sound cues) in this project are **All Rights Reserved** and may not be extracted, redistributed, or used commercially without permission. Underlying third-party CC0 raw samples remain subject to their respective CC0 licenses.
- **Closed-Source Tools**: The author's private local director/broadcast studio is **not open-sourced** and is excluded from public releases.
- **Contact & Licensing**: For inquiries or licensing requests, contact `zzl_stella05@mail.ustc.edu.cn`.

<details>
<summary><strong>References & Regenerating README Vector Assets</strong></summary>

- **Docs & Lore**: [TECH_STACK.md](../../TECH_STACK.md) · [Gameplay Competitors](../../research/gameplay-competitors.md) · [Paris Pattern Poker Lore](../../research/poker-lore.md)
- **Regenerating Assets**: All light/dark Hero banners, highlight cards, 14-Hero lineup, and suit-rail dividers are generated by [`scripts/generate_readme_art.py`](../../scripts/generate_readme_art.py) from the game's character SVGs with 100% `fontTools`-outlined paths (zero raw `<text>`). Run `python scripts/generate_readme_art.py` to rebuild.

</details>
