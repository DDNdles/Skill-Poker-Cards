import type { PaperSoundEngine } from "./engine.js";
import { toStageRect } from "../../ui/viewport.js";

const SLIDER_IDS = ["audio-master-volume", "audio-sfx-volume"] as const;

export function bindAudioMixer(engine: PaperSoundEngine): void {
  const trigger = document.querySelector<HTMLButtonElement>("#audio-mixer-toggle");
  const panel = document.querySelector<HTMLDialogElement>("#audio-mixer");
  const stage = document.querySelector<HTMLElement>("#app");
  if (!trigger || !panel || !stage) return;

  const close = (): void => {
    if (panel.hidden) return;
    panel.close();
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    engine.play("ui_tap");
  };

  const syncControls = (): void => {
    const preferences = engine.getDiagnostics().preferences;
    syncSlider("audio-master-volume", preferences.masterVolume);
    syncSlider("audio-sfx-volume", preferences.tracks.sfx.volume);
  };

  const open = (home: boolean) => {
    engine.unlock();
    panel.hidden = false;
    panel.querySelector("h2")!.textContent = home ? "设置" : "剧场音量";
    trigger.setAttribute("aria-expanded", String(!home));
    engine.play("ui_tap");
    syncControls();
    syncBell(engine);
    if (home) {
      panel.showModal();
    } else {
      panel.show();
      positionMixer(stage, trigger, panel);
    }
  };

  trigger.addEventListener("click", () => panel.hidden ? open(false) : close());
  document.querySelector("#home-settings")?.addEventListener("click", () => open(true));
  panel.addEventListener("cancel", close);

  panel.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest<HTMLButtonElement>("[data-audio-close]")) close();
  });

  for (const id of SLIDER_IDS) {
    const slider = panel.querySelector<HTMLInputElement>(`#${id}`);
    if (!slider) continue;
    slider.addEventListener("input", () => {
      engine.unlock();
      const value = Number(slider.value);
      if (id === "audio-master-volume") {
        engine.setVolume("master", value);
      } else {
        engine.setEffectsVolume(value);
      }
      syncControls();
    });
    slider.addEventListener("pointerup", () => engine.play("ui_tap"));
    slider.addEventListener("keyup", (event) => {
      if (
        event.key === "ArrowLeft" ||
        event.key === "ArrowRight" ||
        event.key === "Home" ||
        event.key === "End"
      ) {
        engine.play("ui_tap");
      }
    });
  }

  document.addEventListener("pointerdown", (event) => {
    const target = event.target;
    if (
      !panel.hidden &&
      target instanceof Node &&
      !panel.contains(target) &&
      !trigger.contains(target)
    ) {
      close();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) close();
    if (event.key.toLowerCase() !== "m" || isTextEntryTarget(event.target)) return;
    engine.toggle();
    syncControls();
    syncBell(engine);
  });

  const reposition = (): void => {
    if (!panel.hidden && !panel.matches(":modal")) positionMixer(stage, trigger, panel);
  };
  window.addEventListener("resize", reposition);
  window.addEventListener("orientationchange", reposition);
  window.visualViewport?.addEventListener("resize", reposition);

  syncControls();
  syncBell(engine);
}

function syncSlider(id: string, volume: number): void {
  const slider = document.querySelector<HTMLInputElement>(`#${id}`);
  if (!slider) return;
  slider.value = String(volume);
  const output = document.querySelector<HTMLOutputElement>(`[data-audio-value="${id}"]`);
  if (output) output.value = `${Math.round(volume * 100)}%`;
}

export function syncBell(engine: PaperSoundEngine): void {
  const bell = document.querySelector<HTMLButtonElement>("#audio-button");
  if (!bell) return;
  const enabled = engine.isEnabled;
  const settings = document.querySelector<HTMLButtonElement>("#settings-audio");
  if (settings) {
    settings.textContent = enabled ? "开启" : "静音";
    settings.setAttribute("aria-pressed", String(enabled));
  }
  bell.setAttribute("aria-pressed", String(enabled));
  bell.title = enabled ? "关闭声音" : "开启声音";
  const caption = bell.querySelector(".caption");
  if (caption) caption.textContent = enabled ? "声音开" : "已静音";
}

function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.matches("input, textarea, select, [role='textbox']");
}

function positionMixer(stage: HTMLElement, trigger: HTMLElement, panel: HTMLElement): void {
  const stageWidth = stage.clientWidth || window.innerWidth;
  const stageHeight = stage.clientHeight || window.innerHeight;
  const triggerRect = toStageRect(stage, trigger.getBoundingClientRect());
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  const padding = 12;
  const triggerLeft = triggerRect.left;
  const triggerTop = triggerRect.top;
  const triggerRight = triggerRect.right;
  const triggerBottom = triggerRect.bottom;
  const right = Math.max(padding, stageWidth - width - padding);
  const bottom = Math.max(padding, stageHeight - height - padding);
  const candidates = [
    { left: triggerRight - width, top: triggerBottom + 8 },
    { left: triggerLeft - width - 8, top: triggerTop },
    { left: triggerRight + 8, top: triggerTop },
    { left: triggerLeft, top: triggerTop - height - 8 },
    { left: padding, top: padding },
    { left: right, top: padding },
    { left: padding, top: bottom },
    { left: right, top: bottom },
    { left: (stageWidth - width) / 2, top: padding },
  ].map((candidate) => ({
    left: Math.max(padding, Math.min(right, candidate.left)),
    top: Math.max(padding, Math.min(bottom, candidate.top)),
  }));
  const protectedRects = [...stage.querySelectorAll<HTMLElement>(
    "#hand, .multiplier, #left-art, #right-art, #showcase-art, #hero-showcase, #hero-roster",
  )]
    .filter((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 16 && rect.height > 16 && getComputedStyle(element).display !== "none";
    })
    .map((element) => toStageRect(stage, element.getBoundingClientRect()));
  const scored = candidates.map((candidate, index) => {
    const rect = {
      left: candidate.left,
      top: candidate.top,
      right: candidate.left + width,
      bottom: candidate.top + height,
    };
    const overlapArea = protectedRects.reduce(
      (total, protectedRect) => total + intersectionArea(rect, protectedRect),
      0,
    );
    const triggerDistance = Math.hypot(
      candidate.left + width / 2 - triggerLeft,
      candidate.top + height / 2 - triggerTop,
    );
    return { ...candidate, overlapArea, triggerDistance, index };
  });
  scored.sort((first, second) => {
    if (first.overlapArea !== second.overlapArea) return first.overlapArea - second.overlapArea;
    if (first.triggerDistance !== second.triggerDistance) {
      return first.triggerDistance - second.triggerDistance;
    }
    return first.index - second.index;
  });
  const best = scored[0];
  if (!best) return;
  panel.style.left = `${best.left}px`;
  panel.style.top = `${best.top}px`;
}

function intersectionArea(
  first: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number },
  second: DOMRect,
): number {
  const width = Math.max(0, Math.min(first.right, second.right) - Math.max(first.left, second.left));
  const height = Math.max(0, Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top));
  return width * height;
}
