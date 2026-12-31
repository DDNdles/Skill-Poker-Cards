import {
  SHOP_ITEM_DEFINITIONS,
  SHOP_ITEM_IDS,
  TACTICAL_ITEM_DEFINITIONS,
  getCharacterDefinition,
  normalizeGameRuleMode,
  standardRoundLimit,
  type GameRuleMode,
  type RoundLimit,
  type ShopItemId,
  type TacticalItemId,
  type TacticalItemInventory,
} from "@skill-poker/game-core";
import {
  DAILY_CHIPS,
  DEFAULT_NICKNAME,
  DeviceAccount,
  NICKNAME_MAX_LENGTH,
  buyShopItem,
  checkIn,
  consumeItem,
  getDailyRemainingQuota,
  getDisplayNickname,
  getInventory,
  getMatchPlayerName,
  getMaxHoldRemaining,
  getTotalInventoryCount,
  localDay,
  nicknameCharCount,
  normalizeNickname,
  recordDirectBuyAndUse,
  setNickname,
  tally,
  type MatchRecord,
} from "../session/account.js";
import { PaperSound } from "../paper/sound.js";
import { UnoTutorialController } from "./unoTutorial.js";

const ITEM_ICON_SYMBOL: Readonly<Record<ShopItemId, string>> = {
  fog_of_war: "#item-fog",
  dayun_truck: "#item-dayun",
  zhang_xuefeng: "#item-zxf",
  troublemaker: "#item-troublemaker",
  egg: "#item-egg",
  cappuccino: "#item-cappuccino",
};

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

const number = new Intl.NumberFormat("zh-CN");
export const signedChips = (value: number) => (value > 0 ? "+" : "") + number.format(value);

export const RULE_MODE_LABEL: Readonly<Record<GameRuleMode, string>> = {
  skill: "技能模式",
  uno: "UNO 模式",
  skill_uno: "技能+UNO",
};

