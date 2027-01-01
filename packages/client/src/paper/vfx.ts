import {
  getCharacterDefinition,
  type BidValue,
  type Card,
  type CharacterId,
  type ColorPattern,
  type Combo,
  type TablePropKind,
  type TacticalItemId,
  type UnoColor,
} from "@skill-poker/game-core";
import { resolveAssetUrl } from "./cards.js";
import { PaperSound } from "./sound.js";

export type VfxSeatSide = "player" | "left" | "right";
export type ShakeTier = "micro" | "light" | "medium" | "heavy";
export type SkillVfxSpeed = 1 | 2;
type ImpactMode = "bomb" | "rocket" | "invert" | "cut";
type ChipTone = "red" | "ink" | "card" | "blue" | "mint";
type CutInTone = "red" | "blue" | "ink" | "mint";
type CutInTier = "ultimate" | "snap";

export interface SeatAnchorPoint {
  readonly cardAnchorX: number;
  readonly cardAnchorY: number;
  readonly bustCenterX: number;
  readonly bustCenterY: number;
}

export interface PlayedCardAnchor {
  readonly x: number;
  readonly y: number;
  readonly rank: string;
  readonly isRed: boolean;
}

export interface VfxAnchors {
  readonly width: number;
  readonly height: number;
  readonly mobile: boolean;
  readonly mat: DOMRect;
  readonly centerX: number;
  readonly centerY: number;
  readonly multiplierRect: DOMRect;
  readonly seats: Readonly<Record<VfxSeatSide, SeatAnchorPoint>>;
  readonly handBand: {
    readonly left: number;
    readonly right: number;
    readonly topY: number;
    readonly centerX: number;
    readonly centerY: number;
  };
  readonly playedCardCenters: readonly PlayedCardAnchor[];
}

interface RansomToken {
  readonly text: string;
  readonly tone: ChipTone;
  readonly tilt?: number;
  readonly scale?: number;
  readonly mono?: boolean;
}

interface HeroCutInSpec {
  readonly characterId: CharacterId;
  readonly tier: CutInTier;
  readonly tone: CutInTone;
  readonly kicker: string;
  readonly titleTokens: readonly RansomToken[];
  readonly subtitle?: string;
  readonly side?: VfxSeatSide;
  readonly motifSvg?: string;
  readonly holdMs?: number;
  readonly scaleWithSkillSpeed?: boolean;
}

const VFX_SPEED_STORAGE_KEY = "skill-poker-vfx-speed";

function loadStoredSkillSpeed(): SkillVfxSpeed {
  try {
    return window.localStorage.getItem(VFX_SPEED_STORAGE_KEY) === "2" ? 2 : 1;
  } catch {
    return 1;
  }
}

const PALETTE = {
  paper: "#F6F7F5",
  grid: "#E2E4E0",
  card: "#FDFDFB",
  blue: "#294E8F",
  blueDark: "#203C6C",
  red: "#E14E3B",
  mint: "#A4C9B8",
  ink: "#1B1C1E",
} as const;

const CONFETTI_COLORS = [
  PALETTE.card,
  PALETTE.red,
  PALETTE.blue,
  PALETTE.mint,
  PALETTE.ink,
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function buildRansomMarkup(tokens: readonly RansomToken[]): string {
  const chips = tokens.map((tok, idx) => {
    const tilt = tok.tilt ?? (idx % 2 === 0 ? -4 : 3.5);
    const scale = tok.scale ?? 1;
    const cls = `vfx-chip tone-${tok.tone}${tok.mono ? " is-mono" : ""}`;
    return `<span class="${cls}" style="--tilt:${tilt}deg;--sc:${scale}">${escapeHtml(tok.text)}</span>`;
  });
  return `<span class="vfx-ransom">${chips.join("")}</span>`;
}

function buildStarburstSvg(
  points: number,
  outerR: number,
  innerR: number,
  fill: string,
  stroke = PALETTE.card,
  strokeWidth = 6,
): string {
  const coords: string[] = [];
  const total = points * 2;
  for (let i = 0; i < total; i += 1) {
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = 100 + Math.cos(angle) * r;
    const y = 100 + Math.sin(angle) * r;
    coords.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `<svg viewBox="0 0 200 200" aria-hidden="true">
    <polygon points="${coords.join(" ")}" fill="${PALETTE.ink}" transform="translate(5 7)" opacity="0.55"/>
    <polygon points="${coords.join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="miter"/>
  </svg>`;
}

function buildCharacterMotifSvg(characterId: CharacterId): string {
  switch (characterId) {
    case "lahire":
      return `<svg viewBox="0 0 112 112" aria-hidden="true">
        <path fill="${PALETTE.blue}" stroke="${PALETTE.card}" stroke-width="3" d="M18 96 86 14 98 22 30 104Z"/>
        <path fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="3" d="M94 96 26 14 14 22 82 104Z"/>
        <path fill="${PALETTE.mint}" stroke="${PALETTE.card}" stroke-width="3" d="M56 26 78 56 56 86 34 56Z"/>
        <use href="#H" x="42" y="42" width="28" height="28" fill="${PALETTE.red}"/>
      </svg>`;
    case "caesar":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <path fill="${PALETTE.blue}" stroke="${PALETTE.card}" stroke-width="3" d="M14 28 106 80 96 94 24 44Z"/>
        <path fill="${PALETTE.mint}" stroke="${PALETTE.card}" stroke-width="3" d="M14 92 106 40 96 26 24 76Z"/>
        <circle cx="60" cy="60" r="11" fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="3"/>
        <circle cx="20" cy="30" r="14" fill="none" stroke="${PALETTE.red}" stroke-width="7"/>
        <circle cx="20" cy="90" r="14" fill="none" stroke="${PALETTE.red}" stroke-width="7"/>
      </svg>`;
    case "c_q_argine":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <path fill="${PALETTE.mint}" stroke="${PALETTE.card}" stroke-width="2.5" d="M60 100 10 42 30 22Z"/>
        <path fill="${PALETTE.blue}" stroke="${PALETTE.card}" stroke-width="2.5" d="M60 100 32 18 60 10Z"/>
        <path fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="2.5" d="M60 100 60 10 88 18Z"/>
        <path fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="2.5" d="M60 100 90 22 110 42Z"/>
        <text x="60" y="72" text-anchor="middle" fill="${PALETTE.card}" font-size="30" font-weight="1000" font-family="Consolas,monospace">Q</text>
      </svg>`;
    case "s_q_pallas":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <path fill="${PALETTE.blue}" stroke="${PALETTE.card}" stroke-width="3" d="M60 10 104 28V62Q100 94 60 110Q20 94 16 62V28Z"/>
        <polygon points="26,56 40,40 50,56 60,36 70,56 80,40 94,56 88,72 32,72" fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="2.5"/>
        <use href="#S" x="45" y="66" width="30" height="30" fill="${PALETTE.card}"/>
      </svg>`;
    case "s_j_ogier":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <polygon points="60,8 112,60 60,112 8,60" fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="3.5"/>
        <polygon points="60,8 112,60 60,60" fill="${PALETTE.red}"/>
        <text x="36" y="54" fill="${PALETTE.card}" font-size="28" font-weight="1000" font-family="Arial Black,sans-serif">3</text>
        <text x="66" y="92" fill="${PALETTE.mint}" font-size="28" font-weight="1000" font-family="Arial Black,sans-serif">2</text>
        <path stroke="${PALETTE.card}" stroke-width="4" fill="none" d="M40 74 82 36"/>
      </svg>`;
    case "c_j_lancelot":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <path fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="3" d="M60 12 100 28V64Q96 92 60 108Q24 92 20 64V28Z"/>
        <path fill="${PALETTE.red}" d="M60 16 96 30V64Q92 88 60 102Z"/>
        <rect x="44" y="52" width="32" height="28" rx="3" fill="${PALETTE.card}" stroke="${PALETTE.ink}" stroke-width="3"/>
        <path d="M50 52V42a10 10 0 0 1 20 0v10" fill="none" stroke="${PALETTE.card}" stroke-width="6"/>
      </svg>`;
    case "c_k_alexandre":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <polygon points="60,6 76,28 106,24 94,52 114,72 86,82 82,112 60,96 38,112 34,82 6,72 26,52 14,24 44,28" fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="3"/>
        <text x="60" y="70" text-anchor="middle" fill="${PALETTE.red}" font-size="30" font-weight="1000" font-family="Arial Black,sans-serif">3×/8</text>
      </svg>`;
    case "d_q_rachel":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <rect x="14" y="24" width="44" height="58" fill="${PALETTE.mint}" stroke="${PALETTE.card}" stroke-width="3" transform="rotate(-14 36 53)"/>
        <rect x="44" y="16" width="44" height="58" fill="${PALETTE.card}" stroke="${PALETTE.blue}" stroke-width="3" stroke-dasharray="6 4" transform="rotate(6 66 45)"/>
        <rect x="64" y="34" width="44" height="58" fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="3" transform="rotate(16 86 63)"/>
      </svg>`;
    case "s_k_david":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <path fill="${PALETTE.blue}" stroke="${PALETTE.card}" stroke-width="3" d="M26 98V20Q68 18 96 42L84 98Z"/>
        <line x1="40" y1="26" x2="40" y2="92" stroke="${PALETTE.card}" stroke-width="3"/>
        <line x1="54" y1="28" x2="54" y2="92" stroke="${PALETTE.mint}" stroke-width="3"/>
        <line x1="68" y1="34" x2="68" y2="92" stroke="${PALETTE.card}" stroke-width="3"/>
        <line x1="80" y1="42" x2="80" y2="92" stroke="${PALETTE.red}" stroke-width="3"/>
      </svg>`;
    case "d_j_hector":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <polygon points="60,8 84,48 106,36 92,84 108,108 14,108 28,80 14,42 40,52" fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="3"/>
        <polygon points="60,34 78,76 60,96 42,76" fill="${PALETTE.card}"/>
        <polygon points="60,22 72,44 48,44" fill="${PALETTE.ink}"/>
      </svg>`;
    case "joker_red":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <path fill="none" stroke="${PALETTE.card}" stroke-width="10" d="M24 60a36 36 0 1 1 12 27"/>
        <polygon points="10,56 36,44 34,74" fill="${PALETTE.mint}" stroke="${PALETTE.ink}" stroke-width="2.5"/>
        <use href="#cap" x="28" y="34" width="64" height="52"/>
      </svg>`;
    case "joker_black":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <rect x="22" y="12" width="76" height="96" fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="4" transform="rotate(-7 60 60)"/>
        <text x="60" y="78" text-anchor="middle" fill="${PALETTE.red}" font-size="60" font-weight="1000" font-family="Arial Black,sans-serif">?</text>
      </svg>`;
    case "h_q_judith":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <use href="#rose" x="10" y="10" width="100" height="100"/>
      </svg>`;
    case "h_k_charles":
      return `<svg viewBox="0 0 120 120" aria-hidden="true">
        <use href="#seal" x="12" y="2" width="96" height="114"/>
      </svg>`;
  }
}

/* ============================================================================
   Physical Spring-Damped Table Shake Controller (Zero measure() Contamination)
   ============================================================================ */
class TableShakeController {
  private x = 0;
  private y = 0;
  private rot = 0;
  private vx = 0;
  private vy = 0;
  private vRot = 0;

  private seatX = 0;
  private seatY = 0;
  private seatVx = 0;
  private seatVy = 0;

  private isRunning = false;
  private readonly tableEl: HTMLElement;
  private readonly seatEls: readonly HTMLElement[];
  private readonly reduced: MediaQueryList;

  constructor(tableEl: HTMLElement, seatEls: readonly HTMLElement[], reduced: MediaQueryList) {
    this.tableEl = tableEl;
    this.seatEls = seatEls;
    this.reduced = reduced;
  }

  get active(): boolean {
    return this.isRunning;
  }

  impulse(tier: ShakeTier, dirX = 1, dirY = 1): void {
    if (this.reduced.matches) return;
    const signX = dirX >= 0 ? 1 : -1;
    const signY = dirY >= 0 ? 1 : -1;

    switch (tier) {
      case "micro":
        this.vx += signX * 210;
        this.vy += signY * 145;
        this.vRot += signX * 14;
        break;
      case "light":
        this.vx += signX * 360;
        this.vy += signY * 290;
        this.vRot += signX * 26;
        break;
      case "medium":
        // ~14px / 1.4deg damped multi-axis rebound
        this.x += signX * 5;
        this.y += signY * 4;
        this.vx += signX * 660;
        this.vy += signY * 560;
        this.vRot += signX * 64;
        this.seatVx -= signX * 180;
        this.seatVy += signY * 140;
        break;
      case "heavy":
        // ~22px / 2.2deg damped multi-axis rebound + seat counter-recoil
        this.x += signX * 9;
        this.y += signY * 7;
        this.vx += signX * 1020;
        this.vy += signY * 860;
        this.vRot += signX * 102;
        this.seatVx -= signX * 360;
        this.seatVy += signY * 260;
        break;
    }

    if (!this.isRunning) {
      this.tableEl.style.willChange = "transform";
      for (const el of this.seatEls) el.style.willChange = "transform";
    }
    this.isRunning = true;
    this.apply();
  }

  step(dt: number): void {
    if (!this.isRunning) return;
    const subSteps = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / subSteps;
    const k = 760;
    const c = 21;
    const kRot = 720;
    const cRot = 20;

    for (let i = 0; i < subSteps; i += 1) {
      this.vx += (-k * this.x - c * this.vx) * h;
      this.vy += (-k * this.y - c * this.vy) * h;
      this.vRot += (-kRot * this.rot - cRot * this.vRot) * h;
      this.x += this.vx * h;
      this.y += this.vy * h;
      this.rot += this.vRot * h;

      this.seatVx += (-680 * this.seatX - 24 * this.seatVx) * h;
      this.seatVy += (-680 * this.seatY - 24 * this.seatVy) * h;
      this.seatX += this.seatVx * h;
      this.seatY += this.seatVy * h;
    }

    // Clamp extreme stacking impulses so table stays strictly readable inside #app
    this.x = clamp(this.x, -26, 26);
    this.y = clamp(this.y, -24, 24);
    this.rot = clamp(this.rot, -2.6, 2.6);
    this.seatX = clamp(this.seatX, -12, 12);
    this.seatY = clamp(this.seatY, -10, 10);

    const settled =
      Math.abs(this.x) < 0.06 &&
      Math.abs(this.y) < 0.06 &&
      Math.abs(this.rot) < 0.015 &&
      Math.abs(this.vx) < 0.8 &&
      Math.abs(this.vy) < 0.8 &&
      Math.abs(this.vRot) < 0.4 &&
      Math.abs(this.seatX) < 0.05 &&
      Math.abs(this.seatY) < 0.05 &&
      Math.abs(this.seatVx) < 0.6 &&
      Math.abs(this.seatVy) < 0.6;

    if (settled) {
      this.reset();
      return;
    }

    this.apply();
  }

  private apply(): void {
    this.tableEl.style.transform = `translate3d(${this.x.toFixed(2)}px, ${this.y.toFixed(2)}px, 0) rotate(${this.rot.toFixed(3)}deg)`;
    const hasSeatOffset = Math.abs(this.seatX) > 0.04 || Math.abs(this.seatY) > 0.04;
    for (let i = 0; i < this.seatEls.length; i += 1) {
      const el = this.seatEls[i];
      if (!el) continue;
      if (hasSeatOffset) {
        const dir = i === 0 ? -1 : i === 1 ? 1 : 0.6;
        el.style.transform = `translate3d(${(this.seatX * dir).toFixed(2)}px, ${this.seatY.toFixed(2)}px, 0)`;
      } else if (el.style.transform) {
        el.style.transform = "";
      }
    }
  }

  /** Temporarily zeroes visual transform during SkillPokerApp.measure() so rects are never polluted. */
  withZeroedTransform<T>(fn: () => T): T {
    if (!this.isRunning) return fn();
    const prevTable = this.tableEl.style.transform;
    const prevSeats = this.seatEls.map((el) => el.style.transform);
    this.tableEl.style.transform = "";
    for (const el of this.seatEls) el.style.transform = "";
    try {
      return fn();
    } finally {
      if (this.isRunning) {
        this.tableEl.style.transform = prevTable;
        this.seatEls.forEach((el, idx) => {
          el.style.transform = prevSeats[idx] ?? "";
        });
      }
    }
  }

  reset(): void {
    this.x = 0;
    this.y = 0;
    this.rot = 0;
    this.vx = 0;
    this.vy = 0;
    this.vRot = 0;
    this.seatX = 0;
    this.seatY = 0;
    this.seatVx = 0;
    this.seatVy = 0;
    this.isRunning = false;
    this.tableEl.style.transform = "";
    this.tableEl.style.willChange = "auto";
    for (const el of this.seatEls) {
      el.style.transform = "";
      el.style.willChange = "auto";
    }
  }
}

/* ============================================================================
   High-DPI 2D Canvas Physical Cardstock Particle & Speed-Wedge Engine
   ============================================================================ */
type ParticleKind = "shard" | "strip" | "diamond" | "suit" | "wedge" | "starRing" | "flame" | "bell" | "petal";
type SuitShape = "S" | "H" | "C" | "D";

interface PaperParticle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  size: number;
  aspect: number;
  rot: number;
  vRot: number;
  flip: number;
  vFlip: number;
  color: string;
  edgeColor: string;
  age: number;
  life: number;
  suit?: SuitShape;
  maxRadius?: number;
  points?: number;
}

const MAX_PARTICLES = 180;

class PaperCanvasEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly reduced: MediaQueryList;
  private readonly particles: PaperParticle[] = [];
  private width = 1280;
  private height = 720;
  private dpr = 1;
  private dirty = false;

  constructor(canvas: HTMLCanvasElement, reduced: MediaQueryList) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.reduced = reduced;
    this.resize(window.innerWidth, window.innerHeight);
  }

  get active(): boolean {
    return this.particles.length > 0;
  }

  resize(width: number, height: number): void {
    const nextW = Math.max(1, width);
    const nextH = Math.max(1, height);
    const nextDpr = Math.min(1.5, window.devicePixelRatio || 1);
    const pixelW = Math.round(nextW * nextDpr);
    const pixelH = Math.round(nextH * nextDpr);
    if (
      this.canvas.width === pixelW &&
      this.canvas.height === pixelH &&
      this.width === nextW &&
      this.height === nextH
    ) {
      return;
    }
    this.width = nextW;
    this.height = nextH;
    this.dpr = nextDpr;
    this.canvas.width = pixelW;
    this.canvas.height = pixelH;
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }

  private push(p: PaperParticle): void {
    if (this.reduced.matches) return;
    if (this.particles.length >= MAX_PARTICLES) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  emitCardstockBurst(
    cx: number,
    cy: number,
    count: number,
    options?: {
      readonly speedMin?: number;
      readonly speedMax?: number;
      readonly colors?: readonly string[];
      readonly includeSuits?: boolean;
      readonly gravity?: number;
      readonly lifeMin?: number;
      readonly lifeMax?: number;
      readonly sizeMin?: number;
      readonly sizeMax?: number;
      readonly spreadAngle?: number;
      readonly baseAngle?: number;
    },
  ): void {
    if (this.reduced.matches) return;
    const speedMin = options?.speedMin ?? 240;
    const speedMax = options?.speedMax ?? 820;
    const colors = options?.colors ?? CONFETTI_COLORS;
    const gravity = options?.gravity ?? 920;
    const lifeMin = options?.lifeMin ?? 0.55;
    const lifeMax = options?.lifeMax ?? 1.15;
    const sizeMin = options?.sizeMin ?? 8;
    const sizeMax = options?.sizeMax ?? 20;
    const spread = options?.spreadAngle ?? Math.PI * 2;
    const baseAngle = options?.baseAngle ?? 0;
    const suits: readonly SuitShape[] = ["S", "H", "C", "D"];

    for (let i = 0; i < count; i += 1) {
      const angle = baseAngle + (Math.random() - 0.5) * spread;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      const color = colors[Math.floor(Math.random() * colors.length)] ?? PALETTE.red;
      const roll = Math.random();
      const kind: ParticleKind =
        options?.includeSuits && roll < 0.24
          ? "suit"
          : roll < 0.54
            ? "shard"
            : roll < 0.8
              ? "strip"
              : "diamond";
      const suit = kind === "suit" ? suits[Math.floor(Math.random() * suits.length)] : undefined;
      const suitColor =
        suit === "H" || suit === "D" ? PALETTE.red : suit === "C" ? PALETTE.blue : PALETTE.ink;

      this.push({
        kind,
        x: cx + (Math.random() - 0.5) * 18,
        y: cy + (Math.random() - 0.5) * 18,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (gravity > 0 ? 140 : 0),
        gravity,
        drag: 2.1 + Math.random() * 1.4,
        size: sizeMin + Math.random() * (sizeMax - sizeMin),
        aspect: 0.48 + Math.random() * 1.1,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 15,
        flip: Math.random() * Math.PI * 2,
        vFlip: 7 + Math.random() * 12,
        color: kind === "suit" ? suitColor : color,
        edgeColor: color === PALETTE.card ? PALETTE.ink : PALETTE.card,
        age: 0,
        life: lifeMin + Math.random() * (lifeMax - lifeMin),
        suit,
      });
    }
  }

  emitSpeedWedges(
    cx: number,
    cy: number,
    count: number,
    colors: readonly string[] = [PALETTE.ink, PALETTE.card, PALETTE.red],
    directedAngle?: number,
  ): void {
    if (this.reduced.matches) return;
    for (let i = 0; i < count; i += 1) {
      const angle =
        directedAngle !== undefined
          ? directedAngle + (Math.random() - 0.5) * 0.26
          : (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const speed = 980 + Math.random() * 1150;
      const startDist = 28 + Math.random() * 85;
      const color = colors[i % colors.length] ?? PALETTE.card;
      this.push({
        kind: "wedge",
        x: cx + Math.cos(angle) * startDist,
        y: cy + Math.sin(angle) * startDist,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 0,
        drag: 2.8,
        size: 36 + Math.random() * 54,
        aspect: 0.2 + Math.random() * 0.16,
        rot: angle,
        vRot: 0,
        flip: 0,
        vFlip: 0,
        color,
        edgeColor: color === PALETTE.card ? PALETTE.ink : PALETTE.card,
        age: 0,
        life: 0.22 + Math.random() * 0.16,
      });
    }
  }

  emitStarRing(
    cx: number,
    cy: number,
    maxRadius: number,
    color: string,
    edgeColor: string = PALETTE.card,
    life = 0.42,
    points = 16,
  ): void {
    if (this.reduced.matches) return;
    this.push({
      kind: "starRing",
      x: cx,
      y: cy,
      vx: 0,
      vy: 0,
      gravity: 0,
      drag: 0,
      size: 16,
      aspect: 1,
      rot: Math.random() * 0.5,
      vRot: 1.4,
      flip: 0,
      vFlip: 0,
      color,
      edgeColor,
      age: 0,
      life,
      maxRadius,
      points,
    });
  }

  emitSpecialParticles(
    kind: "flame" | "bell" | "petal",
    cx: number,
    cy: number,
    count: number,
  ): void {
    if (this.reduced.matches) return;
    for (let i = 0; i < count; i += 1) {
      const angle =
        kind === "flame"
          ? -Math.PI / 2 + (Math.random() - 0.5) * 1.1
          : Math.random() * Math.PI * 2;
      const speed = kind === "flame" ? 220 + Math.random() * 420 : 260 + Math.random() * 520;
      const palette =
        kind === "flame"
          ? [PALETTE.red, PALETTE.card, PALETTE.ink]
          : kind === "bell"
            ? [PALETTE.red, PALETTE.mint, PALETTE.card, PALETTE.blue]
            : [PALETTE.red, PALETTE.mint, PALETTE.card];
      const color = palette[i % palette.length] ?? PALETTE.red;
      this.push({
        kind,
        x: cx + (Math.random() - 0.5) * (kind === "flame" ? 90 : 30),
        y: cy + (Math.random() - 0.5) * 28,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: kind === "flame" ? -340 : 620,
        drag: 2.3,
        size: 10 + Math.random() * 14,
        aspect: 0.75,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 12,
        flip: Math.random() * Math.PI * 2,
        vFlip: 8 + Math.random() * 10,
        color,
        edgeColor: color === PALETTE.card ? PALETTE.ink : PALETTE.card,
        age: 0,
        life: 0.55 + Math.random() * 0.45,
      });
    }
  }

  emitPaperTrail(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    count: number,
    colors: readonly string[] = [PALETTE.card, PALETTE.blue, PALETTE.mint, PALETTE.red],
  ): void {
    if (this.reduced.matches) return;
    const dx = endX - startX;
    const dy = endY - startY;
    const baseAngle = Math.atan2(dy, dx);
    for (let i = 0; i < count; i += 1) {
      const t = i / Math.max(1, count - 1);
      const px = startX + dx * t + (Math.random() - 0.5) * 26;
      const py = startY + dy * t + (Math.random() - 0.5) * 26;
      const speed = 90 + Math.random() * 240;
      const a = baseAngle + Math.PI + (Math.random() - 0.5) * 1.1;
      const color = colors[i % colors.length] ?? PALETTE.card;
      this.push({
        kind: i % 3 === 0 ? "diamond" : "strip",
        x: px,
        y: py,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        gravity: 420,
        drag: 2.4,
        size: 9 + Math.random() * 12,
        aspect: 0.55,
        rot: baseAngle,
        vRot: (Math.random() - 0.5) * 14,
        flip: Math.random() * Math.PI * 2,
        vFlip: 9 + Math.random() * 11,
        color,
        edgeColor: color === PALETTE.card ? PALETTE.blue : PALETTE.card,
        age: 0,
        life: 0.42 + Math.random() * 0.46,
      });
    }
  }

  step(dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.particles.length === 0) {
      if (this.dirty) {
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, this.width, this.height);
        this.dirty = false;
      }
      return;
    }

    this.dirty = true;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      if (!p) continue;
      p.age += dt;
      if (p.age >= p.life) {
        const last = this.particles.length - 1;
        if (i !== last) this.particles[i] = this.particles[last]!;
        this.particles.pop();
        continue;
      }

      const t = p.age / p.life;
      if (p.kind !== "starRing") {
        const damping = Math.exp(-p.drag * dt);
        p.vx *= damping;
        p.vy = p.vy * damping + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;
        p.flip += p.vFlip * dt;
      } else {
        p.rot += p.vRot * dt;
      }

      this.drawParticle(ctx, p, t);
    }
    ctx.globalAlpha = 1;
  }

  private drawParticle(ctx: CanvasRenderingContext2D, p: PaperParticle, t: number): void {
    const alpha = t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.28);
    const dpr = this.dpr;
    ctx.globalAlpha = alpha;

    if (p.kind === "starRing") {
      const eased = 1 - (1 - t) ** 3;
      const radius = (p.maxRadius ?? 180) * eased;
      const inner = radius * (0.64 + t * 0.22);
      const pts = p.points ?? 16;
      const c = Math.cos(p.rot) * dpr;
      const s = Math.sin(p.rot) * dpr;
      ctx.setTransform(c, s, -s, c, p.x * dpr, p.y * dpr);
      ctx.beginPath();
      for (let i = 0; i < pts * 2; i += 1) {
        const a = (i * Math.PI) / pts;
        const r = i % 2 === 0 ? radius : inner;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.lineWidth = Math.max(2, (1 - t) * 14);
      ctx.strokeStyle = p.edgeColor;
      ctx.stroke();
      ctx.lineWidth = Math.max(1.5, (1 - t) * 7.5);
      ctx.strokeStyle = p.color;
      ctx.stroke();
      return;
    }

    if (p.kind === "wedge") {
      const c = Math.cos(p.rot) * dpr;
      const s = Math.sin(p.rot) * dpr;
      ctx.setTransform(c, s, -s, c, p.x * dpr, p.y * dpr);
      const len = p.size * (1.25 - t * 0.4);
      const halfW = p.size * p.aspect * (1 - t * 0.55);
      // Hard cardstock shadow
      ctx.fillStyle = "rgba(27,28,30,0.45)";
      ctx.beginPath();
      ctx.moveTo(len * 0.65 + 3, 4);
      ctx.lineTo(-len * 0.55 + 3, -halfW + 4);
      ctx.lineTo(-len * 0.35 + 3, 4);
      ctx.lineTo(-len * 0.55 + 3, halfW + 4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.edgeColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(len * 0.65, 0);
      ctx.lineTo(-len * 0.55, -halfW);
      ctx.lineTo(-len * 0.35, 0);
      ctx.lineTo(-len * 0.55, halfW);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return;
    }

    const flipScale = Math.cos(p.flip);
    const absFlip = Math.max(0.16, Math.abs(flipScale));
    const c = Math.cos(p.rot) * dpr;
    const s = Math.sin(p.rot) * dpr;
    const sc = -s * absFlip;
    const cc = c * absFlip;

    // Tactile offset drop shadow
    ctx.setTransform(c, s, sc, cc, (p.x + 3.5) * dpr, (p.y + 5) * dpr);
    ctx.fillStyle = "rgba(27,28,30,0.34)";
    this.tracePaperShape(ctx, p);
    ctx.fill();

    // Actual matte cardstock piece (flips to crisp white backing on reverse face!)
    ctx.setTransform(c, s, sc, cc, p.x * dpr, p.y * dpr);
    ctx.fillStyle = flipScale < 0 && p.kind !== "suit" ? PALETTE.card : p.color;
    ctx.strokeStyle = p.edgeColor;
    ctx.lineWidth = p.kind === "suit" ? 2 : 1.5;
    this.tracePaperShape(ctx, p);
    ctx.fill();
    ctx.stroke();
  }

  private tracePaperShape(ctx: CanvasRenderingContext2D, p: PaperParticle): void {
    const s = p.size;
    ctx.beginPath();
    switch (p.kind) {
      case "shard":
        ctx.moveTo(-s * 0.55, -s * 0.35);
        ctx.lineTo(s * 0.6, -s * 0.22);
        ctx.lineTo(s * 0.32, s * 0.48);
        ctx.lineTo(-s * 0.45, s * 0.26);
        ctx.closePath();
        break;
      case "strip": {
        const w = s * 0.9;
        const h = s * 0.34 * p.aspect;
        ctx.moveTo(-w, -h);
        ctx.lineTo(w, -h * 0.7);
        ctx.lineTo(w * 0.85, h);
        ctx.lineTo(-w * 0.9, h * 0.8);
        ctx.closePath();
        break;
      }
      case "diamond":
        ctx.moveTo(0, -s * 0.68);
        ctx.lineTo(s * 0.48, 0);
        ctx.lineTo(0, s * 0.68);
        ctx.lineTo(-s * 0.48, 0);
        ctx.closePath();
        break;
      case "flame":
        ctx.moveTo(0, -s * 0.9);
        ctx.lineTo(s * 0.42, -s * 0.1);
        ctx.lineTo(s * 0.24, s * 0.65);
        ctx.lineTo(0, s * 0.32);
        ctx.lineTo(-s * 0.34, s * 0.65);
        ctx.lineTo(-s * 0.46, -s * 0.05);
        ctx.closePath();
        break;
      case "bell":
        ctx.moveTo(0, -s * 0.65);
        ctx.lineTo(s * 0.55, s * 0.25);
        ctx.lineTo(s * 0.22, s * 0.55);
        ctx.lineTo(-s * 0.22, s * 0.55);
        ctx.lineTo(-s * 0.55, s * 0.25);
        ctx.closePath();
        break;
      case "petal":
        ctx.moveTo(0, -s * 0.72);
        ctx.lineTo(s * 0.48, -s * 0.14);
        ctx.lineTo(s * 0.26, s * 0.62);
        ctx.lineTo(-s * 0.36, s * 0.35);
        ctx.lineTo(-s * 0.42, -s * 0.28);
        ctx.closePath();
        break;
      case "suit": {
        const r = s * 0.62;
        if (p.suit === "D") {
          ctx.moveTo(0, -r);
          ctx.lineTo(r * 0.78, 0);
          ctx.lineTo(0, r);
          ctx.lineTo(-r * 0.78, 0);
          ctx.closePath();
        } else if (p.suit === "H") {
          ctx.moveTo(0, r);
          ctx.bezierCurveTo(-r * 1.1, r * 0.2, -r * 1.05, -r * 0.9, 0, -r * 0.32);
          ctx.bezierCurveTo(r * 1.05, -r * 0.9, r * 1.1, r * 0.2, 0, r);
          ctx.closePath();
        } else if (p.suit === "S") {
          ctx.moveTo(0, -r);
          ctx.bezierCurveTo(r * 1.05, -r * 0.1, r * 0.95, r * 0.8, r * 0.16, r * 0.45);
          ctx.lineTo(r * 0.34, r);
          ctx.lineTo(-r * 0.34, r);
          ctx.lineTo(-r * 0.16, r * 0.45);
          ctx.bezierCurveTo(-r * 0.95, r * 0.8, -r * 1.05, -r * 0.1, 0, -r);
          ctx.closePath();
        } else {
          // Club silhouette (geometric 3-lobe cardstock cut)
          ctx.moveTo(0, -r * 0.95);
          ctx.lineTo(r * 0.42, -r * 0.42);
          ctx.lineTo(r * 0.92, -r * 0.15);
          ctx.lineTo(r * 0.56, r * 0.42);
          ctx.lineTo(r * 0.16, r * 0.32);
          ctx.lineTo(r * 0.32, r * 0.96);
          ctx.lineTo(-r * 0.32, r * 0.96);
          ctx.lineTo(-r * 0.16, r * 0.32);
          ctx.lineTo(-r * 0.56, r * 0.42);
          ctx.lineTo(-r * 0.92, -r * 0.15);
          ctx.lineTo(-r * 0.42, -r * 0.42);
          ctx.closePath();
        }
        break;
      }
      default:
        ctx.rect(-s * 0.5, -s * 0.5, s, s);
        break;
    }
  }

  clear(): void {
    this.particles.length = 0;
    if (this.ctx && this.dirty) {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.ctx.clearRect(0, 0, this.width, this.height);
      this.dirty = false;
    }
  }
}

