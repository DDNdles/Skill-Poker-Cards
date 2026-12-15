import { chooseArbitratedCue, CUE_PRIORITY } from "./logic.js";
import type { PaperSoundName } from "./types.js";

export interface CueRequest<TOptions> {
  readonly name: PaperSoundName;
  readonly options: TOptions;
  readonly priority: number;
}

export class CueArbiter<TOptions> {
  private pending: CueRequest<TOptions> | null = null;
  private timer: number | null = null;

  constructor(
    private readonly dispatch: (request: CueRequest<TOptions>) => void,
    private readonly windowMs = 45,
  ) {}

  request(name: PaperSoundName, options: TOptions, priority = CUE_PRIORITY[name]): void {
    const incoming = { name, options, priority };
    this.pending = chooseArbitratedCue(this.pending, incoming);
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
    this.pending = null;
  }

  private flush(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    const request = this.pending;
    this.pending = null;
    if (request) this.dispatch(request);
  }
}