function renderRecord(match: MatchRecord): HTMLDetailsElement {
  const entry = document.createElement("details");
  const summary = document.createElement("summary");
  const { wins, delta } = tally(match.rounds);
  const time = document.createElement("time");
  time.textContent = new Date(match.finishedAt).toLocaleString("zh-CN", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  const title = document.createElement("span");
  const modeLabel = RULE_MODE_LABEL[normalizeGameRuleMode(match.ruleMode)];
  title.textContent = `${modeLabel} · ${match.mode === "online" ? "联机" : "单机"} · ${match.rounds.length} 轮`;
  const score = document.createElement("strong");
  score.textContent = signedChips(delta);
  score.classList.toggle("loss", delta < 0);
  summary.append(title, time, `${wins} 胜 ${match.rounds.length - wins} 负`, score);
  entry.append(summary);
  for (const [i, round] of match.rounds.entries()) {
    const row = document.createElement("div");
    const hero = getCharacterDefinition(round.hero);
    const heroLabel = match.ruleMode === "uno" ? "UNO牌手" : hero.nameZh;
    for (const text of [`第 ${i + 1} 轮`, heroLabel, round.landlord ? "地主" : "农民", round.won ? "胜" : "负", signedChips(round.delta)]) {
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
  private readonly nicknameDialog = document.querySelector<HTMLDialogElement>("#nickname-dialog")!;
  private readonly nicknameForm = document.querySelector<HTMLFormElement>("#nickname-form")!;
  private readonly nicknameInput = document.querySelector<HTMLInputElement>("#nickname-input")!;
  private readonly nicknameCount = document.querySelector<HTMLElement>("#nickname-count")!;
  private readonly nicknameError = document.querySelector<HTMLElement>("#nickname-error")!;
  private readonly nicknameAnnouncer = document.querySelector<HTMLElement>("#nickname-announcer")!;
  private readonly nicknameReset = document.querySelector<HTMLButtonElement>("#nickname-reset")!;
  private readonly shopDialog = document.querySelector<HTMLDialogElement>("#shop-dialog")!;
  private readonly warehouseDialog = document.querySelector<HTMLDialogElement>("#warehouse-dialog")!;
  private readonly history = document.querySelector<HTMLDialogElement>("#history-dialog")!;
  private readonly exit = document.querySelector<HTMLDialogElement>("#exit-dialog")!;
  private readonly gallery = document.querySelector<HTMLButtonElement>("#home-gallery")!;
  private readonly back = document.querySelector<HTMLButtonElement>("#gallery-back")!;
  private readonly home = document.querySelector<HTMLElement>(".home-screen")!;
  private readonly stopped = document.querySelector<HTMLElement>(".exit-screen")!;
  private readonly warehouseBadge = document.querySelector<HTMLElement>("#home-warehouse-badge")!;
  private readonly unoGuideBtn = document.querySelector<HTMLButtonElement>("#home-uno-guide")!;
  readonly unoTutorial: UnoTutorialController;
  private startUnoTutorialHandler: (() => void) | null = null;
  private syncRuleModeUIFn: (() => void) | null = null;
  private syncPlayModeUIFn: (() => void) | null = null;
  private midnight?: number;
  private shopFeedbackTimer?: number;
  private nicknameEdited = false;
  private nicknameListeners = new Set<() => void>();

  roundLimit: RoundLimit = 5;
  ruleMode: GameRuleMode = "skill";
  playMode: MatchRecord["mode"] = "local";
  balance = this.account.profile.chips;

  get inventory(): TacticalItemInventory {
    return getInventory(this.account.profile);
  }

  get displayNickname(): string {
    return getDisplayNickname(this.account.profile);
  }

  getPlayerName(fallback: string): string {
    return getMatchPlayerName(this.account.profile, fallback);
  }

    onNicknameChange(listener: () => void): () => void {
    this.nicknameListeners.add(listener);
    return () => {
      this.nicknameListeners.delete(listener);
    };
  }

  onStartUnoTutorial(handler: () => void): void {
    this.startUnoTutorialHandler = handler;
  }

  selectRuleAndPlayMode(ruleMode: GameRuleMode, playMode: MatchRecord["mode"] = "local"): void {
    this.ruleMode = normalizeGameRuleMode(ruleMode);
    this.playMode = playMode;
    this.syncRuleModeUIFn?.();
    this.syncPlayModeUIFn?.();
  }

  constructor(private readonly stage: HTMLElement, online: boolean) {
    this.unoTutorial = new UnoTutorialController(stage);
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
    const ruleButtons = stage.querySelectorAll<HTMLButtonElement>("[data-rule-mode]");
    const syncRuleModeUI = (): void => {
      const titleEl = stage.querySelector<HTMLElement>("#home-title");
      const modeNameEl = stage.querySelector<HTMLElement>("#current-rule-mode");
      if (modeNameEl) modeNameEl.textContent = RULE_MODE_LABEL[this.ruleMode];
      if (titleEl) {
        if (this.ruleMode === "uno") {
          titleEl.innerHTML = `<span>UNO</span>斗地主`;
        } else if (this.ruleMode === "skill_uno") {
          titleEl.innerHTML = `<span>技能</span>UNO`;
        } else {
          titleEl.innerHTML = `<span>技能</span>斗地主`;
        }
      }
      for (const btn of ruleButtons) {
        btn.setAttribute("aria-pressed", String(btn.dataset.ruleMode === this.ruleMode));
      }
      this.unoGuideBtn.hidden = this.ruleMode === "skill";
    };
    for (const button of ruleButtons) {
      button.addEventListener("click", () => {
        this.ruleMode = normalizeGameRuleMode(button.dataset.ruleMode);
        syncRuleModeUI();
        PaperSound.play("ui_tab");
      });
    }
    this.syncRuleModeUIFn = syncRuleModeUI;
    syncRuleModeUI();

    const modes = stage.querySelectorAll<HTMLButtonElement>("[data-play-mode]");
    const syncPlayModeUI = (): void => {
      for (const option of modes) {
        const active = (option.dataset.playMode === "online" ? "online" : "local") === this.playMode;
        option.setAttribute("aria-pressed", String(active));
        if (active) stage.querySelector("#current-play-mode")!.textContent = option.textContent;
      }
    };
    this.syncPlayModeUIFn = syncPlayModeUI;
    stage.querySelector<HTMLElement>("#mode-restriction")!.hidden = online;
    for (const button of modes) {
      button.disabled = button.dataset.playMode === "online" && !online;
      button.addEventListener("click", () => {
        this.playMode = button.dataset.playMode === "online" ? "online" : "local";
        syncPlayModeUI();
        PaperSound.play("ui_tab");
      });
    }

    bindLightDismissFallback(this.shopDialog);
    bindLightDismissFallback(this.warehouseDialog);
    bindLightDismissFallback(this.modeDialog);
    bindLightDismissFallback(this.nicknameDialog);
    bindLightDismissFallback(this.history);

    stage.querySelector("#home-edit-nickname")!.addEventListener("click", () => this.openNicknameDialog());
    this.setupNicknameForm();
    stage.querySelector("#choose-mode")!.addEventListener("click", () => this.open(this.modeDialog));
    this.unoGuideBtn.addEventListener("click", () => {
      if (this.startUnoTutorialHandler) this.startUnoTutorialHandler();
      else this.unoTutorial.open(0);
    });
    this.modeDialog.querySelector("#mode-uno-guide")?.addEventListener("click", () => {
      this.modeDialog.close();
      if (this.startUnoTutorialHandler) this.startUnoTutorialHandler();
      else this.unoTutorial.open(0);
    });
    stage.querySelector("#home-shop")!.addEventListener("click", () => this.openShop());
    stage.querySelector("#home-warehouse")!.addEventListener("click", () => this.openWarehouse());
    this.shopDialog.querySelector("#shop-open-warehouse")!.addEventListener("click", () => {
      this.shopDialog.close();
      this.openWarehouse();
    });
    this.warehouseDialog.querySelector("#warehouse-open-shop")!.addEventListener("click", () => {
      this.warehouseDialog.close();
      this.openShop();
    });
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

  getDailyRemainingQuota(item: TacticalItemId): number {
    return getDailyRemainingQuota(this.account.profile, item);
  }

  consumeItem(item: ShopItemId): void {
    void this.account.update(p => consumeItem(p, item)).then(() => this.renderAccount());
  }

  recordDirectBuyAndUse(item: TacticalItemId): void {
    const cost = TACTICAL_ITEM_DEFINITIONS[item].price;
    this.balance -= cost;
    void this.account.update(p => recordDirectBuyAndUse(p, item)).then(() => this.renderAccount());
  }

  async refresh(): Promise<void> {
    await this.account.update();
    this.renderAccount();
  }

  private renderAccount(): void {
    const profile = this.account.profile;
    this.balance = profile.chips;
    const displayName = getDisplayNickname(profile);
    this.stage.querySelector("#device-nickname")!.textContent = displayName;
    this.stage.querySelector("#device-id")!.textContent = "ID " + profile.id;
    this.stage.querySelector("#home-chips")!.textContent = number.format(profile.chips);
    const totalOwned = getTotalInventoryCount(profile);
    this.warehouseBadge.hidden = totalOwned <= 0;
    this.warehouseBadge.textContent = String(totalOwned);
    this.stage.querySelector<HTMLElement>("#account-warning")!.hidden = !this.account.temporary;
    this.daily.disabled = !!profile.lastCheckIn && profile.lastCheckIn >= localDay();
    this.stage.querySelector("#check-in-label")!.innerHTML = this.daily.disabled
      ? "已签到<small>明日再来</small>" : `每日签到<small>${signedChips(DAILY_CHIPS)}</small>`;
    if (this.shopDialog.open) this.renderShop();
    if (this.warehouseDialog.open) this.renderWarehouse();
    for (const listener of this.nicknameListeners) listener();
    clearTimeout(this.midnight);
    const next = new Date();
    next.setHours(24, 0, 0, 0);
    this.midnight = window.setTimeout(() => void this.refresh(), next.getTime() - Date.now() + 50);
  }

  openNicknameDialog(): void {
    this.nicknameEdited = false;
    this.nicknameInput.value = this.account.profile.nickname ?? "";
    this.updateNicknameCounter();
    this.setNicknameError("");
    this.open(this.nicknameDialog);
    this.nicknameInput.focus();
    this.nicknameInput.select();
  }

  private setupNicknameForm(): void {
    this.nicknameInput.addEventListener("input", () => {
      this.nicknameEdited = true;
      this.updateNicknameCounter();
      if (this.nicknameInput.getAttribute("aria-invalid") === "true") {
        const clean = normalizeNickname(this.nicknameInput.value);
        if (nicknameCharCount(clean) <= NICKNAME_MAX_LENGTH) {
          this.setNicknameError("");
        }
      }
    });

    this.nicknameInput.addEventListener("blur", () => {
      if (!this.nicknameEdited) return;
      const clean = normalizeNickname(this.nicknameInput.value);
      if (nicknameCharCount(clean) > NICKNAME_MAX_LENGTH) {
        this.setNicknameError(`昵称最多 ${NICKNAME_MAX_LENGTH} 个字符，请精简后再保存。`, true);
      } else {
        this.setNicknameError("");
      }
    });

    this.nicknameInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.isComposing) {
        event.preventDefault();
      }
    });

    this.nicknameReset.addEventListener("click", () => {
      void this.commitNickname("");
    });

    this.nicknameForm.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.commitNickname(this.nicknameInput.value);
    });
  }

  private updateNicknameCounter(): void {
    const count = nicknameCharCount(normalizeNickname(this.nicknameInput.value));
    this.nicknameCount.textContent = `${count}/${NICKNAME_MAX_LENGTH}`;
    this.nicknameCount.classList.toggle("is-over", count > NICKNAME_MAX_LENGTH);
  }

  private setNicknameError(message: string, announce = false): void {
    const hasError = message.length > 0;
    this.nicknameError.textContent = message;
    this.nicknameError.hidden = !hasError;
    this.nicknameInput.setAttribute("aria-invalid", hasError ? "true" : "false");
    const baseDescribedBy = "nickname-hint";
    this.nicknameInput.setAttribute(
      "aria-describedby",
      hasError ? `${baseDescribedBy} nickname-error` : baseDescribedBy,
    );
    this.nicknameInput.setCustomValidity(message);
    if (announce && hasError) {
      this.nicknameAnnouncer.textContent = message;
    } else if (!hasError) {
      this.nicknameAnnouncer.textContent = "";
    }
  }

  private async commitNickname(raw: string): Promise<void> {
    const saveBtn = this.nicknameForm.querySelector<HTMLButtonElement>("#nickname-save")!;
    let outcome: ReturnType<typeof setNickname> | null = null;
    saveBtn.disabled = true;
    try {
      await this.account.update((current) => {
        outcome = setNickname(current, raw);
        return outcome.ok ? outcome.profile : current;
      });
    } finally {
      saveBtn.disabled = false;
    }

    if (!outcome) return;
    const res = outcome as ReturnType<typeof setNickname>;
    if (!res.ok) {
      PaperSound.play("ui_invalid");
      this.setNicknameError(res.message, false);
      this.nicknameInput.focus();
      return;
    }

    this.setNicknameError("");
    this.renderAccount();
    PaperSound.play("ui_tap");
    this.nicknameAnnouncer.textContent = res.nickname
      ? `昵称已更新为 ${res.nickname}`
      : `已恢复默认昵称 ${DEFAULT_NICKNAME}`;
    this.nicknameDialog.close();
  }

  private openShop(): void {
    this.setShopFeedback("");
    this.renderShop();
    this.open(this.shopDialog);
  }

  private openWarehouse(): void {
    this.renderWarehouse();
    this.open(this.warehouseDialog);
  }

  private setShopFeedback(message: string, isError = false): void {
    const el = this.shopDialog.querySelector<HTMLElement>("#shop-feedback")!;
    clearTimeout(this.shopFeedbackTimer);
    el.textContent = message;
    el.classList.toggle("is-error", isError);
    el.hidden = !message;
    if (message) {
      this.shopFeedbackTimer = window.setTimeout(() => {
        el.hidden = true;
      }, 2200);
    }
  }

  private renderShop(): void {
    const profile = this.account.profile;
    const inv = getInventory(profile);
    const day = localDay();
    this.shopDialog.querySelector("#shop-balance")!.textContent = number.format(profile.chips);
    const grid = this.shopDialog.querySelector<HTMLElement>("#shop-grid")!;
    const cards: HTMLElement[] = [];

    for (const id of SHOP_ITEM_IDS) {
      const def = SHOP_ITEM_DEFINITIONS[id];
      const owned = inv[id];
      const holdRoom = getMaxHoldRemaining(profile, id);
      const dailyRemaining = def.dailyLimit !== null ? getDailyRemainingQuota(profile, id as TacticalItemId, day) : null;
      const canAfford = def.price === 0 || profile.chips >= def.price;
      const canBuy = holdRoom > 0 && (dailyRemaining === null || dailyRemaining > 0) && canAfford;

      const priceHtml =
        def.price === 0
          ? `<span class="item-price-free">免费</span>`
          : `<svg class="paper" aria-hidden="true"><use href="#chips"/></svg><span>${number.format(def.price)}</span>`;

      const typeBadge =
        def.durationTurns !== null
          ? `<span class="item-pill is-turn">${def.durationTurns} 回合</span>`
          : `<span class="item-pill is-prop">互动道具</span>`;

      const stockBadge =
        def.dailyLimit === null
          ? `<span class="item-pill is-stock">持有 ${owned}/${def.maxHold}</span>`
          : `<span class="item-pill is-stock">持有 ${owned}</span>`;

      const quotaText =
        def.dailyLimit !== null
          ? `今日 ${def.dailyLimit - (dailyRemaining ?? 0)}/${def.dailyLimit}`
          : `最大持有 ${def.maxHold}`;

      const quotaEmpty = holdRoom === 0 || dailyRemaining === 0;
      const buyLabel =
        holdRoom === 0
          ? "持有已满"
          : dailyRemaining === 0
            ? "今日已满"
            : !canAfford
              ? "筹码不足"
              : "购买";

      const showBulk10 = def.dailyLimit === null;
      const bulkQty = Math.min(10, holdRoom, def.price > 0 ? Math.floor(Math.max(0, profile.chips) / def.price) : 10);
      const canBulk = showBulk10 && bulkQty >= 2;

      const card = document.createElement("article");
      card.className = `item-card item-card-${id}`;
      card.innerHTML = `
        <header class="item-card-head">
          <div class="item-card-icon">
            <svg class="paper" aria-hidden="true"><use href="${ITEM_ICON_SYMBOL[id]}"/></svg>
          </div>
          <div class="item-card-titles">
            <strong>${def.nameZh}</strong>
            <div class="item-card-badges">
              ${typeBadge}
              ${stockBadge}
            </div>
          </div>
          <div class="item-card-price">${priceHtml}</div>
        </header>
        <p class="item-card-desc">${def.summary}</p>
        <footer class="item-card-foot">
          <span class="item-quota${quotaEmpty ? " is-empty" : ""}">${quotaText}</span>
          <div class="item-buy-actions">
            ${showBulk10 ? `<button type="button" class="paper-btn ghost item-buy-btn item-buy-bulk"${canBulk ? "" : " disabled"}>+${bulkQty >= 2 ? bulkQty : 10}</button>` : ""}
            <button type="button" class="paper-btn ${canBuy ? "primary" : "ghost"} item-buy-btn item-buy-one"${canBuy ? "" : " disabled"}>
              ${buyLabel}
            </button>
          </div>
        </footer>
      `;
      card.querySelector<HTMLButtonElement>(".item-buy-one")!.addEventListener("click", () => {
        void this.handlePurchase(id, 1);
      });
      card.querySelector<HTMLButtonElement>(".item-buy-bulk")?.addEventListener("click", () => {
        void this.handlePurchase(id, 10);
      });
      cards.push(card);
    }

    grid.replaceChildren(...cards);
  }

  private async handlePurchase(item: ShopItemId, quantity = 1): Promise<void> {
    let outcome: ReturnType<typeof buyShopItem> | null = null;
    await this.account.update((current) => {
      outcome = buyShopItem(current, item, quantity);
      return outcome.ok ? outcome.profile : current;
    });
    this.renderAccount();
    if (!outcome) return;
    const res = outcome as ReturnType<typeof buyShopItem>;
    if (!res.ok) {
      PaperSound.play("ui_invalid");
      this.setShopFeedback(res.message, true);
      return;
    }
    const def = SHOP_ITEM_DEFINITIONS[item];
    PaperSound.play("shop_buy");
    this.setShopFeedback(`已购入 ${def.nameZh} ×${res.quantity}`, false);
  }

  private renderWarehouse(): void {
    const profile = this.account.profile;
    const inv = getInventory(profile);
    const total = getTotalInventoryCount(profile);
    this.warehouseDialog.querySelector("#warehouse-total")!.textContent = `共 ${total} 件道具`;
    const grid = this.warehouseDialog.querySelector<HTMLElement>("#warehouse-grid")!;
    const cards: HTMLElement[] = [];

    for (const id of SHOP_ITEM_IDS) {
      const def = SHOP_ITEM_DEFINITIONS[id];
      const count = inv[id];
      const card = document.createElement("article");
      card.className = `item-card item-card-${id}${count === 0 ? " is-zero" : ""}`;
      const badge =
        def.durationTurns !== null
          ? `<span class="item-pill is-turn">${def.durationTurns} 回合</span>`
          : `<span class="item-pill is-prop">最大 ${def.maxHold}</span>`;
      card.innerHTML = `
        <header class="item-card-head">
          <div class="item-card-icon">
            <svg class="paper" aria-hidden="true"><use href="${ITEM_ICON_SYMBOL[id]}"/></svg>
          </div>
          <div class="item-card-titles">
            <strong>${def.nameZh}</strong>
            <div class="item-card-badges">${badge}</div>
          </div>
          <div class="warehouse-qty${count > 0 ? " has-stock" : ""}">×${count}</div>
        </header>
        <p class="item-card-desc">${def.summary}</p>
      `;
      cards.push(card);
    }

    grid.replaceChildren(...cards);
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
