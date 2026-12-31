import { PaperSound } from "../paper/sound.js";

function bindLightDismissFallback(dialog: HTMLDialogElement): void {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  let pressedOutside = false;
  const isOutside = (e: PointerEvent): boolean => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  dialog.addEventListener("pointerdown", (e) => {
    pressedOutside = isOutside(e);
  });
  dialog.addEventListener("pointerup", (e) => {
    if (pressedOutside && isOutside(e)) dialog.close();
  });
}

export class UnoTutorialController {
  private readonly dialog: HTMLDialogElement;
  private readonly tabs: HTMLButtonElement[];
  private readonly panels: HTMLElement[];
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly stepCounter: HTMLElement;
  private activeIndex = 0;

  constructor(root: ParentNode = document) {
    const dialog = root.querySelector<HTMLDialogElement>("#uno-tutorial-dialog");
    if (!dialog) {
      throw new Error("Missing #uno-tutorial-dialog element");
    }
    this.dialog = dialog;
    this.tabs = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    this.panels = Array.from(dialog.querySelectorAll<HTMLElement>('[role="tabpanel"]'));
    this.prevBtn = dialog.querySelector<HTMLButtonElement>("#uno-tut-prev")!;
    this.nextBtn = dialog.querySelector<HTMLButtonElement>("#uno-tut-next")!;
    this.stepCounter = dialog.querySelector<HTMLElement>("#uno-tut-step")!;

    bindLightDismissFallback(this.dialog);

    this.tabs.forEach((tab, idx) => {
      tab.addEventListener("click", () => {
        if (idx === this.activeIndex) return;
        this.selectStep(idx, false);
        PaperSound.play("ui_tab");
      });
      tab.addEventListener("keydown", (e) => {
        let nextIdx: number | null = null;
        if (e.key === "ArrowRight") nextIdx = (idx + 1) % this.tabs.length;
        else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + this.tabs.length) % this.tabs.length;
        else if (e.key === "Home") nextIdx = 0;
        else if (e.key === "End") nextIdx = this.tabs.length - 1;
        if (nextIdx !== null) {
          e.preventDefault();
          this.selectStep(nextIdx, true);
          PaperSound.play("ui_tab");
        }
      });
    });

    this.prevBtn.addEventListener("click", () => {
      if (this.activeIndex <= 0) return;
      this.selectStep(this.activeIndex - 1, false);
      PaperSound.play("ui_tab");
    });

    this.nextBtn.addEventListener("click", () => {
      if (this.activeIndex < this.tabs.length - 1) {
        this.selectStep(this.activeIndex + 1, false);
        PaperSound.play("ui_tab");
      } else {
        PaperSound.play("ui_tap");
        this.dialog.close("done");
      }
    });

    this.dialog.addEventListener("close", () => {
      this.dialog.returnValue = "";
    });

    this.selectStep(0, false);
  }

  open(stepIndex = 0): void {
    const clamped = Math.max(0, Math.min(this.tabs.length - 1, stepIndex));
    this.selectStep(clamped, false);
    PaperSound.play("ui_tap");
    if (!this.dialog.open) {
      this.dialog.showModal();
    }
  }

  private selectStep(index: number, focusTab: boolean): void {
    this.activeIndex = index;
    const total = this.tabs.length;

    this.tabs.forEach((tab, idx) => {
      const selected = idx === index;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected) {
        tab.scrollIntoView({ block: "nearest", inline: "nearest" });
        if (focusTab) tab.focus({ preventScroll: true });
      }
    });

    this.panels.forEach((panel, idx) => {
      const visible = idx === index;
      panel.hidden = !visible;
      if (visible) panel.tabIndex = 0;
      else panel.removeAttribute("tabindex");
    });

    this.stepCounter.textContent = `${index + 1} / ${total}`;
    this.prevBtn.disabled = index === 0;
    this.nextBtn.textContent = index === total - 1 ? "开始上手" : "下一步";
  }
}
