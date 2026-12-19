import type { Card } from "@skill-poker/game-core";
import { createCardElement } from "./cards.js";

export interface CardPose {
  x: number;
  y: number;
  size: number;
  angle: number;
  flip: number;
  lift: number;
  alpha: number;
}

export type CardZone = "discard" | "left" | "right" | "stock" | "played" | "hand";
export type FlightMode = "arc" | "slam" | "domino" | "heavy";

interface FlightPath {
  readonly from: CardPose;
  readonly start: number;
  readonly duration: number;
  readonly arc: number;
  readonly peak: number;
  readonly mode: FlightMode;
  readonly via: { readonly x: number } | null;
}

export interface AnimatedCard {
  card: Card;
  readonly id: string;
  readonly element: HTMLButtonElement;
  readonly face: HTMLElement;
  readonly back: HTMLElement;
  zone: CardZone;
  pose: CardPose;
  velocity: CardPose;
  target: CardPose;
  path: FlightPath | null;
  _lastTransform?: string;
  _lastFlipMode?: number;
  _lastFlip?: number;
  _lastLiftBucket?: number;
  _lastAlpha?: number;
  _lastVisible?: boolean;
}

interface ActiveEffect {
  readonly start: number;
  readonly duration: number;
  readonly render: (progress: number) => void;
  readonly cleanup: () => void;
  finished: boolean;
}

interface ScheduledTask {
  readonly at: number;
  readonly run: () => void;
}

const AXES: readonly (keyof CardPose)[] = ["x", "y", "angle", "size", "flip", "lift", "alpha"];

function poseNearEqual(a: CardPose, b: CardPose): boolean {
  return (
    Math.abs(a.x - b.x) < 0.03 &&
    Math.abs(a.y - b.y) < 0.03 &&
    Math.abs(a.angle - b.angle) < 0.03 &&
    Math.abs(a.size - b.size) < 0.03 &&
    Math.abs(a.flip - b.flip) < 0.1 &&
    Math.abs(a.lift - b.lift) < 0.1 &&
    Math.abs(a.alpha - b.alpha) < 0.005
  );
}

export function createPose(
  x: number,
  y: number,
  size: number,
  angle = 0,
  flip = 0,
  lift = 0,
  alpha = 1,
): CardPose {
  return { x, y, size, angle, flip, lift, alpha };
}

class MotionEngine {
  private readonly reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly active = new Set<AnimatedCard>();
  private readonly effects = new Set<ActiveEffect>();
  private readonly interruptListeners = new Set<() => void>();
  private frame = 0;
  private lastTime = 0;
  private route: ScheduledTask[] = [];

  private wake(): void {
    if (!this.frame) {
      this.lastTime = performance.now();
      this.frame = requestAnimationFrame((now) => this.step(now));
    }
  }

  private paint(item: AnimatedCard): void {
    const { x, y, angle, size, flip, alpha } = item.pose;
    const style = item.element.style;

    const clampedAlpha = Math.round(Math.min(1, Math.max(0, alpha)) * 100) / 100;
    const visible = clampedAlpha >= 0.001;
    if (item._lastVisible !== visible) {
      item._lastVisible = visible;
      style.visibility = visible ? "visible" : "hidden";
    }
    if (!visible) {
      if (item._lastAlpha !== 0) {
        item._lastAlpha = 0;
        style.opacity = "0";
      }
      return;
    }

    const nextTransform = `translate(${(x - 60).toFixed(2)}px,${(y - 86).toFixed(2)}px) rotate(${angle.toFixed(2)}deg) scale(${(Math.max(0.01, size) / 120).toFixed(4)})`;
    if (item._lastTransform !== nextTransform) {
      item._lastTransform = nextTransform;
      style.transform = nextTransform;
    }

    const flipRounded = Math.round(flip * 2) / 2;
    if (item._lastFlip !== flipRounded) {
      item._lastFlip = flipRounded;
      const mode = flipRounded <= 0.25 ? 0 : flipRounded >= 179.75 ? 2 : 1;
      if (item._lastFlipMode !== mode) {
        item._lastFlipMode = mode;
        item.element.classList.toggle("is-flipping", mode === 1);
        if (mode === 0) {
          item.face.style.visibility = "";
          item.face.style.transform = "";
          item.back.style.visibility = "hidden";
          item.back.style.transform = "";
        } else if (mode === 2) {
          item.face.style.visibility = "hidden";
          item.face.style.transform = "";
          item.back.style.visibility = "";
          item.back.style.transform = "";
        } else {
          item.face.style.visibility = "";
          item.back.style.visibility = "";
        }
      }
      if (mode === 1) {
        item.face.style.transform = `rotateY(${flipRounded}deg)`;
        item.back.style.transform = `rotateY(${flipRounded - 180}deg)`;
      }
    }

    if (item._lastAlpha !== clampedAlpha) {
      item._lastAlpha = clampedAlpha;
      style.opacity = String(clampedAlpha);
    }
  }

