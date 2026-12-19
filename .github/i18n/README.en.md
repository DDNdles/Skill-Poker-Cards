<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/hero-en-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/hero-en.svg" />
  <img alt="Skill-Poker-Cards" src="../assets/hero-en.svg" width="100%" />
</picture>
<p>
  <a href="../../package.json"><img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-3A7BE0?style=flat-square&labelColor=24292F&logo=typescript&logoColor=white" /></a>
  <a href="../../pnpm-workspace.yaml"><img alt="pnpm Workspace" src="https://img.shields.io/badge/pnpm-Monorepo-3A7BE0?style=flat-square&labelColor=24292F&logo=pnpm&logoColor=white" /></a>
  <a href="../../packages/server/package.json"><img alt="Colyseus Multiplayer" src="https://img.shields.io/badge/Colyseus-0.16-3A7BE0?style=flat-square&labelColor=24292F" /></a>
  <a href="../../packages/game-core/package.json"><img alt="Vitest 14/14" src="https://img.shields.io/badge/tests-14%2F14%20passing-3A7BE0?style=flat-square&labelColor=24292F&logo=vitest&logoColor=white" /></a>
  <a href="../../research/poker-lore.md"><img alt="Portrait de Paris" src="https://img.shields.io/badge/canon-Portrait%20de%20Paris-3A7BE0?style=flat-square&labelColor=24292F" /></a>
</p>
<p>
  <a href="../../README.md">简体中文</a> ·
  <strong>English</strong>
</p>
<p>
  <a href="#architecture">01 Architecture</a> &nbsp;&nbsp;
  <a href="#quick-start">02 Quick Start</a> &nbsp;&nbsp;
  <a href="#gameplay--cast">03 Gameplay &amp; Cast</a> &nbsp;&nbsp;
  <a href="#engineering--verification">04 Verification</a> &nbsp;&nbsp;
  <a href="#repository-layout">05 Repository</a>
</p>
</div>

**Skill-Poker-Cards** is an indie multi-platform card game blending **French Paris-pattern historical court cards (*Portrait de Paris*)**, **post-play reactive interrupt mechanics**, and **layered paper-cut tabletop craft**. Built as a full-stack TypeScript monorepo with a **multiplayer-first authoritative architecture**, it also runs zero-server local AI matches out of the box.

> **Design Boundaries & Canon**: Visuals and historical names strictly follow the French Paris Pattern (12 court figures + 2 Jokers, free of folk-history myths). Gameplay upholds zero pay-to-win leveling and embraces double-edged character skills. The current Demo focuses on **Mode 1 (Skill Dou Dizhu)** while keeping the rule engine extensible for future Mode 2 & Mode 3 variants. See [TECH_STACK.md](../../TECH_STACK.md).

<img alt="01" src="../assets/route-01.svg" width="100%" />

## Architecture

| Layer | Package / Path | Responsibility |
| :--- | :--- | :--- |
| **Pure Rule Core** | `packages/game-core` | Zero-dependency TypeScript 54-card engine: 14 Dou Dizhu combos, 7 skill trigger hooks, `pending_resolve` interrupt state machine, `Zod` command validation, seat-scoped state projection, and non-cheating heuristic AI |
| **Multiplayer Server** | `packages/server` | Authoritative `Node.js` + `Colyseus` server: 6-character room codes, AI backfill, hidden-hand isolation, 3-tier anti-stall timers, and conservative AI disconnect takeover |
| **Paper-Cut Client** | `packages/client` | `Vite` + TypeScript web frontend integrating the layered paper-cut tabletop, 14 Paris-pattern character standees, 14 court card artworks, and procedural Web Audio foley over unified `Local` & `Colyseus` session adapters |
| **Art & Research** | `design/` · `characters/` · `research/` | 14 full-body `400×600` paper-cut character SVGs (with `#bust` tabletop crops), court card portraits, character specs, and historical/competitor research |

<img alt="02" src="../assets/route-02.svg" width="100%" />

## Quick Start

### Requirements

| Tool | Minimum Version | Notes |
| :--- | :--- | :--- |
| **Node.js** | `>= 20` | Runs server, Vite build, and Vitest suites |
| **pnpm** | `>= 10` | Manages monorepo workspace (`pnpm@11.18.0`) |

### Install & Run

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Open the home screen (Local AI is selected by default and needs no server)
pnpm dev:client

