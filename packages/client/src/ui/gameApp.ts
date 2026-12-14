import {
  analyzeCombo,
  canBeat,
  formatComboLabel,
  getCharacterDefinition,
  getRelativeSeats,
  hasAnyBeatingMove,
  isPlayableCharacterId,
  previewCaesarCut,
  type Card,
  type GameEvent,
  type PlayableCharacterId,
  type PlayerViewState,
  type ReactionMode,
  type SeatIndex,
} from "@skill-poker/game-core";
import {
  ALL_PAPER_CARDS,
  COURT_ART_MANIFEST,
  applyCharacterBustImage,
  createPreviewCard,
} from "../paper/cards.js";
import { Motion, createPose, type AnimatedCard, type CardPose, type CardZone } from "../paper/motion.js";
import { PaperSound } from "../paper/sound.js";
import { ColyseusSessionAdapter } from "../session/colyseusAdapter.js";
import { LocalSessionAdapter } from "../session/localAdapter.js";
import type { GameSessionAdapter, SessionRoomInfo } from "../session/types.js";

type RelativeSeatKey = "player" | "left" | "right";
type ScreenState = "select" | "auction" | "landlord" | "table" | "result";

interface DeskMetrics {
  width: number;
  height: number;
  mobile: boolean;
  mat: DOMRect;
  center: number;
  deck: CardPose;
  middle: CardPose;
  stack: CardPose;
  seats: Record<"left" | "right", CardPose>;
  handStart: number;
  handEnd: number;
}

interface DragState {
  id: number;
  start: AnimatedCard;
  x: number;
  y: number;
  was: boolean;
  before: Set<string>;
  moved: boolean;
  up: boolean;
}