  init(card: Card, initialPose: CardPose): AnimatedCard {
    const element = createCardElement(card, false);
    const face = element.querySelector<HTMLElement>(".face")!;
    const back = element.querySelector<HTMLElement>(".back")!;
    const item: AnimatedCard = {
      card,
      id: card.id,
      element,
      face,
      back,
      zone: "discard",
      pose: { ...initialPose },
      velocity: { x: 0, y: 0, angle: 0, size: 0, flip: 0, lift: 0, alpha: 0 },
      target: { ...initialPose },
      path: null,
    };
    this.paint(item);
    return item;
  }

  aim(item: AnimatedCard, target: CardPose): void {
    item.path = null;
    if (!this.active.has(item) && poseNearEqual(item.pose, target)) {
      item.target = target;
      return;
    }
    item.target = target;
    this.active.add(item);
    this.wake();
  }

  snap(item: AnimatedCard, pose: CardPose): void {
    item.path = null;
    item.pose = { ...pose };
    item.target = { ...pose };
    for (const axis of AXES) item.velocity[axis] = 0;
    this.active.delete(item);
    this.paint(item);
  }

  /** Inject physical velocity shock into a card without mutating its resting target pose. */
  impulse(
    item: AnimatedCard,
    vx: number,
    vy: number,
    vAngle = 0,
    vLift = 0,
    vSize = 0,
  ): void {
    if (this.reduced.matches || item.path) return;
    item.velocity.x += vx;
    item.velocity.y += vy;
    item.velocity.angle += vAngle;
    item.velocity.lift += vLift;
    item.velocity.size += vSize;
    this.active.add(item);
    this.wake();
  }

  fly(
    item: AnimatedCard,
    target: CardPose,
    duration: number,
    delay: number,
    arc: number,
    peak: number,
    mode: FlightMode = "arc",
    via: { readonly x: number } | null = null,
  ): void {
    this.aim(item, target);
    if (this.reduced.matches) return;
    item.path = {
      from: { ...item.pose },
      start: performance.now() + delay,
      duration,
      arc,
      peak,
      mode,
      via,
    };
  }

  private sample(item: AnimatedCard, now: number): void {
    const path = item.path;
    if (!path || now < path.start) return;
    const time = Math.min(1, (now - path.start) / path.duration);
    const isSlam = path.mode === "slam" || path.mode === "heavy";
    const isDomino = path.mode === "domino";
    const progress = isSlam
      ? time ** 1.65
      : isDomino
        ? 1 - (1 - time) ** 2.35
        : time * time * (3 - 2 * time);
    const bow = 4 * progress * (1 - progress);
    for (const axis of AXES) {
      const offset = item.target[axis] - path.from[axis];
      const amount = axis === "flip" ? Math.max(0, Math.min(1, (time - 0.18) / 0.56)) : progress;
      item.pose[axis] = path.from[axis] + offset * amount;
      item.velocity[axis] = 0;
    }
    item.pose.y -= bow * path.arc;
    item.pose.lift += bow * path.peak;
    item.pose.size += bow * path.peak * (path.mode === "heavy" ? 0.92 : 0.64);
    if (isDomino) {
      item.pose.angle += bow * -9;
    }
    if (path.via) {
      item.pose.x += bow * (path.via.x - (item.target.x + path.from.x) / 2);
    }
    if (time >= 1) {
      item.path = null;
      if (path.mode === "heavy") {
        item.velocity.y = 520;
        item.velocity.size = -230;
        item.velocity.lift = -120;
      } else if (path.mode === "slam") {
        item.velocity.y = 370;
        item.velocity.size = -170;
      } else if (path.mode === "domino") {
        item.velocity.y = 430;
        item.velocity.angle = -55;
        item.velocity.size = -145;
      }
    }
  }