# 3. Optional: start the Colyseus authoritative server for online rooms (default port 2567)
pnpm dev:server
```

### Workspace Scripts

```bash
pnpm typecheck   # Strict TypeScript check across all packages
pnpm build       # Build game-core, server, and client
pnpm test        # Run core rule/skill unit tests, 50-game AI stress test, and server integration tests
```

<img alt="03" src="../assets/route-03.svg" width="100%" />

## Gameplay & Cast

### Standard mode

Choose **5, 10, or 20 rounds** on the home screen and start a match. Pick one of three randomly drawn heroes each round. Open the standard mode selector to switch between local AI and multiplayer. Friends join for the host’s chosen length. Quick match groups players by round count.

Device accounts start with **1,000 chips**. Check in once per local calendar day for another **1,000**. Each round updates your balance, and you can keep playing at zero or below. Completed matches appear in the history with each round’s hero, side, result, and chip change. Leaving early keeps settled chips and skips the match entry.

The account and history live in IndexedDB for this browser profile and site origin. Other browsers and origins have separate saves. Clearing site data removes the save. Other players at your table can see your chip balance. Your account ID and history stay on this device.

### Mode Roadmap

| Mode | Status | Scope |
| :--- | :---: | :--- |
| **Standard · Skill Dou Dizhu** | **Available** | Classic 3-player 54-card Dou Dizhu + active/passive character skills + `pending_resolve` interrupt window, playable via Local AI or Colyseus online rooms |
| **Mode 2 · Hyper Variant** | Planned | Over-the-top combo variants (e.g., 5-of-a-kind bombs, 4-Joker rockets); intentionally deferred until Mode 1 core loop is finalized |
| **Mode 3 · Genre Mashups** | Future | Hybrid rulesets blending Skill Dou Dizhu with roguelike drafting, chess/Go, Mahjong, or tabletop mechanics |

### Demo Starter Playable Characters

| Card | Character | Skill Type | Core Mechanic (Double-Edged Design) | Spec |
| :-: | :--- | :---: | :--- | :--- |
| **♥J** | **La Hire** | Passive / Awakening | **Frenzied Charge**: Awakens after Farmers collectively play `13` cards (or Landlord plays `10`); every play forces the immediate next seat (ally or foe) to beat it with 2 consecutive hands — counterable in 1 move by a Bomb or Rocket | [la-hire.md](../../characters/la-hire.md) |
| **♦K** | **Julius Caesar** | Active / Interrupt | **Divide and Conquer**: `2` active uses & `4` total card-cut charges per round; interrupts in the post-play window to slice cards off the table with live post-cut combo preview (remaining cards must stay a legal Dou Dizhu combo) | [caesar.md](../../characters/caesar.md) |

> All 12 remaining Paris-pattern figures (`♠K David`, `♥K Charles`, `♣K Alexandre`, `♠Q Pallas`, `♥Q Judith`, `♦Q Rachel`, `♣Q Argine`, `♠J Ogier`, `♦J Hector`, `♣J Lancelot`, plus Red & Black Jokers) are illustrated as full-body layered paper-cut standees, browseable in the in-game **All 14 Cast** gallery and dynamically rotating into tabletop AI seats.

<img alt="04" src="../assets/route-04.svg" width="100%" />

## Engineering & Verification

- **Anti-Cheat View Projection**: `projectStateForSeat()` strips opponent card IDs and reaction toggles (`AUTO / ON / OFF`) at both the server wire boundary and the AI boundary.
- **54-Card Conservation & Stress Suite**: `packages/game-core` passes 12 Vitest suites covering all 14 combo types, La Hire & Caesar edge cases, and a **50-match randomized AI-vs-AI stress test** asserting zero deadlocks, strict 54-card conservation, and `< 100ms` AI decision latency.
- **Authoritative Server Integration**: `packages/server` integration tests verify `/health`, 6-character room-code joining, `Zod` payload rejection, hidden-hand isolation, full AI-backfilled online matches, and unconsented disconnect recovery.
- **Anti-Stall Reaction UX**: Three-condition silent gating, `100%` pass-on-timeout default, decaying per-turn reaction timers (`6s → 4s → 3s`), and 3-tier time budgets preserve fast table flow.

<img alt="05" src="../assets/route-05.svg" width="100%" />

## Repository Layout

```text
Skill-Poker-Cards/
├── .github/
│   ├── assets/               # Light/Dark outlined Hero SVGs, route dividers & hero-config.json
│   └── i18n/                 # English mirror README.en.md
├── packages/
│   ├── game-core/            # Pure TS rules, skills, state machine, AI & Vitest suites
│   ├── server/               # Colyseus authoritative multiplayer server & integration tests
│   └── client/               # Vite + TS paper-cut web client (Local & Colyseus adapters)
├── design/                   # Paper-cut UI prototype, 14 Paris character SVGs & court card art
├── characters/               # Starter character design specs (la-hire.md / caesar.md)
├── research/                 # Competitor gameplay analysis & Paris-pattern poker lore (incl. raw/)
├── TECH_STACK.md             # Stack conventions & multi-platform roadmap
└── package.json              # pnpm Workspace root scripts
```

<details>
<summary><strong>References & Complete 14-Character Paris Roster</strong></summary>

- **Docs & Research**: [TECH_STACK.md](../../TECH_STACK.md) · [Gameplay Competitors](../../research/gameplay-competitors.md) · [Paris Pattern Poker Lore](../../research/poker-lore.md)
- **Full 14-Character Cast (*Portrait de Paris*)**:
  - Kings: `♠K David` · `♥K Charles` · `♦K Caesar` (profile right) · `♣K Alexandre`
  - Queens: `♠Q Pallas` (profile left) · `♥Q Judith` · `♦Q Rachel` · `♣Q Argine` (folding fan, no flower)
  - Jacks: `♠J Ogier` · `♥J La Hire` · `♦J Hector` (profile right) · `♣J Lancelot`
  - Jokers: `Red Joker` · `Black Joker`

</details>
