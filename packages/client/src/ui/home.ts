import { getCharacterDefinition, standardRoundLimit, type RoundLimit } from "@skill-poker/game-core";
import { checkIn, DAILY_CHIPS, DeviceAccount, localDay, tally, type MatchRecord } from "../session/account.js";
import { PaperSound } from "../paper/sound.js";

const number = new Intl.NumberFormat("zh-CN");
export const signedChips = (value: number) => (value > 0 ? "+" : "") + number.format(value);

function renderRecord(match: MatchRecord): HTMLDetailsElement {
  const entry = document.createElement("details");
  const summary = document.createElement("summary");
  const { wins, delta } = tally(match.rounds);
  const time = document.createElement("time");
  time.textContent = new Date(match.finishedAt).toLocaleString("zh-CN", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  const title = document.createElement("span");
  title.textContent = `标准模式 · ${match.mode === "online" ? "联机" : "单机"} · ${match.rounds.length} 轮`;
  const score = document.createElement("strong");
  score.textContent = signedChips(delta);
  score.classList.toggle("loss", delta < 0);
  summary.append(title, time, `${wins} 胜 ${match.rounds.length - wins} 负`, score);
  entry.append(summary);
  for (const [i, round] of match.rounds.entries()) {
    const row = document.createElement("div");
    const hero = getCharacterDefinition(round.hero);
    for (const text of [`第 ${i + 1} 轮`, hero.nameZh, round.landlord ? "地主" : "农民", round.won ? "胜" : "负", signedChips(round.delta)]) {
      const cell = document.createElement("span");
      cell.textContent = text;
      row.append(cell);
    }
    entry.append(row);
  }
  return entry;
}

export class HomeMenu {
  private readonly account = new DeviceAccount();
  private readonly start = document.querySelector<HTMLButtonElement>("#start-match")!;
  private readonly daily = document.querySelector<HTMLButtonElement>("#home-check-in")!;
  private readonly modeDialog = document.querySelector<HTMLDialogElement>("#mode-dialog")!;
  private readonly history = document.querySelector<HTMLDialogElement>("#history-dialog")!;
  private readonly exit = document.querySelector<HTMLDialogElement>("#exit-dialog")!;
  private readonly gallery = document.querySelector<HTMLButtonElement>("#home-gallery")!;
  private readonly back = document.querySelector<HTMLButtonElement>("#gallery-back")!;
  private readonly home = document.querySelector<HTMLElement>(".home-screen")!;
  private readonly stopped = document.querySelector<HTMLElement>(".exit-screen")!;
  private midnight?: number;

  roundLimit: RoundLimit = 5;
  playMode: MatchRecord["mode"] = "local";
  balance = this.account.profile.chips;

  constructor(private readonly stage: HTMLElement, online: boolean) {
    this.home.hidden = false;
    this.start.disabled = true;
    void this.refresh().then(() => { this.start.disabled = false; });
    window.addEventListener("focus", () => void this.refresh());
    this.daily.addEventListener("click", async () => {
      this.daily.disabled = true;
      await this.account.update(profile => checkIn(profile));
      this.renderAccount();
      PaperSound.play("ui_tap");
    });

    const rounds = stage.querySelectorAll<HTMLButtonElement>("[data-rounds]");
    for (const button of rounds) {
      button.addEventListener("click", () => {
        this.roundLimit = standardRoundLimit(Number(button.dataset.rounds));
        for (const option of rounds) option.setAttribute("aria-pressed", String(option === button));
        PaperSound.play("ui_tab");
      });
    }
    const modes = stage.querySelectorAll<HTMLButtonElement>("[data-play-mode]");
    stage.querySelector<HTMLElement>("#mode-restriction")!.hidden = online;
    for (const button of modes) {
      button.disabled = button.dataset.playMode === "online" && !online;
      button.addEventListener("click", () => {
        this.playMode = button.dataset.playMode === "online" ? "online" : "local";
        stage.querySelector("#current-play-mode")!.textContent = button.textContent;
        for (const option of modes) option.setAttribute("aria-pressed", String(option === button));
        this.modeDialog.close();
        PaperSound.play("ui_tab");
      });
    }

    stage.querySelector("#choose-mode")!.addEventListener("click", () => this.open(this.modeDialog));
    this.gallery.addEventListener("click", () => {
      PaperSound.play("ui_tap");
      this.stage.dataset.menu = "gallery";
      this.back.focus({ preventScroll: true });
    });
    this.back.addEventListener("click", () => this.closeGallery());
    stage.querySelector("#home-history")!.addEventListener("click", () => void this.showHistory());
    stage.querySelector("#home-exit")!.addEventListener("click", () => {
      this.exit.querySelector("p")!.textContent = this.account.temporary
        ? "本机存储不可用，关闭页面后本次进度将丢失。"
        : "已结算的筹码和对局记录保留在本机。";
      this.open(this.exit);
    });
    this.exit.addEventListener("close", () => {
      if (this.exit.returnValue !== "leave") return;
      this.home.hidden = true;
      this.stopped.hidden = false;
      this.stage.dataset.menu = "exit";
      if (window.opener) window.close();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      stage.querySelector<HTMLButtonElement>("#return-home")!.focus();
    });
    stage.querySelector("#return-home")!.addEventListener("click", () => {
      this.stage.dataset.menu = "home";
      this.home.hidden = false;
      this.stopped.hidden = true;
      this.start.focus();
    });
  }

  closeGallery(): void {
    if (this.stage.dataset.menu !== "gallery") return;
    this.stage.dataset.menu = "home";
    this.gallery.focus({ preventScroll: true });
    PaperSound.play("ui_tap");
  }

  saveRound(delta: number, record?: MatchRecord): void {
    this.balance += delta;
    void this.account.update(p => ({ ...p, chips: p.chips + delta }), record).then(() => this.renderAccount());
  }

  spendChips(cost: number): void {
    if (cost <= 0) return;
    this.balance = Math.max(0, this.balance - cost);
    void this.account.update(p => ({ ...p, chips: Math.max(0, p.chips - cost) })).then(() => this.renderAccount());
  }

  async refresh(): Promise<void> {
    await this.account.update();
    this.renderAccount();
  }

  private renderAccount(): void {
    const profile = this.account.profile;
    this.balance = profile.chips;
    this.stage.querySelector("#device-id")!.textContent = "ID " + profile.id;
    this.stage.querySelector("#home-chips")!.textContent = number.format(profile.chips);
    this.stage.querySelector<HTMLElement>("#account-warning")!.hidden = !this.account.temporary;
    this.daily.disabled = !!profile.lastCheckIn && profile.lastCheckIn >= localDay();
    this.stage.querySelector("#check-in-label")!.innerHTML = this.daily.disabled
      ? "已签到<small>明日再来</small>" : `每日签到<small>${signedChips(DAILY_CHIPS)}</small>`;
    clearTimeout(this.midnight);
    const next = new Date();
    next.setHours(24, 0, 0, 0);
    this.midnight = window.setTimeout(() => void this.refresh(), next.getTime() - Date.now() + 50);
  }

  private open(dialog: HTMLDialogElement): void {
    PaperSound.play("ui_tap");
    dialog.returnValue = "";
    dialog.showModal();
  }

  private async showHistory(): Promise<void> {
    const list = this.history.querySelector<HTMLElement>("#match-history")!;
    list.textContent = "读取中…";
    this.open(this.history);
    try {
      const records = await this.account.history();
      if (records.length === 0) list.textContent = "还没有对局记录。打满所选轮数后，战绩会保存在这里。";
      else list.replaceChildren(...records.map(renderRecord));
      list.scrollTop = 0;
    } catch {
      list.textContent = "暂时无法读取本机对局记录。";
    }
  }
}