  private spring(item: AnimatedCard, elapsed: number): void {
    let error = 0;
    const rounds = Math.ceil(elapsed / 0.008) || 1;
    const delta = elapsed / rounds;
    for (const axis of AXES) {
      let value = item.pose[axis];
      let velocity = item.velocity[axis];
      const target = item.target[axis];
      for (let tick = 0; tick < rounds; tick += 1) {
        velocity += ((target - value) * 580 - velocity * 36) * delta;
        value += velocity * delta;
      }
      if (axis === "alpha" && target === 0 && value <= 0.005) {
        value = 0;
        velocity = 0;
      }
      item.pose[axis] = value;
      item.velocity[axis] = velocity;
      error = Math.max(error, Math.abs(value - target), Math.abs(velocity) / 22);
    }
    if (error < 0.035 || this.reduced.matches) {
      Object.assign(item.pose, item.target);
      for (const axis of AXES) item.velocity[axis] = 0;
      this.active.delete(item);
    }
  }

  private step(now: number): void {
    const elapsed = Math.min(0.048, Math.max(0, now - this.lastTime) / 1000);
    this.lastTime = now;
    while (this.route.length > 0 && this.route[0]!.at <= now) {
      const next = this.route.shift();
      next?.run();
    }
    for (const item of this.active) {
      if (item.path) this.sample(item, now);
      else this.spring(item, elapsed);
      this.paint(item);
    }
    for (const item of this.effects) {
      const progress = Math.min(1, Math.max(0, (now - item.start) / item.duration));
      item.render(progress);
      if (progress === 1) {
        item.finished = true;
        this.effects.delete(item);
        item.cleanup();
      }
    }
    this.frame =
      this.active.size || this.effects.size || this.route.length
        ? requestAnimationFrame((ts) => this.step(ts))
        : 0;
  }

  after(milliseconds: number, run: () => void): void {
    this.route.push({
      at: performance.now() + (this.reduced.matches ? 0 : milliseconds),
      run,
    });
    this.route.sort((a, b) => a.at - b.at);
    this.wake();
  }

  effect(
    duration: number,
    render: (progress: number) => void,
    cleanup: () => void = () => {},
  ): () => void {
    const item: ActiveEffect = {
      start: performance.now(),
      duration: this.reduced.matches ? 1 : duration,
      render,
      cleanup,
      finished: false,
    };
    this.effects.add(item);
    this.wake();
    return () => {
      if (item.finished) return;
      item.finished = true;
      this.effects.delete(item);
      item.cleanup();
    };
  }

  onInterrupt(listener: () => void): () => void {
    this.interruptListeners.add(listener);
    return () => {
      this.interruptListeners.delete(listener);
    };
  }

  interrupt(): void {
    this.route = [];
    for (const item of this.active) item.path = null;
    for (const item of [...this.effects]) {
      if (item.finished) continue;
      item.finished = true;
      this.effects.delete(item);
      item.cleanup();
    }
    for (const listener of [...this.interruptListeners]) {
      listener();
    }
  }

  get busy(): boolean {
    return Boolean(this.frame);
  }
}

export const Motion = new MotionEngine();