const ZONE_DEPTHS: Record<CardZone, number> = {
  discard: 1,
  left: 70,
  right: 100,
  stock: 140,
  played: 210,
  hand: 240,
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function queryRequired<T extends HTMLElement>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing required DOM element: ${selector}`);
  return el;
}

export class SkillPokerApp {
  private readonly sandboxEnabled =
    new URLSearchParams(window.location.search).get("sandbox") === "1";
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  private readonly app = queryRequired<HTMLElement>("#app");
  private readonly table = queryRequired<HTMLElement>("#table");
  private readonly drawButton = queryRequired<HTMLButtonElement>("#deck");
  private readonly statusEl = queryRequired<HTMLElement>("#status");
  private readonly toastEl = queryRequired<HTMLElement>("#toast");
  private readonly doubleEl = queryRequired<HTMLElement>("#double-receive");
  private readonly argineBannerEl = queryRequired<HTMLElement>("#argine-banner");
  private readonly trapBar = queryRequired<HTMLElement>("#trap-bar");
  private readonly trapPreviewEl = queryRequired<HTMLElement>("#trap-preview");
  private readonly trapConfirmBtn = queryRequired<HTMLButtonElement>("#trap-confirm");
  private readonly trapSkipBtn = queryRequired<HTMLButtonElement>("#trap-skip");
  private readonly cutButton = queryRequired<HTMLButtonElement>("#skill-action");
  private readonly scissorsEl = queryRequired<HTMLElement>(".scissors");
  private readonly caesarBar = queryRequired<HTMLElement>("#caesar-bar");
  private readonly caesarPreviewEl = queryRequired<HTMLElement>("#caesar-preview");
  private readonly caesarConfirmBtn = queryRequired<HTMLButtonElement>("#caesar-confirm");
  private readonly caesarPassBtn = queryRequired<HTMLButtonElement>("#caesar-pass");
  private readonly caesarTimerRing = queryRequired<HTMLElement>("#caesar-timer-ring");
  private readonly caesarTimerSec = queryRequired<HTMLElement>("#caesar-timer-sec");
  private readonly reactionToggle = queryRequired<HTMLElement>("#reaction-toggle");
  private readonly roomHud = queryRequired<HTMLElement>("#room-hud");
  private readonly roomCodePill = queryRequired<HTMLElement>("#room-code-pill");
  private readonly onlineBar = queryRequired<HTMLElement>("#online-bar");
  private readonly onlineStatus = queryRequired<HTMLElement>("#online-status");
  private readonly roomCodeInput = queryRequired<HTMLInputElement>("#room-code-input");
  private readonly lobbyPanel = queryRequired<HTMLElement>("#lobby-panel");
  private readonly startBtn = queryRequired<HTMLButtonElement>("#start-match");

  private readonly cards: AnimatedCard[] = [];
  private readonly cardById = new Map<string, AnimatedCard>();
  private zones: Record<CardZone, AnimatedCard[]> = {
    left: [],
    right: [],
    hand: [],
    stock: [],
    played: [],
    discard: [],
  };

  private selectedIds = new Set<string>();
  private cutTargetIds = new Set<string>();
  private trapDraftIds = new Set<string>();
  private pendingGeneratedIds = new Set<string>();
  private hovered: AnimatedCard | null = null;
  private drag: DragState | null = null;
  private desk!: DeskMetrics;

  private playMode: "local" | "online" = "local";
  private selectedHero: PlayableCharacterId = "lahire";
  private screen: ScreenState = "select";
  private visualMode = "select";

  private session: GameSessionAdapter | null = null;
  private unsubscribeSession: (() => void) | null = null;
  private snapshot: PlayerViewState | null = null;
  private roomInfo: SessionRoomInfo | null = null;

  private toastCancel: (() => void) | null = null;
  private iconCancel: (() => void) | null = null;
  private countdownInterval: ReturnType<typeof setInterval> | null = null;
  private bubbleTimers: Record<RelativeSeatKey, ReturnType<typeof setTimeout> | null> = {
    player: null,
    left: null,
    right: null,
  };
  private displayedScores: Record<RelativeSeatKey, number> = {
    player: 1000,
    left: 1000,
    right: 1000,
  };
  private dealingAnimationActive = false;
  private pendingPlayFly: { seat: SeatIndex; cardIds: Set<string> } | null = null;
  private lastKnownAwakened = false;

  constructor() {
    this.setupSandboxControls();
    this.measure();
    this.initCards();
    this.bindEvents();
    this.updateSelectScreenUI();
    this.layout();
    this.exposeDebugHandle();
  }

  private setupSandboxControls(): void {
    const toolsBar = queryRequired<HTMLElement>("#tools-bar");
    toolsBar.classList.toggle("sandbox-enabled", this.sandboxEnabled);
    for (const btn of document.querySelectorAll<HTMLElement>(".sandbox-only")) {
      btn.hidden = !this.sandboxEnabled;
    }
  }

  private initCards(): void {
    const handHost = queryRequired<HTMLElement>("#hand");
    for (const card of ALL_PAPER_CARDS) {
      this.registerAnimatedCard(card, handHost);
    }
  }

  private registerAnimatedCard(card: Card, handHost: HTMLElement): AnimatedCard {
    const existing = this.cardById.get(card.id);
    if (existing) return existing;

    const animated = Motion.init(card, { ...this.desk.stack, alpha: 0 });
    this.cards.push(animated);
    this.cardById.set(card.id, animated);
    this.zones.discard.push(animated);
    handHost.append(animated.element);

    animated.element.addEventListener("pointerdown", (e) => this.onCardPointerDown(e, animated));
    animated.element.addEventListener("pointerenter", (e) => {
      if (
        this.drag ||
        e.pointerType === "touch" ||
        this.screen !== "table" ||
        animated.zone !== "hand"
      ) {
        return;
      }
      this.hovered = animated;
      PaperSound.play("slide");
      this.layout();
    });
    animated.element.addEventListener("pointerleave", () => {
      if (this.hovered !== animated) return;
      this.hovered = null;
      if (!this.drag) this.layout();
    });
    animated.element.addEventListener("click", (e) => {
      if (animated.zone === "played") {
        this.onTableCardClick(animated);
      } else if (animated.zone === "hand" && this.screen === "table" && !e.detail) {
        if (this.isMyTrapSetup()) {
          this.toggleTrapDraft(animated.id);
        } else {
          this.toggleHandCardSelection(animated.id);
        }
        this.layout();
      }
    });
    return animated;
  }

  private purgeGeneratedCards(): void {
    for (let i = this.cards.length - 1; i >= 0; i -= 1) {
      const item = this.cards[i];
      if (!item || !item.card.isGenerated) continue;
      item.element.remove();
      this.cards.splice(i, 1);
      this.cardById.delete(item.id);
    }
    for (const key of ["left", "right", "hand", "stock", "played", "discard"] as const) {
      this.zones[key] = this.zones[key].filter((c) => !c.card.isGenerated);
    }
    this.pendingGeneratedIds.clear();
  }

  private bindEvents(): void {
    this.app.addEventListener("pointermove", (e) => this.onPointerMove(e));
    this.app.addEventListener("pointerup", (e) => this.onPointerFinish(e, false));
    this.app.addEventListener("pointercancel", (e) => this.onPointerFinish(e, true));
    this.app.addEventListener("lostpointercapture", (e) => this.onPointerFinish(e, true));
    this.app.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this.clearSelections();
    });

    document.addEventListener("pointerdown", PaperSound.unlock, true);
    document.addEventListener("keydown", (e) => {
      PaperSound.unlock();
      if (e.key === "Escape") {
        if (this.isMyCaesarWindow()) {
          void this.dispatchAction({ type: "reaction_pass" });
        } else {
          this.clearSelections();
        }
      }
      if (
        e.code === "Space" &&
        !e.repeat &&
        this.screen === "table" &&
        !this.isMyTrapSetup() &&
        (this.selectedIds.size > 0 || e.target === document.body)
      ) {
        if (document.activeElement instanceof HTMLInputElement) return;
        e.preventDefault();
        void this.playSelectedCards();
      }
    });

    window.addEventListener("resize", () => {
      this.measure();
      this.layout();
    });

    // Character standees
    for (const button of document.querySelectorAll<HTMLButtonElement>("[data-character]")) {
      button.addEventListener("click", () => {
        const hero = button.dataset.character;
        if (!hero || !isPlayableCharacterId(hero)) return;
        this.selectedHero = hero;
        PaperSound.play("slide");
        this.updateSelectScreenUI();
        if (this.session && this.snapshot?.phase === "character_select") {
          void this.dispatchAction({ type: "select_character", characterId: hero });
        }
      });
    }

    // Dual-mode tabs (local vs online)
    for (const tab of document.querySelectorAll<HTMLButtonElement>("[data-play-mode]")) {
      tab.addEventListener("click", () => {
        const nextMode = tab.dataset.playMode === "online" ? "online" : "local";
        if (nextMode === this.playMode) return;
        this.playMode = nextMode;
        PaperSound.play("slide");
        this.onlineStatus.textContent = "";
        this.updateSelectScreenUI();
      });
    }

    // Bid buttons
    for (const button of document.querySelectorAll<HTMLButtonElement>("[data-bid]")) {
      button.addEventListener("click", () => {
        const bid = Number(button.dataset.bid);
        if (bid === 0 || bid === 1 || bid === 2 || bid === 3) {
          void this.dispatchAction({ type: "place_bid", bid });
        }
      });
    }

    // Reaction mode toggle (AUTO / ON / OFF)
    for (const button of document.querySelectorAll<HTMLButtonElement>("[data-reaction-mode]")) {
      button.addEventListener("click", () => {
        const mode = button.dataset.reactionMode as ReactionMode | undefined;
        if (mode !== "AUTO" && mode !== "ON" && mode !== "OFF") return;
        PaperSound.play("slide");
        void this.dispatchAction({ type: "set_reaction_mode", mode });
      });
    }

    // Room code click-to-copy
    this.roomCodePill.addEventListener("click", () => {
      const code = this.roomInfo?.roomCode;
      if (!code) return;
      void navigator.clipboard?.writeText(code).catch(() => {});
      this.showToast(`已复制房号 ${code}`);
    });

    // Named actions
    const actionHandlers: Record<string, () => void> = {
      audio: () => this.toggleAudio(),
      "start-match": () => void this.startLocalMatch(),
      "create-room": () => void this.connectOnline("create"),
      "join-room": () => void this.connectOnline("join"),
      "quick-match": () => void this.connectOnline("quick"),
      "toggle-ready": () => this.toggleLobbyReady(),
      "fill-ai-start": () => void this.dispatchAction({ type: "fill_ai_and_start" }),
      "leave-room": () => void this.returnToSelect(),
      "back-to-select": () => void this.returnToSelect(),
      "start-play": () => void this.dispatchAction({ type: "confirm_landlord" }),
      play: () => void this.playSelectedCards(),
      pass: () => void this.dispatchAction({ type: "pass" }),
      skill: () => this.onSkillButtonClick(),
      "caesar-confirm": () => void this.confirmCaesarCut(),
      "caesar-pass": () => void this.dispatchAction({ type: "reaction_pass" }),
      "trap-confirm": () => void this.confirmTrapSetup(false),
      "trap-skip": () => void this.confirmTrapSetup(true),
      rematch: () => void this.dispatchAction({ type: "rematch" }),
      "change-character": () => void this.returnToSelect(),
      // Sandbox-only (?sandbox=1) actions
      shuffle: () => this.runSandboxAction("restart"),
      deal: () => this.runSandboxAction("restart"),
      bomb: () => this.runSandboxAction("bomb"),
      "finish-demo": () => this.showToast("正式对局请通过正常出牌结算"),
      draw: () => {
        if (this.snapshot?.phase === "landlord_reveal") {
          void this.dispatchAction({ type: "confirm_landlord" });
        }
      },
    };

    for (const button of document.querySelectorAll<HTMLElement>("[data-action]")) {
      const key = button.dataset.action;
      if (key && actionHandlers[key]) {
        button.addEventListener("click", actionHandlers[key]);
      }
    }
  }

  private runSandboxAction(kind: "restart" | "bomb"): void {
    if (!this.sandboxEnabled) return;
    if (this.session instanceof LocalSessionAdapter) {
      if (kind === "restart") this.session.sandboxRestartRound();
      else this.session.sandboxTriggerDemoBomb();
    }
  }

  private toggleAudio(): void {
    const enabled = PaperSound.toggle();
    const bell = queryRequired<HTMLButtonElement>("#audio-button");
    bell.setAttribute("aria-pressed", String(enabled));
    bell.title = enabled ? "关闭声音" : "开启声音";
    const cap = bell.querySelector(".caption");
    if (cap) cap.textContent = enabled ? "声音开" : "已静音";
  }

  private updateSelectScreenUI(): void {
    for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-character]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.character === this.selectedHero));
    }
    for (const tab of document.querySelectorAll<HTMLButtonElement>("[data-play-mode]")) {
      tab.setAttribute("aria-selected", String(tab.dataset.playMode === this.playMode));
    }
    const inOnlineLobby =
      this.playMode === "online" &&
      this.roomInfo?.mode === "online" &&
      this.roomInfo.waitingForPlayers;
    this.startBtn.hidden = this.playMode !== "local";
    this.onlineBar.hidden = this.playMode !== "online" || inOnlineLobby;
    this.lobbyPanel.hidden = !inOnlineLobby;
    this.app.dataset.hero = this.selectedHero;
  }

  private async startLocalMatch(): Promise<void> {
    await this.teardownSession();
    const adapter = new LocalSessionAdapter();
    this.attachSession(adapter);
    await adapter.connect({ characterId: this.selectedHero, playerName: "我方" });
  }

  private async connectOnline(action: "create" | "join" | "quick"): Promise<void> {
    const code = this.roomCodeInput.value.trim();
    if (action === "join" && !/^[0-9]{6}$/.test(code)) {
      this.onlineStatus.textContent = "请输入 6 位数字房号";
      return;
    }

    this.onlineStatus.textContent = "正在连接联机服务器…";
    await this.teardownSession();
    const adapter = new ColyseusSessionAdapter();
    this.attachSession(adapter);

    try {
      await adapter.connect({
        action,
        roomCode: action === "join" ? code : undefined,
        characterId: this.selectedHero,
        playerName: action === "create" ? "房主" : "牌友",
      });
      this.onlineStatus.textContent = "";
    } catch (err) {
      const message = err instanceof Error ? err.message : "连接服务器失败，请确认服务端已启动";
      this.onlineStatus.textContent = message;
      await this.teardownSession();
      this.updateSelectScreenUI();
    }
  }

  private toggleLobbyReady(): void {
    if (!this.snapshot || !this.roomInfo) return;
    const mySeat = this.snapshot.seats[this.snapshot.viewerSeat];
    void this.dispatchAction({ type: "set_ready", ready: !mySeat.ready });
  }

  private async returnToSelect(): Promise<void> {
    await this.teardownSession();
    this.clearCountdownInterval();
    Motion.interrupt();
    this.purgeGeneratedCards();
    this.selectedIds.clear();
    this.cutTargetIds.clear();
    this.trapDraftIds.clear();
    this.snapshot = null;
    this.roomInfo = null;
    this.screen = "select";
    this.visualMode = "select";
    this.lastKnownAwakened = false;
    this.displayedScores = { player: 1000, left: 1000, right: 1000 };
    for (const key of ["player", "left", "right"] as const) {
      const el = document.querySelector(`#score-${key}`);
      if (el) el.textContent = "1,000";
    }
    this.zones = {
      left: [],
      right: [],
      hand: [],
      stock: [],
      played: [],
      discard: [...this.cards],
    };
    this.caesarBar.hidden = true;
    this.trapBar.hidden = true;
    this.argineBannerEl.hidden = true;
    this.doubleEl.hidden = true;
    this.statusEl.textContent = "";
    this.toastEl.hidden = true;
    this.reactionToggle.hidden = true;
    this.roomHud.hidden = true;
    this.app.classList.remove("cut-mode");
    this.app.dataset.screen = "select";
    this.app.dataset.mode = "select";
    this.updateSelectScreenUI();
    this.layout();
  }

  private attachSession(adapter: GameSessionAdapter): void {
    this.session = adapter;
    this.unsubscribeSession = adapter.subscribe({
      onEvents: (events) => this.handleGameEvents(events),
      onSnapshot: (snapshot, roomInfo) => this.handleSnapshot(snapshot, roomInfo),
      onError: (_code, message) => {
        this.showToast(message);
        this.shakeSelectedCards();
      },
      onDisconnected: (reason) => {
        if (this.screen !== "select") {
          this.showToast(reason ?? "连接已断开");
        }
      },
    });
  }

  private async teardownSession(): Promise<void> {
    this.unsubscribeSession?.();
    this.unsubscribeSession = null;
    if (this.session) {
      const prev = this.session;
      this.session = null;
      await prev.disconnect();
    }
  }

  private async dispatchAction(action: Parameters<GameSessionAdapter["dispatch"]>[0]): Promise<void> {
    if (!this.session) return;
    await this.session.dispatch(action);
  }

  private handleGameEvents(events: readonly GameEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case "DEALT":
          this.purgeGeneratedCards();
          this.selectedIds.clear();
          this.cutTargetIds.clear();
          this.trapDraftIds.clear();
          this.lastKnownAwakened = false;
          this.dealingAnimationActive = true;
          PaperSound.play("riffle");
          if (event.redealCount > 0) {
            this.showToast(`无人叫地主 · 第 ${event.redealCount} 次重新发牌`);
          }
          break;
        case "BID_PLACED":
          PaperSound.play("slam");
          this.showSeatBubbleByAbsoluteSeat(
            event.seat,
            event.bid === 0 ? "不叫" : `叫 ${event.bid} 分`,
            1200,
          );
          break;
        case "LANDLORD_DECIDED":
          PaperSound.play("riffle");
          if (event.forced) {
            this.showToast("连续无人叫地主 · 首家以 1 分接任地主");
          }
          break;
        case "CARDS_PLAYED":
          this.pendingPlayFly = {
            seat: event.seat,
            cardIds: new Set(event.cards.map((c) => c.id)),
          };
          PaperSound.play("slam");
          break;
        case "BOMB_TRIGGERED":
          PaperSound.play("bell");
          this.showToast(
            event.kind === "rocket"
              ? `王炸！倍率翻倍至 ×${event.multiplier}`
              : `炸弹！倍率翻倍至 ×${event.multiplier}`,
            1900,
          );
          break;
        case "PASSED":
          PaperSound.play("slide");
          this.showSeatBubbleByAbsoluteSeat(event.seat, "PASS", 1100);
          break;
        case "LA_HIRE_AWAKENED":
          PaperSound.play("bell");
          this.showToast("♥J 拉海尔觉醒 · 狂热冲锋！下家须双接", 2200);
          break;
        case "DOUBLE_RECEIVE_UPDATED":
          if (event.status === "activated" || event.status === "progressed") {
            this.popElement(this.doubleEl);
          } else if (event.status === "broken_by_bomb") {
            this.showToast("炸弹直接击破双接压制！", 1600);
          }
          break;
        case "RESPONSE_WINDOW_OPENED":
          if (this.roomInfo && event.responderSeat === this.roomInfo.mySeat) {
            this.cutTargetIds.clear();
            this.snipIcon();
            PaperSound.play("slide");
          }
          break;
        case "CAESAR_CUT": {
          this.snipIcon();
          PaperSound.play("cut");
          for (const removed of event.removedCards) {
            const anim = this.cardById.get(removed.id);
            if (anim) this.splitCardAnimation(anim);
          }
          const seatLabel = this.getRelativeLabelForSeat(event.seat);
          this.showToast(
            `${seatLabel}发动分而治之 · 剪去 ${event.removedCards.length} 张 → ${formatComboLabel(event.remainingCombo)}`,
            2200,
          );
          break;
        }
        case "REACTION_HESITATED":
          this.showSeatBubbleByAbsoluteSeat(event.seat, "✂ 暂且放过…", 750, true);
          break;
        case "RESPONSE_WINDOW_CLOSED":
          if (this.roomInfo && event.responderSeat === this.roomInfo.mySeat) {
            this.cutTargetIds.clear();
            if (event.reason === "timeout") {
              this.showToast("响应超时 · 自动放过，保留削牌次数", 1600);
            }
          }
          break;
        case "ARGINE_MISSION_ASSIGNED":
          if (this.roomInfo && event.seat === this.roomInfo.mySeat) {
            this.showToast(`♣Q 密文任务：${event.mission.label}`, 2200);
          }
          break;
        case "ARGINE_AWAKENED":
          PaperSound.play("bell");
          this.showToast(
            `${this.getRelativeLabelForSeat(event.seat)}觉醒 · 密文重铸！接下来 ${event.chargesLeft} 手出牌复制字母牌`,
            2400,
          );
          break;
        case "ARGINE_LETTER_ADDED":
          PaperSound.play("slide");
          if (event.card) {
            this.pendingGeneratedIds.add(event.card.id);
            this.showToast(
              `密文重铸 · 复制 ${event.card.label} 入手（剩余 ${event.chargesLeft} 次）`,
              2000,
            );
          } else {
            const label = this.getRelativeLabelForSeat(event.seat);
            this.showSeatBubbleByAbsoluteSeat(event.seat, "密文 +1", 1100);
            this.showToast(`${label}发动密文重铸 · 复制 1 张字母牌（剩余 ${event.chargesLeft} 次）`, 1800);
          }
          break;
        case "PALLAS_TRAPS_PLACED": {
          PaperSound.play("slide");
          const label = this.getRelativeLabelForSeat(event.seat);
          if (event.placedCount > 0) {
            this.showSeatBubbleByAbsoluteSeat(event.seat, `伏兵 ×${event.placedCount}`, 1200);
            this.showToast(`${label}已在手牌暗置 ${event.placedCount} 处伏兵`, 1800);
          }
          break;
        }
        case "PALLAS_TRAP_TRIGGERED": {
          PaperSound.play("bell");
          const ownerLabel = this.getRelativeLabelForSeat(event.ownerSeat);
          const victimLabel = this.getRelativeLabelForSeat(event.victimSeat);
          this.showSeatBubbleByAbsoluteSeat(event.ownerSeat, "伏兵反客！", 1600, true);
          this.showToast(
            `♠Q 智计伏兵触发！${victimLabel}打出的${formatComboLabel(event.combo)}反归${ownerLabel}所有！`,
            2600,
          );
          break;
        }
        case "PALLAS_TRAP_DISARMED":
          PaperSound.play("cut");
          this.showToast("✂ 凯撒剪破伏兵 · 帕拉斯的陷阱被拆除！", 2000);
          break;
        case "ROUND_SETTLED":
          PaperSound.play("bell");
          break;
      }
    }
  }

  private handleSnapshot(snapshot: PlayerViewState, roomInfo: SessionRoomInfo): void {
    const prevScreen = this.screen;
    this.snapshot = snapshot;
    this.roomInfo = roomInfo;

    // Determine screen & visual mode from authoritative phase
    if (snapshot.phase === "character_select") {
      this.screen = "select";
      this.visualMode = "select";
    } else if (snapshot.phase === "dealing" || snapshot.phase === "bidding") {
      this.screen = "auction";
      this.visualMode = snapshot.currentSeat === snapshot.viewerSeat ? "bid" : "bid-ai";
    } else if (snapshot.phase === "landlord_reveal") {
      this.screen = "landlord";
      this.visualMode = "landlord";
    } else if (snapshot.phase === "round_end") {
      this.screen = "result";
      this.visualMode = "result";
    } else {
      this.screen = "table";
      this.visualMode = this.isMyCaesarWindow()
        ? "cut"
        : this.isMyTrapSetup()
          ? "trap-setup"
          : "ready";
    }

    this.app.dataset.screen = this.screen;
    this.app.dataset.mode = this.visualMode;

    const mySeatView = snapshot.seats[snapshot.viewerSeat];
    if (isPlayableCharacterId(mySeatView.characterId)) {
      this.selectedHero = mySeatView.characterId;
    }
    this.app.dataset.hero = this.selectedHero;

    if (prevScreen === "select" && this.screen !== "select") {
      this.measure();
    }

    // Prune selections no longer in hand / table
    const myHandIdSet = new Set(snapshot.myHand.map((c) => c.id));
    for (const id of [...this.selectedIds]) {
      if (!myHandIdSet.has(id)) this.selectedIds.delete(id);
    }
    for (const id of [...this.trapDraftIds]) {
      if (!myHandIdSet.has(id)) this.trapDraftIds.delete(id);
    }
    if (!this.isMyTrapSetup()) {
      this.trapDraftIds.clear();
    }
    const tableIdSet = new Set(snapshot.tableCards.map((c) => c.id));
    for (const id of [...this.cutTargetIds]) {
      if (!tableIdSet.has(id)) this.cutTargetIds.delete(id);
    }
    if (!this.isMyCaesarWindow()) {
      this.cutTargetIds.clear();
    }

    this.reconcileCardZones(snapshot);
    this.syncHUD(snapshot, roomInfo);
    this.syncCountdownTimer(roomInfo);
  }

  private reconcileCardZones(snapshot: PlayerViewState): void {
    const handHost = queryRequired<HTMLElement>("#hand");
    for (const card of [...snapshot.myHand, ...snapshot.tableCards, ...snapshot.discardCards]) {
      if (!this.cardById.has(card.id)) {
        this.registerAnimatedCard(card, handHost);
      }
    }

    const rel = getRelativeSeats(snapshot.viewerSeat);
    const handIds = snapshot.myHand.map((c) => c.id);
    const playedIds = snapshot.tableCards.map((c) => c.id);
    const allocated = new Set<string>([...handIds, ...playedIds]);

    const prevLeft = this.zones.left.filter((c) => !allocated.has(c.id));
    const prevRight = this.zones.right.filter((c) => !allocated.has(c.id));
    const prevStock = this.zones.stock.filter((c) => !allocated.has(c.id));

    const leftTargetCount = snapshot.seats[rel.left].handCount;
    const rightTargetCount = snapshot.seats[rel.right].handCount;
    const stockTargetCount = snapshot.bottomCount;

    const leftCards = prevLeft.slice(0, leftTargetCount);
    const rightCards = prevRight.slice(0, rightTargetCount);
    const stockCards = prevStock.slice(0, stockTargetCount);

    for (const c of [...leftCards, ...rightCards, ...stockCards]) allocated.add(c.id);

    const unusedPool = this.cards.filter((c) => !allocated.has(c.id));
    const takeFromPool = (list: AnimatedCard[], needed: number): void => {
      while (list.length < needed && unusedPool.length > 0) {
        const next = unusedPool.shift();
        if (next) list.push(next);
      }
    };

    takeFromPool(leftCards, leftTargetCount);
    takeFromPool(rightCards, rightTargetCount);
    takeFromPool(stockCards, stockTargetCount);

    const newHand = handIds
      .map((id) => this.cardById.get(id))
      .filter((c): c is AnimatedCard => c !== undefined);
    const newPlayed = playedIds
      .map((id) => this.cardById.get(id))
      .filter((c): c is AnimatedCard => c !== undefined);

    const prevZones = this.zones;
    this.zones = {
      hand: newHand,
      played: newPlayed,
      left: leftCards,
      right: rightCards,
      stock: stockCards,
      discard: unusedPool,
    };

    const motions = new Map<AnimatedCard, (item: AnimatedCard, goal: CardPose, idx: number) => void>();

    if (this.dealingAnimationActive) {
      this.dealingAnimationActive = false;
      const dealOrder: Array<{ card: AnimatedCard; zone: CardZone }> = [];
      const maxPile = Math.max(leftCards.length, rightCards.length, newHand.length);
      for (let i = 0; i < maxPile; i += 1) {
        if (leftCards[i]) dealOrder.push({ card: leftCards[i]!, zone: "left" });
        if (rightCards[i]) dealOrder.push({ card: rightCards[i]!, zone: "right" });
        if (newHand[i]) dealOrder.push({ card: newHand[i]!, zone: "hand" });
      }
      for (const sc of stockCards) dealOrder.push({ card: sc, zone: "stock" });

      dealOrder.forEach(({ card, zone }, idx) => {
        motions.set(card, (item, goal) => {
          const start = { ...this.desk.stack, y: this.desk.stack.y - (54 - idx) * 0.12, alpha: 1 };
          Motion.snap(item, start);
          item.element.style.zIndex = String(420 + idx);
          Motion.fly(
            item,
            { ...goal, alpha: 1 },
            280,
            60 + idx * 14,
            zone === "stock" ? 14 : zone === "hand" ? 64 : 84,
            22,
          );
        });
      });
    } else if (this.pendingPlayFly) {
      const flyInfo = this.pendingPlayFly;
      this.pendingPlayFly = null;
      const originSide: RelativeSeatKey =
        flyInfo.seat === rel.self ? "player" : flyInfo.seat === rel.left ? "left" : "right";

      newPlayed.forEach((card, idx) => {
        if (!flyInfo.cardIds.has(card.id)) return;
        motions.set(card, (item, goal) => {
          // If played by an opponent whose hidden card wasn't previously positioned at their stack,
          // start the flight cleanly from that opponent's stack!
          if (originSide !== "player") {
            const seatPose = this.desk.seats[originSide];
            if (!prevZones[originSide].includes(item)) {
              Motion.snap(item, { ...seatPose, flip: 180, alpha: 1 });
            }
          }
          item.element.style.zIndex = String(520 + idx);
          Motion.fly(item, goal, 232, idx * 18, 40, 25, "slam", {
            x: this.desk.center + (goal.x - this.desk.center) * 0.54,
          });
        });
      });
    }

    if (this.pendingGeneratedIds.size > 0) {
      const generatedNow = [...this.pendingGeneratedIds];
      this.pendingGeneratedIds.clear();
      for (const genId of generatedNow) {
        const anim = this.cardById.get(genId);
        if (!anim || !newHand.includes(anim)) continue;
        motions.set(anim, (item, goal) => {
          Motion.snap(item, { ...this.desk.middle, flip: 180, alpha: 1 });
          item.element.style.zIndex = "560";
          Motion.fly(item, { ...goal, alpha: 1 }, 320, 40, 68, 24);
        });
      }
    }

    this.layout(motions);
  }

  private measure(): void {
    const width = this.app.clientWidth || window.innerWidth;
    const height = this.app.clientHeight || window.innerHeight;
    const mobile = window.matchMedia("(max-width: 700px) and (orientation: portrait)").matches;
    const mat = this.table.getBoundingClientRect();
    const center = mat.x + mat.width / 2;
    const clip = this.drawButton.getBoundingClientRect();
    const deck = createPose(
      clip.left + clip.width / 2,
      clip.y + clip.height * 0.42,
      Math.max(36, clip.height * 0.51),
      0,
      180,
      3,
    );
    const middle = createPose(
      center,
      mat.y + mat.height * 0.49,
      Math.max(48, Math.min(mat.height * 0.302, mat.width * 0.156)),
      0,
      0,
      6,
    );
    const stack = createPose(center, mat.y + mat.height * 0.5, middle.size * 0.91, 0, 180, 3);
    const playerBox = queryRequired<HTMLElement>(".player").getBoundingClientRect();
    const railBox = queryRequired<HTMLElement>(".action-rail").getBoundingClientRect();
    const handStart = mobile ? 12 : Math.max(140, playerBox.right + 36);
    const handEnd = mobile ? width - 12 : Math.min(width - 180, railBox.left - 44);
    const leftBox = queryRequired<HTMLElement>("#left-stack").getBoundingClientRect();
    const rightBox = queryRequired<HTMLElement>("#right-stack").getBoundingClientRect();

    this.desk = {
      width,
      height,
      mobile,
      mat,
      center,
      deck,
      middle,
      stack,
      seats: {
        left: createPose(
          leftBox.left + leftBox.width / 2,
          leftBox.top + leftBox.height * 0.36,
          Math.max(34, leftBox.width * 0.31),
          0,
          180,
        ),
        right: createPose(
          rightBox.left + rightBox.width / 2,
          rightBox.top + rightBox.height * 0.36,
          Math.max(34, rightBox.width * 0.31),
          0,
          180,
        ),
      },
      handStart,
      handEnd,
    };
  }

  private targetPose(card: AnimatedCard, zone: CardZone, index: number, length: number): CardPose {
    const { width, height, mat, deck, middle, stack, seats, mobile, handStart, handEnd } = this.desk;
    const offset = index - (length - 1) / 2;
    const unit = length > 1 ? offset / ((length - 1) / 2) : 0;

    if (zone === "hand") {
      const rows = mobile && length > 10;
      const columns = rows ? Math.ceil(length / 2) : length;
      const row = Math.floor(index / columns);
      const position = (index % columns) - (columns - 1) / 2;
      const arc = position / Math.max(4, (columns - 1) / 2);
      const size = mobile
        ? Math.min(height * 0.085, width * 0.17)
        : Math.min(height * 0.139, width * 0.087);
      const spread = Math.max(size, handEnd - handStart - size);
      const step = Math.min(size * 0.76, spread / Math.max(1, columns - 1));
      const focus = this.hovered === card && !this.drag;
      const raised = this.selectedIds.has(card.id) || this.trapDraftIds.has(card.id);
      const lift = raised ? size * (mobile ? 0.2 : 0.275) : focus ? size * 0.115 : 0;
      const x = (handStart + handEnd) / 2 + position * step;
      const y = height * (mobile ? (rows ? 0.66 + row * 0.12 : 0.72) : 0.83);
      return createPose(
        x,
        y + size * (mobile ? 0.06 : 0.138) * arc * arc - lift,
        size,
        arc * (mobile ? 4 : 7) + (focus ? -1.5 : 0),
        0,
        5 + lift * 0.65,
        this.screen === "select" ? 0 : 1,
      );
    }

    if (zone === "played") {
      if (this.screen === "result" || this.screen === "select") {
        return { ...middle, alpha: 0, lift: 0 };
      }
      const size = middle.size * (length > 9 ? 0.83 : 1);
      const step = Math.min(
        size * 1.075,
        (mat.width * (mobile ? 0.75 : 0.61) - size) / Math.max(1, length - 1),
      );
      const spread = length < 5 ? 6 : 4;
      const isMarkedCut = this.cutTargetIds.has(card.id);
      return createPose(
        middle.x + offset * step,
        middle.y + Math.abs(unit) * size * 0.057 - (isMarkedCut ? size * 0.18 : 0),
        size,
        unit * spread - 1.35 + (isMarkedCut ? -4 : 0),
        0,
        isMarkedCut ? 18 : 6,
        1,
      );
    }

    if (zone === "stock") {
      if (this.screen === "select") return { ...stack, alpha: 0, lift: 0 };
      if (length > 3) return { ...stack, y: stack.y - index * 0.126, alpha: 1 };
      return {
        ...deck,
        x: deck.x + offset * deck.size * 0.66,
        y: deck.y + Math.abs(offset) * 3,
        angle: offset * 9 - 2,
        lift: card === this.hovered ? 13 : 2,
        alpha: 1,
      };
    }

    if (zone === "left" || zone === "right") {
      if (this.screen === "select") return { ...seats[zone], alpha: 0, lift: 0 };
      const seat = seats[zone];
      const lean = zone === "left" ? -6 : 6;
      return {
        ...seat,
        x: seat.x + unit * seat.size * 0.84,
        y: seat.y + unit * unit * seat.size * 0.14,
        angle: lean + unit * 16,
        alpha: index < length - 1 && index % Math.max(1, Math.ceil(length / 6)) ? 0 : 1,
      };
    }

    return { ...card.pose, alpha: 0, lift: 0 };
  }

  private layout(
    motions?: Map<AnimatedCard, (item: AnimatedCard, goal: CardPose, index: number) => void>,
  ): void {
    const canCutTable = this.isMyCaesarWindow();
    const canTouchHand = this.screen === "table";
    const mySkill = this.snapshot?.seats[this.snapshot.viewerSeat]?.skillState;
    const confirmedTraps = new Set<string>(
      mySkill?.kind === "pallas" ? mySkill.trappedCardIds : [],
    );

    for (const zone of ["discard", "left", "right", "stock", "played", "hand"] as const) {
      const pile = this.zones[zone];
      pile.forEach((card, index) => {
        const goal = this.targetPose(card, zone, index, pile.length);
        const interactive =
          (canTouchHand && zone === "hand") || (canCutTable && zone === "played");
        const isSelected = this.selectedIds.has(card.id) || this.trapDraftIds.has(card.id);
        const isTrapped =
          zone === "hand" && (this.trapDraftIds.has(card.id) || confirmedTraps.has(card.id));
        card.element.dataset.zone = zone;
        card.element.style.zIndex = String(ZONE_DEPTHS[zone] + index);
        card.element.style.pointerEvents = interactive ? "auto" : "none";
        card.element.tabIndex = interactive ? 0 : -1;
        card.element.setAttribute(
          "aria-hidden",
          String(zone !== "hand" && !(zone === "played" && this.screen === "table")),
        );
        card.element.setAttribute("aria-pressed", String(isSelected));
        card.element.classList.toggle("selected", isSelected);
        card.element.classList.toggle("is-trapped", isTrapped);
        card.element.classList.toggle("cut-target", this.cutTargetIds.has(card.id));
        card.zone = zone;

        const custom = motions?.get(card);
        if (custom) custom(card, goal, index);
        else Motion.aim(card, goal);
      });
    }

    if (this.snapshot && this.roomInfo) {
      this.syncInteractionControls(this.snapshot);
    }
  }

  private syncHUD(snapshot: PlayerViewState, roomInfo: SessionRoomInfo): void {
    const rel = getRelativeSeats(snapshot.viewerSeat);
    const selfSeat = snapshot.seats[rel.self];
    const leftSeat = snapshot.seats[rel.left];
    const rightSeat = snapshot.seats[rel.right];

    this.updateSelectScreenUI();

    // Top-left room HUD
    this.roomHud.hidden = this.screen === "select";
    if (roomInfo.mode === "online" && roomInfo.roomCode) {
      this.roomCodePill.hidden = false;
      this.roomCodePill.textContent = `房号 ${roomInfo.roomCode}`;
      this.roomCodePill.title = "点击复制 6 位房号";
    } else {
      this.roomCodePill.hidden = true;
    }

    // Online Lobby Panel (when waiting in select screen)
    if (roomInfo.mode === "online" && roomInfo.waitingForPlayers) {
      queryRequired<HTMLElement>("#lobby-room-code").textContent = `房号 ${roomInfo.roomCode ?? "------"}`;
      for (const s of [0, 1, 2] as const) {
        const slot = queryRequired<HTMLElement>(`[data-lobby-seat="${s}"]`);
        const seatData = snapshot.seats[s];
        const def = getCharacterDefinition(seatData.characterId);
        const occupied = seatData.connected || seatData.isAI;
        slot.classList.toggle("is-self", s === snapshot.viewerSeat);
        slot.classList.toggle("is-ready", seatData.ready);
        const strong = slot.querySelector("strong");
        const small = slot.querySelector("small");
        if (strong) strong.textContent = occupied ? seatData.name : "等待入座";
        if (small) {
          small.textContent = occupied
            ? `${def.cardCode} ${def.nameZh}${seatData.ready ? " · 已准备" : ""}`
            : "空位（可 AI 补齐）";
        }
      }
      const readyBtn = queryRequired<HTMLButtonElement>("#btn-lobby-ready");
      readyBtn.textContent = selfSeat.ready ? "取消准备" : "准备";
      const fillAiBtn = queryRequired<HTMLButtonElement>("#btn-fill-ai");
      fillAiBtn.hidden = roomInfo.hostSeat !== snapshot.viewerSeat;
    }

    // Corner AUTO / ON / OFF toggle
    this.reactionToggle.hidden = this.screen !== "table";
    for (const btn of this.reactionToggle.querySelectorAll<HTMLButtonElement>("[data-reaction-mode]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.reactionMode === snapshot.myReactionMode));
    }

    // Seat arts, names, public skill badges, counts, scores, landlord crowns, turn indicators
    applyCharacterBustImage(queryRequired<HTMLImageElement>("#player-art"), selfSeat.characterId);
    applyCharacterBustImage(queryRequired<HTMLImageElement>("#left-art"), leftSeat.characterId);
    applyCharacterBustImage(queryRequired<HTMLImageElement>("#right-art"), rightSeat.characterId);

    queryRequired<HTMLElement>("#left-name").textContent = `左家 · ${leftSeat.name}`;
    queryRequired<HTMLElement>("#right-name").textContent = `右家 · ${rightSeat.name}`;
    this.updateOpponentSkillTag("left", leftSeat);
    this.updateOpponentSkillTag("right", rightSeat);

    queryRequired<HTMLElement>("#left-count").textContent = `×${leftSeat.handCount}`;
    queryRequired<HTMLElement>("#right-count").textContent = `×${rightSeat.handCount}`;

    const seatPairs: Array<[RelativeSeatKey, SeatIndex]> = [
      ["player", rel.self],
      ["left", rel.left],
      ["right", rel.right],
    ];
    for (const [key, absSeat] of seatPairs) {
      const el = queryRequired<HTMLElement>(`[data-seat="${key}"]`);
      el.classList.toggle("landlord", snapshot.landlordSeat === absSeat);
      const isTurn =
        ((snapshot.phase === "turn_play" || snapshot.phase === "trap_setup") &&
          snapshot.currentSeat === absSeat) ||
        (snapshot.phase === "pending_resolve" && snapshot.pendingResolve?.responderSeat === absSeat);
      el.classList.toggle("is-turn", isTurn);
      this.updateSeatScore(key, snapshot.seats[absSeat].score);
    }

    // Multiplier seal
    const multEl = queryRequired<HTMLElement>("#multiplier-value");
    const multText = `×${snapshot.multiplier}`;
    if (multEl.textContent !== multText) {
      multEl.textContent = multText;
      multEl.style.fontSize =
        snapshot.multiplier >= 100
          ? `min(${6 / multText.length}vw, ${10 / multText.length}vh)`
          : "";
      if (multEl.parentElement) this.popElement(multEl.parentElement);
    }

    // Empty table watermark
    queryRequired<HTMLElement>("#played").hidden = snapshot.tableCards.length > 0;

    // Stock / Revealed Bottom Cards preview fan
    const stockFan = queryRequired<HTMLElement>("#stock-fan");
    const deckCap = queryRequired<HTMLElement>("#deck-caption");
    if (snapshot.revealedBottomCards.length === 3) {
      stockFan.style.visibility = "visible";
      const fanKey = snapshot.revealedBottomCards.map((c) => c.id).join(",");
      if (stockFan.dataset.cards !== fanKey) {
        stockFan.dataset.cards = fanKey;
        stockFan.replaceChildren(...snapshot.revealedBottomCards.map(createPreviewCard));
      }
      deckCap.textContent = "底牌";
    } else {
      stockFan.style.visibility = "hidden";
      stockFan.dataset.cards = "";
      stockFan.replaceChildren();
      deckCap.textContent = "底牌封存";
    }
    this.drawButton.disabled = snapshot.phase !== "landlord_reveal";

    // Skill ticket (La Hire / Caesar / Argine / Pallas)
    const skillLabelEl = queryRequired<HTMLElement>("#skill-action-label");
    if (selfSeat.skillState.kind === "lahire") {
      skillLabelEl.textContent = "DOUBLE";
      queryRequired<HTMLElement>("#hire-count").textContent = `${pad2(selfSeat.skillState.progress)}/${selfSeat.skillState.threshold}`;
      const awake = selfSeat.skillState.awakened;
      if (awake && !this.lastKnownAwakened && !this.reducedMotion.matches) {
        this.cutButton.animate({ transform: ["rotateX(180deg)", "rotateX(0deg)"] }, 390);
      }
      this.lastKnownAwakened = awake;
      this.cutButton.classList.toggle("awakened", awake);
      this.cutButton.title = `双接 · 己方已出 ${selfSeat.skillState.progress} / ${selfSeat.skillState.threshold} 张`;
      this.argineBannerEl.hidden = true;
    } else if (selfSeat.skillState.kind === "caesar") {
      skillLabelEl.textContent = "CUT";
      queryRequired<HTMLElement>("#caesar-count").textContent = `${pad2(selfSeat.skillState.charges)}/${pad2(selfSeat.skillState.quota)}`;
      this.cutButton.classList.remove("awakened");
      this.cutButton.title = `分而治之 · 剩余 ${selfSeat.skillState.charges} 次 / ${selfSeat.skillState.quota} 张`;
      this.argineBannerEl.hidden = true;
    } else if (selfSeat.skillState.kind === "argine") {
      skillLabelEl.textContent = selfSeat.skillState.awakened ? "ANAGRAM" : "MISSION";
      const awake = selfSeat.skillState.awakened;
      if (awake && !this.lastKnownAwakened && !this.reducedMotion.matches) {
        this.cutButton.animate({ transform: ["rotateX(180deg)", "rotateX(0deg)"] }, 390);
      }
      this.lastKnownAwakened = awake;
      this.cutButton.classList.toggle("awakened", awake);
      queryRequired<HTMLElement>("#argine-count").textContent = awake
        ? `${pad2(selfSeat.skillState.chargesLeft)}/${pad2(selfSeat.skillState.maxCharges)}`
        : selfSeat.skillState.mission?.targetRank
          ? `单${selfSeat.skillState.mission.targetRank}`
          : "待觉醒";
      const missionLabel = selfSeat.skillState.mission?.label ?? "随机牌型";
      this.cutButton.title = awake
        ? `密文重铸已觉醒 · 剩余 ${selfSeat.skillState.chargesLeft} 次复制字母牌`
        : `密文任务：${missionLabel}`;
      this.argineBannerEl.hidden = this.screen !== "table";
      this.argineBannerEl.classList.toggle("is-awakened", awake);
      this.argineBannerEl.textContent = awake
        ? `密文重铸已觉醒 · 剩余 ${selfSeat.skillState.chargesLeft}/${selfSeat.skillState.maxCharges} 次`
        : `密文任务：${missionLabel}`;
    } else if (selfSeat.skillState.kind === "pallas") {
      skillLabelEl.textContent = "TRAP";
      const remaining = selfSeat.skillState.trappedCardIds.length;
      queryRequired<HTMLElement>("#pallas-count").textContent = `${pad2(remaining)}/${pad2(selfSeat.skillState.maxTraps)}`;
      this.cutButton.classList.toggle("awakened", this.isMyTrapSetup() || remaining > 0);
      this.cutButton.title = !selfSeat.skillState.setupDone
        ? "智计伏兵 · 开局可暗置标记最多 2 张陷阱牌"
        : `智计伏兵 · 手中尚余 ${remaining} 张陷阱牌（已触发 ${selfSeat.skillState.triggeredCount} 次）`;
      this.argineBannerEl.hidden = true;
    } else {
      this.argineBannerEl.hidden = true;
    }

    // Auction Panel
    if (this.screen === "auction") {
      queryRequired<HTMLElement>("#round-number").textContent = `ROUND ${pad2(Math.max(1, snapshot.roundNumber))}`;
      const isMyBid = snapshot.currentSeat === snapshot.viewerSeat;
      queryRequired<HTMLElement>("#auction-turn-label").textContent = snapshot.highestBid
        ? `最高叫分 ${snapshot.highestBid} 分`
        : isMyBid
          ? "YOUR TURN"
          : "OPPONENT TURN";
      queryRequired<HTMLElement>("#bid-name-left").textContent = leftSeat.name;
      queryRequired<HTMLElement>("#bid-name-right").textContent = rightSeat.name;
      queryRequired<HTMLElement>("#bid-name-player").textContent = selfSeat.name;

      for (const [key, absSeat] of seatPairs) {
        const val = snapshot.bids[absSeat];
        queryRequired<HTMLElement>(`#bid-${key}`).textContent =
          val === null ? "待叫" : val === 0 ? "不叫" : `叫 ${val} 分`;
        queryRequired<HTMLElement>(`[data-bid-seat="${key}"]`).classList.toggle(
          "is-active",
          snapshot.currentSeat === absSeat,
        );
      }

      for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-bid]")) {
        const val = Number(btn.dataset.bid);
        btn.disabled = !isMyBid || (val > 0 && val <= snapshot.highestBid);
      }

      const activeBidLabel = this.getRelativeLabelForSeat(snapshot.currentSeat);
      queryRequired<HTMLElement>("#auction-status").textContent = isMyBid
        ? "轮到你叫分 · 叫分决定本局底倍"
        : `${activeBidLabel} 正在考虑叫地主…`;
    }

    // Landlord Reveal Panel
    if (this.screen === "landlord" && snapshot.landlordSeat !== null) {
      const landlordLabel = this.getRelativeLabelForSeat(snapshot.landlordSeat);
      queryRequired<HTMLElement>("#landlord-title").textContent = `${landlordLabel}成为地主`;
      queryRequired<HTMLElement>("#landlord-bid").textContent = `叫分 ${snapshot.highestBid} 分`;
      queryRequired<HTMLElement>("#landlord-description").textContent =
        snapshot.landlordSeat === snapshot.viewerSeat
          ? "三张底牌已亮明，点击「开始出牌」收齐底牌并先手出牌"
          : `三张底牌归${landlordLabel} · 你是农民阵营`;
      const revealedHost = queryRequired<HTMLElement>("#revealed-bottom");
      const key = snapshot.revealedBottomCards.map((c) => c.id).join(",");
      if (revealedHost.dataset.cards !== key) {
        revealedHost.dataset.cards = key;
        revealedHost.replaceChildren(...snapshot.revealedBottomCards.map(createPreviewCard));
      }
    }

    // Result Settlement Panel (with itemized multiplier breakdown)
    if (this.screen === "result" && snapshot.settlement) {
      const s = snapshot.settlement;
      const myRole = snapshot.landlordSeat === snapshot.viewerSeat ? "landlord" : "farmers";
      const won = s.winnerSide === myRole;
      const myDelta = s.deltas[snapshot.viewerSeat];

      queryRequired<HTMLElement>("#result-title").textContent = won ? "这一局，赢了" : "这一局，惜败";
      queryRequired<HTMLElement>("#result-role").textContent = myRole === "landlord" ? "地主" : "农民";
      queryRequired<HTMLElement>("#result-summary").textContent =
        s.winnerSide === "landlord" ? "地主阵营率先出完手牌" : "农民阵营协同获胜";

      const parts = [`底分 ${s.baseScore}`, `叫分 ×${s.bid}`];
      const totalBombs = s.bombCount + s.rocketCount;
      if (totalBombs > 0) parts.push(`炸弹/王炸 ×${2 ** totalBombs}`);
      if (s.spring) parts.push("春天 ×2");
      else if (s.antiSpring) parts.push("反春 ×2");
      const capSuffix = s.capped && s.maxMultiplier ? `（封顶 ×${s.maxMultiplier}）` : "";
      queryRequired<HTMLElement>("#result-breakdown").textContent =
        `${parts.join(" · ")} = ×${s.multiplier}${capSuffix}`;

      queryRequired<HTMLElement>("#result-delta").textContent = `${myDelta >= 0 ? "+" : ""}${myDelta}`;
      queryRequired<HTMLElement>("#result-total").textContent = selfSeat.score.toLocaleString("en-US");
      queryRequired<HTMLElement>("#result-factor").textContent = `×${s.multiplier}`;
    }

    this.syncInteractionControls(snapshot);
  }

  private updateOpponentSkillTag(side: "left" | "right", seat: PlayerViewState["seats"][number]): void {
    const tag = queryRequired<HTMLElement>(`#${side}-skill`);
    if (seat.skillState.kind === "lahire") {
      tag.hidden = false;
      tag.classList.toggle("awakened-tag", seat.skillState.awakened);
      tag.textContent = seat.skillState.awakened
        ? "双接觉醒"
        : `双接 ${pad2(seat.skillState.progress)}/${seat.skillState.threshold}`;
    } else if (seat.skillState.kind === "caesar") {
      tag.hidden = false;
      tag.classList.remove("awakened-tag");
      tag.textContent = `削牌 ${seat.skillState.charges}次/${seat.skillState.quota}张`;
    } else if (seat.skillState.kind === "argine") {
      tag.hidden = false;
      tag.classList.toggle("awakened-tag", seat.skillState.awakened);
      tag.textContent = seat.skillState.awakened
        ? `密文 ${seat.skillState.chargesLeft}/${seat.skillState.maxCharges}`
        : seat.skillState.mission
          ? seat.skillState.mission.label
          : "密文任务";
    } else if (seat.skillState.kind === "pallas") {
      tag.hidden = false;
      tag.classList.toggle("awakened-tag", seat.skillState.triggeredCount > 0);
      tag.textContent = !seat.skillState.setupDone
        ? "布伏待定"
        : `伏兵 ${seat.skillState.placedCount} · 触发 ${seat.skillState.triggeredCount}`;
    } else {
      tag.hidden = true;
    }
  }

  private syncInteractionControls(snapshot: PlayerViewState): void {
    const isMyTurn = snapshot.phase === "turn_play" && snapshot.currentSeat === snapshot.viewerSeat;
    const isCaesarWindow = this.isMyCaesarWindow();
    const isTrapSetup = this.isMyTrapSetup();

    this.app.classList.toggle("cut-mode", isCaesarWindow);
    this.cutButton.setAttribute("aria-pressed", String(isCaesarWindow || isTrapSetup));

    // Inline Pallas Trap Setup Bar (opening phase only)
    if (isTrapSetup && this.screen === "table") {
      this.trapBar.hidden = false;
      const picked = this.trapDraftIds.size;
      this.trapPreviewEl.textContent =
        picked === 0
          ? "开局布伏 · 点选手牌暗标最多 2 张陷阱牌（他人接牌时反归你所有）"
          : `已标记 ${picked}/2 张陷阱牌 · 仅自己可见，确认后开打`;
      this.trapConfirmBtn.textContent = `确认布伏 (${picked}/2)`;
      this.trapConfirmBtn.disabled = false;
      this.trapSkipBtn.disabled = false;
    } else {
      this.trapBar.hidden = true;
    }

    // Double-receive banner
    if (snapshot.doubleReceive && this.screen === "table") {
      const dr = snapshot.doubleReceive;
      const step = dr.completed + 1;
      const isMeTarget = dr.targetSeat === snapshot.viewerSeat;
      this.doubleEl.hidden = false;
      this.doubleEl.textContent = isMeTarget
        ? dr.completed === 0
          ? `你需双接 · 1/2（可用炸弹直接破除）`
          : `你需双接 · 2/2（继续压过第 1 手）`
        : `${this.getRelativeLabelForSeat(dr.targetSeat)}需双接 · ${step}/2`;
    } else {
      this.doubleEl.hidden = true;
    }

    // Inline Caesar Response Window Bar
    if (isCaesarWindow && snapshot.pendingResolve) {
      this.caesarBar.hidden = false;
      const selectedList = [...this.cutTargetIds];
      if (selectedList.length === 0) {
        this.caesarPreviewEl.textContent = `点选 1–${snapshot.pendingResolve.maxRemovable} 张桌牌削牌`;
        this.caesarPreviewEl.className = "caesar-preview";
        this.caesarConfirmBtn.disabled = true;
      } else {
        const preview = previewCaesarCut(
          snapshot.tableCards,
          selectedList,
          snapshot.pendingResolve.maxRemovable,
        );
        if (preview.legal && preview.remainingCombo) {
          this.caesarPreviewEl.textContent = `剪去 ${selectedList.length} 张 → ${formatComboLabel(preview.remainingCombo)}`;
          this.caesarPreviewEl.className = "caesar-preview is-legal";
          this.caesarConfirmBtn.disabled = false;
        } else {
          this.caesarPreviewEl.textContent = preview.message ?? "剩余牌不构成合法牌型";
          this.caesarPreviewEl.className = "caesar-preview is-illegal";
          this.caesarConfirmBtn.disabled = true;
        }
      }
      this.caesarPassBtn.disabled = false;
    } else {
      this.caesarBar.hidden = true;
    }

    // Play / Pass / Skill buttons
    const playBtn = queryRequired<HTMLButtonElement>(".action-play");
    const passBtn = queryRequired<HTMLButtonElement>(".action-pass");
    const isLead = snapshot.tableCombo === null;

    let mustContinueDoubleReceive = false;
    if (
      isMyTurn &&
      snapshot.doubleReceive &&
      snapshot.doubleReceive.targetSeat === snapshot.viewerSeat &&
      snapshot.doubleReceive.completed === 1 &&
      snapshot.tableCombo !== null
    ) {
      mustContinueDoubleReceive = hasAnyBeatingMove(snapshot.myHand, snapshot.tableCombo);
    }

    playBtn.disabled = !isMyTurn || this.selectedIds.size === 0;
    passBtn.disabled = !isMyTurn || isLead || mustContinueDoubleReceive;
    passBtn.title = isLead
      ? "先手必须出牌"
      : mustContinueDoubleReceive
        ? "双接第 2 手必须继续压制"
        : "过牌";

    this.cutButton.disabled = this.screen !== "table" || (!isCaesarWindow && !isMyTurn && !isTrapSetup);

    // Table status hint
    if (this.screen === "table") {
      if (isTrapSetup) {
        this.statusEl.textContent = "♠Q 智计伏兵 · 点选手牌标记最多 2 张陷阱牌后确认";
      } else if (snapshot.phase === "trap_setup") {
        const who = this.getRelativeLabelForSeat(snapshot.currentSeat);
        this.statusEl.textContent = `${who} 正在暗置开局伏兵…`;
      } else if (isCaesarWindow) {
        this.statusEl.textContent = "分而治之响应窗口 · 点选桌牌后确认削牌或放过";
      } else if (snapshot.phase === "pending_resolve" && snapshot.pendingResolve) {
        const who = this.getRelativeLabelForSeat(snapshot.pendingResolve.responderSeat);
        this.statusEl.textContent = `${who} 正在考虑是否削牌…`;
      } else if (isMyTurn) {
        const selectedCards = this.getSelectedCards(snapshot);
        if (selectedCards.length > 0) {
          const combo = analyzeCombo(selectedCards);
          if (!combo) {
            this.statusEl.textContent = "已选牌型不合法";
          } else if (!isLead && !canBeat(combo, snapshot.tableCombo)) {
            this.statusEl.textContent = `${formatComboLabel(combo)} · 无法压过桌面牌型`;
          } else {
            this.statusEl.textContent = `准备打出：${formatComboLabel(combo)}`;
          }
        } else {
          this.statusEl.textContent = isLead
            ? "轮到你先手出牌"
            : `轮到你接牌 · 当前桌牌：${formatComboLabel(snapshot.tableCombo!)}`;
        }
      } else {
        const activeLabel = this.getRelativeLabelForSeat(snapshot.currentSeat);
        this.statusEl.textContent = `${activeLabel}思考中…`;
      }
    } else {
      this.statusEl.textContent = "";
    }
  }

  private syncCountdownTimer(roomInfo: SessionRoomInfo): void {
    this.clearCountdownInterval();
    const timer = roomInfo.timer;
    if (
      !timer ||
      timer.kind !== "pending_resolve" ||
      timer.seat !== roomInfo.mySeat ||
      !this.isMyCaesarWindow()
    ) {
      this.caesarTimerRing.hidden = true;
      return;
    }

    const endTime = timer.startedAt + timer.bufferMs + timer.durationMs;
    const tick = (): void => {
      const remainingMs = endTime - Date.now();
      // Hide anxious timer until final 2 seconds!
      if (remainingMs <= 2000 && remainingMs > 0) {
        this.caesarTimerRing.hidden = false;
        this.caesarTimerSec.textContent = String(Math.ceil(remainingMs / 1000));
      } else {
        this.caesarTimerRing.hidden = true;
      }
      if (remainingMs <= 0) {
        this.clearCountdownInterval();
      }
    };
    tick();
    this.countdownInterval = setInterval(tick, 120);
  }

  private clearCountdownInterval(): void {
    if (this.countdownInterval !== null) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
    this.caesarTimerRing.hidden = true;
  }

  private isMyCaesarWindow(): boolean {
    return (
      this.snapshot?.phase === "pending_resolve" &&
      this.snapshot.pendingResolve?.canAct === true
    );
  }

  private isMyTrapSetup(): boolean {
    return (
      this.snapshot?.phase === "trap_setup" &&
      this.snapshot.currentSeat === this.snapshot.viewerSeat
    );
  }

  private toggleTrapDraft(id: string): void {
    if (!this.isMyTrapSetup()) return;
    if (this.trapDraftIds.has(id)) {
      this.trapDraftIds.delete(id);
      PaperSound.play("slide");
      return;
    }
    if (this.trapDraftIds.size >= 2) {
      this.showToast("最多只能标记 2 张陷阱牌", 1400);
      return;
    }
    this.trapDraftIds.add(id);
    PaperSound.play("slide");
  }

  private async confirmTrapSetup(skip: boolean): Promise<void> {
    if (!this.isMyTrapSetup()) return;
    const cardIds = skip ? [] : [...this.trapDraftIds];
    this.trapDraftIds.clear();
    await this.dispatchAction({ type: "confirm_traps", cardIds });
  }

  private getSelectedCards(snapshot: PlayerViewState): Card[] {
    return snapshot.myHand.filter((c) => this.selectedIds.has(c.id));
  }

  private async playSelectedCards(): Promise<void> {
    if (!this.snapshot || this.snapshot.phase !== "turn_play") return;
    if (this.snapshot.currentSeat !== this.snapshot.viewerSeat) {
      this.showToast("还没轮到你出牌");
      return;
    }
    const cardIds = this.snapshot.myHand
      .filter((c) => this.selectedIds.has(c.id))
      .map((c) => c.id);
    if (cardIds.length === 0) {
      this.showToast("请先点击或划选要打出的手牌");
      return;
    }
    await this.dispatchAction({ type: "play_cards", cardIds });
  }

  private onTableCardClick(animated: AnimatedCard): void {
    if (!this.isMyCaesarWindow() || !this.snapshot?.pendingResolve) return;
    const maxRemovable = this.snapshot.pendingResolve.maxRemovable;

    if (this.cutTargetIds.has(animated.id)) {
      this.cutTargetIds.delete(animated.id);
    } else {
      if (this.cutTargetIds.size >= maxRemovable) {
        this.showToast(`本次最多只能削去 ${maxRemovable} 张桌牌`, 1200);
        return;
      }
      this.cutTargetIds.add(animated.id);
    }
    PaperSound.play("slide");
    this.layout();
  }

  private async confirmCaesarCut(): Promise<void> {
    if (!this.isMyCaesarWindow() || this.cutTargetIds.size === 0) return;
    await this.dispatchAction({
      type: "caesar_cut",
      removeCardIds: [...this.cutTargetIds],
    });
  }

  private onSkillButtonClick(): void {
    if (!this.snapshot) return;
    const selfSeat = this.snapshot.seats[this.snapshot.viewerSeat];
    if (selfSeat.skillState.kind === "lahire") {
      const gap = Math.max(0, selfSeat.skillState.threshold - selfSeat.skillState.progress);
      this.showToast(
        selfSeat.skillState.awakened
          ? "双接已觉醒 · 每次出牌令下家须连续接两手"
          : `还需己方累计出牌 ${gap} 张即可觉醒`,
      );
      return;
    }
    if (selfSeat.skillState.kind === "caesar") {
      if (this.isMyCaesarWindow()) {
        if (this.cutTargetIds.size > 0) {
          void this.confirmCaesarCut();
        } else {
          this.showToast("请直接点击桌面上的牌，再点「确认削牌」");
        }
      } else {
        this.showToast(
          `分而治之 · 剩余 ${selfSeat.skillState.charges} 次 / ${selfSeat.skillState.quota} 张，在他人出牌后响应发动`,
        );
      }
      return;
    }
    if (selfSeat.skillState.kind === "argine") {
      const mission = selfSeat.skillState.mission?.label ?? "随机牌型";
      this.showToast(
        selfSeat.skillState.awakened
          ? `密文重铸已觉醒 · 剩余 ${selfSeat.skillState.chargesLeft} 次，每次出牌复制 1 张已有 J/Q/K/A 入手`
          : `密文任务：${mission} · 完成后觉醒获 6 次字母牌复制`,
      );
      return;
    }
    if (selfSeat.skillState.kind === "pallas") {
      if (this.isMyTrapSetup()) {
        void this.confirmTrapSetup(false);
      } else {
        this.showToast(
          `智计伏兵 · 手中剩余 ${selfSeat.skillState.trappedCardIds.length} 张陷阱牌（已触发 ${selfSeat.skillState.triggeredCount} 次），仅开局可标记`,
        );
      }
    }
  }

  private toggleHandCardSelection(id: string, force?: boolean): void {
    const next = force ?? !this.selectedIds.has(id);
    if (this.selectedIds.has(id) === next) return;
    if (next) this.selectedIds.add(id);
    else this.selectedIds.delete(id);
    PaperSound.play("slide");
  }

  private clearSelections(): void {
    if (this.drag && this.app.hasPointerCapture(this.drag.id)) {
      this.app.releasePointerCapture(this.drag.id);
    }
    this.drag = null;
    this.hovered = null;
    this.selectedIds.clear();
    this.trapDraftIds.clear();
    this.layout();
  }

  private onCardPointerDown(event: PointerEvent, card: AnimatedCard): void {
    if (
      this.screen !== "table" ||
      event.button !== 0 ||
      card.zone !== "hand" ||
      !event.isPrimary
    ) {
      return;
    }
    event.preventDefault();
    if (this.isMyTrapSetup()) {
      this.toggleTrapDraft(card.id);
      this.layout();
      return;
    }
    this.drag = {
      id: event.pointerId,
      start: card,
      x: event.clientX,
      y: event.clientY,
      was: this.selectedIds.has(card.id),
      before: new Set(this.selectedIds),
      moved: false,
      up: false,
    };
    this.app.setPointerCapture(event.pointerId);
    this.toggleHandCardSelection(card.id, true);
    this.layout();
  }

  private onPointerMove(event: PointerEvent): void {
    const x = event.clientX;
    const y = event.clientY;
    this.app.style.setProperty("--mx", `${(x / this.desk.width - 0.5) * 7}px`);
    this.app.style.setProperty("--my", `${(y / this.desk.height - 0.5) * 7}px`);
    if (!this.drag || event.pointerId !== this.drag.id) return;

    const dx = x - this.drag.x;
    const dy = y - this.drag.y;
    if (!this.drag.moved && Math.hypot(dx, dy) < 5) return;
    this.drag.moved = true;

    if (dy < -27 && (Math.abs(dx) < Math.abs(dy) * 1.6 || y < this.desk.mat.bottom)) {
      this.drag.up = true;
    }
    if (this.drag.up) {
      for (const id of this.selectedIds) {
        const item = this.cardById.get(id);
        if (!item) continue;
        const idx = this.zones.hand.indexOf(item);
        const origin = this.targetPose(item, "hand", idx, this.zones.hand.length);
        Motion.aim(item, { ...origin, x: origin.x + dx, y: origin.y + dy, lift: 33 });
      }
      return;
    }

    const startIdx = this.zones.hand.indexOf(this.drag.start);
    let endIdx = startIdx;
    const under = document.elementFromPoint(x, y)?.closest<HTMLElement>(".card");
    const underCard = under?.dataset.id ? this.cardById.get(under.dataset.id) : undefined;
    if (underCard?.zone === "hand") {
      endIdx = this.zones.hand.indexOf(underCard);
    } else {
      const row = this.zones.hand.filter(
        (c) => Math.abs(c.target.y - this.drag!.start.target.y) < c.target.size,
      );
      const nearest = row.sort((a, b) => Math.abs(a.target.x - x) - Math.abs(b.target.x - x))[0];
      if (nearest) endIdx = this.zones.hand.indexOf(nearest);
    }

    this.zones.hand.forEach((item, index) => {
      const inside = index >= Math.min(startIdx, endIdx) && index <= Math.max(startIdx, endIdx);
      this.toggleHandCardSelection(item.id, inside ? !this.drag!.was : this.drag!.before.has(item.id));
    });
    this.layout();
  }

  private onPointerFinish(event: PointerEvent, cancel: boolean): void {
    if (!this.drag || event.pointerId !== this.drag.id) return;
    const action = this.drag;
    this.drag = null;
    if (this.app.hasPointerCapture(action.id)) {
      this.app.releasePointerCapture(action.id);
    }
    if (cancel) {
      this.selectedIds = new Set(action.before);
    } else if (
      action.up &&
      event.clientY < this.desk.mat.bottom &&
      event.clientY > this.desk.mat.top &&
      event.clientX > this.desk.mat.left &&
      event.clientX < this.desk.mat.right
    ) {
      void this.playSelectedCards();
      this.layout();
      return;
    } else if (!action.moved && action.was) {
      this.toggleHandCardSelection(action.start.id, false);
    }
    this.layout();
  }

  private shakeSelectedCards(): void {
    for (const id of this.selectedIds) {
      const card = this.cardById.get(id);
      if (card) {
        card.velocity.x = 340;
        card.velocity.angle = 120;
        Motion.aim(card, card.target);
      }
    }
  }

  private snipIcon(): void {
    this.iconCancel?.();
    const blades = this.scissorsEl.querySelectorAll<HTMLElement>(".blade");
    this.iconCancel = Motion.effect(
      300,
      (progress) => {
        const close = Math.sin(Math.PI * progress);
        blades.forEach((blade, idx) => {
          blade.style.transform = `rotate(${(idx ? -1 : 1) * 24 * close}deg)`;
        });
      },
      () => blades.forEach((blade) => blade.style.removeProperty("transform")),
    );
  }

  private splitCardAnimation(card: AnimatedCard): void {
    const { x, y, angle, size } = card.pose;
    const halves = ([-1, 1] as const).map((side) => {
      const cloned = card.face.cloneNode(true);
      if (!(cloned instanceof HTMLElement)) {
        return document.createElement("span");
      }
      const half = cloned;
      half.className = `fragment ${side < 0 ? "upper" : "lower"}`;
      if (card.card.isRed) half.classList.add("red-card");
      if (card.card.suit === "C") half.classList.add("clubs");
      this.app.append(half);
      return half;
    });
    Motion.effect(
      510,
      (progress) => {
        halves.forEach((half, idx) => {
          const side = idx ? 1 : -1;
          const horizontal = x + side * size * progress * 0.52;
          const vertical = y + size * (progress ** 2 * 0.85 + side * progress * 0.43);
          half.style.transform = `translate(${horizontal - 60}px,${vertical - 86}px) rotate(${angle + side * progress * 27}deg) scale(${size / 120})`;
          half.style.opacity = String(Math.min(1, (1 - progress) * 1.95));
          if (progress === 1) half.remove();
        });
      },
      () => halves.forEach((half) => half.remove()),
    );
  }

  private popElement(element: HTMLElement): void {
    if (this.reducedMotion.matches) return;
    element.animate(
      [
        { transform: "translateY(-15%) scale(1.24) rotate(-8deg)" },
        { transform: "scale(.92) rotate(4deg)" },
        { transform: "scale(1.06)" },
        { transform: "none" },
      ],
      { duration: 440, easing: "ease-out" },
    );
  }

  private updateSeatScore(key: RelativeSeatKey, nextScore: number): void {
    const prev = this.displayedScores[key];
    const scoreEl = queryRequired<HTMLElement>(`#score-${key}`);
    if (prev === nextScore) {
      scoreEl.textContent = nextScore.toLocaleString("en-US");
      return;
    }
    const diff = nextScore - prev;
    this.displayedScores[key] = nextScore;
    scoreEl.textContent = nextScore.toLocaleString("en-US");
    const deltaEl = scoreEl.nextElementSibling;
    if (deltaEl instanceof HTMLElement) {
      deltaEl.textContent = `${diff > 0 ? "+" : ""}${diff}`;
      if (scoreEl.parentElement) this.popElement(scoreEl.parentElement);
      deltaEl.animate(
        [
          { opacity: 0, transform: "translateY(0)" },
          { opacity: 1, transform: "translateY(-110%)", offset: 0.22 },
          { opacity: 1, transform: "translateY(-145%)", offset: 0.8 },
          { opacity: 0, transform: "translateY(-180%)" },
        ],
        { duration: 1450 },
      );
    }
  }

  private showToast(message: string, duration = 1800): void {
    this.toastCancel?.();
    this.toastEl.textContent = message;
    this.toastEl.hidden = !message;
    if (!message) return;
    this.toastCancel = Motion.effect(duration, (progress) => {
      this.toastEl.style.opacity = String(Math.min(1, (1 - progress) * 8));
      if (progress === 1) this.toastEl.hidden = true;
    });
  }

  private getRelativeSeatKey(absSeat: SeatIndex): RelativeSeatKey {
    const viewer = this.snapshot?.viewerSeat ?? 0;
    const rel = getRelativeSeats(viewer);
    if (absSeat === rel.self) return "player";
    if (absSeat === rel.left) return "left";
    return "right";
  }

  private getRelativeLabelForSeat(absSeat: SeatIndex): string {
    const key = this.getRelativeSeatKey(absSeat);
    if (key === "player") return "你";
    return key === "left" ? "左家" : "右家";
  }

  private showSeatBubbleByAbsoluteSeat(
    absSeat: SeatIndex,
    text: string,
    durationMs: number,
    hesitate = false,
  ): void {
    const key = this.getRelativeSeatKey(absSeat);
    const bubble = queryRequired<HTMLElement>(`#${key}-bubble`);
    if (this.bubbleTimers[key]) clearTimeout(this.bubbleTimers[key]!);
    bubble.textContent = text;
    bubble.classList.toggle("hesitate", hesitate);
    bubble.hidden = false;
    this.bubbleTimers[key] = setTimeout(() => {
      bubble.hidden = true;
      bubble.classList.remove("hesitate");
    }, durationMs);
  }

  private exposeDebugHandle(): void {
    window.COURT_ART_MANIFEST = COURT_ART_MANIFEST;
    window.SkillPoker = Object.freeze({
      getState: () => ({
        screen: this.screen,
        mode: this.visualMode,
        playMode: this.playMode,
        hero: this.selectedHero,
        selected: [...this.selectedIds],
        cutTargets: [...this.cutTargetIds],
        snapshot: this.snapshot,
        roomInfo: this.roomInfo,
        moving: Motion.busy,
      }),
    });
  }
}
