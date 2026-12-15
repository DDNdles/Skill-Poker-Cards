import { CUE_PRIORITY } from "./logic.js";
import type { PaperSoundName } from "./types.js";

export interface CueRequest<TOptions> {
  readonly name: PaperSoundName;
  readonly options: TOptions;
  readonly priority: number;
}

export class CueArbiter<TOptions> {
  private pending: CueRequest<TOptions>[] = [];
  private timer: number | null = null;

  constructor(
    private readonly dispatch: (request: CueRequest<TOptions>) => void,
    private readonly windowMs = 45,
  ) {}

  request(name: PaperSoundName, options: TOptions, priority = CUE_PRIORITY[name]): void {
    const incoming = { name, options, priority };
    if (isImmediateCue(name)) {
      this.dispatch(incoming);
      return;
    }
    this.pending.push(incoming);
    if (priority >= CUE_PRIORITY.bomb) {
      this.flush();
      return;
    }
    if (this.timer === null) {
      this.timer = window.setTimeout(() => this.flush(), this.windowMs);
    }
  }

  clear(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    this.pending = [];
  }

  private flush(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    const requests = this.pending;
    this.pending = [];
    for (const request of requests.sort((left, right) => right.priority - left.priority)) {
      this.dispatch(request);
    }
  }
}

function isImmediateCue(name: PaperSoundName): boolean {
  return name === "card_hover" ||
    name === "card_select" ||
    name === "card_deselect" ||
    name === "ui_tap" ||
    name === "ui_tab" ||
    name === "ui_invalid" ||
    name === "ui_warn" ||
    name === "countdown";
}