/* ============================================================================
   Main PaperVfxEngine — Orchestrates All 3 Layers, Cut-Ins, Combos, 14 Heroes
   ============================================================================ */
export class PaperVfxEngine {
  private readonly reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly tableLayer: HTMLElement;
  private readonly fxLayer: HTMLElement;
  private readonly cutInLayer: HTMLElement;
  private readonly stampLayer: HTMLElement;
  private readonly impactEl: HTMLElement;
  private readonly multiplierEl: HTMLElement;
  private readonly shake: TableShakeController;
  private readonly canvas: PaperCanvasEngine;
  private readonly getAnchors: () => VfxAnchors;
  private readonly onShockCards: (tier: ShakeTier) => void;

  private readonly timers = new Set<number>();
  private readonly managedNodes = new Set<HTMLElement>();
  private activeCutIn: HTMLElement | null = null;
  private activePassBySide: Partial<Record<VfxSeatSide, HTMLElement>> = {};
  private rafId = 0;
  private lastTick = 0;
  private skillSpeed: SkillVfxSpeed = loadStoredSkillSpeed();
  private pureUnoMode = false;

  setPureUnoMode(enabled: boolean): void {
    this.pureUnoMode = enabled;
  }

  constructor(options: {
    readonly tableEl: HTMLElement;
    readonly tableLayer: HTMLElement;
    readonly fxLayer: HTMLElement;
    readonly cutInLayer: HTMLElement;
    readonly stampLayer: HTMLElement;
    readonly impactEl: HTMLElement;
    readonly canvasEl: HTMLCanvasElement;
    readonly multiplierEl: HTMLElement;
    readonly seatEls: readonly HTMLElement[];
    readonly getAnchors: () => VfxAnchors;
    readonly onShockCards: (tier: ShakeTier) => void;
  }) {
    this.tableLayer = options.tableLayer;
    this.fxLayer = options.fxLayer;
    this.cutInLayer = options.cutInLayer;
    this.stampLayer = options.stampLayer;
    this.impactEl = options.impactEl;
    this.multiplierEl = options.multiplierEl;
    this.getAnchors = options.getAnchors;
    this.onShockCards = options.onShockCards;
    this.shake = new TableShakeController(options.tableEl, options.seatEls, this.reduced);
    this.canvas = new PaperCanvasEngine(options.canvasEl, this.reduced);
    this.applySkillSpeedCss();
  }

  getSkillSpeed(): SkillVfxSpeed {
    return this.skillSpeed;
  }

  setSkillSpeed(speed: SkillVfxSpeed): void {
    this.skillSpeed = speed;
    try {
      window.localStorage.setItem(VFX_SPEED_STORAGE_KEY, String(speed));
    } catch {
      // Ignore storage quota / private browsing errors
    }
    this.applySkillSpeedCss();
  }

  private getSkillDurationScale(): number {
    // 30% slower than previous 2.0/1.0 baseline: 1× = 2.6× duration, 2× = 1.3× duration
    return this.skillSpeed === 1 ? 2.6 : 1.3;
  }

  scaleSkillMs(ms: number): number {
    return Math.round(ms * this.getSkillDurationScale());
  }

  private applySkillSpeedCss(): void {
    const scale = String(this.getSkillDurationScale());
    this.tableLayer.style.setProperty("--vfx-skill-scale", scale);
    this.fxLayer.style.setProperty("--vfx-skill-scale", scale);
    this.cutInLayer.style.setProperty("--vfx-skill-scale", scale);
  }

  resize(width: number, height: number): void {
    this.canvas.resize(width, height);
  }

  withZeroedShake<T>(fn: () => T): T {
    return this.shake.withZeroedTransform(fn);
  }

  private wakeLoop(): void {
    if (this.rafId !== 0) return;
    this.lastTick = performance.now();
    this.rafId = requestAnimationFrame((now) => this.tick(now));
  }

  private tick(now: number): void {
    const dt = Math.min(0.04, Math.max(0.001, (now - this.lastTick) / 1000));
    this.lastTick = now;

    this.shake.step(dt);
    this.canvas.step(dt);

    if (this.shake.active || this.canvas.active) {
      this.rafId = requestAnimationFrame((ts) => this.tick(ts));
    } else {
      this.rafId = 0;
    }
  }

