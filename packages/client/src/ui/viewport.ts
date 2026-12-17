export interface StageViewportState {
  readonly width: number;
  readonly height: number;
  readonly forcedLandscape: boolean;
  readonly compactLandscape: boolean;
}

export interface StageViewportOptions {
  readonly spectate?: boolean;
}

const MOBILE_PORTRAIT_MAX_WIDTH = 768;
const COMPACT_LANDSCAPE_MAX_HEIGHT = 520;

let orientationLockAttempted = false;
let lastSyncedWidth = -1;
let lastSyncedHeight = -1;
let lastSyncedForced = false;
let lastSyncedCompact = false;
const cachedStageRects = new WeakMap<HTMLElement, DOMRect>();

export function invalidateStageRect(stage?: HTMLElement | null): void {
  if (stage) cachedStageRects.delete(stage);
}

export function getCachedStageRect(stage: HTMLElement): DOMRect {
  let rect = cachedStageRects.get(stage);
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    rect = stage.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      cachedStageRects.set(stage, rect);
    }
  }
  return rect;
}

export function getViewportDimensions(): { readonly width: number; readonly height: number } {
  const vv = window.visualViewport;
  const width = Math.max(1, Math.round(vv?.width ?? window.innerWidth));
  const height = Math.max(1, Math.round(vv?.height ?? window.innerHeight));
  return { width, height };
}

export function isStageForcedLandscape(stage?: HTMLElement | null): boolean {
  if (document.documentElement.dataset.landscapeMode === "forced") return true;
  if (stage?.dataset.landscapeMode === "forced") return true;
  return false;
}

export function syncStageViewport(
  stage: HTMLElement,
  options?: StageViewportOptions,
): StageViewportState {
  const { width: vw, height: vh } = getViewportDimensions();
  const forcedLandscape =
    !options?.spectate &&
    !document.body.classList.contains("video-studio-body") &&
    vh > vw &&
    vw <= MOBILE_PORTRAIT_MAX_WIDTH;

  const width = forcedLandscape ? vh : vw;
  const height = forcedLandscape ? vw : vh;
  const compactLandscape = height <= COMPACT_LANDSCAPE_MAX_HEIGHT;

  const changed =
    width !== lastSyncedWidth ||
    height !== lastSyncedHeight ||
    forcedLandscape !== lastSyncedForced ||
    compactLandscape !== lastSyncedCompact;

  if (changed) {
    lastSyncedWidth = width;
    lastSyncedHeight = height;
    lastSyncedForced = forcedLandscape;
    lastSyncedCompact = compactLandscape;

    const root = document.documentElement;
    const modeStr = forcedLandscape ? "forced" : "native";
    const compactStr = compactLandscape ? "1" : "0";
    if (root.dataset.landscapeMode !== modeStr) root.dataset.landscapeMode = modeStr;
    if (root.dataset.compactLandscape !== compactStr) root.dataset.compactLandscape = compactStr;
    if (stage.dataset.landscapeMode !== modeStr) stage.dataset.landscapeMode = modeStr;
    if (stage.dataset.compactLandscape !== compactStr) stage.dataset.compactLandscape = compactStr;

    root.style.setProperty("--stage-w", `${width}px`);
    root.style.setProperty("--stage-h", `${height}px`);
    root.style.setProperty("--sw", `${(width / 100).toFixed(4)}px`);
    root.style.setProperty("--sh", `${(height / 100).toFixed(4)}px`);
  }
  cachedStageRects.delete(stage);

  return { width, height, forcedLandscape, compactLandscape };
}

/**
 * Convert a viewport/client coordinate (e.g. PointerEvent.clientX/clientY)
 * into the logical landscape coordinate space of `#app.stage`.
 */
export function toStagePoint(
  stage: HTMLElement,
  clientX: number,
  clientY: number,
): { readonly x: number; readonly y: number } {
  const appRect = getCachedStageRect(stage);
  if (!isStageForcedLandscape(stage)) {
    return {
      x: clientX - appRect.left,
      y: clientY - appRect.top,
    };
  }
  // Stage is rotated 90deg clockwise via translate3d(stageH, 0, 0) rotate(90deg) around (0, 0):
  // screenX = appRect.right - localY  =>  localY = appRect.right - screenX
  // screenY = appRect.top + localX    =>  localX = screenY - appRect.top
  return {
    x: clientY - appRect.top,
    y: appRect.right - clientX,
  };
}

/**
 * Convert a screen-space DOMRect (from Element.getBoundingClientRect())
 * into the logical landscape coordinate space of `#app.stage`.
 */
export function toStageRect(stage: HTMLElement, rect: DOMRect, precomputedAppRect?: DOMRect): DOMRect {
  const appRect = precomputedAppRect ?? getCachedStageRect(stage);
  if (!isStageForcedLandscape(stage)) {
    return new DOMRect(
      rect.left - appRect.left,
      rect.top - appRect.top,
      rect.width,
      rect.height,
    );
  }
  const left = rect.top - appRect.top;
  const top = appRect.right - rect.right;
  return new DOMRect(left, top, rect.height, rect.width);
}

/**
 * Best-effort native landscape lock when supported (e.g. installed PWA or Android fullscreen).
 * Silently ignored on browsers that restrict orientation locking (such as iOS Safari),
 * where CSS forced-landscape handles portrait devices seamlessly.
 */
export function tryLockNativeLandscape(): void {
  if (orientationLockAttempted) return;
  if (!window.matchMedia("(pointer: coarse)").matches) return;
  const orientation = window.screen?.orientation as
    | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
    | undefined;
  if (!orientation || typeof orientation.lock !== "function") return;
  orientationLockAttempted = true;
  void orientation.lock("landscape").catch(() => {
    // Allow future retry if user enters fullscreen later
    orientationLockAttempted = false;
  });
}

export function bindStageViewport(
  stage: HTMLElement,
  onResize: (state: StageViewportState) => void,
  options?: StageViewportOptions,
): () => void {
  let rafId = 0;
  const schedule = (): void => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      const state = syncStageViewport(stage, options);
      onResize(state);
    });
  };

  const onOrientation = (): void => {
    // Some mobile browsers report updated innerWidth/innerHeight one frame after orientationchange
    schedule();
    window.setTimeout(schedule, 160);
  };

  const onFirstTouch = (): void => {
    tryLockNativeLandscape();
  };

  window.addEventListener("resize", schedule);
  window.addEventListener("orientationchange", onOrientation);
  window.visualViewport?.addEventListener("resize", schedule);
  window.visualViewport?.addEventListener("scroll", schedule);
  if (!options?.spectate) {
    document.addEventListener("pointerdown", onFirstTouch, { passive: true });
  }

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener("resize", schedule);
    window.removeEventListener("orientationchange", onOrientation);
    window.visualViewport?.removeEventListener("resize", schedule);
    window.visualViewport?.removeEventListener("scroll", schedule);
    document.removeEventListener("pointerdown", onFirstTouch);
  };
}