  private schedule(delayMs: number, fn: () => void): number {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, delayMs);
    this.timers.add(id);
    return id;
  }

  private mountNode(parent: HTMLElement, el: HTMLElement, totalMs: number, outAtMs?: number): void {
    this.managedNodes.add(el);
    parent.append(el);
    if (outAtMs !== undefined && outAtMs < totalMs) {
      this.schedule(outAtMs, () => {
        if (el.isConnected) el.classList.add("is-out");
      });
    }
    this.schedule(totalMs, () => {
      this.removeNode(el);
    });
  }

  private removeNode(el: HTMLElement): void {
    this.managedNodes.delete(el);
    if (this.activeCutIn === el) this.activeCutIn = null;
    for (const side of ["player", "left", "right"] as const) {
      if (this.activePassBySide[side] === el) {
        delete this.activePassBySide[side];
      }
    }
    el.remove();
  }

  private triggerImpactHitStop(
    hitStopMs: number,
    mode: ImpactMode,
    onRelease: () => void,
  ): void {
    if (this.reduced.matches || hitStopMs <= 0) {
      onRelease();
      return;
    }
    const frame = document.createElement("div");
    frame.className = `vfx-impact-frame mode-${mode}`;
    this.impactEl.replaceChildren(frame);
    this.impactEl.classList.add("is-active");

    const flashDuration = Math.min(hitStopMs, 42);
    this.schedule(flashDuration, () => {
      this.impactEl.classList.remove("is-active");
      this.impactEl.replaceChildren();
    });
    this.schedule(hitStopMs, onRelease);
  }

  private kickShake(tier: ShakeTier, dirX = 1, dirY = 1): void {
    this.shake.impulse(tier, dirX, dirY);
    if (tier === "medium" || tier === "heavy") {
      this.onShockCards(tier);
    }
    this.wakeLoop();
  }

  private bounceMultiplier(intense = false): void {
    const anchors = this.getAnchors();
    const mr = anchors.multiplierRect;
    const mx = mr.width > 0 ? mr.left + mr.width / 2 : anchors.centerX;
    const my = mr.height > 0 ? mr.top + mr.height / 2 : anchors.mat.top;

    if (!this.reduced.matches) {
      this.multiplierEl.animate(
        [
          { transform: "scale(1) rotate(0deg)" },
          { transform: "scale(1.52) rotate(-11deg) translateY(-10%)", offset: 0.24 },
          { transform: "scale(0.88) rotate(6deg)", offset: 0.52 },
          { transform: "scale(1.14) rotate(-3deg)", offset: 0.76 },
          { transform: "scale(1) rotate(0deg)" },
        ],
        { duration: 420, easing: "cubic-bezier(0.12, 1.42, 0.24, 1)" },
      );
    }

    this.canvas.emitCardstockBurst(mx, my, intense ? 22 : 12, {
      speedMin: 180,
      speedMax: intense ? 540 : 380,
      colors: [PALETTE.red, PALETTE.card, PALETTE.mint, PALETTE.blue],
      includeSuits: false,
      sizeMin: 6,
      sizeMax: 13,
      lifeMin: 0.4,
      lifeMax: 0.72,
    });
    this.canvas.emitStarRing(mx, my, intense ? 115 : 78, PALETTE.red, PALETTE.card, 0.36, 12);
    this.wakeLoop();
  }

  private spawnFeltStarburst(
    localX: number,
    localY: number,
    size: number,
    fill: string,
    delayMs = 0,
    durationMs = 520,
    points = 16,
  ): void {
    if (this.reduced.matches) return;
    const el = document.createElement("div");
    el.className = "vfx-felt-starburst";
    el.style.setProperty("--tx", `${localX.toFixed(1)}px`);
    el.style.setProperty("--ty", `${localY.toFixed(1)}px`);
    el.style.setProperty("--sz", `${size}px`);
    el.style.setProperty("--delay", `${delayMs}ms`);
    el.style.setProperty("--dur", `${durationMs}ms`);
    el.innerHTML = buildStarburstSvg(points, 94, 54, fill);
    this.mountNode(this.tableLayer, el, delayMs + durationMs + 40);
  }

  /* --------------------------------------------------------------------------
     HeroCutInBanner — Reusable P5 Ultimate (780-900ms) & Snap (460-540ms)
     -------------------------------------------------------------------------- */
  playHeroCutIn(spec: HeroCutInSpec): void {
    if (this.pureUnoMode) return;
    PaperSound.playHeroStinger(spec.characterId, spec.side ?? "center");
    if (this.activeCutIn && this.activeCutIn.isConnected) {
      const prev = this.activeCutIn;
      prev.classList.add("is-out");
      this.schedule(115, () => this.removeNode(prev));
      this.activeCutIn = null;
    }

    const def = getCharacterDefinition(spec.characterId);
    const bustUrl = `${resolveAssetUrl(def.svgPath)}#bust`;
    const isSnap = spec.tier === "snap";
    const useScale = spec.scaleWithSkillSpeed !== false;
    const rawHold = spec.holdMs ?? (isSnap ? 340 : 560);
    const hold = useScale ? this.scaleSkillMs(rawHold) : rawHold;
    const rawTail = isSnap ? 175 : 220;
    const total = hold + (useScale ? this.scaleSkillMs(rawTail) : rawTail);

    const el = document.createElement("div");
    el.style.setProperty("--cutin-scale", useScale ? String(this.getSkillDurationScale()) : "1");
    const sideClass =
      isSnap && spec.side === "left"
        ? " side-left"
        : isSnap && spec.side === "right"
          ? " side-right"
          : "";
    el.className = `vfx-cutin tone-${spec.tone}${isSnap ? " is-snap" : ""}${sideClass}`;

    const motif = spec.motifSvg ?? buildCharacterMotifSvg(spec.characterId);
    el.innerHTML = `
      <div class="vfx-cutin-backing"></div>
      <div class="vfx-cutin-rim"></div>
      <div class="vfx-cutin-band"></div>
      <div class="vfx-cutin-inner">
        <div class="vfx-cutin-portrait">
          <img src="${bustUrl}" alt="${escapeHtml(def.nameZh)}" />
        </div>
        <div class="vfx-cutin-copy">
          <span class="vfx-cutin-kicker"><b>${escapeHtml(def.cardCode)}</b> ${escapeHtml(spec.kicker)}</span>
          <div class="vfx-cutin-title">${buildRansomMarkup(spec.titleTokens)}</div>
          ${spec.subtitle ? `<span class="vfx-cutin-sub">${escapeHtml(spec.subtitle)}</span>` : ""}
        </div>
        <div class="vfx-cutin-motif">${motif}</div>
      </div>
    `;

    this.activeCutIn = el;
    this.mountNode(this.cutInLayer, el, total, hold);

    const anchors = this.getAnchors();
    const wedgeColor =
      spec.tone === "red"
        ? [PALETTE.red, PALETTE.card, PALETTE.ink]
        : spec.tone === "blue"
          ? [PALETTE.blue, PALETTE.card, PALETTE.mint]
          : spec.tone === "mint"
            ? [PALETTE.mint, PALETTE.card, PALETTE.blue]
            : [PALETTE.ink, PALETTE.card, PALETTE.red];
    this.canvas.emitSpeedWedges(
      anchors.centerX,
      anchors.height * 0.38,
      isSnap ? 10 : 18,
      wedgeColor,
      -0.1,
    );
    this.wakeLoop();
  }

  /* --------------------------------------------------------------------------
     1. COMBO VFX (Bomb / Rocket / Straight / Double Straight / David Harp / Airplane / 4+2 / Long Surge)
     -------------------------------------------------------------------------- */
  playBomb(multiplier: number, side: VfxSeatSide = "player"): void {
    PaperSound.play("bomb", { seat: side, multiplier });
    const anchors = this.getAnchors();
    const localCx = anchors.mat.width / 2;
    const localCy = anchors.mat.height * 0.49;

    this.triggerImpactHitStop(50, "bomb", () => {
      this.kickShake("medium", 1, -1);
      this.bounceMultiplier(true);

      // 3-layer serrated starburst cardstock rings on felt
      this.spawnFeltStarburst(localCx, localCy, 340, PALETTE.ink, 0, 520, 18);
      this.spawnFeltStarburst(localCx, localCy, 270, PALETTE.red, 30, 500, 16);
      this.spawnFeltStarburst(localCx, localCy, 190, PALETTE.card, 65, 440, 14);

      // Canvas physical cardstock explosion: 42+ rotating shards, suits & speed wedges
      this.canvas.emitStarRing(anchors.centerX, anchors.centerY, 270, PALETTE.red, PALETTE.card, 0.44, 18);
      this.canvas.emitStarRing(anchors.centerX, anchors.centerY, 195, PALETTE.blue, PALETTE.card, 0.36, 14);
      this.canvas.emitSpeedWedges(anchors.centerX, anchors.centerY, 20, [PALETTE.ink, PALETTE.card, PALETTE.red]);
      this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 44, {
        speedMin: 260,
        speedMax: 920,
        includeSuits: true,
        sizeMin: 10,
        sizeMax: 23,
        lifeMin: 0.65,
        lifeMax: 1.25,
      });
      this.wakeLoop();

      // Full-screen slanted ransom-note banner: BOMB! · 炸弹
      const banner = document.createElement("div");
      banner.className = "vfx-mega-banner";
      banner.innerHTML = `
        ${buildRansomMarkup([
          { text: "BOMB!", tone: "red", tilt: -6, scale: 1.12, mono: true },
          { text: "·", tone: "ink", tilt: 4, scale: 0.85 },
          { text: "炸", tone: "ink", tilt: 5, scale: 1.12 },
          { text: "弹", tone: "card", tilt: -4, scale: 1.15 },
        ])}
        <span class="vfx-mega-tag">MULTIPLIER ×${multiplier}</span>
      `;
      this.mountNode(this.cutInLayer, banner, 840, 660);
    });
  }

  playRocket(multiplier: number, side: VfxSeatSide = "player"): void {
    PaperSound.play("rocket", { seat: side });
    const anchors = this.getAnchors();
    const localCx = anchors.mat.width / 2;
    const localCy = anchors.mat.height * 0.49;

    // Stage 1: Dual Joker Clash Cut-In (Red Joker top-left vs Black Joker bottom-right)
    const clash = document.createElement("div");
    clash.className = "vfx-rocket-clash";
    clash.innerHTML = `
      <div class="vfx-rocket-band is-red">
        ${buildRansomMarkup([
          { text: "RED", tone: "card", tilt: -4, mono: true },
          { text: "大王", tone: "ink", tilt: 4 },
        ])}
        <img src="${resolveAssetUrl("assets/characters/joker-red.svg")}#bust" alt="红王" />
      </div>
      <div class="vfx-rocket-band is-black">
        <img src="${resolveAssetUrl("assets/characters/joker-black.svg")}#bust" alt="黑王" />
        ${buildRansomMarkup([
          { text: "小王", tone: "red", tilt: -4 },
          { text: "BLACK", tone: "card", tilt: 4, mono: true },
        ])}
      </div>
    `;
    this.mountNode(this.cutInLayer, clash, 960, 770);

    // Stage 2: 80ms Hit-Stop + 2-frame high-contrast halftone Impact Frame -> Total Detonation
    this.triggerImpactHitStop(80, "rocket", () => {
      this.kickShake("heavy", -1, 1);
      this.bounceMultiplier(true);

      // Full-screen X-shaped dual cardstock tear scars
      const xTear = document.createElement("div");
      xTear.className = "vfx-rocket-x";
      xTear.innerHTML = `<svg viewBox="0 0 1200 720" preserveAspectRatio="none" aria-hidden="true">
        <polygon points="-40,70 1240,560 1240,665 -40,185" fill="${PALETTE.ink}"/>
        <polygon points="-40,95 1240,585 1240,636 -40,152" fill="${PALETTE.card}"/>
        <polygon points="-40,114 1240,602 1240,620 -40,136" fill="${PALETTE.red}"/>
        <polygon points="-40,565 1240,65 1240,175 -40,670" fill="${PALETTE.ink}"/>
        <polygon points="-40,590 1240,90 1240,145 -40,642" fill="${PALETTE.card}"/>
        <polygon points="-40,608 1240,108 1240,128 -40,626" fill="${PALETTE.blue}"/>
      </svg>`;
      this.mountNode(this.fxLayer, xTear, 780);

      // Felt 3-tier mega starbursts
      this.spawnFeltStarburst(localCx, localCy, 420, PALETTE.ink, 0, 640, 22);
      this.spawnFeltStarburst(localCx, localCy, 330, PALETTE.red, 35, 580, 18);
      this.spawnFeltStarburst(localCx, localCy, 230, PALETTE.card, 75, 500, 16);

      // Canvas 68+ cardstock confetti storm + speed wedges + 3 starburst rings
      this.canvas.emitStarRing(anchors.centerX, anchors.centerY, 360, PALETTE.red, PALETTE.card, 0.52, 22);
      this.canvas.emitStarRing(anchors.centerX, anchors.centerY, 275, PALETTE.ink, PALETTE.card, 0.44, 18);
      this.canvas.emitStarRing(anchors.centerX, anchors.centerY, 190, PALETTE.mint, PALETTE.card, 0.36, 14);
      this.canvas.emitSpeedWedges(anchors.centerX, anchors.centerY, 30, [
        PALETTE.red,
        PALETTE.card,
        PALETTE.ink,
        PALETTE.blue,
      ]);
      this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 68, {
        speedMin: 320,
        speedMax: 1120,
        includeSuits: true,
        sizeMin: 11,
        sizeMax: 26,
        lifeMin: 0.78,
        lifeMax: 1.45,
      });
      this.wakeLoop();

      // Ransom-note mega typography: ROCKET!! · 天王炸
      const banner = document.createElement("div");
      banner.className = "vfx-mega-banner";
      banner.innerHTML = `
        ${buildRansomMarkup([
          { text: "ROCKET!!", tone: "red", tilt: -6, scale: 1.15, mono: true },
          { text: "·", tone: "card", tilt: 5, scale: 0.85 },
          { text: "天", tone: "ink", tilt: 4, scale: 1.12 },
          { text: "王", tone: "card", tilt: -4, scale: 1.16 },
          { text: "炸", tone: "red", tilt: 5, scale: 1.18 },
        ])}
        <span class="vfx-mega-tag">ALL-OUT ×${multiplier}</span>
      `;
      this.mountNode(this.cutInLayer, banner, 980, 790);
    });
  }

  playStraight(
    cards: readonly Card[],
    kind: "straight" | "double_straight",
    characterId?: CharacterId,
    side: VfxSeatSide = "player",
  ): void {
    // ♠K David exclusive Harp Step-Straight spectacle (disabled in pure UNO mode)
    if (!this.pureUnoMode && kind === "straight" && characterId === "s_k_david") {
      this.playDavidHarpStraight(cards, side);
      return;
    }

    PaperSound.play("combo_straight", { seat: side, cardCount: cards.length });
    const anchors = this.getAnchors();
    const isDouble = kind === "double_straight";

    // Build deduplicated ordered rank steps from real played cards
    const sorted = [...cards].sort((a, b) => a.rankValue - b.rankValue);
    const steps: string[] = [];
    for (const c of sorted) {
      const label = isDouble ? `${c.rank}${c.rank}` : c.rank;
      if (steps[steps.length - 1] !== label) steps.push(label);
    }
    const displaySteps =
      steps.length > 0
        ? steps
        : isDouble
          ? ["55", "66", "77", "88"]
          : ["5", "6", "7", "8", "9"];

    // 1. Felt high-contrast origami chevron track (mint/white/ink/vermilion over cobalt felt)
    const feltClip = document.createElement("div");
    feltClip.className = "table-vfx-felt-clip";
    const track = document.createElement("div");
    track.className = `vfx-track-band${isDouble ? " is-double" : ""}`;
    track.innerHTML = isDouble
      ? `<svg viewBox="0 0 1000 220" preserveAspectRatio="none" aria-hidden="true">
          <polygon points="0,12 930,0 1000,48 930,96 0,84" fill="${PALETTE.card}" stroke="${PALETTE.ink}" stroke-width="5"/>
          <polygon points="0,24 918,14 978,48 918,82 0,72" fill="${PALETTE.mint}"/>
          <polygon points="0,124 930,112 1000,160 930,208 0,196" fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="5"/>
          <g fill="${PALETTE.ink}" opacity="0.92">
            ${[70, 195, 320, 445, 570, 695, 820].map((x) => `<polygon points="${x},20 ${x + 48},48 ${x},76 ${x + 20},48"/>`).join("")}
          </g>
          <g fill="${PALETTE.card}" opacity="0.94">
            ${[110, 235, 360, 485, 610, 735, 860].map((x) => `<polygon points="${x},132 ${x + 48},160 ${x},188 ${x + 20},160"/>`).join("")}
          </g>
        </svg>`
      : `<svg viewBox="0 0 1000 180" preserveAspectRatio="none" aria-hidden="true">
          <polygon points="0,18 925,4 1000,90 925,176 0,160" fill="${PALETTE.card}" stroke="${PALETTE.ink}" stroke-width="5"/>
          <polygon points="0,34 912,22 974,90 912,158 0,144" fill="${PALETTE.mint}"/>
          <g fill="${PALETTE.blue}">
            ${[60, 180, 300, 420, 540, 660, 780, 880].map((x) => `<polygon points="${x},40 ${x + 54},90 ${x},140 ${x + 22},90"/>`).join("")}
          </g>
          <polygon points="0,82 950,74 965,90 950,106 0,98" fill="${PALETTE.red}" opacity="0.9"/>
        </svg>`;
    feltClip.append(track);
    this.mountNode(this.tableLayer, feltClip, this.scaleSkillMs(860));

    // 2. Over-card domino rank step ladder + STRAIGHT / DOUBLE STRAIGHT ransom stamp
    const ladder = document.createElement("div");
    ladder.className = "vfx-rank-ladder";
    ladder.style.setProperty("--ax", `${anchors.centerX}px`);
    ladder.style.setProperty("--ay", `${anchors.mat.top + anchors.mat.height * 0.34}px`);

    const stepChips = displaySteps
      .map(
        (rank, i) =>
          `${i > 0 ? `<span class="vfx-rank-sep">›</span>` : ""}<span class="vfx-rank-step${isDouble ? " is-double-step" : ""}" style="--step-delay:${i * 34}ms">${escapeHtml(rank)}</span>`,
      )
      .join("");

    const titleTokens: readonly RansomToken[] = isDouble
      ? [
          { text: "DOUBLE STRAIGHT", tone: "blue", tilt: -4, mono: true },
          { text: "·", tone: "card", tilt: 4, scale: 0.85 },
          { text: "连", tone: "red", tilt: 5 },
          { text: "对", tone: "ink", tilt: -3 },
        ]
      : [
          { text: "STRAIGHT", tone: "blue", tilt: -4, mono: true },
          { text: "·", tone: "mint", tilt: 4, scale: 0.85 },
          { text: "顺", tone: "red", tilt: 4 },
          { text: "子", tone: "card", tilt: -3 },
        ];

    ladder.innerHTML = `
      <div style="font-size:clamp(16px,calc(3.2 * var(--sh)),34px)">${buildRansomMarkup(titleTokens)}</div>
      <div class="vfx-rank-steps">${stepChips}</div>
    `;
    this.mountNode(this.fxLayer, ladder, 920, 740);

    // 3. Canvas wake paper trail along the track
    this.canvas.emitPaperTrail(
      anchors.mat.left + 30,
      anchors.centerY + 26,
      anchors.mat.right - 30,
      anchors.centerY - 26,
      isDouble ? 24 : 16,
      isDouble
        ? [PALETTE.blue, PALETTE.red, PALETTE.card, PALETTE.mint]
        : [PALETTE.blue, PALETTE.mint, PALETTE.card],
    );
    this.canvas.emitSpeedWedges(
      anchors.centerX,
      anchors.centerY,
      isDouble ? 14 : 10,
      [PALETTE.blue, PALETTE.mint, PALETTE.card],
      -0.08,
    );
    this.wakeLoop();
  }

  playDavidHarpStraight(cards: readonly Card[], side: VfxSeatSide = "player"): void {
    PaperSound.play("harp", { seat: side, cardCount: cards.length });
    const anchors = this.getAnchors();
    const sorted = [...cards].sort((a, b) => a.rankValue - b.rankValue);
    const ranks = sorted.length > 0 ? sorted.map((c) => c.rank) : ["3", "5", "7", "9", "J"];

    // 1. Five taut paper-cut harp strings across the felt
    const rig = document.createElement("div");
    rig.className = "vfx-harp-rig";
    const stringYs = [22, 42, 62, 82, 102];
    const stringColors = [PALETTE.card, PALETTE.mint, PALETTE.card, PALETTE.mint, PALETTE.card];
    rig.innerHTML = `<svg viewBox="0 0 860 124" preserveAspectRatio="none" aria-hidden="true">
      <polygon points="0,8 28,0 28,124 0,116" fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="3"/>
      <polygon points="860,8 832,0 832,124 860,116" fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="3"/>
      ${stringYs
        .map(
          (y, idx) => `
          <line class="vfx-harp-string" style="--pluck-delay:${idx * 56}ms"
            x1="24" y1="${y}" x2="836" y2="${y}"
            stroke="${stringColors[idx]}" stroke-width="4" stroke-linecap="square"/>
          <polygon points="24,${y - 6} 36,${y} 24,${y + 6}" fill="${PALETTE.red}"/>
          <polygon points="836,${y - 6} 824,${y} 836,${y + 6}" fill="${PALETTE.red}"/>`,
        )
        .join("")}
    </svg>`;
    this.mountNode(this.tableLayer, rig, 1080);

    // 2. Sequential popping cardstock step rank badges over cards
    const count = Math.min(7, ranks.length);
    const spanStart = anchors.mat.left + anchors.mat.width * 0.24;
    const spanEnd = anchors.mat.left + anchors.mat.width * 0.76;
    for (let i = 0; i < count; i += 1) {
      const ratio = count > 1 ? i / (count - 1) : 0.5;
      const nx = spanStart + (spanEnd - spanStart) * ratio;
      const ny = anchors.centerY - 12 + (i % 2 === 0 ? -12 : 12);
      const note = document.createElement("div");
      note.className = "vfx-harp-note";
      note.style.setProperty("--nx", `${nx.toFixed(1)}px`);
      note.style.setProperty("--ny", `${ny.toFixed(1)}px`);
      note.style.setProperty("--note-delay", `${i * 62}ms`);
      note.textContent = ranks[i] ?? "";
      this.mountNode(this.fxLayer, note, 860 + i * 62);
    }

    // 3. Snap Cut-In for David
    this.playHeroCutIn({
      characterId: "s_k_david",
      tier: "snap",
      tone: "blue",
      kicker: "DAVID · HARP STEP",
      titleTokens: [
        { text: "竖琴", tone: "card", tilt: -4 },
        { text: "跳音", tone: "mint", tilt: 4 },
        { text: "♠K", tone: "red", tilt: -5, mono: true },
      ],
      subtitle: ranks.join(" › "),
      side,
      holdMs: 420,
    });

    this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 18, {
      speedMin: 160,
      speedMax: 440,
      colors: [PALETTE.mint, PALETTE.card, PALETTE.blue],
      gravity: 340,
      sizeMin: 8,
      sizeMax: 15,
    });
    this.wakeLoop();
  }

  playAirplane(
    kind: "airplane" | "airplane_single" | "airplane_pair",
    side: VfxSeatSide = "player",
  ): void {
    PaperSound.play("combo_airplane", { seat: side, fromSeat: side, toSeat: side === "left" ? "right" : "left" });
    const anchors = this.getAnchors();
    const reverseDir = side === "right";

    // Subtle airflow tremor on table
    this.schedule(180, () => {
      this.kickShake("micro", reverseDir ? -1 : 1, -1);
    });

    // Multi-layer 3D paper-cut origami airplane SVG + detached shadow + 3 torn slipstream ribbons
    const stage = document.createElement("div");
    stage.className = "vfx-airplane-stage";
    const dirClass = reverseDir ? " dir-rl" : "";
    stage.innerHTML = `
      <div class="vfx-airplane-shadow${dirClass}">
        <svg viewBox="0 0 320 170" aria-hidden="true">
          <polygon points="310,64 24,18 96,94 64,154 146,112 222,148" fill="${PALETTE.ink}"/>
        </svg>
      </div>
      <div class="vfx-airplane-craft${dirClass}">
        <svg viewBox="0 0 420 190" aria-hidden="true">
          <!-- 3 serrated torn-paper airflow ribbons trailing behind -->
          <polygon points="0,58 148,52 132,68 18,74 36,64" fill="${PALETTE.mint}" stroke="${PALETTE.card}" stroke-width="2.5"/>
          <polygon points="16,104 176,90 160,110 26,120 48,110" fill="${PALETTE.card}" stroke="${PALETTE.blue}" stroke-width="2.5"/>
          <polygon points="40,148 192,126 178,144 54,162" fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="2.5"/>
          <!-- Layered origami paper airplane with #die rim and hard paper-cut shadows -->
          <g filter="url(#die)">
            <polygon points="410,79 124,25 206,107" fill="rgb(16 24 41 / 0.34)"/>
            <polygon points="408,76 122,22 204,104" fill="${PALETTE.card}" stroke="${PALETTE.blue}" stroke-width="3"/>
            <polygon points="408,76 204,104 176,168 242,118" fill="${PALETTE.blue}" stroke="${PALETTE.card}" stroke-width="2.5"/>
            <polygon points="410,79 244,121 320,165" fill="rgb(16 24 41 / 0.36)"/>
            <polygon points="408,76 242,118 318,162" fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="3"/>
            <polygon points="408,76 196,96 248,112" fill="${PALETTE.mint}"/>
            <line x1="404" y1="77" x2="180" y2="112" stroke="${PALETTE.ink}" stroke-width="2.5" stroke-dasharray="7 5"/>
          </g>
        </svg>
      </div>
    `;
    this.mountNode(this.fxLayer, stage, 920);

    // Slanted AIRPLANE callout stamp
    const wingSub =
      kind === "airplane_single"
        ? "+单翼"
        : kind === "airplane_pair"
          ? "+双翼"
          : null;
    const banner = document.createElement("div");
    banner.className = "vfx-mega-banner";
    banner.style.top = "38%";
    banner.innerHTML = `
      ${buildRansomMarkup([
        { text: "AIRPLANE", tone: "blue", tilt: -5, mono: true },
        { text: "·", tone: "mint", tilt: 4, scale: 0.85 },
        { text: "飞", tone: "red", tilt: 5 },
        { text: "机", tone: "card", tilt: -4 },
        ...(wingSub ? [{ text: wingSub, tone: "ink" as const, tilt: 6, scale: 0.82 }] : []),
      ])}
    `;
    this.mountNode(this.cutInLayer, banner, 840, 660);

    // Trailing cardstock slipstream wake on Canvas
    const startX = reverseDir ? anchors.width * 0.92 : anchors.width * 0.08;
    const endX = reverseDir ? anchors.width * 0.1 : anchors.width * 0.9;
    this.canvas.emitPaperTrail(startX, anchors.height * 0.62, endX, anchors.height * 0.24, 28, [
      PALETTE.card,
      PALETTE.blue,
      PALETTE.red,
      PALETTE.mint,
    ]);
    this.wakeLoop();
  }

  playFourWithTwo(side: VfxSeatSide | "center" = "center"): void {
    PaperSound.play("stamp", { seat: side });
    const anchors = this.getAnchors();
    this.kickShake("light", 1, 1);

    // Heavy four-pillar cobalt/ink cardstock compression frame slamming onto table center
    const frame = document.createElement("div");
    frame.className = "vfx-crush-frame";
    frame.style.setProperty("--ax", `${anchors.centerX}px`);
    frame.style.setProperty("--ay", `${anchors.centerY}px`);
    frame.innerHTML = `<svg viewBox="0 0 440 180" aria-hidden="true">
      <g filter="url(#die)">
        <polygon points="8,8 84,8 68,28 28,28 28,68 8,84" fill="${PALETTE.blue}"/>
        <polygon points="432,8 356,8 372,28 412,28 412,68 432,84" fill="${PALETTE.ink}"/>
        <polygon points="8,172 84,172 68,152 28,152 28,112 8,96" fill="${PALETTE.ink}"/>
        <polygon points="432,172 356,172 372,152 412,152 412,112 432,96" fill="${PALETTE.blue}"/>
      </g>
      <polygon points="220,2 238,24 202,24" fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="2.5"/>
      <polygon points="220,178 238,156 202,156" fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="2.5"/>
    </svg>`;
    this.mountNode(this.fxLayer, frame, 720);

    const badge = document.createElement("div");
    badge.className = "vfx-mega-banner";
    badge.style.top = `${anchors.mat.top + anchors.mat.height * 0.32}px`;
    badge.innerHTML = buildRansomMarkup([
      { text: "4+2", tone: "blue", tilt: -5, mono: true },
      { text: "·", tone: "card", tilt: 3, scale: 0.85 },
      { text: "重", tone: "ink", tilt: 4 },
      { text: "压", tone: "red", tilt: -4 },
    ]);
    this.mountNode(this.cutInLayer, badge, 740, 560);

    this.canvas.emitStarRing(anchors.centerX, anchors.centerY, 170, PALETTE.blue, PALETTE.card, 0.38, 12);
    this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 20, {
      speedMin: 200,
      speedMax: 560,
      colors: [PALETTE.blue, PALETTE.ink, PALETTE.card, PALETTE.red],
      sizeMin: 8,
      sizeMax: 16,
    });
    this.wakeLoop();
  }

  playLongComboSurge(multiplier: number, side: VfxSeatSide = "player"): void {
    PaperSound.play("multiplier_surge", { seat: side, multiplier });
    const anchors = this.getAnchors();
    this.bounceMultiplier(true);
    this.kickShake("light", -1, 1);

    const mx = anchors.multiplierRect.width > 0
      ? anchors.multiplierRect.left + anchors.multiplierRect.width / 2
      : anchors.centerX;
    const my = anchors.multiplierRect.height > 0
      ? anchors.multiplierRect.top + anchors.multiplierRect.height / 2
      : anchors.mat.top;

    const sash = document.createElement("div");
    sash.className = "vfx-sash-beam";
    sash.innerHTML = `<svg viewBox="0 0 ${anchors.width} ${anchors.height}" aria-hidden="true">
      <polygon points="${mx - 26},${my} ${mx + 26},${my} ${anchors.centerX + 82},${anchors.centerY + 24} ${anchors.centerX - 82},${anchors.centerY + 24}"
        fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="4" opacity="0.9"/>
      <polygon points="${mx - 10},${my} ${mx + 10},${my} ${anchors.centerX + 34},${anchors.centerY + 24} ${anchors.centerX - 34},${anchors.centerY + 24}"
        fill="${PALETTE.blue}"/>
    </svg>`;
    this.mountNode(this.fxLayer, sash, 860);

    const banner = document.createElement("div");
    banner.className = "vfx-mega-banner";
    banner.style.top = `${anchors.mat.top + anchors.mat.height * 0.28}px`;
    banner.innerHTML = buildRansomMarkup([
      { text: "长阵加冕", tone: "red", tilt: -4 },
      { text: `×${multiplier}`, tone: "blue", tilt: 5, mono: true },
    ]);
    this.mountNode(this.cutInLayer, banner, 840, 650);
  }

  /* --------------------------------------------------------------------------
     2. BIDDING & LANDLORD CORONATION
     -------------------------------------------------------------------------- */
  playBid(side: VfxSeatSide, bid: BidValue, characterId: CharacterId): void {
    PaperSound.playBid(bid, side);
    const anchors = this.getAnchors();
    const seatPt = anchors.seats[side];
    const ax = clamp(
      side === "player" ? anchors.handBand.centerX : seatPt.cardAnchorX,
      110,
      anchors.width - 110,
    );
    const ay = clamp(
      side === "player" ? anchors.handBand.topY - 12 : seatPt.bustCenterY - 14,
      78,
      anchors.height - 78,
    );

    if (bid === 0) {
      const stamp = document.createElement("div");
      stamp.className = "vfx-bid-stamp";
      stamp.style.setProperty("--ax", `${ax}px`);
      stamp.style.setProperty("--ay", `${ay}px`);
      stamp.style.setProperty("--stamp-tilt", side === "left" ? "5deg" : "-5deg");
      stamp.innerHTML = `<span class="vfx-bid-card bid-0">不叫 / PASS</span>`;
      this.mountNode(this.stampLayer, stamp, 860, 680);
      return;
    }

    if (bid <= 4) {
      const stamp = document.createElement("div");
      stamp.className = "vfx-bid-stamp";
      stamp.style.setProperty("--ax", `${ax}px`);
      stamp.style.setProperty("--ay", `${ay}px`);
      stamp.style.setProperty("--stamp-tilt", side === "left" ? "6deg" : "-6deg");
      stamp.innerHTML = `<span class="vfx-bid-card bid-${Math.min(2, bid)}">抢 ${bid}×${bid >= 3 ? "!!" : "!"}</span>`;
      this.mountNode(this.stampLayer, stamp, 940, 750);

      this.canvas.emitSpeedWedges(ax, ay, bid >= 3 ? 14 : 9, [PALETTE.blue, PALETTE.card, PALETTE.mint]);
      this.canvas.emitCardstockBurst(ax, ay, bid >= 3 ? 16 : 9, {
        speedMin: 160,
        speedMax: 420,
        colors: [PALETTE.blue, PALETTE.card, PALETTE.mint],
        sizeMin: 7,
        sizeMax: 14,
      });
      this.wakeLoop();
      return;
    }

    // bid === 5 or 6 -> P5 Snap Character Cut-In (or generic paper stamp in pure UNO mode)
    this.kickShake("light", side === "right" ? -1 : 1, 1);

    if (this.pureUnoMode) {
      const stamp = document.createElement("div");
      stamp.className = "vfx-bid-stamp";
      stamp.style.setProperty("--ax", `${ax}px`);
      stamp.style.setProperty("--ay", `${ay}px`);
      stamp.style.setProperty("--stamp-tilt", side === "left" ? "6deg" : "-6deg");
      stamp.innerHTML = `<span class="vfx-bid-card bid-2">抢 ${bid}×!!</span>`;
      this.mountNode(this.stampLayer, stamp, 980, 780);
    } else {
      this.playHeroCutIn({
        characterId,
        tier: "snap",
        tone: "red",
        kicker: `BID ${bid}× · ALL IN`,
        titleTokens: [
          { text: `${bid}×`, tone: "card", tilt: -6, scale: 1.15, mono: true },
          { text: "·", tone: "ink", tilt: 4, scale: 0.85 },
          { text: "抢", tone: "ink", tilt: 5, scale: 1.1 },
          { text: "地", tone: "card", tilt: -3, scale: 1.1 },
          { text: "主!!", tone: "red", tilt: 5, scale: 1.16 },
        ],
        side,
        holdMs: 460,
        scaleWithSkillSpeed: false,
      });
    }

    this.canvas.emitCardstockBurst(ax, ay, 24, {
      speedMin: 220,
      speedMax: 620,
      colors: [PALETTE.red, PALETTE.card, PALETTE.ink],
      includeSuits: true,
      sizeMin: 9,
      sizeMax: 18,
    });
    this.wakeLoop();
  }

  playLandlordDecided(side: VfxSeatSide, characterId: CharacterId, bid: number): void {
    // The landlord event already schedules its coronation cue in gameApp.
    const anchors = this.getAnchors();
    this.kickShake("light", 1, -1);

    if (this.pureUnoMode) {
      // Pure UNO mode: festive paper-cut crown coronation stamp with ZERO hero portrait / hero stinger
      const stamp = document.createElement("div");
      stamp.className = "vfx-uno-landlord-stamp";
      stamp.style.setProperty("--ax", `${anchors.centerX}px`);
      stamp.style.setProperty("--ay", `${anchors.centerY - anchors.mat.height * 0.08}px`);
      stamp.innerHTML = `
        <svg class="vfx-uno-crown-svg" viewBox="0 0 102 78" color="${PALETTE.red}" aria-hidden="true"><use href="#crown"/></svg>
        <div class="vfx-uno-landlord-body">
          <em>LANDLORD · ${bid}×</em>
          <strong>地主加冕 · 执掌底牌</strong>
        </div>
      `;
      this.mountNode(this.stampLayer, stamp, 1380, 1120);
    } else {
      const def = getCharacterDefinition(characterId);
      // 1. P5 Landlord Coronation Banner
      this.playHeroCutIn({
        characterId,
        tier: "ultimate",
        tone: "red",
        kicker: `LANDLORD · ${bid} 分登基`,
        titleTokens: [
          { text: "LANDLORD", tone: "ink", tilt: -5, mono: true },
          { text: "·", tone: "card", tilt: 3, scale: 0.85 },
          { text: "地主", tone: "card", tilt: 4, scale: 1.12 },
          { text: "加冕", tone: "blue", tilt: -4, scale: 1.14 },
        ],
        subtitle: `${def.cardCode} ${def.nameZh} 执掌三张底牌`,
        motifSvg: `<svg viewBox="0 0 102 78" color="${PALETTE.card}" aria-hidden="true"><use href="#crown"/></svg>`,
        holdMs: 560,
        scaleWithSkillSpeed: false,
      });
    }

    // 2. Paper-fan confetti burst at center for the 3 bottom cards
    this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 34, {
      speedMin: 220,
      speedMax: 720,
      colors: [PALETTE.red, PALETTE.card, PALETTE.blue, PALETTE.mint],
      includeSuits: true,
      sizeMin: 9,
      sizeMax: 19,
    });

    // 3. Physical paper crown dropping with slam bounce onto the landlord seat bust
    const seatPt = anchors.seats[side];
    const cx = clamp(seatPt.bustCenterX, 70, anchors.width - 70);
    const cy = clamp(seatPt.bustCenterY - 24, 62, anchors.height - 80);

    const crown = document.createElement("div");
    crown.className = "vfx-crown-drop";
    crown.style.setProperty("--ax", `${cx}px`);
    crown.style.setProperty("--ay", `${cy}px`);
    crown.innerHTML = `<svg viewBox="0 0 102 78" aria-hidden="true"><use href="#crown"/></svg>`;
    this.mountNode(this.stampLayer, crown, 880);

    this.schedule(260, () => {
      this.canvas.emitStarRing(cx, cy + 12, 92, PALETTE.red, PALETTE.card, 0.36, 12);
      this.canvas.emitCardstockBurst(cx, cy + 8, 16, {
        speedMin: 160,
        speedMax: 420,
        colors: [PALETTE.red, PALETTE.mint, PALETTE.card],
        sizeMin: 7,
        sizeMax: 14,
      });
      this.wakeLoop();
    });
  }

  /* --------------------------------------------------------------------------
     3. PASS STAMP (Anchored DIRECTLY ABOVE Seat Cards) & TRICK CLEAR WIND
     -------------------------------------------------------------------------- */
  playPass(side: VfxSeatSide, trickCleared: boolean): void {
    PaperSound.play("pass", { seat: side });
    const anchors = this.getAnchors();

    // Evict any lingering pass stamp on the same side so stamps never stack messily
    const prev = this.activePassBySide[side];
    if (prev && prev.isConnected) {
      this.removeNode(prev);
    }

    let ax: number;
    let ay: number;
    let tilt: string;
    let whipX: string;

    if (side === "left") {
      ax = clamp(anchors.seats.left.cardAnchorX, 88, anchors.width - 88);
      ay = clamp(anchors.seats.left.cardAnchorY, 72, anchors.height - 72);
      tilt = "7deg";
      whipX = "-74px";
    } else if (side === "right") {
      ax = clamp(anchors.seats.right.cardAnchorX, 88, anchors.width - 88);
      ay = clamp(anchors.seats.right.cardAnchorY, 72, anchors.height - 72);
      tilt = "-7deg";
      whipX = "74px";
    } else {
      // Player: boldly anchored directly over the player hand fan upper-middle area
      ax = clamp(anchors.handBand.centerX, 118, anchors.width - 118);
      ay = clamp(anchors.handBand.topY + 22, 80, anchors.height - 68);
      tilt = "-4deg";
      whipX = "98px";
    }

    const stamp = document.createElement("div");
    stamp.className = `vfx-pass-stamp${side === "player" ? " is-player" : ""}`;
    stamp.dataset.passSide = side;
    stamp.style.setProperty("--ax", `${ax.toFixed(1)}px`);
    stamp.style.setProperty("--ay", `${ay.toFixed(1)}px`);
    stamp.style.setProperty("--stamp-tilt", tilt);
    stamp.style.setProperty("--whip-x", whipX);
    stamp.innerHTML = `
      <span class="vfx-pass-slashes" aria-hidden="true"></span>
      <span class="vfx-pass-body">
        <span class="vfx-pass-en">PASS</span>
        <span class="vfx-pass-dot">·</span>
        <span class="vfx-pass-zh">过</span>
      </span>
    `;

    this.activePassBySide[side] = stamp;
    this.mountNode(this.stampLayer, stamp, 920, 740);

    // Subtle crisp white/ink cardstock sparks behind stamp impact
    this.canvas.emitSpeedWedges(ax, ay, 6, [PALETTE.card, PALETTE.ink], side === "left" ? 0.14 : -0.14);
    this.wakeLoop();

    if (trickCleared) {
      this.schedule(130, () => this.playTrickCleared());
    }
  }

  playTrickCleared(): void {
    const anchors = this.getAnchors();
    PaperSound.play("slide", { seat: "center" });

    // Mint/white cardstock wind gust gliding across the felt
    const feltClip = document.createElement("div");
    feltClip.className = "table-vfx-felt-clip";
    const wind = document.createElement("div");
    wind.className = "vfx-wind-sweep";
    wind.innerHTML = `<svg viewBox="0 0 1000 420" preserveAspectRatio="none" aria-hidden="true">
      <polygon points="0,126 880,68 1000,98 860,136 0,174" fill="${PALETTE.mint}" stroke="${PALETTE.card}" stroke-width="4" opacity="0.92"/>
      <polygon points="40,214 960,152 1000,192 910,226 10,256" fill="${PALETTE.card}" stroke="${PALETTE.blue}" stroke-width="3" opacity="0.9"/>
      <polygon points="0,282 820,236 910,264 780,298 0,322" fill="${PALETTE.mint}" opacity="0.78"/>
    </svg>`;
    feltClip.append(wind);
    this.mountNode(this.tableLayer, feltClip, 660);

    // Crisp NEW LEAD · 自由领出 badge
    const badge = document.createElement("div");
    badge.className = "vfx-lead-badge";
    badge.style.setProperty("--ax", `${anchors.centerX}px`);
    badge.style.setProperty("--ay", `${anchors.centerY}px`);
    badge.innerHTML = `<div style="font-size:clamp(13px,calc(2.4 * var(--sh)),24px)">${buildRansomMarkup([
      { text: "NEW LEAD", tone: "mint", tilt: -4, mono: true },
      { text: "·", tone: "blue", tilt: 4, scale: 0.85 },
      { text: "自由领出", tone: "card", tilt: 3 },
    ])}</div>`;
    this.mountNode(this.fxLayer, badge, 760, 580);

    this.canvas.emitPaperTrail(
      anchors.mat.left + 40,
      anchors.centerY + 24,
      anchors.mat.right - 40,
      anchors.centerY - 24,
      16,
      [PALETTE.mint, PALETTE.card],
    );
    this.wakeLoop();
  }

  /* --------------------------------------------------------------------------
     4. ALL 14 PARIS-CANON CHARACTER SKILL SPECTACLES
     -------------------------------------------------------------------------- */

  // ♥J La Hire
  playLaHireAwakened(side: VfxSeatSide): void {
    const anchors = this.getAnchors();
    const localCx = anchors.mat.width / 2;
    const localCy = anchors.mat.height * 0.5;

    this.kickShake("light", 1, -1);
    this.playHeroCutIn({
      characterId: "lahire",
      tier: "ultimate",
      tone: "blue",
      kicker: "LA HIRE · AWAKENED",
      titleTokens: [
        { text: "狂热", tone: "red", tilt: -5 },
        { text: "冲锋", tone: "card", tilt: 4 },
        { text: "·", tone: "ink", tilt: -2, scale: 0.8 },
        { text: "双接!!", tone: "mint", tilt: 5 },
      ],
      subtitle: "觉醒发动 · 下家须连续接两手！",
      side,
    });

    // Twin shockwaves slamming the felt
    this.spawnFeltStarburst(localCx - 56, localCy, 240, PALETTE.blue, 0, 500, 14);
    this.spawnFeltStarburst(localCx + 56, localCy, 240, PALETTE.red, 90, 500, 14);
    this.canvas.emitStarRing(anchors.centerX - 42, anchors.centerY, 175, PALETTE.blue, PALETTE.card, 0.4, 14);
    this.canvas.emitStarRing(anchors.centerX + 42, anchors.centerY, 175, PALETTE.red, PALETTE.card, 0.44, 14);
    this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 26, {
      colors: [PALETTE.blue, PALETTE.red, PALETTE.card, PALETTE.mint],
      includeSuits: true,
    });
    this.wakeLoop();
  }

  playDoubleReceivePulse(status: "activated" | "progressed" | "broken_by_bomb", targetSide: VfxSeatSide): void {
    const anchors = this.getAnchors();
    const pt = anchors.seats[targetSide];
    const cx = targetSide === "player" ? anchors.centerX : pt.cardAnchorX;
    const cy = targetSide === "player" ? anchors.mat.bottom - 38 : pt.cardAnchorY;

    if (status === "broken_by_bomb") {
      this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 16, {
        colors: [PALETTE.red, PALETTE.ink, PALETTE.card],
      });
    } else {
      PaperSound.play("stamp", { seat: targetSide });
      this.canvas.emitStarRing(cx, cy, 110, PALETTE.red, PALETTE.card, 0.34, 12);
      this.canvas.emitSpeedWedges(cx, cy, 8, [PALETTE.blue, PALETTE.red, PALETTE.card]);
    }
    this.wakeLoop();
  }

  // ♦K Caesar — layered paper-cut tailor's shears with true single-rivet hinge & perforated tear seam
  playCaesarCut(side: VfxSeatSide, removedCount: number, remainingLabel: string): void {
    PaperSound.play("cut", { seat: side });
    const anchors = this.getAnchors();

    this.triggerImpactHitStop(50, "cut", () => {
      this.kickShake("light", -1, 1);

      const sc = document.createElement("div");
      sc.className = "vfx-caesar-scissors";
      sc.style.setProperty("--ax", `${anchors.centerX}px`);
      sc.style.setProperty("--ay", `${anchors.centerY}px`);
      sc.innerHTML = `
        <svg class="vfx-caesar-shears-svg" viewBox="0 0 560 240" aria-hidden="true">
          <g class="vfx-caesar-seam">
            <line x1="205" y1="120" x2="548" y2="120" stroke="${PALETTE.card}" stroke-width="5" stroke-dasharray="14 9" stroke-linecap="round"/>
            <line x1="205" y1="120" x2="548" y2="120" stroke="${PALETTE.red}" stroke-width="2.4" stroke-dasharray="14 9" stroke-dashoffset="4" stroke-linecap="round"/>
          </g>
          <g class="vfx-caesar-blade lower">
            <path d="M168 126 L516 116 L540 128 L510 144 L172 150 Z" fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="3.2" stroke-linejoin="round"/>
            <path d="M214 126 L512 118 L528 127 L218 139 Z" fill="${PALETTE.blue}"/>
            <path d="M230 124 L510 117 L518 121 L234 129 Z" fill="${PALETTE.card}"/>
            <path d="M180 128 C148 136 128 164 98 182 C70 198 34 190 28 164 C22 138 48 118 82 124 C108 128 130 132 180 122 Z" fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="3.2" stroke-linejoin="round"/>
            <path d="M98 144 C76 140 54 148 52 162 C50 176 70 182 92 172 C112 163 116 148 98 144 Z" fill="${PALETTE.paper}" stroke="${PALETTE.blue}" stroke-width="2.4"/>
          </g>
          <g class="vfx-caesar-blade upper">
            <path d="M168 114 L516 124 L540 112 L510 96 L172 90 Z" fill="${PALETTE.blue}" stroke="${PALETTE.card}" stroke-width="3.2" stroke-linejoin="round"/>
            <path d="M214 114 L512 122 L528 113 L218 101 Z" fill="${PALETTE.mint}"/>
            <path d="M230 116 L510 123 L518 119 L234 111 Z" fill="${PALETTE.card}"/>
            <path d="M180 112 C148 104 128 76 98 58 C70 42 34 50 28 76 C22 102 48 122 82 116 C108 112 130 108 180 118 Z" fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="3.2" stroke-linejoin="round"/>
            <path d="M98 96 C76 100 54 92 52 78 C50 64 70 58 92 68 C112 77 116 92 98 96 Z" fill="${PALETTE.paper}" stroke="${PALETTE.blue}" stroke-width="2.4"/>
          </g>
          <g class="vfx-caesar-rivet">
            <circle cx="212" cy="120" r="14" fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="3"/>
            <polygon points="212,111 219,120 212,129 205,120" fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="1.5"/>
          </g>
        </svg>
      `;
      this.mountNode(this.fxLayer, sc, this.scaleSkillMs(660));

      this.playHeroCutIn({
        characterId: "caesar",
        tier: "ultimate",
        tone: "red",
        kicker: "CAESAR · DIVIDE & RULE",
        titleTokens: [
          { text: "分而", tone: "card", tilt: -4 },
          { text: "治之", tone: "ink", tilt: 4 },
          { text: "♦K", tone: "mint", tilt: -5, mono: true },
        ],
        subtitle: `裁去 ${removedCount} 张桌牌 → ${remainingLabel}`,
        side,
        holdMs: 520,
      });

      this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 26, {
        speedMin: 220,
        speedMax: 720,
        colors: [PALETTE.card, PALETTE.red, PALETTE.blue, PALETTE.mint],
        includeSuits: true,
        sizeMin: 8,
        sizeMax: 16,
      });
      this.wakeLoop();
    });
  }

  // ♣Q Argine
  playArgineAwakened(side: VfxSeatSide, chargesLeft: number): void {
    const anchors = this.getAnchors();

    this.playHeroCutIn({
      characterId: "c_q_argine",
      tier: "ultimate",
      tone: "mint",
      kicker: "ARGINE · ANAGRAM AWAKENED",
      titleTokens: [
        { text: "密文", tone: "blue", tilt: -4 },
        { text: "重铸!!", tone: "red", tilt: 5 },
      ],
      subtitle: `觉醒完成 · 接下来 ${chargesLeft} 手出牌复制字母牌`,
      side,
    });

    this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 26, {
      colors: [PALETTE.mint, PALETTE.blue, PALETTE.card, PALETTE.red],
      includeSuits: true,
    });
    this.wakeLoop();
  }

  playArgineLetterAdded(side: VfxSeatSide, letterRank: string): void {
    const anchors = this.getAnchors();
    const targetX =
      side === "player" ? anchors.handBand.centerX : anchors.seats[side].cardAnchorX;
    const targetY =
      side === "player" ? anchors.handBand.centerY : anchors.seats[side].cardAnchorY;

    this.playHeroCutIn({
      characterId: "c_q_argine",
      tier: "snap",
      tone: "mint",
      kicker: "ARGINE · LETTER FORGE",
      titleTokens: [
        { text: "密文", tone: "blue", tilt: -4 },
        { text: `+${letterRank}`, tone: "red", tilt: 6, mono: true },
      ],
      side,
      holdMs: 310,
    });

    const seal = document.createElement("div");
    seal.className = "vfx-fly-seal";
    seal.style.setProperty("--sx", `${anchors.centerX}px`);
    seal.style.setProperty("--sy", `${anchors.centerY}px`);
    seal.style.setProperty("--dx", `${(targetX - anchors.centerX).toFixed(1)}px`);
    seal.style.setProperty("--dy", `${(targetY - anchors.centerY).toFixed(1)}px`);
    seal.textContent = letterRank;
    this.mountNode(this.fxLayer, seal, this.scaleSkillMs(680));

    this.canvas.emitPaperTrail(anchors.centerX, anchors.centerY, targetX, targetY, 12, [
      PALETTE.mint,
      PALETTE.card,
      PALETTE.blue,
    ]);
    this.wakeLoop();
  }

  // ♠Q Pallas
  playPallasTrapTriggered(ownerSide: VfxSeatSide, comboLabel: string): void {
    const anchors = this.getAnchors();

    this.kickShake("light", ownerSide === "right" ? -1 : 1, 1);

    // Serrated cardstock bear-trap jaws snapping shut over the table cards
    const trap = document.createElement("div");
    trap.className = "vfx-pallas-trap";
    trap.style.setProperty("--ax", `${anchors.centerX}px`);
    trap.style.setProperty("--ay", `${anchors.centerY}px`);
    trap.innerHTML = `
      <svg class="vfx-pallas-jaw top" viewBox="0 0 420 200" aria-hidden="true">
        <polygon points="18,16 402,16 392,76 356,42 320,88 282,42 246,92 210,44 174,92 138,42 100,88 64,42 28,76"
          fill="${PALETTE.blue}" stroke="${PALETTE.card}" stroke-width="4"/>
      </svg>
      <svg class="vfx-pallas-jaw bottom" viewBox="0 0 420 200" aria-hidden="true">
        <polygon points="18,184 402,184 392,124 356,158 320,112 282,158 246,108 210,156 174,108 138,158 100,112 64,158 28,124"
          fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="4"/>
      </svg>
    `;
    this.mountNode(this.fxLayer, trap, this.scaleSkillMs(800));

    this.playHeroCutIn({
      characterId: "s_q_pallas",
      tier: "ultimate",
      tone: "blue",
      kicker: "PALLAS · AMBUSH SEIZED",
      titleTokens: [
        { text: "智计", tone: "card", tilt: -4 },
        { text: "伏兵", tone: "red", tilt: 5 },
        { text: "反客!!", tone: "mint", tilt: -3 },
      ],
      subtitle: `${comboLabel} 牌权反归帕拉斯所有！`,
      side: ownerSide,
    });

    const targetX = ownerSide === "player" ? anchors.handBand.centerX : anchors.seats[ownerSide].bustCenterX;
    const targetY = ownerSide === "player" ? anchors.handBand.topY : anchors.seats[ownerSide].bustCenterY;
    this.canvas.emitStarRing(anchors.centerX, anchors.centerY, 210, PALETTE.blue, PALETTE.card, 0.44, 16);
    this.canvas.emitPaperTrail(anchors.centerX, anchors.centerY, targetX, targetY, 18, [
      PALETTE.blue,
      PALETTE.red,
      PALETTE.card,
    ]);
    this.wakeLoop();
  }

  playPallasTrapDisarmed(side: VfxSeatSide): void {
    PaperSound.play("ui_tab", { seat: side });
    const anchors = this.getAnchors();
    const disarm = document.createElement("div");
    disarm.className = "vfx-trap-disarm";
    disarm.style.setProperty("--ax", `${anchors.centerX}px`);
    disarm.style.setProperty("--ay", `${anchors.centerY}px`);
    disarm.innerHTML = `
      <span class="vfx-disarm-half left">伏兵</span>
      <span class="vfx-disarm-half right">已拆封</span>
    `;
    this.mountNode(this.fxLayer, disarm, this.scaleSkillMs(580));

    this.playHeroCutIn({
      characterId: "s_q_pallas",
      tier: "snap",
      tone: "ink",
      kicker: "TRAP DISARMED",
      titleTokens: [
        { text: "陷阱", tone: "red", tilt: -4 },
        { text: "已拆!!", tone: "card", tilt: 4 },
      ],
      side,
      holdMs: 320,
    });
  }

  // ♠J Ogier
  playOgierRevolution(side: VfxSeatSide, active = true): void {
    const anchors = this.getAnchors();

    this.triggerImpactHitStop(45, "invert", () => {
      this.kickShake("medium", -1, 1);

      // Felt rapid perspective invert pulse
      const feltClip = document.createElement("div");
      feltClip.className = "table-vfx-felt-clip";
      const pulse = document.createElement("div");
      pulse.className = "vfx-felt-invert-pulse";
      feltClip.append(pulse);
      this.mountNode(this.tableLayer, feltClip, this.scaleSkillMs(680));

      // Rotating giant 3 ⇄ 2 inversion badge on table center
      const emblem = document.createElement("div");
      emblem.className = "vfx-ogier-emblem";
      emblem.style.setProperty("--ax", `${anchors.centerX}px`);
      emblem.style.setProperty("--ay", `${anchors.centerY}px`);
      emblem.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true">
        <polygon points="100,8 192,100 100,192 8,100" fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="6"/>
        <polygon points="100,14 186,100 100,100 14,100" fill="${PALETTE.red}"/>
        <text x="58" y="88" text-anchor="middle" fill="${PALETTE.card}" font-size="52" font-weight="1000" font-family="Arial Black,sans-serif">3</text>
        <text x="100" y="114" text-anchor="middle" fill="${PALETTE.mint}" font-size="36" font-weight="1000" font-family="Arial,sans-serif">⇄</text>
        <text x="142" y="156" text-anchor="middle" fill="${PALETTE.card}" font-size="52" font-weight="1000" font-family="Arial Black,sans-serif">2</text>
      </svg>`;
      this.mountNode(this.fxLayer, emblem, this.scaleSkillMs(880));

      this.playHeroCutIn({
        characterId: "s_j_ogier",
        tier: "ultimate",
        tone: active ? "ink" : "blue",
        kicker: active ? "OGIER · GLOBAL REVOLUTION" : "OGIER · ORDER RESTORED",
        titleTokens: active
          ? [
              { text: "全局", tone: "red", tilt: -6 },
              { text: "革命!!", tone: "card", tilt: 5 },
              { text: "3⇄2", tone: "ink", tilt: -4, mono: true },
            ]
          : [
              { text: "秩序", tone: "blue", tilt: -5 },
              { text: "复原!", tone: "card", tilt: 5 },
              { text: "2>3", tone: "ink", tilt: -3, mono: true },
            ],
        subtitle: active
          ? "全局普通牌大小倒转 · 本局 3 最大 · 2 最小！"
          : "全局大小恢复正常秩序 · 2 最大 · 3 最小！",
        side,
      });

      this.canvas.emitStarRing(anchors.centerX, anchors.centerY, 230, PALETTE.ink, PALETTE.red, 0.46, 16);
      this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 30, {
        colors: [PALETTE.ink, PALETTE.red, PALETTE.card],
        includeSuits: true,
      });
      this.wakeLoop();
    });
  }

  // ♣J Lancelot Awakening
  playLancelotAwakened(side: VfxSeatSide): void {
    const anchors = this.getAnchors();
    this.kickShake("medium", 1, -1);

    this.playHeroCutIn({
      characterId: "c_j_lancelot",
      tier: "ultimate",
      tone: "mint",
      kicker: "LANCELOT · AWAKENED",
      titleTokens: [
        { text: "纹章", tone: "blue", tilt: -5 },
        { text: "同色", tone: "red", tilt: 4 },
        { text: "觉醒!!", tone: "card", tilt: -3 },
      ],
      subtitle: "红黑兼备 · 此后每次出牌皆锁定全红/全黑/混色！",
      side,
    });

    this.canvas.emitStarRing(anchors.centerX, anchors.centerY, 230, PALETTE.mint, PALETTE.blue, 0.45, 16);
    this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 28, {
      colors: [PALETTE.red, PALETTE.ink, PALETTE.mint, PALETTE.card],
      includeSuits: true,
    });
    this.wakeLoop();
  }

  // ♣J Lancelot Color Pattern Lock
  playLancelotColorLock(side: VfxSeatSide, pattern: ColorPattern): void {
    PaperSound.play("stamp", { seat: side });
    const anchors = this.getAnchors();
    this.kickShake("light", 1, 1);

    const feltClip = document.createElement("div");
    feltClip.className = "table-vfx-felt-clip";
    const tape = document.createElement("div");
    const isRed = pattern === "all_red";
    const isMixed = pattern === "mixed";
    tape.className = `vfx-lancelot-tape ${isRed ? "is-red" : "is-black"}`;
    const unit = isRed
      ? "♥ ♦ ALL RED · 全红接牌"
      : isMixed
        ? "♥ ♠ MIXED · 红黑混色接牌"
        : "♠ ♣ ALL BLACK · 全黑接牌";
    tape.innerHTML = `<span>${unit}</span><span>${unit}</span><span>${unit}</span>`;
    feltClip.append(tape);
    this.mountNode(this.tableLayer, feltClip, this.scaleSkillMs(860));

    this.playHeroCutIn({
      characterId: "c_j_lancelot",
      tier: "snap",
      tone: isRed ? "red" : isMixed ? "mint" : "ink",
      kicker: "LANCELOT · COLOR LOCK",
      titleTokens: [
        { text: "纹章", tone: "card", tilt: -4 },
        {
          text: isRed ? "全红 ♥♦" : isMixed ? "红黑混色" : "全黑 ♠♣",
          tone: isRed ? "red" : isMixed ? "blue" : "ink",
          tilt: 5,
        },
      ],
      side,
      holdMs: 390,
    });

    this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 18, {
      colors: isRed
        ? [PALETTE.red, PALETTE.card]
        : isMixed
          ? [PALETTE.red, PALETTE.ink, PALETTE.mint]
          : [PALETTE.ink, PALETTE.blue, PALETTE.card],
      includeSuits: true,
    });
    this.wakeLoop();
  }

  // ♣K Alexandre
  playAlexandreTrickCleared(
    side: VfxSeatSide,
    reason: "sum_mult3" | "contains8",
    playedLabels: readonly string[] = [],
  ): void {
    const anchors = this.getAnchors();

    this.triggerImpactHitStop(45, "cut", () => {
      this.kickShake("light", 1, -1);

      // Razor white sword slash bisecting the table cards
      const slash = document.createElement("div");
      slash.className = "vfx-alexandre-slash";
      slash.innerHTML = `<svg viewBox="0 0 1200 720" preserveAspectRatio="none" aria-hidden="true">
        <polygon points="40,410 1160,245 1190,290 70,468" fill="${PALETTE.ink}"/>
        <polygon points="50,422 1170,256 1184,282 64,452" fill="${PALETTE.card}"/>
        <polygon points="80,432 1150,268 1156,278 86,442" fill="${PALETTE.red}"/>
      </svg>`;
      this.mountNode(this.fxLayer, slash, this.scaleSkillMs(700));

      const numTag = reason === "sum_mult3" ? "3×" : "8";
      const cardsPrefix = playedLabels.length > 0 ? `打出 [${playedLabels.join(" ")}] · ` : "";
      this.playHeroCutIn({
        characterId: "c_k_alexandre",
        tier: "ultimate",
        tone: "ink",
        kicker: `ALEXANDRE · SACRED ${numTag}`,
        titleTokens: [
          { text: numTag, tone: "red", tilt: -7, scale: 1.18, mono: true },
          { text: "圣数", tone: "card", tilt: 4 },
          { text: "斩墩!!", tone: "blue", tilt: -4 },
        ],
        subtitle:
          reason === "sum_mult3"
            ? `${cardsPrefix}面值和为 3 的倍数 · 清桌连出`
            : `${cardsPrefix}含 8 牌型触发 · 清桌连出`,
        side,
      });

      this.canvas.emitStarRing(anchors.centerX, anchors.centerY, 220, PALETTE.card, PALETTE.ink, 0.42, 16);
      this.canvas.emitSpeedWedges(anchors.centerX, anchors.centerY, 18, [PALETTE.card, PALETTE.ink, PALETTE.red], -0.14);
      this.wakeLoop();
    });
  }

  // ♦Q Rachel
  playRachelDrawn(side: VfxSeatSide, labels: readonly string[]): void {
    const anchors = this.getAnchors();
    const scraps = labels.length >= 3 ? labels.slice(0, 3) : ["♦", "♣", "♠"];

    const collage = document.createElement("div");
    collage.className = "vfx-rachel-collage";
    collage.style.setProperty("--ax", `${anchors.centerX}px`);
    collage.style.setProperty("--ay", `${anchors.centerY}px`);
    collage.innerHTML = scraps
      .map(
        (txt, idx) =>
          `<span class="vfx-collage-scrap" style="--d:${idx * 55}ms">${escapeHtml(txt)}</span>`,
      )
      .join("");
    this.mountNode(this.fxLayer, collage, this.scaleSkillMs(780));

    this.playHeroCutIn({
      characterId: "d_q_rachel",
      tier: "snap",
      tone: "mint",
      kicker: "RACHEL · PAPER COLLAGE",
      titleTokens: [
        { text: "剪纸", tone: "blue", tilt: -4 },
        { text: "拼贴", tone: "red", tilt: 4 },
      ],
      side,
      holdMs: 360,
    });

    this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 16, {
      colors: [PALETTE.mint, PALETTE.card, PALETTE.blue, PALETTE.red],
    });
    this.wakeLoop();
  }

  playRachelPicked(side: VfxSeatSide, pickedCount: number): void {
    const anchors = this.getAnchors();
    if (pickedCount <= 0) {
      PaperSound.play("card_deselect", { selectedCount: 0 });
      this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 10, {
        colors: [PALETTE.mint, PALETTE.card],
      });
      this.wakeLoop();
      return;
    }

    PaperSound.play("card_play", { seat: side, cardCount: pickedCount });
    const targetX =
      side === "player" ? anchors.handBand.centerX : anchors.seats[side].cardAnchorX;
    const targetY =
      side === "player" ? anchors.handBand.centerY : anchors.seats[side].cardAnchorY;

    for (let i = 0; i < Math.min(3, pickedCount); i += 1) {
      const seal = document.createElement("div");
      seal.className = "vfx-fly-seal";
      seal.style.setProperty("--sx", `${anchors.centerX + (i - 1) * 34}px`);
      seal.style.setProperty("--sy", `${anchors.centerY}px`);
      seal.style.setProperty("--dx", `${(targetX - anchors.centerX).toFixed(1)}px`);
      seal.style.setProperty("--dy", `${(targetY - anchors.centerY).toFixed(1)}px`);
      seal.textContent = "贴";
      this.mountNode(this.fxLayer, seal, this.scaleSkillMs(660 + i * 50));
    }

    this.canvas.emitPaperTrail(anchors.centerX, anchors.centerY, targetX, targetY, 14, [
      PALETTE.mint,
      PALETTE.blue,
      PALETTE.card,
    ]);
    this.wakeLoop();
  }

  // ♦J Hector
  playHectorBurned(
    side: VfxSeatSide,
    burnedLabels: readonly string[],
    boostedLabel: string,
  ): void {
    const anchors = this.getAnchors();
    this.kickShake("light", 1, -1);

    // Geometric serrated coral-red paper flames + rank-up chevron arrows
    const inferno = document.createElement("div");
    inferno.className = "vfx-hector-inferno";
    inferno.style.setProperty("--ax", `${anchors.centerX}px`);
    inferno.style.setProperty("--ay", `${anchors.centerY}px`);
    inferno.innerHTML = `<svg viewBox="0 0 420 230" aria-hidden="true">
      <g>
        <!-- Geometric jagged paper flames -->
        <polygon points="34,210 66,118 98,162 128,84 166,154 206,72 246,150 286,88 320,162 356,112 386,210"
          fill="${PALETTE.red}" stroke="${PALETTE.card}" stroke-width="4"/>
        <polygon points="74,210 112,138 152,172 208,108 264,174 306,136 346,210"
          fill="${PALETTE.card}" stroke="${PALETTE.ink}" stroke-width="3"/>
        <polygon points="118,210 162,158 210,136 258,158 302,210" fill="${PALETTE.ink}"/>
        <!-- Stepped rank-up chevrons ascending above -->
        <polygon points="210,12 268,58 242,58 210,34 178,58 152,58" fill="${PALETTE.blue}" stroke="${PALETTE.card}" stroke-width="3.5"/>
        <polygon points="210,48 260,88 236,88 210,68 184,88 160,88" fill="${PALETTE.mint}" stroke="${PALETTE.card}" stroke-width="3"/>
        <rect x="158" y="88" width="104" height="38" fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="3"/>
        <text x="210" y="114" text-anchor="middle" fill="${PALETTE.card}" font-size="24" font-weight="1000" font-family="Consolas,monospace">→ ${escapeHtml(boostedLabel)}</text>
      </g>
    </svg>`;
    this.mountNode(this.fxLayer, inferno, this.scaleSkillMs(900));

    this.playHeroCutIn({
      characterId: "d_j_hector",
      tier: "ultimate",
      tone: "red",
      kicker: "HECTOR · BURN & ASCEND",
      titleTokens: [
        { text: "焚稿", tone: "ink", tilt: -5 },
        { text: "升阶!!", tone: "card", tilt: 4 },
        { text: `→${boostedLabel}`, tone: "blue", tilt: -4, mono: true },
      ],
      subtitle: burnedLabels.length > 0 ? `明弃 [${burnedLabels.join(" ")}] · 主牌升阶至 ${boostedLabel}` : `主牌虚拟升阶至 ${boostedLabel}`,
      side,
    });

    this.canvas.emitSpecialParticles("flame", anchors.centerX, anchors.centerY + 36, 30);
    this.wakeLoop();
  }

  // Red Joker / UNO Reverse: direction 1 (self -> right -> left) is counter-clockwise; -1 is clockwise
  playDirectionReversed(side: VfxSeatSide, direction: 1 | -1): void {
    const anchors = this.getAnchors();
    const isCcw = direction === 1;

    // Giant braking circular directional cardstock arrow ring
    const ring = document.createElement("div");
    ring.className = `vfx-joker-reverse${isCcw ? " is-ccw" : ""}`;
    ring.style.setProperty("--ax", `${anchors.centerX}px`);
    ring.style.setProperty("--ay", `${anchors.centerY}px`);
    ring.innerHTML = `<svg viewBox="0 0 220 220" aria-hidden="true">
      <circle cx="110" cy="110" r="78" fill="none" stroke="${PALETTE.ink}" stroke-width="24" stroke-dasharray="150 45"/>
      <circle cx="110" cy="110" r="78" fill="none" stroke="${PALETTE.red}" stroke-width="14" stroke-dasharray="145 50"/>
      <polygon points="${isCcw ? "42,56 76,34 68,78" : "178,56 144,34 152,78"}" fill="${PALETTE.card}" stroke="${PALETTE.ink}" stroke-width="3.5"/>
      <polygon points="${isCcw ? "178,164 144,186 152,142" : "42,164 76,186 68,142"}" fill="${PALETTE.mint}" stroke="${PALETTE.ink}" stroke-width="3.5"/>
      <text x="110" y="126" text-anchor="middle" fill="${PALETTE.card}" font-size="60" font-weight="1000">${isCcw ? "↺" : "↻"}</text>
    </svg>`;
    this.mountNode(this.fxLayer, ring, this.scaleSkillMs(880));

    this.playHeroCutIn({
      characterId: "joker_red",
      tier: "snap",
      tone: "red",
      kicker: "RED JOKER · FLOW REVERSE",
      titleTokens: [
        { text: isCcw ? "↺" : "↻", tone: "card", tilt: -8, scale: 1.2 },
        { text: "弄臣", tone: "ink", tilt: 4 },
        { text: "逆流!!", tone: "mint", tilt: -4 },
      ],
      side,
      holdMs: 380,
    });

    this.canvas.emitSpecialParticles("bell", anchors.centerX, anchors.centerY, 24);
    this.wakeLoop();
  }

  // Black Joker — face-up disguised play, keep table cards unobstructed while cueing challenge
  playBluffPlayed(side: VfxSeatSide, claimedLabel: string): void {
    this.playHeroCutIn({
      characterId: "joker_black",
      tier: "snap",
      tone: "ink",
      kicker: "BLACK JOKER · SCHRODINGER",
      titleTokens: [
        { text: "真假", tone: "red", tilt: -6, scale: 1.1 },
        { text: "难辨", tone: "card", tilt: 4 },
      ],
      subtitle: `明牌示众：${claimedLabel} · 可质疑或放行`,
      side,
      holdMs: 360,
    });
  }

  playBluffVerdict(
    caughtLying: boolean,
    side: VfxSeatSide,
    summary: string,
  ): void {
    PaperSound.play(caughtLying ? "bomb" : "bell", { seat: side });
    const anchors = this.getAnchors();

    const launch = (): void => {
      this.kickShake(caughtLying ? "medium" : "light", caughtLying ? -1 : 1, 1);

      this.playHeroCutIn({
        characterId: "joker_black",
        tier: "ultimate",
        tone: caughtLying ? "red" : "blue",
        kicker: caughtLying ? "VERDICT · CAUGHT LYING" : "VERDICT · HONEST PLAY",
        titleTokens: caughtLying
          ? [
              { text: "LIAR!", tone: "card", tilt: -6, scale: 1.15, mono: true },
              { text: "抓包!!", tone: "ink", tilt: 5, scale: 1.14 },
            ]
          : [
              { text: "TRUTH!", tone: "card", tilt: -5, scale: 1.14, mono: true },
              { text: "反杀!!", tone: "mint", tilt: 5, scale: 1.14 },
            ],
        subtitle: summary,
        side,
      });

      this.canvas.emitStarRing(
        anchors.centerX,
        anchors.centerY,
        caughtLying ? 250 : 210,
        caughtLying ? PALETTE.red : PALETTE.blue,
        PALETTE.card,
        0.46,
        18,
      );
      this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, caughtLying ? 38 : 26, {
        colors: caughtLying
          ? [PALETTE.red, PALETTE.ink, PALETTE.card]
          : [PALETTE.blue, PALETTE.mint, PALETTE.card],
        includeSuits: true,
      });
      this.wakeLoop();
    };

    if (caughtLying) {
      this.triggerImpactHitStop(50, "bomb", launch);
    } else {
      launch();
    }
  }

  // ♥Q Judith / Red Joker Thorn Rose
  playJudithThorn(
    judithSide: VfxSeatSide,
    targetSide: VfxSeatSide,
    choice: "take_min" | "give_prev",
    cardLabel: string,
    characterId: CharacterId = "h_q_judith",
  ): void {
    const anchors = this.getAnchors();
    const fromPt = anchors.seats[judithSide];
    const toPt = anchors.seats[targetSide];
    const x1 = judithSide === "player" ? anchors.handBand.centerX : fromPt.bustCenterX;
    const y1 = judithSide === "player" ? anchors.handBand.topY : fromPt.bustCenterY;
    const x2 = targetSide === "player" ? anchors.handBand.centerX : toPt.bustCenterX;
    const y2 = targetSide === "player" ? anchors.handBand.topY : toPt.bustCenterY;
    const ctrlX = (x1 + x2) / 2;
    const ctrlY = Math.min(y1, y2) - 86;

    // Thorny coral-red cardstock rose vine with crisp white die-cut outline + geometric paper rose bloom
    const vine = document.createElement("div");
    vine.className = "vfx-judith-vine";
    vine.innerHTML = `<svg viewBox="0 0 ${anchors.width} ${anchors.height}" aria-hidden="true">
      <path class="vfx-vine-path" d="M ${x1} ${y1} Q ${ctrlX} ${ctrlY} ${x2} ${y2}"
        fill="none" stroke="${PALETTE.card}" stroke-width="18" stroke-linecap="round"/>
      <path class="vfx-vine-path" d="M ${x1} ${y1} Q ${ctrlX} ${ctrlY} ${x2} ${y2}"
        fill="none" stroke="${PALETTE.red}" stroke-width="10" stroke-linecap="round"/>
      <path class="vfx-vine-path" d="M ${x1} ${y1} Q ${ctrlX} ${ctrlY} ${x2} ${y2}"
        fill="none" stroke="${PALETTE.mint}" stroke-width="5" stroke-dasharray="10 22"/>
      <g transform="translate(${x2 - 36} ${y2 - 36})">
        <use href="#rose" width="72" height="72"/>
      </g>
    </svg>`;
    this.mountNode(this.fxLayer, vine, this.scaleSkillMs(900));

    const def = getCharacterDefinition(characterId);
    const isRedJoker = characterId === "joker_red";
    this.playHeroCutIn({
      characterId,
      tier: "snap",
      tone: "red",
      kicker: `${def.nameEn} · THORNY ROSE`,
      titleTokens: [
        { text: "带刺蔷薇", tone: "card", tilt: -4 },
        {
          text:
            choice === "take_min"
              ? isRedJoker
                ? `随机抽 ${cardLabel}`
                : `拿 ${cardLabel}`
              : isRedJoker
                ? `弃塞 ${cardLabel}`
                : `塞 ${cardLabel}`,
          tone: "ink",
          tilt: 5,
        },
      ],
      side: judithSide,
      holdMs: 380,
    });

    this.canvas.emitSpecialParticles("petal", x2, y2, 20);
    this.wakeLoop();
  }

  // ♥K Charles
  playCharlesDecree(side: VfxSeatSide, decreeLabel: string): void {
    const anchors = this.getAnchors();

    this.schedule(180, () => {
      this.kickShake("light", 1, 1);
      this.canvas.emitStarRing(anchors.centerX, anchors.centerY, 210, PALETTE.red, PALETTE.card, 0.42, 16);
      this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 26, {
        colors: [PALETTE.red, PALETTE.blue, PALETTE.card, PALETTE.mint],
      });
      this.wakeLoop();
    });

    // Giant imperial wax seal + royal sword descending and stamping center, then shrinking upward to rules strip
    const seal = document.createElement("div");
    seal.className = "vfx-charles-seal";
    seal.style.setProperty("--ax", `${anchors.centerX}px`);
    seal.style.setProperty("--ay", `${anchors.centerY}px`);
    seal.innerHTML = `
      <svg viewBox="0 0 140 160" aria-hidden="true">
        <polygon points="62,2 78,2 82,124 70,156 58,124" fill="${PALETTE.blue}" stroke="${PALETTE.card}" stroke-width="3.5"/>
        <rect x="34" y="28" width="72" height="14" fill="${PALETTE.ink}" stroke="${PALETTE.card}" stroke-width="3"/>
        <use href="#seal" x="16" y="22" width="108" height="124"/>
      </svg>
      <span class="vfx-charles-seal-label">${escapeHtml(decreeLabel)}</span>
    `;
    this.mountNode(this.fxLayer, seal, this.scaleSkillMs(1000));

    this.playHeroCutIn({
      characterId: "h_k_charles",
      tier: "ultimate",
      tone: "red",
      kicker: "CHARLES · IMPERIAL DECREE",
      titleTokens: [
        { text: "敕令", tone: "blue", tilt: -5 },
        { text: decreeLabel, tone: "card", tilt: 4 },
      ],
      subtitle: "全场律法已刻入牌桌！",
      side,
      holdMs: 560,
    });
  }

  /* --------------------------------------------------------------------------
     5. TWO BOUNDED EXPANSIONS: Low-Card Alert & Settlement Victory/Defeat Finale
     -------------------------------------------------------------------------- */
  playLowCardAlert(side: VfxSeatSide, remaining: 1 | 2): void {
    PaperSound.playLowCardAlert(side, remaining);
    const anchors = this.getAnchors();
    const pt = anchors.seats[side];
    const ax = clamp(
      side === "player" ? anchors.handBand.right - 64 : pt.bustCenterX + (side === "left" ? 72 : -72),
      105,
      anchors.width - 105,
    );
    const ay = clamp(
      side === "player" ? anchors.handBand.topY - 26 : pt.bustCenterY - 22,
      68,
      anchors.height - 68,
    );

    const tag = document.createElement("div");
    tag.className = "vfx-lowcard-tag";
    tag.style.setProperty("--ax", `${ax}px`);
    tag.style.setProperty("--ay", `${ay}px`);
    tag.style.setProperty("--stamp-tilt", side === "right" ? "7deg" : "-7deg");
    tag.innerHTML = `<span class="vfx-lowcard-pill"><b>LAST ${remaining}!</b> ${remaining === 1 ? "报单警报" : "报双警报"}</span>`;
    this.mountNode(this.stampLayer, tag, 1080, 880);

    this.canvas.emitSpeedWedges(ax, ay, 8, [PALETTE.red, PALETTE.card, PALETTE.ink]);
    this.wakeLoop();
  }

  playRoundSettlement(won: boolean): void {
    PaperSound.playRoundSettlement(won);
    const anchors = this.getAnchors();

    // Dual side confetti cannons on Canvas
    const colors = won
      ? [PALETTE.red, PALETTE.mint, PALETTE.card, PALETTE.blue]
      : [PALETTE.blue, PALETTE.ink, PALETTE.card, PALETTE.mint];

    this.canvas.emitCardstockBurst(anchors.width * 0.14, anchors.height * 0.72, won ? 36 : 20, {
      speedMin: 420,
      speedMax: 980,
      baseAngle: -Math.PI * 0.34,
      spreadAngle: 0.72,
      colors,
      includeSuits: true,
      sizeMin: 10,
      sizeMax: 22,
      lifeMin: 0.9,
      lifeMax: 1.6,
    });
    this.canvas.emitCardstockBurst(anchors.width * 0.86, anchors.height * 0.72, won ? 36 : 20, {
      speedMin: 420,
      speedMax: 980,
      baseAngle: -Math.PI * 0.66,
      spreadAngle: 0.72,
      colors,
      includeSuits: true,
      sizeMin: 10,
      sizeMax: 22,
      lifeMin: 0.9,
      lifeMax: 1.6,
    });
    this.wakeLoop();

    // Slanted P5 settlement stamp cleanly above #result-panel
    const stamp = document.createElement("div");
    stamp.className = "vfx-result-stamp";
    stamp.innerHTML = buildRansomMarkup(
      won
        ? [
            { text: "VICTORY!", tone: "red", tilt: -5, scale: 1.12, mono: true },
            { text: "·", tone: "mint", tilt: 4, scale: 0.85 },
            { text: "大获全胜", tone: "card", tilt: 4 },
          ]
        : [
            { text: "DEFEAT", tone: "ink", tilt: -4, mono: true },
            { text: "·", tone: "red", tilt: 4, scale: 0.85 },
            { text: "惜败收官", tone: "blue", tilt: 4 },
          ],
    );
    this.mountNode(this.stampLayer, stamp, 1650, 1450);
  }

  /* --------------------------------------------------------------------------
     Interactive Table Props: Paper-Cut Egg Throw (free) & Cappuccino Pour (10)
     -------------------------------------------------------------------------- */
  playPropThrow(prop: TablePropKind, fromSide: VfxSeatSide, toSide: VfxSeatSide): void {
    const anchors = this.getAnchors();
    const fromPt = anchors.seats[fromSide];
    const toPt = anchors.seats[toSide];
    const sx = fromPt.bustCenterX;
    const sy = fromPt.bustCenterY;
    const tx = toPt.bustCenterX;
    const ty = toPt.bustCenterY;
    const reduced = this.reduced.matches;

    if (prop === "egg") {
      const flightMs = reduced ? 120 : 410;
      PaperSound.play("prop_egg_throw", { seat: fromSide });

      if (!reduced) {
        const egg = document.createElement("div");
        egg.className = "vfx-prop-fly vfx-prop-egg";
        egg.innerHTML = `
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <path d="M32 7C21 7 14 23 14 37.5C14 49 21.5 56 32 56C42.5 56 50 49 50 37.5C50 23 43 7 32 7Z" fill="#FDF8EB" stroke="#1B1C1E" stroke-width="3.2" stroke-linejoin="round"/>
            <path d="M32 12C25.2 13.4 20.5 24 20.3 36.2C20.2 42.5 22.8 47.4 26.8 50" fill="none" stroke="#F4D38B" stroke-width="2.8" stroke-linecap="round"/>
            <ellipse cx="26" cy="24" rx="3.4" ry="7.2" transform="rotate(-14 26 24)" fill="#FFFFFF" opacity="0.92"/>
          </svg>
        `;
        this.mountNode(this.fxLayer, egg, flightMs + 40);
        const ctrlX = (sx + tx) * 0.5;
        const ctrlY = Math.min(sy, ty) - Math.max(110, anchors.height * 0.2);
        const spinDir = tx >= sx ? 1 : -1;
        const frames: Keyframe[] = [];
        for (let i = 0; i <= 10; i += 1) {
          const t = i / 10;
          const inv = 1 - t;
          const x = inv * inv * sx + 2 * inv * t * ctrlX + t * t * tx;
          const y = inv * inv * sy + 2 * inv * t * ctrlY + t * t * ty;
          const scale = 0.78 + Math.sin(t * Math.PI) * 0.44;
          const deg = spinDir * (t * 480 - 20);
          frames.push({
            transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) rotate(${deg.toFixed(1)}deg) scale(${scale.toFixed(3)})`,
          });
        }
        egg.animate(frames, { duration: flightMs, easing: "cubic-bezier(0.22, 0.72, 0.36, 1)", fill: "forwards" });
      }

      this.schedule(flightMs, () => {
        PaperSound.play("prop_egg_splat", { seat: toSide });
        if (!reduced) {
          const dirX = tx >= sx ? 1 : -1;
          this.shake.impulse("light", dirX, 0.6);
          this.canvas.emitCardstockBurst(tx, ty, 18, {
            speedMin: 140,
            speedMax: 420,
            colors: ["#F8B62D", "#FDF8EB", "#E88D14", "#FFFFFF"],
            includeSuits: false,
            sizeMin: 5,
            sizeMax: 12,
            lifeMin: 0.36,
            lifeMax: 0.72,
          });
          this.wakeLoop();
        }

        const splat = document.createElement("div");
        splat.className = "vfx-prop-egg-splat";
        splat.style.setProperty("--ax", `${tx.toFixed(1)}px`);
        splat.style.setProperty("--ay", `${ty.toFixed(1)}px`);
        splat.innerHTML = `
          <svg class="vfx-egg-yolk-svg" viewBox="0 0 140 150" aria-hidden="true">
            <path d="M68 18C84 15 96 27 108 26C121 25 127 38 119 51C114 59 125 71 121 84C116 98 100 94 94 108C89 120 88 138 79 138C70 138 72 117 62 112C50 107 44 128 36 123C28 118 39 98 28 91C16 83 12 69 22 57C31 46 21 31 35 26C48 21 55 21 68 18Z" fill="#FDFDF8" stroke="#1B1C1E" stroke-width="3.2" stroke-linejoin="round"/>
            <circle cx="69" cy="64" r="24" fill="#F6B41E" stroke="#1B1C1E" stroke-width="3"/>
            <path d="M58 55C61 48 69 45 77 48" fill="none" stroke="#FFF4C2" stroke-width="4.5" stroke-linecap="round"/>
            <circle cx="88" cy="40" r="5" fill="#F6B41E" stroke="#1B1C1E" stroke-width="2"/>
            <circle cx="38" cy="84" r="4.5" fill="#FDFDF8" stroke="#1B1C1E" stroke-width="2"/>
          </svg>
          <svg class="vfx-prop-shell is-left" viewBox="0 0 50 42" aria-hidden="true">
            <path d="M44 18L35 26L28 19L19 29L8 21C8 10 17 4 28 5C37 6 43 11 44 18Z" fill="#FDF8EB" stroke="#1B1C1E" stroke-width="2.8" stroke-linejoin="round"/>
          </svg>
          <svg class="vfx-prop-shell is-right" viewBox="0 0 50 42" aria-hidden="true">
            <path d="M6 19L16 27L24 18L33 27L42 20C42 10 34 4 23 5C14 6 8 11 6 19Z" fill="#FDF8EB" stroke="#1B1C1E" stroke-width="2.8" stroke-linejoin="round"/>
          </svg>
        `;
        this.mountNode(this.fxLayer, splat, 1620, 1340);

        const tag = document.createElement("div");
        tag.className = "vfx-prop-tag is-egg";
        tag.style.setProperty("--ax", `${tx.toFixed(1)}px`);
        tag.style.setProperty("--ay", `${Math.max(54, ty - 68).toFixed(1)}px`);
        tag.textContent = "吃我一蛋！";
        this.mountNode(this.stampLayer, tag, 1480, 1200);
      });
      return;
    }

    // Cappuccino pour prop (10 score)
    const flightMs = reduced ? 120 : 460;
    const pourOffsetX = toSide === "right" ? -42 : 42;
    const pourX = tx + pourOffsetX;
    const pourY = Math.max(72, ty - 60);
    const tiltDeg = toSide === "right" ? 56 : -56;

    PaperSound.play("prop_cappuccino_throw", { seat: fromSide });

    const cup = document.createElement("div");
    cup.className = "vfx-prop-fly vfx-prop-cup";
    cup.innerHTML = `
      <svg viewBox="0 0 76 70" aria-hidden="true">
        <ellipse cx="34" cy="59" rx="23" ry="6" fill="#E9DFD3" stroke="#1B1C1E" stroke-width="2.8"/>
        <path d="M14 23H54L50.8 50.5C50 56 43.2 58.8 34 58.8C24.8 58.8 18 56 17.2 50.5L14 23Z" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="3" stroke-linejoin="round"/>
        <path d="M53 28.5H59.5C63.8 28.5 66.5 31.6 66.5 36C66.5 40.8 63 44.5 58 44.5H51.8" fill="none" stroke="#1B1C1E" stroke-width="3.2" stroke-linecap="round"/>
        <ellipse cx="34" cy="23.2" rx="20" ry="6" fill="#7B4625" stroke="#1B1C1E" stroke-width="2.8"/>
        <path d="M27.2 23.2C27.2 21 30.8 20.1 34 22.1C37.2 20.1 40.8 21 40.8 23.2C40.8 25.1 36.6 26.6 34 27.2C31.4 26.6 27.2 25.1 27.2 23.2Z" fill="#FAF0E2"/>
        <path d="M20 35.5H48" stroke="#C89B6E" stroke-width="3" stroke-linecap="round" opacity="0.58"/>
      </svg>
    `;
    this.mountNode(this.fxLayer, cup, flightMs + 1480, flightMs + 1220);

    if (!reduced) {
      const ctrlX = (sx + pourX) * 0.5;
      const ctrlY = Math.min(sy, pourY) - Math.max(85, anchors.height * 0.14);
      const flightFrames: Keyframe[] = [];
      for (let i = 0; i <= 8; i += 1) {
        const t = i / 8;
        const inv = 1 - t;
        const x = inv * inv * sx + 2 * inv * t * ctrlX + t * t * pourX;
        const y = inv * inv * sy + 2 * inv * t * ctrlY + t * t * pourY;
        const sc = 0.72 + t * 0.34;
        flightFrames.push({
          transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) rotate(${(t * (tiltDeg * 0.18)).toFixed(1)}deg) scale(${sc.toFixed(3)})`,
        });
      }
      cup.animate(flightFrames, { duration: flightMs, easing: "cubic-bezier(0.2, 0.82, 0.28, 1)", fill: "forwards" });
    } else {
      cup.style.transform = `translate(${pourX.toFixed(1)}px, ${pourY.toFixed(1)}px) translate(-50%, -50%) rotate(${tiltDeg}deg)`;
    }

    this.schedule(flightMs, () => {
      PaperSound.play("prop_cappuccino_pour", { seat: toSide });
      if (!reduced) {
        cup.animate(
          [
            {
              transform: `translate(${pourX.toFixed(1)}px, ${pourY.toFixed(1)}px) translate(-50%, -50%) rotate(${(tiltDeg * 0.18).toFixed(1)}deg) scale(1.06)`,
            },
            {
              transform: `translate(${pourX.toFixed(1)}px, ${(pourY + 4).toFixed(1)}px) translate(-50%, -50%) rotate(${tiltDeg}deg) scale(1.1)`,
              offset: 0.2,
            },
            {
              transform: `translate(${pourX.toFixed(1)}px, ${(pourY + 6).toFixed(1)}px) translate(-50%, -50%) rotate(${tiltDeg}deg) scale(1.08)`,
              offset: 0.78,
            },
            {
              transform: `translate(${pourX.toFixed(1)}px, ${(pourY - 12).toFixed(1)}px) translate(-50%, -50%) rotate(0deg) scale(0.86)`,
            },
          ],
          { duration: 1320, easing: "ease-in-out", fill: "forwards" },
        );

        this.canvas.emitCardstockBurst(tx, ty - 6, 16, {
          speedMin: 80,
          speedMax: 240,
          colors: ["#F8EFE1", "#C6905A", "#7B4625", "#FFFDF9"],
          includeSuits: false,
          sizeMin: 5,
          sizeMax: 11,
          lifeMin: 0.45,
          lifeMax: 0.85,
        });
        this.wakeLoop();
      }

      const pour = document.createElement("div");
      pour.className = `vfx-prop-cappuccino-pour${toSide === "right" ? " is-from-left" : " is-from-right"}`;
      pour.style.setProperty("--ax", `${tx.toFixed(1)}px`);
      pour.style.setProperty("--ay", `${ty.toFixed(1)}px`);
      pour.innerHTML = `
        <svg class="vfx-pour-stream-svg" viewBox="0 0 140 150" aria-hidden="true">
          <path class="vfx-coffee-stream" d="M98 16Q76 42 70 86" fill="none" stroke="#6B3A1D" stroke-width="11" stroke-linecap="round"/>
          <path class="vfx-coffee-stream-hi" d="M97 16Q77 42 71 84" fill="none" stroke="#D9A875" stroke-width="4" stroke-linecap="round"/>
          <path class="vfx-foam-cloud" d="M36 96C34 82 47 74 59 78C65 69 81 70 86 80C99 77 110 87 106 99C113 108 103 121 90 118C83 126 65 127 57 119C43 122 30 110 36 96Z" fill="#FAF0E2" stroke="#1B1C1E" stroke-width="3" stroke-linejoin="round"/>
          <path d="M53 96C58 90 66 91 70 96C74 91 82 90 87 96" fill="none" stroke="#8C532C" stroke-width="3.2" stroke-linecap="round"/>
          <path class="vfx-steam-line" d="M48 64C44 54 52 46 47 36M72 60C68 50 76 42 71 32M92 64C88 54 96 46 91 36" fill="none" stroke="#FFFDF9" stroke-width="3.4" stroke-linecap="round"/>
        </svg>
      `;
      this.mountNode(this.fxLayer, pour, 1520, 1260);

      const tag = document.createElement("div");
      tag.className = "vfx-prop-tag is-cappuccino";
      tag.style.setProperty("--ax", `${tx.toFixed(1)}px`);
      tag.style.setProperty("--ay", `${Math.max(54, ty - 76).toFixed(1)}px`);
      tag.textContent = "请喝卡布奇诺！";
      this.mountNode(this.stampLayer, tag, 1620, 1340);
    });
  }

  /* --------------------------------------------------------------------------
     Shop Tactical Items VFX: 战争迷雾 / 大运 / 张雪峰 / 捣蛋鬼
     -------------------------------------------------------------------------- */
  playTacticalItem(
    item: TacticalItemId,
    fromSide: VfxSeatSide,
    toSide: VfxSeatSide,
    meta?: { readonly affectedCount?: number; readonly durationTurns?: number },
  ): void {
    const anchors = this.getAnchors();
    const fromPt = anchors.seats[fromSide];
    const toPt = anchors.seats[toSide];
    const sx = fromPt.bustCenterX;
    const sy = fromPt.bustCenterY;
    const tx = toSide === "player" ? anchors.centerX : toPt.bustCenterX;
    const ty = toSide === "player" ? anchors.height * 0.78 : toPt.bustCenterY;
    const reduced = this.reduced.matches;

    if (item === "fog_of_war") {
      PaperSound.play("item_fog", { seat: toSide });
      const cloud = document.createElement("div");
      cloud.className = "vfx-tactical-fog";
      cloud.style.setProperty("--ax", `${tx.toFixed(1)}px`);
      cloud.style.setProperty("--ay", `${ty.toFixed(1)}px`);
      cloud.innerHTML = `
        <svg viewBox="0 0 260 170" aria-hidden="true">
          <path class="vfx-fog-bank back" d="M24 116C12 88 38 64 66 74C82 44 128 38 152 62C184 48 228 66 232 98C252 114 238 148 206 146C184 162 138 164 114 148C80 162 34 150 24 116Z" fill="#516881" stroke="#1B1C1E" stroke-width="3.5" stroke-linejoin="round"/>
          <path class="vfx-fog-bank mid" d="M46 122C38 100 58 84 82 90C98 68 136 66 154 84C180 76 210 88 212 110C224 122 212 142 188 140C168 152 130 152 108 140C80 150 52 140 46 122Z" fill="#A8CBBF" stroke="#1B1C1E" stroke-width="3" stroke-linejoin="round"/>
          <text x="86" y="106" font-size="38" font-weight="1000" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="2" transform="rotate(-10 86 106)">?</text>
          <text x="150" y="96" font-size="44" font-weight="1000" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="2" transform="rotate(11 150 96)">?</text>
          <text x="196" y="124" font-size="30" font-weight="1000" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="1.8" transform="rotate(-7 196 124)">?</text>
        </svg>
      `;
      this.mountNode(this.fxLayer, cloud, 2100, 1780);
      if (!reduced) {
        this.canvas.emitCardstockBurst(tx, ty, 24, {
          speedMin: 60,
          speedMax: 210,
          colors: ["#516881", "#8FB5A9", "#D7E4E0", "#FDFDFB"],
          includeSuits: false,
          sizeMin: 8,
          sizeMax: 18,
          lifeMin: 0.6,
          lifeMax: 1.15,
        });
        this.wakeLoop();
      }
      const tag = document.createElement("div");
      tag.className = "vfx-prop-tag is-fog";
      tag.style.setProperty("--ax", `${tx.toFixed(1)}px`);
      tag.style.setProperty("--ay", `${Math.max(66, ty - 78).toFixed(1)}px`);
      tag.textContent = `战争迷雾 · ${meta?.durationTurns ?? 3} 回合！`;
      this.mountNode(this.stampLayer, tag, 1850, 1520);
      return;
    }

    if (item === "dayun_truck") {
      PaperSound.play("item_dayun", { seat: toSide });
      const fromLeft = toSide === "right" || (toSide === "player" && fromSide === "left");
      const startX = fromLeft ? -180 : anchors.width + 180;
      const endX = fromLeft ? anchors.width + 200 : -200;
      const impactDelay = reduced ? 90 : 360;

      if (!reduced) {
        const truck = document.createElement("div");
        truck.className = `vfx-tactical-truck${fromLeft ? "" : " is-rtl"}`;
        truck.style.setProperty("--ty", `${ty.toFixed(1)}px`);
        truck.innerHTML = `
          <svg viewBox="0 0 240 120" aria-hidden="true">
            <g class="vfx-truck-speedlines" stroke="#E14E3B" stroke-width="4" stroke-linecap="round">
              <line x1="2" y1="36" x2="28" y2="36"/><line x1="10" y1="56" x2="34" y2="56"/><line x1="4" y1="76" x2="24" y2="76"/>
            </g>
            <rect x="26" y="18" width="122" height="68" rx="6" fill="#294E8F" stroke="#1B1C1E" stroke-width="4"/>
            <rect x="35" y="27" width="104" height="36" rx="4" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="2.5"/>
            <text x="87" y="53" text-anchor="middle" font-size="25" font-weight="1000" fill="#E14E3B">大运重卡</text>
            <path d="M148 30H194L222 56V86H148Z" fill="#E14E3B" stroke="#1B1C1E" stroke-width="4" stroke-linejoin="round"/>
            <path d="M158 38H188L209 56H158Z" fill="#A8CBBF" stroke="#1B1C1E" stroke-width="2.6"/>
            <rect x="214" y="65" width="14" height="12" rx="3" fill="#FFE066" stroke="#1B1C1E" stroke-width="2.4"/>
            <polygon points="228,64 240,56 240,86 228,78" fill="#FFE066" opacity="0.58"/>
            <rect x="22" y="82" width="204" height="10" rx="3" fill="#1B1C1E"/>
            <circle cx="64" cy="96" r="16" fill="#1B1C1E" stroke="#FDFDFB" stroke-width="3"/><circle cx="64" cy="96" r="6" fill="#FDFDFB"/>
            <circle cx="116" cy="96" r="16" fill="#1B1C1E" stroke="#FDFDFB" stroke-width="3"/><circle cx="116" cy="96" r="6" fill="#FDFDFB"/>
            <circle cx="188" cy="96" r="16" fill="#1B1C1E" stroke="#FDFDFB" stroke-width="3"/><circle cx="188" cy="96" r="6" fill="#FDFDFB"/>
          </svg>
        `;
        this.mountNode(this.fxLayer, truck, 1120, 920);
        const dirScale = fromLeft ? 1 : -1;
        truck.animate(
          [
            { transform: `translate(${startX.toFixed(1)}px, ${ty.toFixed(1)}px) translate(-50%, -50%) scaleX(${dirScale}) scale(0.92)` },
            { transform: `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) translate(-50%, -50%) scaleX(${dirScale}) scale(1.12)`, offset: 0.38 },
            { transform: `translate(${(tx + (fromLeft ? 34 : -34)).toFixed(1)}px, ${(ty - 8).toFixed(1)}px) translate(-50%, -50%) scaleX(${dirScale}) rotate(${fromLeft ? -4 : 4}deg) scale(1.06)`, offset: 0.5 },
            { transform: `translate(${endX.toFixed(1)}px, ${ty.toFixed(1)}px) translate(-50%, -50%) scaleX(${dirScale}) scale(0.95)` },
          ],
          { duration: 960, easing: "cubic-bezier(0.24, 0.8, 0.3, 1)", fill: "forwards" },
        );
      }

      this.schedule(impactDelay, () => {
        if (!reduced) {
          this.shake.impulse("heavy", fromLeft ? 1 : -1, 1.0);
          this.triggerImpactHitStop(45, "bomb", () => {});
          this.canvas.emitCardstockBurst(tx, ty, 32, {
            speedMin: 180,
            speedMax: 520,
            colors: ["#E14E3B", "#1B1C1E", "#FFE066", "#FDFDFB", "#294E8F"],
            includeSuits: true,
            sizeMin: 7,
            sizeMax: 16,
            lifeMin: 0.45,
            lifeMax: 0.9,
          });
          this.wakeLoop();
        }
        const crash = document.createElement("div");
        crash.className = "vfx-tactical-crash";
        crash.style.setProperty("--ax", `${tx.toFixed(1)}px`);
        crash.style.setProperty("--ay", `${ty.toFixed(1)}px`);
        crash.innerHTML = `
          <svg viewBox="0 0 180 180" aria-hidden="true">
            <polygon points="90,8 108,52 156,28 134,74 176,94 128,112 152,158 104,136 86,174 70,130 22,152 46,106 8,86 54,70 30,24 76,48" fill="#E14E3B" stroke="#1B1C1E" stroke-width="4" stroke-linejoin="round"/>
            <text x="90" y="101" text-anchor="middle" font-size="30" font-weight="1000" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="1.5">濒死</text>
          </svg>
        `;
        this.mountNode(this.fxLayer, crash, 1380, 1100);

        const tag = document.createElement("div");
        tag.className = "vfx-prop-tag is-dayun";
        tag.style.setProperty("--ax", `${tx.toFixed(1)}px`);
        tag.style.setProperty("--ay", `${Math.max(66, ty - 84).toFixed(1)}px`);
        const cnt = meta?.affectedCount ? `撞倒 ${meta.affectedCount} 张牌` : "50% 手牌";
        tag.textContent = `大运撞击 · ${cnt}濒死！`;
        this.mountNode(this.stampLayer, tag, 1950, 1600);
      });
      return;
    }

    if (item === "zhang_xuefeng") {
      PaperSound.play("item_zhang_xuefeng", { seat: toSide });
      if (!reduced) {
        this.shake.impulse("medium", 0, 0.85);
        this.triggerImpactHitStop(42, "bomb", () => {});
        this.canvas.emitCardstockBurst(tx, ty, 22, {
          speedMin: 140,
          speedMax: 380,
          colors: ["#D9362E", "#1B1C1E", "#FDFDFB", "#F6C945"],
          includeSuits: false,
          sizeMin: 6,
          sizeMax: 14,
          lifeMin: 0.4,
          lifeMax: 0.8,
        });
        this.wakeLoop();
      }
      const badge = document.createElement("div");
      badge.className = "vfx-tactical-zxf";
      badge.style.setProperty("--ax", `${tx.toFixed(1)}px`);
      badge.style.setProperty("--ay", `${ty.toFixed(1)}px`);
      badge.innerHTML = `
        <svg viewBox="0 0 210 150" aria-hidden="true">
          <path d="M18 58H58V94H18Z" fill="#294E8F" stroke="#1B1C1E" stroke-width="4"/>
          <path d="M52 52L134 14V136L52 98Z" fill="#D9362E" stroke="#1B1C1E" stroke-width="4" stroke-linejoin="round"/>
          <path d="M62 62L122 34V116L62 88Z" fill="#FDFDFB"/>
          <path d="M26 94H48L58 134H34Z" fill="#1B1C1E"/>
          <path d="M148 34L194 14L176 52Z" fill="#E14E3B" stroke="#1B1C1E" stroke-width="2.5"/>
          <path d="M150 74L202 74L184 94Z" fill="#E14E3B" stroke="#1B1C1E" stroke-width="2.5"/>
          <path d="M146 112L190 136L164 138Z" fill="#E14E3B" stroke="#1B1C1E" stroke-width="2.5"/>
          <rect x="64" y="56" width="56" height="36" rx="6" fill="#1B1C1E"/>
          <text x="92" y="81" text-anchor="middle" font-size="22" font-weight="1000" fill="#FFE066">10s</text>
        </svg>
      `;
      this.mountNode(this.fxLayer, badge, 1700, 1400);

      const tag = document.createElement("div");
      tag.className = "vfx-prop-tag is-zxf";
      tag.style.setProperty("--ax", `${tx.toFixed(1)}px`);
      tag.style.setProperty("--ay", `${Math.max(66, ty - 84).toFixed(1)}px`);
      tag.textContent = "张雪峰点名 · 有牌必接 10 秒！";
      this.mountNode(this.stampLayer, tag, 2000, 1650);
      return;
    }

    // item === "troublemaker"
    PaperSound.play("item_troublemaker", { seat: toSide });
    const flightMs = reduced ? 90 : 380;
    if (!reduced) {
      const imp = document.createElement("div");
      imp.className = "vfx-prop-fly vfx-tactical-imp";
      imp.innerHTML = `
        <svg viewBox="0 0 84 84" aria-hidden="true">
          <circle cx="42" cy="46" r="24" fill="#294E8F" stroke="#1B1C1E" stroke-width="3.4"/>
          <path d="M12 34Q26 6 42 26Q58 6 72 34L58 42Q42 28 26 42Z" fill="#E14E3B" stroke="#1B1C1E" stroke-width="3.2" stroke-linejoin="round"/>
          <circle cx="12" cy="34" r="5.5" fill="#A8CBBF" stroke="#1B1C1E" stroke-width="2.4"/>
          <circle cx="42" cy="14" r="6" fill="#FFE066" stroke="#1B1C1E" stroke-width="2.4"/>
          <circle cx="72" cy="34" r="5.5" fill="#A8CBBF" stroke="#1B1C1E" stroke-width="2.4"/>
          <path d="M31 46L39 51L31 55M53 46L45 51L53 55" fill="none" stroke="#FDFDFB" stroke-width="3.2" stroke-linecap="round"/>
          <path d="M31 61Q42 69 53 61" fill="none" stroke="#FFE066" stroke-width="3.2" stroke-linecap="round"/>
        </svg>
      `;
      this.mountNode(this.fxLayer, imp, flightMs + 80);
      const ctrlX = (sx + tx) * 0.5;
      const ctrlY = Math.min(sy, ty) - Math.max(115, anchors.height * 0.18);
      const frames: Keyframe[] = [];
      for (let i = 0; i <= 10; i += 1) {
        const t = i / 10;
        const inv = 1 - t;
        const x = inv * inv * sx + 2 * inv * t * ctrlX + t * t * tx;
        const y = inv * inv * sy + 2 * inv * t * ctrlY + t * t * ty;
        const deg = t * 540;
        const sc = 0.8 + Math.sin(t * Math.PI) * 0.45;
        frames.push({
          transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) rotate(${deg.toFixed(1)}deg) scale(${sc.toFixed(3)})`,
        });
      }
      imp.animate(frames, { duration: flightMs, easing: "cubic-bezier(0.22, 0.72, 0.36, 1)", fill: "forwards" });
    }

    this.schedule(flightMs, () => {
      if (!reduced) {
        this.shake.impulse("light", 1, 0.75);
        this.canvas.emitCardstockBurst(tx, ty, 28, {
          speedMin: 130,
          speedMax: 390,
          colors: ["#E14E3B", "#294E8F", "#A8CBBF", "#FFE066", "#FDFDFB"],
          includeSuits: true,
          sizeMin: 7,
          sizeMax: 14,
          lifeMin: 0.45,
          lifeMax: 0.9,
        });
        this.wakeLoop();
      }
      const swirl = document.createElement("div");
      swirl.className = "vfx-tactical-swirl";
      swirl.style.setProperty("--ax", `${tx.toFixed(1)}px`);
      swirl.style.setProperty("--ay", `${ty.toFixed(1)}px`);
      swirl.innerHTML = `
        <svg viewBox="0 0 180 180" aria-hidden="true">
          <path d="M34 86A56 56 0 0 1 136 52" fill="none" stroke="#294E8F" stroke-width="10" stroke-linecap="round"/>
          <polygon points="124,28 156,56 116,66" fill="#294E8F"/>
          <path d="M146 94A56 56 0 0 1 44 128" fill="none" stroke="#E14E3B" stroke-width="10" stroke-linecap="round"/>
          <polygon points="56,152 24,124 64,114" fill="#E14E3B"/>
          <rect x="66" y="60" width="38" height="54" rx="5" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="3" transform="rotate(-18 85 87)"/>
          <rect x="78" y="64" width="38" height="54" rx="5" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="3" transform="rotate(20 97 91)"/>
        </svg>
      `;
      this.mountNode(this.fxLayer, swirl, 1450, 1180);

      const tag = document.createElement("div");
      tag.className = "vfx-prop-tag is-troublemaker";
      tag.style.setProperty("--ax", `${tx.toFixed(1)}px`);
      tag.style.setProperty("--ay", `${Math.max(66, ty - 84).toFixed(1)}px`);
      tag.textContent = `捣蛋鬼 · 手牌随机打乱 ${meta?.durationTurns ?? 4} 回合！`;
      this.mountNode(this.stampLayer, tag, 1900, 1550);
    });
  }

  playFogPlayFailed(side: VfxSeatSide): void {
    const anchors = this.getAnchors();
    const tx = side === "player" ? anchors.centerX : anchors.seats[side].bustCenterX;
    const ty = side === "player" ? anchors.height * 0.68 : anchors.seats[side].bustCenterY;
    PaperSound.play("item_fog_miss", { seat: side });
    if (!this.reduced.matches) {
      this.shake.impulse("light", 0, 0.55);
      this.canvas.emitCardstockBurst(tx, ty, 16, {
        speedMin: 80,
        speedMax: 240,
        colors: ["#516881", "#A8CBBF", "#FDFDFB"],
        includeSuits: false,
        sizeMin: 7,
        sizeMax: 15,
        lifeMin: 0.4,
        lifeMax: 0.78,
      });
      this.wakeLoop();
    }
    const tag = document.createElement("div");
    tag.className = "vfx-prop-tag is-fog-miss";
    tag.style.setProperty("--ax", `${tx.toFixed(1)}px`);
    tag.style.setProperty("--ay", `${Math.max(64, ty - 48).toFixed(1)}px`);
    tag.textContent = "迷雾盲出失手 · 浪费本回合！";
    this.mountNode(this.stampLayer, tag, 1750, 1420);
  }

  playZhangXuefengElimination(side: VfxSeatSide, victimLabel: string): void {
    const anchors = this.getAnchors();
    const tx = anchors.centerX;
    const ty = anchors.centerY;
    PaperSound.play("item_zxf_eliminate", { seat: side });
    if (!this.reduced.matches) {
      this.shake.impulse("heavy", 0, 1.15);
      this.triggerImpactHitStop(70, "rocket", () => {});
      this.canvas.emitCardstockBurst(tx, ty, 42, {
        speedMin: 180,
        speedMax: 560,
        colors: ["#D9362E", "#1B1C1E", "#FFE066", "#FDFDFB"],
        includeSuits: true,
        sizeMin: 8,
        sizeMax: 18,
        lifeMin: 0.55,
        lifeMax: 1.05,
      });
      this.wakeLoop();
    }
    const verdict = document.createElement("div");
    verdict.className = "vfx-zxf-verdict";
    verdict.style.setProperty("--ax", `${tx.toFixed(1)}px`);
    verdict.style.setProperty("--ay", `${ty.toFixed(1)}px`);
    verdict.innerHTML = `
      <span class="vfx-zxf-verdict-kicker">ZHANG XUEFENG · INSTANT KO</span>
      <strong>${victimLabel} 能出未出 · 直接淘汰！</strong>
    `;
    this.mountNode(this.stampLayer, verdict, 2400, 2000);
  }

  /* --------------------------------------------------------------------------
     UNO Mode VFX: Draw Pile Flight, Action Stamping, Bomb-Pass Penalty
     -------------------------------------------------------------------------- */
  playUnoDrawFlight(
    toSide: VfxSeatSide,
    count: number,
    reason: "pass" | "penalty" | "bomb_penalty" | "fog_miss",
    sourceRect?: DOMRect | null,
  ): void {
    const anchors = this.getAnchors();
    const reduced = this.reduced.matches;
    const sx = sourceRect
      ? sourceRect.left + sourceRect.width * 0.5
      : anchors.centerX;
    const sy = sourceRect
      ? sourceRect.top + sourceRect.height * 0.5
      : anchors.mat.top + anchors.mat.height * 0.24;
    const tx =
      toSide === "player"
        ? anchors.handBand.centerX
        : anchors.seats[toSide].cardAnchorX;
    const ty =
      toSide === "player"
        ? anchors.handBand.centerY
        : anchors.seats[toSide].cardAnchorY;

    const visualCards = Math.min(Math.max(1, count), 6);
    const unoPalette = ["#D63B2F", "#E7A814", "#2457B2", "#1E8855"];
    if (!reduced) {
      for (let i = 0; i < visualCards; i += 1) {
        const delay = i * 75;
        this.schedule(delay, () => {
          const cardEl = document.createElement("div");
          cardEl.className = "vfx-uno-fly-card";
          cardEl.style.setProperty("--uno-bg", unoPalette[i % unoPalette.length]!);
          cardEl.innerHTML = `<span>UNO</span>`;
          this.mountNode(this.fxLayer, cardEl, 520, 420);

          const ctrlX = (sx + tx) * 0.5 + (i - (visualCards - 1) / 2) * 28;
          const ctrlY = Math.min(sy, ty) - Math.max(60, anchors.height * 0.1);
          const frames: Keyframe[] = [];
          for (let step = 0; step <= 8; step += 1) {
            const t = step / 8;
            const inv = 1 - t;
            const x = inv * inv * sx + 2 * inv * t * ctrlX + t * t * tx;
            const y = inv * inv * sy + 2 * inv * t * ctrlY + t * t * ty;
            const rot = -18 + t * (toSide === "left" ? -16 : toSide === "right" ? 16 : 22);
            const sc = 0.72 + Math.sin(t * Math.PI) * 0.34;
            frames.push({
              transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) rotate(${rot.toFixed(1)}deg) scale(${sc.toFixed(3)})`,
            });
          }
          cardEl.animate(frames, {
            duration: 390,
            easing: "cubic-bezier(0.22, 0.78, 0.32, 1)",
            fill: "forwards",
          });
        });
      }
      if (reason === "penalty" || reason === "bomb_penalty") {
        this.schedule(240, () => {
          this.shake.impulse("light", toSide === "left" ? -1 : 1, 0.75);
          this.canvas.emitCardstockBurst(tx, ty, 20, {
            speedMin: 110,
            speedMax: 320,
            colors: unoPalette,
            includeSuits: false,
            sizeMin: 7,
            sizeMax: 14,
            lifeMin: 0.4,
            lifeMax: 0.8,
          });
          this.wakeLoop();
        });
      }
    }
  }

  playUnoReverse(
    side: VfxSeatSide,
    color: Exclude<UnoColor, "wild">,
    direction: 1 | -1,
  ): void {
    PaperSound.playUnoReverse(side, direction);
    const anchors = this.getAnchors();
    const isCcw = direction === 1;
    const themeMap: Record<
      Exclude<UnoColor, "wild">,
      { readonly main: string; readonly dark: string; readonly ink: string; readonly particles: readonly string[] }
    > = {
      red: { main: "#D63B2F", dark: "#8E1F18", ink: "#FDFDFB", particles: ["#D63B2F", "#FFE88A", "#FDFDFB"] },
      yellow: { main: "#E7A814", dark: "#996A04", ink: "#1B1C1E", particles: ["#E7A814", "#FDFDFB", "#1B1C1E"] },
      blue: { main: "#2457B2", dark: "#153673", ink: "#FDFDFB", particles: ["#2457B2", "#A4C9B8", "#FDFDFB"] },
      green: { main: "#1E8855", dark: "#105534", ink: "#FDFDFB", particles: ["#1E8855", "#A4C9B8", "#FDFDFB"] },
    };
    const palette = themeMap[color];
    const colorZh = color === "red" ? "红" : color === "yellow" ? "黄" : color === "blue" ? "蓝" : "绿";
    const dirLabel = isCcw ? "逆时针 ↺" : "顺时针 ↻";

    // Bespoke Origami Double-Ribbon Paper Vortex + Spinning UNO Reverse Diamond
    const vortex = document.createElement("div");
    vortex.className = `vfx-uno-reverse-vortex${isCcw ? " is-ccw" : " is-cw"}`;
    vortex.style.setProperty("--ax", `${anchors.centerX}px`);
    vortex.style.setProperty("--ay", `${anchors.centerY}px`);
    vortex.innerHTML = `
      <svg class="vfx-uno-rev-ribbons" viewBox="0 0 280 280" aria-hidden="true">
        <g ${isCcw ? "" : 'transform="translate(280 0) scale(-1 1)"'}>
          <path d="M236 124A98 98 0 0 0 70 68L54 44L42 108L108 102L91 84A70 70 0 0 1 208 126Z" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="4" stroke-linejoin="round"/>
          <path d="M230 124A92 92 0 0 0 74 72L61 54L51 101L98 97L85 83A74 74 0 0 1 211 126Z" fill="${palette.main}" stroke="${palette.dark}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M219 124A82 82 0 0 0 80 78" fill="none" stroke="#FDFDFB" stroke-width="2.4" stroke-dasharray="7 6" stroke-linecap="round" opacity=".88"/>
          <path d="M44 156A98 98 0 0 0 210 212L226 236L238 172L172 178L189 196A70 70 0 0 1 72 154Z" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="4" stroke-linejoin="round"/>
          <path d="M50 156A92 92 0 0 0 206 208L219 226L229 179L182 183L195 197A74 74 0 0 1 69 154Z" fill="${palette.main}" stroke="${palette.dark}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M61 156A82 82 0 0 0 200 202" fill="none" stroke="#FDFDFB" stroke-width="2.4" stroke-dasharray="7 6" stroke-linecap="round" opacity=".88"/>
        </g>
        <g class="vfx-uno-rev-diamond">
          <rect x="103" y="103" width="74" height="74" rx="14" transform="rotate(45 140 140)" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="4"/>
          <rect x="109" y="109" width="62" height="62" rx="10" transform="rotate(45 140 140)" fill="${palette.main}" stroke="${palette.dark}" stroke-width="2"/>
          <g transform="translate(140 140) rotate(-22)">
            <path d="M-20 -7L5 -26V-14H20V-1H5V11Z" fill="${palette.ink}"/>
            <path d="M20 7L-5 26V14H-20V1H-5V-11Z" fill="${palette.ink}"/>
          </g>
        </g>
      </svg>
    `;
    this.mountNode(this.fxLayer, vortex, 1080, 860);

    if (!this.reduced.matches) {
      this.kickShake("light", isCcw ? -1 : 1, 0.7);
      this.canvas.emitCardstockBurst(anchors.centerX, anchors.centerY, 26, {
        speedMin: 150,
        speedMax: 440,
        colors: palette.particles,
        includeSuits: true,
        sizeMin: 7,
        sizeMax: 15,
        lifeMin: 0.45,
        lifeMax: 0.9,
      });
      this.wakeLoop();
    }

    const tag = document.createElement("div");
    tag.className = `vfx-prop-tag vfx-uno-stamp is-uno-${color} is-heavy`;
    tag.style.setProperty("--ax", `${anchors.centerX}px`);
    tag.style.setProperty("--ay", `${Math.max(66, anchors.centerY - anchors.mat.height * 0.24)}px`);
    tag.textContent = `${colorZh}反转 · ${dirLabel}`;
    this.mountNode(this.stampLayer, tag, 1620, 1320);
  }

  playUnoActionCue(
    text: string,
    side: VfxSeatSide,
    color: UnoColor = "wild",
    heavy = false,
  ): void {
    const anchors = this.getAnchors();
    const tx = anchors.centerX;
    const ty = anchors.centerY - anchors.mat.height * 0.14;
    const colorMap: Record<UnoColor, readonly string[]> = {
      red: ["#D63B2F", "#FDFDFB", "#1B1C1E"],
      yellow: ["#E7A814", "#FDFDFB", "#1B1C1E"],
      blue: ["#2457B2", "#FDFDFB", "#A4C9B8"],
      green: ["#1E8855", "#FDFDFB", "#A4C9B8"],
      wild: ["#D63B2F", "#E7A814", "#2457B2", "#1E8855", "#1B1C1E"],
    };
    if (!this.reduced.matches) {
      this.shake.impulse(heavy ? "medium" : "light", side === "left" ? -1 : 1, heavy ? 0.9 : 0.55);
      this.canvas.emitCardstockBurst(tx, ty, heavy ? 28 : 16, {
        speedMin: heavy ? 160 : 100,
        speedMax: heavy ? 460 : 280,
        colors: colorMap[color],
        includeSuits: false,
        sizeMin: 7,
        sizeMax: 15,
        lifeMin: 0.4,
        lifeMax: 0.85,
      });
      this.wakeLoop();
    }
    const tag = document.createElement("div");
    tag.className = `vfx-prop-tag vfx-uno-stamp is-uno-${color}${heavy ? " is-heavy" : ""}`;
    tag.style.setProperty("--ax", `${tx.toFixed(1)}px`);
    tag.style.setProperty("--ay", `${Math.max(66, ty).toFixed(1)}px`);
    tag.textContent = text;
    this.mountNode(this.stampLayer, tag, heavy ? 1850 : 1450, heavy ? 1520 : 1180);
  }

  /* --------------------------------------------------------------------------
     Dispatch helper for played combos
     -------------------------------------------------------------------------- */
  playCombo(
    combo: Combo,
    cards: readonly Card[],
    side: VfxSeatSide,
    characterId: CharacterId,
    multiplier: number,
    skipBombBecauseEventHandlesIt: boolean,
  ): void {
    switch (combo.kind) {
      case "bomb":
        if (!skipBombBecauseEventHandlesIt) this.playBomb(multiplier, side);
        break;
      case "rocket":
        if (!skipBombBecauseEventHandlesIt) this.playRocket(multiplier, side);
        break;
      case "straight":
        this.playStraight(cards, "straight", characterId, side);
        break;
      case "double_straight":
        this.playStraight(cards, "double_straight", characterId, side);
        break;
      case "airplane":
      case "airplane_single":
      case "airplane_pair":
        this.playAirplane(combo.kind, side);
        break;
      case "four_two_singles":
      case "four_two_pairs":
        this.playFourWithTwo(side);
        break;
      default:
        break;
    }
  }

  /* --------------------------------------------------------------------------
     100% Zero-Leak Cleanup (Called on Motion.interrupt(), rematch, returnToSelect)
     -------------------------------------------------------------------------- */
  interrupt(): void {
    for (const id of this.timers) {
      clearTimeout(id);
    }
    this.timers.clear();

    if (this.rafId !== 0) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }

    for (const node of [...this.managedNodes]) {
      node.remove();
    }
    this.managedNodes.clear();
    this.activeCutIn = null;
    this.activePassBySide = {};

    this.tableLayer.replaceChildren();
    this.fxLayer.replaceChildren();
    this.cutInLayer.replaceChildren();
    this.stampLayer.replaceChildren();
    this.impactEl.classList.remove("is-active");
    this.impactEl.replaceChildren();
    this.multiplierEl.classList.remove("vfx-mult-hit");

    this.shake.reset();
    this.canvas.clear();
  }
}
