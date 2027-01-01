import {
  CHARACTER_REGISTRY,
  CHARLES_DECREES,
  SHOP_ITEM_DEFINITIONS,
  SHOP_ITEM_IDS,
  SUIT_SYMBOL,
  TABLE_PROP_COSTS,
  TACTICAL_ITEM_DEFINITIONS,
  TACTICAL_ITEM_IDS,
  UNO_ACTION_LABEL_ZH,
  UNO_COLOR_LABEL_ZH,
  UNO_COLOR_TO_SUIT,
  VALUE_TO_RANK_LABEL,
  analyzeCombo,
  boostRankInOrder,
  buildCaesarRuleContext,
  buildComboFromBluffClaim,
  buildComboRuleContextFromView,
  canBeat,
  checkAlexandreSacredCut,
  checkTableRuleConstraints,
  effectiveCompareRank,
  findBombsAndRockets,
  findValidJokerRedWildRanks,
  formatComboLabel,
  generateLegalMoves,
  generateUnoLegalMoves,
  getActiveBeatTarget,
  getCardUnoColor,
  getCharacterDefinition,
  getCharlesDecreeInfo,
  getPlayableHandCards,
  getRelativeSeats,
  hasAnyBeatingMove,
  isPlayableCharacterId,
  isUnoTableEmpty,
  pickPreferredUnoColorForHand,
  previewCaesarCut,
  sortCardsAsc,
  validateUnoPlay,
  type BidValue,
  type BluffClaimInput,
  type Card,
  type CardId,
  type CharacterId,
  type CharlesDecreeId,
  type ComboKind,
  type ConcreteUnoColor,
  type DoubleFactor,
  type GameEvent,
  type NormalCardRank,
  type PlayableCharacterId,
  type ShopItemId,
  type TablePropKind,
  type TacticalItemId,
  type PlayerViewState,
  type ReactionMode,
  type SeatIndex,
} from "@skill-poker/game-core";
import {
  ALL_PAPER_CARDS,
  COURT_ART_MANIFEST,
  applyCharacterBustImage,
  createCardElement,
  createPreviewCard,
  resolveAssetUrl,
} from "../paper/cards.js";
import { Motion, createPose, type AnimatedCard, type CardPose, type CardZone } from "../paper/motion.js";
import { bindAudioMixer, PaperSound } from "../paper/sound.js";
import { syncBell } from "../paper/audio/mixer.js";
import { StandardMatch, tally } from "../session/account.js";
import { HomeMenu, RULE_MODE_LABEL, signedChips } from "./home.js";
import { UnoTutorialController } from "./unoTutorial.js";
import {
  PaperVfxEngine,
  type ShakeTier,
  type VfxAnchors,
} from "../paper/vfx.js";
import {
  bindStageViewport,
  getCachedStageRect,
  syncStageViewport,
  toStagePoint,
  toStageRect,
} from "./viewport.js";
import { ColyseusSessionAdapter, isOnlineServerAvailable } from "../session/colyseusAdapter.js";
import { LocalSessionAdapter } from "../session/localAdapter.js";
import { UnoGuidedTutorialSession } from "../session/unoTutorialSession.js";
import type { GameSessionAdapter, SessionRoomInfo } from "../session/types.js";

type RelativeSeatKey = "player" | "left" | "right";
type ScreenState = "select" | "draft" | "auction" | "landlord" | "doubling" | "table" | "result";

export interface SkillPokerAppOptions {
  readonly spectate?: boolean;
  readonly externalSession?: GameSessionAdapter;
}

interface WingRect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

interface DeskMetrics {
  width: number;
  height: number;
  compact: boolean;
  mat: DOMRect;
  center: number;
  deck: CardPose;
  middle: CardPose;
  stack: CardPose;
  seats: Record<"left" | "right", CardPose>;
  handStart: number;
  handEnd: number;
  leftWing: WingRect;
  rightWing: WingRect;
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

interface BluffDraftState {
  cardIds: string[];
  kindOptions: ComboKind[];
  kindIdx: number;
  mainRank: number;
}

const SHOP_ITEM_ICON_SYMBOL: Readonly<Record<ShopItemId, string>> = {
  fog_of_war: "#item-fog",
  dayun_truck: "#item-dayun",
  zhang_xuefeng: "#item-zxf",
  troublemaker: "#item-troublemaker",
  egg: "#item-egg",
  cappuccino: "#item-cappuccino",
};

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

function roundLabel(view: PlayerViewState): string {
  return view.roundLimit ? `第 ${view.roundNumber} / ${view.roundLimit} 轮` : `第 ${view.roundNumber} 局`;
}

function queryRequired<T extends Element>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing required DOM element: ${selector}`);
  return el;
}

function bluffKindOptionsForCount(count: number): ComboKind[] {
  switch (count) {
    case 1:
      return ["single"];
    case 2:
      return ["pair", "rocket"];
    case 3:
      return ["triple"];
    case 4:
      return ["triple_one", "bomb"];
    case 5:
      return ["triple_pair", "straight"];
    default:
      return ["single"];
  }
}

function bluffRankBoundsForKind(kind: ComboKind): readonly [number, number] {
  if (kind === "single") return [3, 17];
  if (kind === "rocket") return [17, 17];
  if (kind === "straight") return [7, 14];
  return [3, 15];
}

export class SkillPokerApp {
  private readonly spectateMode: boolean;
  private readonly sandboxEnabled =
    new URLSearchParams(window.location.search).get("sandbox") === "1";
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  private readonly app = queryRequired<HTMLElement>("#app");
  private readonly table = queryRequired<HTMLElement>("#table");
  private readonly drawButton = queryRequired<HTMLButtonElement>("#deck");
  private readonly statusEl = queryRequired<HTMLElement>("#status");
  private readonly toastEl = queryRequired<HTMLElement>("#toast");
  private readonly doubleEl = queryRequired<HTMLElement>(".double-receive");
  private readonly doubleLabel = queryRequired<HTMLElement>("#double-receive");
  private readonly rulesStripEl = queryRequired<HTMLElement>("#table-rules-strip");

  // Inline skill bars
  private readonly decreeBar = queryRequired<HTMLElement>("#decree-bar");
  private readonly decreeHeadingEl = queryRequired<HTMLElement>("#decree-heading");
  private readonly decreeChoicesEl = queryRequired<HTMLElement>("#decree-choices");
  private readonly decreeSwitchActionsEl = queryRequired<HTMLElement>("#decree-switch-actions");
  private readonly wildBar = queryRequired<HTMLElement>("#wild-bar");
  private readonly wildPreviewEl = queryRequired<HTMLElement>("#wild-preview");
  private readonly wildRankRow = queryRequired<HTMLElement>("#wild-rank-row");
  private readonly wildConfirmBtn = queryRequired<HTMLButtonElement>("#wild-confirm");
  private readonly trapBar = queryRequired<HTMLElement>("#trap-bar");
  private readonly trapPreviewEl = queryRequired<HTMLElement>("#trap-preview");
  private readonly trapConfirmBtn = queryRequired<HTMLButtonElement>("#trap-confirm");
  private readonly trapSkipBtn = queryRequired<HTMLButtonElement>("#trap-skip");
  private readonly rachelBar = queryRequired<HTMLElement>("#rachel-bar");
  private readonly rachelPreviewEl = queryRequired<HTMLElement>("#rachel-preview");
  private readonly rachelCardsEl = queryRequired<HTMLElement>("#rachel-cards");
  private readonly rachelConfirmBtn = queryRequired<HTMLButtonElement>("#rachel-confirm");
  private readonly rachelSkipBtn = queryRequired<HTMLButtonElement>("#rachel-skip");
  private readonly hectorBar = queryRequired<HTMLElement>("#hector-bar");
  private readonly hectorPreviewEl = queryRequired<HTMLElement>("#hector-preview");
  private readonly hectorConfirmBtn = queryRequired<HTMLButtonElement>("#hector-confirm");
  private readonly bluffBar = queryRequired<HTMLElement>("#bluff-bar");
  private readonly bluffPreviewEl = queryRequired<HTMLElement>("#bluff-preview");
  private readonly bluffKindBtn = queryRequired<HTMLButtonElement>("#bluff-kind-btn");
  private readonly bluffRankReadout = queryRequired<HTMLElement>("#bluff-rank-readout");
  private readonly bluffConfirmBtn = queryRequired<HTMLButtonElement>("#bluff-confirm");
  private readonly challengeBar = queryRequired<HTMLElement>("#challenge-bar");
  private readonly challengePreviewEl = queryRequired<HTMLElement>("#challenge-preview");
  private readonly challengeTimerRing = queryRequired<HTMLElement>("#challenge-timer-ring");
  private readonly challengeTimerSec = queryRequired<HTMLElement>("#challenge-timer-sec");
  private readonly judithBar = queryRequired<HTMLElement>("#judith-bar");
  private readonly judithPreviewEl = queryRequired<HTMLElement>("#judith-preview");
  private readonly judithTakeBtn = queryRequired<HTMLButtonElement>("#judith-take");
  private readonly judithGiveBtn = queryRequired<HTMLButtonElement>("#judith-give");
  private readonly judithTimerRing = queryRequired<HTMLElement>("#judith-timer-ring");
  private readonly judithTimerSec = queryRequired<HTMLElement>("#judith-timer-sec");
  private readonly caesarBar = queryRequired<HTMLElement>("#caesar-bar");
  private readonly caesarPreviewEl = queryRequired<HTMLElement>("#caesar-preview");
  private readonly caesarConfirmBtn = queryRequired<HTMLButtonElement>("#caesar-confirm");
  private readonly caesarPassBtn = queryRequired<HTMLButtonElement>("#caesar-pass");
  private readonly caesarTimerRing = queryRequired<HTMLElement>("#caesar-timer-ring");
  private readonly caesarTimerSec = queryRequired<HTMLElement>("#caesar-timer-sec");
  private readonly unoSkipBar = queryRequired<HTMLElement>("#uno-skip-bar");
  private readonly unoSkipPreviewEl = queryRequired<HTMLElement>("#uno-skip-preview");
  private readonly unoSkipActionsEl = queryRequired<HTMLElement>("#uno-skip-actions");
  private readonly unoSkipTimerRing = queryRequired<HTMLElement>("#uno-skip-timer-ring");
  private readonly unoSkipTimerSec = queryRequired<HTMLElement>("#uno-skip-timer-sec");
  private readonly tableDirectionRing = queryRequired<HTMLElement>("#table-direction-ring");
  private readonly tableDirectionKicker = queryRequired<HTMLElement>("#table-direction-kicker");
  private readonly tableDirectionLabel = queryRequired<HTMLElement>("#table-direction-label");
  private readonly unoAnchorPillEl = queryRequired<HTMLElement>("#uno-anchor-pill");
  private readonly unoAnchorEmblemUse = queryRequired<SVGUseElement>("#uno-anchor-emblem-use");
  private readonly unoAnchorCopyEl = queryRequired<HTMLElement>("#uno-anchor-copy");
  private readonly unoAnchorSwatchesEl = queryRequired<HTMLElement>("#uno-anchor-swatches");
  private readonly unoColorBar = queryRequired<HTMLElement>("#uno-color-bar");
  private readonly unoColorPreviewEl = queryRequired<HTMLElement>("#uno-color-preview");
  private readonly unoColorChoicesEl = queryRequired<HTMLElement>("#uno-color-choices");
  private readonly unoCoachBarEl = queryRequired<HTMLElement>("#uno-coach-bar");
  private readonly unoCoachStepEl = queryRequired<HTMLElement>("#uno-coach-step");
  private readonly unoCoachTitleEl = queryRequired<HTMLElement>("#uno-coach-title");
  private readonly unoCoachDescEl = queryRequired<HTMLElement>("#uno-coach-desc");
  private readonly unoCoachSelectBtn = queryRequired<HTMLButtonElement>("#uno-coach-select");
  private readonly unoCoachExitBtn = queryRequired<HTMLButtonElement>("#uno-coach-exit");

  private readonly cutButton = queryRequired<HTMLButtonElement>("#skill-action");
  private readonly hintButton = queryRequired<HTMLButtonElement>("#btn-hint");
  private readonly itemBagBtn = queryRequired<HTMLButtonElement>("#btn-item-bag");
  private readonly unoGuideBtn = queryRequired<HTMLButtonElement>("#btn-uno-guide");
  private readonly tableBagCountEl = queryRequired<HTMLElement>("#table-bag-count");
  private readonly tableItemBagEl = queryRequired<HTMLElement>("#table-item-bag");
  private readonly tableItemBagListEl = queryRequired<HTMLElement>("#table-item-bag-list");
  private readonly tableItemBagHintEl = queryRequired<HTMLElement>("#table-item-bag-hint");
  private readonly inspectorTacticalGridEl = queryRequired<HTMLElement>("#inspector-tactical-grid");
  private readonly surrenderBtn = queryRequired<HTMLButtonElement>("#btn-surrender");
  private readonly heroInspectorEl = queryRequired<HTMLElement>("#hero-inspector");
  private readonly scissorsEl = queryRequired<HTMLElement>(".scissors");
  private readonly reactionToggle = queryRequired<HTMLElement>("#reaction-toggle");
  private readonly roomHud = queryRequired<HTMLElement>("#room-hud");
  private readonly roomCodePill = queryRequired<HTMLElement>("#room-code-pill");
  private readonly onlineBar = queryRequired<HTMLElement>("#online-bar");
  private readonly onlineStatus = queryRequired<HTMLElement>("#online-status");
  private readonly roomCodeInput = queryRequired<HTMLInputElement>("#room-code-input");
  private readonly lobbyPanel = queryRequired<HTMLElement>("#lobby-panel");
  private readonly startBtn = queryRequired<HTMLButtonElement>("#start-match");
  private readonly vfxSpeedToggle = queryRequired<HTMLButtonElement>("#vfx-speed-toggle");
  private readonly heroDraftPanel = queryRequired<HTMLElement>("#hero-draft-panel");
  private readonly heroDraftRoundEl = queryRequired<HTMLElement>("#hero-draft-round");
  private readonly heroDraftProgressEl = queryRequired<HTMLElement>("#hero-draft-progress");
  private readonly heroDraftTitleEl = queryRequired<HTMLElement>("#hero-draft-title");
  private readonly heroDraftGrid = queryRequired<HTMLElement>("#hero-draft-grid");
  private readonly heroDraftActions = queryRequired<HTMLElement>("#hero-draft-actions");
  private readonly heroDraftConfirmBtn = queryRequired<HTMLButtonElement>("#hero-draft-confirm");
  private readonly heroDraftBtnLabel = queryRequired<HTMLElement>("#hero-draft-btn-label");
  private readonly heroIntroPanel = queryRequired<HTMLElement>("#hero-intro-panel");
  private readonly heroIntroGrid = queryRequired<HTMLElement>("#hero-intro-grid");
  private readonly heroIntroRoundEl = queryRequired<HTMLElement>("#hero-intro-round");
  private readonly heroIntroContinueBtn = queryRequired<HTMLButtonElement>("#hero-intro-continue");
  private readonly heroIntroBtnLabel = queryRequired<HTMLElement>("#hero-intro-btn-label");
  private readonly rematchBtn = queryRequired<HTMLButtonElement>("#btn-rematch");
  private readonly rematchBtnLabel = queryRequired<HTMLElement>("#rematch-btn-label");
  private readonly turnClockEl = queryRequired<HTMLElement>("#turn-clock");
  private readonly turnClockSecEl = queryRequired<HTMLElement>("#turn-clock-sec");
  private readonly turnClockLabelEl = queryRequired<HTMLElement>("#turn-clock-label");
  private readonly turnClockHandEl = queryRequired<SVGGElement>("#turn-clock-hand");
  private readonly playOriginBadgeEl = queryRequired<HTMLElement>("#play-origin-badge");
  private readonly cornersEl = document.querySelector<HTMLElement>(".corners");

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
  private rachelDraftIds = new Set<string>();
  private hectorBurnMode = false;
  private hectorBurnIds = new Set<string>();
  private ogierRevolutionArmed = false;
  private charlesSwitchMode = false;
  private wildDraft: { cardId: CardId; asRank: NormalCardRank | null } | null = null;
  private bluffDraft: BluffDraftState | null = null;
  private judithGiveCardId: CardId | null = null;
  private pendingGeneratedIds = new Set<string>();
  private alexandreHoldCards: readonly Card[] = [];
  private alexandreHoldTimer: ReturnType<typeof setTimeout> | null = null;
  private heroIntroActive = false;
  private selectedDraftHero: PlayableCharacterId | null = null;
  private lastDraftKey = "";
  private parallaxRafId = 0;
  private pendingParallaxX = 0;
  private pendingParallaxY = 0;
  private lastParallaxX = Number.NaN;
  private lastParallaxY = Number.NaN;
  private cornerSvgs: SVGSVGElement[] | null = null;
  private hintCursor = 0;
  private hintStateKey = "";
  private surrenderConfirmUntil = 0;
  private surrenderResetTimer: ReturnType<typeof setTimeout> | null = null;
  private inspectedSeat: RelativeSeatKey | null = null;
  private lastPropThrowAt = 0;
  private hovered: AnimatedCard | null = null;
  private drag: DragState | null = null;
  private desk!: DeskMetrics;

  private readonly home: HomeMenu | null;
  private readonly unoTutorial: UnoTutorialController;
  private match: StandardMatch | null = null;
  private readonly onlineDialog = queryRequired<HTMLDialogElement>("#online-dialog");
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
  private hasInitializedScores = false;
  private silentSync = false;
  private dealingAnimationActive = false;
  private pendingPlayFly: { seat: SeatIndex; cardIds: Set<string>; comboKind: ComboKind } | null = null;
  private pendingResultReveal: { roundKey: string; timer: ReturnType<typeof setTimeout>; won: boolean } | null = null;
  private revealedResultKey: string | null = null;
  private queuedSettlementReveal: { won: boolean; delayMs: number } | null = null;
  private lastKnownAwakened = false;
  private lastRachelPoolKey = "";
  private lastDecreeKey = "";
  private lastUnoSkipKey = "";
  private readonly vfx: PaperVfxEngine;
  private countdownTimerKey = "";
  private lastCountdownSecond = -1;
  private cachedVfxBaseAnchors: Omit<VfxAnchors, "playedCardCenters"> | null = null;
  private lastInlineClockHost: HTMLElement | null = null;
  private lastToastHost: HTMLElement | null = null;
  private readonly cardUiCache = new WeakMap<
    AnimatedCard,
    { zone: CardZone; z: string; pe: string; tab: number; ah: string; ap: string; flags: number }
  >();

  constructor(options?: SkillPokerAppOptions) {
    this.spectateMode = Boolean(options?.spectate);
    this.home = this.spectateMode || options?.externalSession ? null : new HomeMenu(this.app, isOnlineServerAvailable());
    this.unoTutorial = this.home ? this.home.unoTutorial : new UnoTutorialController(this.app);
    if (this.home) {
      const syncOnlineName = () => {
        const nickVal = document.querySelector<HTMLElement>("#online-nickname-value");
        if (nickVal && this.home) nickVal.textContent = this.home.displayNickname;
      };
      this.home.onNicknameChange(syncOnlineName);
      this.home.onStartUnoTutorial(() => void this.startUnoGuidedTutorial());
      document.querySelector<HTMLButtonElement>("#btn-online-edit-nickname")?.addEventListener("click", () => {
        this.home?.openNicknameDialog();
      });
    }
    this.app.classList.toggle("spectate-mode", this.spectateMode);
    this.setupSandboxControls();
    this.render14HeroRoster();
    this.vfx = new PaperVfxEngine({
      tableEl: this.table,
      tableLayer: queryRequired<HTMLElement>("#table-vfx-layer"),
      fxLayer: queryRequired<HTMLElement>("#vfx-fx-layer"),
      cutInLayer: queryRequired<HTMLElement>("#vfx-cutin-layer"),
      stampLayer: queryRequired<HTMLElement>("#vfx-stamp-layer"),
      impactEl: queryRequired<HTMLElement>("#vfx-impact"),
      canvasEl: queryRequired<HTMLCanvasElement>("#vfx-canvas"),
      multiplierEl: queryRequired<HTMLElement>(".multiplier"),
      seatEls: [
        queryRequired<HTMLElement>('[data-seat="left"]'),
        queryRequired<HTMLElement>('[data-seat="right"]'),
        queryRequired<HTMLElement>('[data-seat="player"]'),
      ],
      getAnchors: () => this.buildVfxAnchors(),
      onShockCards: (tier) => this.shockCardsOnImpact(tier),
    });
    Motion.onInterrupt(() => {
      this.vfx.interrupt();
      this.syncZoneZIndices();
    });
    syncStageViewport(this.app, { spectate: this.spectateMode });
    this.measure();
    this.initCards();
    this.bindEvents();
    this.syncVfxSpeedButton();
    bindAudioMixer(PaperSound);
    PaperSound.prefetchSamples();
    this.updateSelectScreenUI();
    this.layout();
    this.exposeDebugHandle();
    if (options?.externalSession) {
      this.attachSession(options.externalSession);
      void options.externalSession.connect();
    }
  }

  public interruptVisuals(): void {
    Motion.interrupt();
    this.vfx.interrupt();
    this.pendingPlayFly = null;
    this.dealingAnimationActive = false;
  }

  public setSilentSync(silent: boolean): void {
    this.silentSync = silent;
  }

  public snapLayout(): void {
    this.layout(undefined, true);
    this.syncZoneZIndices();
  }

  public setAudioEnabled(enabled: boolean): void {
    if (PaperSound.isEnabled !== enabled) {
      this.toggleAudio();
    }
  }

  private render14HeroRoster(): void {
    const rosterEl = queryRequired<HTMLElement>("#hero-roster");
    rosterEl.replaceChildren();
    for (const def of CHARACTER_REGISTRY) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "roster-tile";
      const isRedSuit = def.suit === "H" || def.suit === "D" || def.id === "joker_red";
      btn.classList.toggle("is-red-suit", isRedSuit);
      btn.dataset.character = def.id;
      btn.setAttribute("aria-pressed", String(def.id === this.selectedHero));
      btn.setAttribute("aria-label", `${def.cardCode} ${def.nameZh}，${def.skillNameZh}`);
      btn.title = `${def.cardCode} ${def.nameZh} · ${def.skillNameZh}`;
      btn.innerHTML = `<span class="tile-code">${def.cardCode}</span>
        <img class="tile-bust" src="${resolveAssetUrl(def.svgPath)}#bust" alt="" loading="lazy" />
        <span class="tile-name">${def.nameZh}</span>`;
      btn.addEventListener("click", () => {
        if (!isPlayableCharacterId(def.id)) return;
        this.selectedHero = def.id;
        PaperSound.play("ui_tap");
        this.updateSelectScreenUI();
      });
      rosterEl.append(btn);
    }
  }

  private setupSandboxControls(): void {
    const toolsBar = queryRequired<HTMLElement>("#tools-bar");
    toolsBar.classList.toggle("sandbox-enabled", this.sandboxEnabled);
    this.app.classList.toggle("has-sandbox-tools", this.sandboxEnabled);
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
      const prev = this.hovered;
      if (prev === animated) return;
      this.hovered = animated;
      PaperSound.play("card_hover", { seat: "player" });
      this.refreshHoveredHandCards(prev, animated);
    });
    animated.element.addEventListener("pointerleave", () => {
      if (this.hovered !== animated) return;
      this.hovered = null;
      if (!this.drag) this.refreshHoveredHandCards(animated, null);
    });
    animated.element.addEventListener("click", (e) => {
      if (animated.zone === "played") {
        this.onTableCardClick(animated);
      } else if (animated.zone === "hand" && this.screen === "table" && !e.detail) {
        if (this.isMyRedJokerThornWindow()) {
          this.selectRedJokerGiveCard(animated.id);
        } else if (this.isMyTrapSetup()) {
          this.toggleTrapDraft(animated.id);
        } else if (this.hectorBurnMode) {
          this.toggleHectorBurnCard(animated.id);
        } else if (this.wildDraft) {
          this.handleWildDraftHandCardTap(animated);
        } else {
          this.toggleHandCardSelection(animated.id);
        }
        this.layout();
      }
    });
    return animated;
  }

  private purgeEphemeralCards(): void {
    for (let i = this.cards.length - 1; i >= 0; i -= 1) {
      const item = this.cards[i];
      if (!item) continue;
      if (!item.card.isGenerated && !item.card.isUno && !item.id.startsWith("BLUFF-MASK-")) continue;
      item.element.remove();
      this.cards.splice(i, 1);
      this.cardById.delete(item.id);
    }
    for (const key of ["left", "right", "hand", "stock", "played", "discard"] as const) {
      this.zones[key] = this.zones[key].filter(
        (c) => !c.card.isGenerated && !c.card.isUno && !c.id.startsWith("BLUFF-MASK-"),
      );
    }
    this.pendingGeneratedIds.clear();
  }

  private scoreDetails = "";
  private readonly leaveDialog = queryRequired<HTMLDialogElement>("#leave-dialog");
  private readonly rulesDialog = queryRequired<HTMLDialogElement>("#rules-dialog");

  private bindEvents(): void {
    this.onlineDialog.addEventListener("close", () => {
      if (this.screen === "select" && this.session?.mode === "online") void this.returnToSelect();
    });
    this.leaveDialog.addEventListener("close", () => {
      if (this.leaveDialog.returnValue === "leave") void this.returnToSelect();
    });
    queryRequired("#double-rules").addEventListener("click", () => {
      queryRequired("#rules-title").textContent = "双接规则";
      queryRequired("#rules-text").textContent = getCharacterDefinition("lahire").summary;
      this.rulesDialog.showModal();
    });
    queryRequired("#score-details").addEventListener("click", () => {
      queryRequired("#rules-title").textContent = "结算明细";
      queryRequired("#rules-text").textContent = this.scoreDetails;
      this.rulesDialog.showModal();
    });
    queryRequired("#reaction-help").addEventListener("click", () => {
      this.showToast("自动只响应他人出牌，开启也能剪自己的牌。", 4500);
    });
    this.unoGuideBtn.addEventListener("click", () => {
      this.unoTutorial.open(0);
    });
    document.querySelector<HTMLButtonElement>("#uno-tut-launch-guided")?.addEventListener("click", () => {
      const dlg = document.querySelector<HTMLDialogElement>("#uno-tutorial-dialog");
      if (dlg?.open) dlg.close();
      void this.startUnoGuidedTutorial();
    });
    this.unoCoachSelectBtn.addEventListener("click", () => {
      this.selectTutorialTargetCards();
    });
    this.unoCoachExitBtn.addEventListener("click", () => {
      PaperSound.play("ui_tap");
      void this.returnToSelect();
    });
    for (const btn of this.unoColorChoicesEl.querySelectorAll<HTMLButtonElement>("[data-uno-pick-color]")) {
      btn.addEventListener("click", () => {
        const col = btn.dataset.unoPickColor as ConcreteUnoColor | undefined;
        if (!col) return;
        PaperSound.play("ui_tap");
        void this.playDraw4WithColor(col);
      });
    }
    this.app.addEventListener("pointermove", (e) => this.onPointerMove(e));
    this.app.addEventListener("pointerup", (e) => this.onPointerFinish(e, false));
    this.app.addEventListener("pointercancel", (e) => this.onPointerFinish(e, true));
    this.app.addEventListener("lostpointercapture", (e) => this.onPointerFinish(e, true));
    this.drawButton.addEventListener("pointerenter", () => {
      if (!this.drawButton.disabled) this.app.classList.add("deck-hovered");
    });
    this.drawButton.addEventListener("pointerleave", () => {
      this.app.classList.remove("deck-hovered");
    });
    this.app.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this.clearSelections();
    });

    document.addEventListener("pointerdown", PaperSound.unlock, true);
    document.addEventListener("pointerdown", (e) => {
      if (!this.inspectedSeat) return;
      const target = e.target;
      if (
        target instanceof Node &&
        !this.heroInspectorEl.contains(target) &&
        !(target instanceof Element && target.closest(".seat-inspect-trigger"))
      ) {
        this.closeHeroInspector();
      }
    });
    document.addEventListener("keydown", (e) => {
      PaperSound.unlock();
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        if (this.screen === "select") {
          this.home?.closeGallery();
        } else if (this.heroIntroActive) {
          this.confirmHeroIntro();
        } else if (this.wildDraft) {
          this.cancelJokerRedWildDraft();
        } else if (this.charlesSwitchMode) {
          this.cancelCharlesSwitch();
        } else if (this.inspectedSeat) {
          this.closeHeroInspector();
        } else if (this.isMyCaesarWindow()) {
          void this.dispatchAction({ type: "reaction_pass" });
        } else if (this.hectorBurnMode) {
          this.cancelHectorBurn();
        } else if (this.bluffDraft) {
          this.cancelBluffDraft();
        } else {
          this.clearSelections();
        }
      }
      if (
        e.code === "Space" &&
        !e.repeat &&
        this.screen === "table" &&
        !this.isMyTrapSetup() &&
        !this.isMyDecreeSetup() &&
        !this.hectorBurnMode &&
        !this.bluffDraft &&
        (this.selectedIds.size > 0 || e.target === document.body)
      ) {
        if (document.activeElement instanceof HTMLInputElement) return;
        e.preventDefault();
        void this.playSelectedCards();
      }
    });

    bindStageViewport(
      this.app,
      () => {
        this.measure();
        this.layout();
      },
      { spectate: this.spectateMode },
    );

    // Bid buttons (0..6x)
    for (const button of document.querySelectorAll<HTMLButtonElement>("[data-bid]")) {
      button.addEventListener("click", () => {
        const bid = Number(button.dataset.bid);
        if (bid >= 0 && bid <= 6 && Number.isInteger(bid)) {
          void this.dispatchAction({ type: "place_bid", bid: bid as BidValue });
        }
      });
    }

    // Doubling buttons (1x / 2x / 4x)
    for (const button of document.querySelectorAll<HTMLButtonElement>("[data-double]")) {
      button.addEventListener("click", () => {
        const factor = Number(button.dataset.double);
        if (factor === 1 || factor === 2 || factor === 4) {
          PaperSound.play("ui_tap");
          void this.dispatchAction({ type: "choose_double", factor: factor as DoubleFactor });
        }
      });
    }

    // Click any character bust / seat label to inspect their skill
    for (const trigger of document.querySelectorAll<HTMLElement>("[data-inspect-seat]")) {
      const side = trigger.dataset.inspectSeat as RelativeSeatKey | undefined;
      if (!side) continue;
      trigger.addEventListener("click", () => this.toggleHeroInspector(side));
      trigger.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          this.toggleHeroInspector(side);
        }
      });
    }

    // Reaction mode toggle (AUTO / ON / OFF)
    for (const button of document.querySelectorAll<HTMLButtonElement>("[data-reaction-mode]")) {
      button.addEventListener("click", () => {
        const mode = button.dataset.reactionMode as ReactionMode | undefined;
        if (mode !== "AUTO" && mode !== "ON" && mode !== "OFF") return;
        PaperSound.play("ui_tab");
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

    const switchSpeed = () => {
      const nextSpeed = this.vfx.getSkillSpeed() === 1 ? 2 : 1;
      this.vfx.setSkillSpeed(nextSpeed);
      this.syncVfxSpeedButton();
      PaperSound.play("ui_tab");
      if (this.screen !== "select") this.showToast(`技能动画 ${nextSpeed}×`, 1800);
    };
    this.vfxSpeedToggle.addEventListener("click", switchSpeed);
    queryRequired("#settings-speed").addEventListener("click", switchSpeed);

    // Named actions
    const actionHandlers: Record<string, () => void> = {
      audio: () => this.toggleAudio(),
      "confirm-hero-draft": () => this.confirmHeroDraft(),
      "dismiss-hero-intro": () => this.confirmHeroIntro(),
      "start-match": () => void this.startMatch(),
      "create-room": () => void this.connectOnline("create"),
      "join-room": () => void this.connectOnline("join"),
      "quick-match": () => void this.connectOnline("quick"),
      "toggle-ready": () => this.toggleLobbyReady(),
      "fill-ai-start": () => void this.dispatchAction({ type: "fill_ai_and_start" }),
      "leave-room": () => this.onlineDialog.close(),
      "back-to-select": () => this.requestLeave(),
      "toggle-item-bag": () => this.toggleTableItemBag(),
      "close-item-bag": () => this.closeTableItemBag(),
      surrender: () => this.onSurrenderClick(),
      "close-inspector": () => this.closeHeroInspector(),
      "throw-egg": () => this.throwPropAtInspected("egg"),
      "throw-cappuccino": () => this.throwPropAtInspected("cappuccino"),
      "start-play": () => void this.dispatchAction({ type: "confirm_landlord" }),
      play: () => void this.playSelectedCards(),
      hint: () => this.onHintClick(),
      pass: () => void this.dispatchAction({ type: "pass" }),
      skill: () => this.onSkillButtonClick(),
      "caesar-confirm": () => void this.confirmCaesarCut(),
      "caesar-pass": () => void this.dispatchAction({ type: "reaction_pass" }),
      "trap-confirm": () => void this.confirmTrapSetup(false),
      "trap-skip": () => void this.confirmTrapSetup(true),
      "rachel-confirm": () => void this.confirmRachelPick(false),
      "rachel-skip": () => void this.confirmRachelPick(true),
      "hector-confirm": () => void this.confirmHectorPlay(),
      "hector-cancel": () => this.cancelHectorBurn(),
      "decree-switch-cancel": () => this.cancelCharlesSwitch(),
      "wild-confirm": () => void this.confirmJokerRedWildPlay(),
      "wild-cancel": () => this.cancelJokerRedWildDraft(),
      "uno-color-cancel": () => {
        this.selectedIds.clear();
        if (this.snapshot && this.roomInfo) {
          this.syncInteractionControls(this.snapshot);
          this.layout();
        }
      },
      "bluff-kind-cycle": () => this.cycleBluffKind(),
      "bluff-rank-dec": () => this.stepBluffRank(-1),
      "bluff-rank-inc": () => this.stepBluffRank(1),
      "bluff-confirm": () => void this.confirmBluffPlay(),
      "bluff-cancel": () => this.cancelBluffDraft(),
      "challenge-yes": () => void this.dispatchAction({ type: "challenge_bluff", challenge: true }),
      "challenge-no": () => void this.dispatchAction({ type: "challenge_bluff", challenge: false }),
      "judith-take": () => void this.dispatchAction({ type: "judith_thorn", choice: "take_min" }),
      "judith-give": () => {
        const cardId = this.getSelectedRedJokerGiveCardId();
        void this.dispatchAction({
          type: "judith_thorn",
          choice: "give_prev",
          ...(cardId ? { cardId } : {}),
        });
      },
      "judith-skip": () => void this.dispatchAction({ type: "judith_thorn", choice: "skip" }),
      rematch: () => {
        if (this.roomInfo?.tutorialGuide?.completed) {
          this.home?.selectRuleAndPlayMode("uno", "local");
          void this.startMatch();
          return;
        }
        if (this.match?.complete) void this.startMatch();
        else void this.dispatchAction({ type: "rematch" });
      },
      "change-character": () => this.requestLeave(),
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
      const handler = key ? actionHandlers[key] : undefined;
      if (key && handler) {
        button.addEventListener("click", () => {
          if (key !== "audio") {
            PaperSound.play(key === "surrender" ? "ui_warn" : "ui_tap");
          }
          handler();
        });
      }
    }
  }

  private runSandboxAction(kind: "restart" | "bomb"): void {
    if (!this.sandboxEnabled) return;
    if (this.session instanceof LocalSessionAdapter) {
      if (kind === "restart") {
        this.match = null;
        this.session.sandboxRestartRound();
      } else {
        this.session.sandboxTriggerDemoBomb();
      }
    }
  }

  private toggleAudio(): void {
    PaperSound.toggle();
    syncBell(PaperSound);
  }

  private updateSelectScreenUI(): void {
    const def = getCharacterDefinition(this.selectedHero);
    const showcase = queryRequired<HTMLElement>("#hero-showcase");
    showcase.dataset.accent = def.accent;

    const artImg = queryRequired<HTMLImageElement>("#showcase-art");
    const targetSrc = resolveAssetUrl(def.svgPath);
    if (artImg.getAttribute("src") !== targetSrc) {
      artImg.src = targetSrc;
      artImg.alt = `${def.cardCode} ${def.nameZh}`;
    }
    queryRequired<HTMLElement>("#showcase-code").textContent = def.cardCode;
    queryRequired<HTMLElement>("#showcase-name-zh").textContent = def.nameZh;
    queryRequired<HTMLElement>("#showcase-name-en").textContent = def.nameEn;
    queryRequired<HTMLElement>("#showcase-skill-type").textContent =
      def.skillType === "active" ? "主动技能" : "被动技能";
    queryRequired<HTMLElement>("#showcase-skill-name").textContent = def.skillNameZh;
    queryRequired<HTMLElement>("#showcase-summary").textContent = this.shortSkill(def.id);
    queryRequired<HTMLElement>("#double-rules").hidden = def.id !== "lahire";

    for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-character]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.character === this.selectedHero));
    }
    this.app.dataset.hero = this.selectedHero;
  }

  private async startMatch(): Promise<void> {
    if (!this.home) return;
    if (this.home.playMode === "online") {
      this.onlineBar.hidden = false;
      this.lobbyPanel.hidden = true;
      const nickBar = document.querySelector<HTMLElement>("#online-nickname-bar");
      if (nickBar) nickBar.hidden = false;
      const nickVal = document.querySelector<HTMLElement>("#online-nickname-value");
      if (nickVal) nickVal.textContent = this.home.displayNickname;
      this.onlineStatus.textContent = "";
      queryRequired("#online-rounds").textContent =
        `${RULE_MODE_LABEL[this.home.ruleMode]} · ${this.home.roundLimit} 轮，加入好友房时以房主设置为准`;
      this.onlineDialog.showModal();
      return;
    }
    await this.teardownSession();
    const adapter = new LocalSessionAdapter();
    this.attachSession(adapter);
    await adapter.connect({
      characterId: this.selectedHero,
      playerName: this.home.getPlayerName("我方"),
      ruleMode: this.home.ruleMode,
      startingChips: this.home.balance,
      startingInventory: this.home.inventory,
      roundLimit: this.home.roundLimit,
    });
  }

  private async startUnoGuidedTutorial(): Promise<void> {
    if (this.spectateMode) return;
    await this.teardownSession();
    this.match = null;
    const adapter = new UnoGuidedTutorialSession();
    this.attachSession(adapter);
    await adapter.connect({
      playerName: this.home?.getPlayerName("我方") ?? "我方",
      ruleMode: "uno",
    });
  }

  private selectTutorialTargetCards(): void {
    const guide = this.roomInfo?.tutorialGuide;
    if (!guide || guide.waitingForAI || guide.completed || guide.targetCardIds.length === 0) return;
    this.selectedIds = new Set(guide.targetCardIds);
    PaperSound.play("card_select", { selectedCount: this.selectedIds.size, seat: "player" });
    this.layout();
  }

  private async connectOnline(action: "create" | "join" | "quick"): Promise<void> {
    if (!this.home || this.session || !isOnlineServerAvailable()) return;
    const code = this.roomCodeInput.value.trim();
    if (action === "join" && !/^[0-9]{6}$/.test(code)) {
      this.onlineStatus.textContent = "请输入 6 位数字房号";
      return;
    }

    this.onlineStatus.textContent = "正在连接联机服务器…";
    const adapter = new ColyseusSessionAdapter();
    this.attachSession(adapter);

    try {
      await adapter.connect({
        action,
        roundLimit: this.home.roundLimit,
        ruleMode: this.home.ruleMode,
        startingChips: this.home.balance,
        startingInventory: this.home.inventory,
        roomCode: action === "join" ? code : undefined,
        characterId: this.selectedHero,
        playerName: this.home.getPlayerName(action === "create" ? "房主" : "牌友"),
      });
      if (this.session !== adapter) {
        await adapter.disconnect();
        return;
      }
      this.onlineStatus.textContent = "";
    } catch (err) {
      if (this.session !== adapter) return;
      const message = err instanceof Error && /[\u4e00-\u9fff]/.test(err.message) ? err.message : "连接失败，请检查联机服务";
      this.onlineStatus.textContent = message;
      await this.teardownSession();
    }
  }

  private toggleLobbyReady(): void {
    if (!this.snapshot || !this.roomInfo) return;
    const mySeat = this.snapshot.seats[this.snapshot.viewerSeat];
    void this.dispatchAction({ type: "set_ready", ready: !mySeat.ready });
  }

  private resetLocalSkillDrafts(): void {
    this.selectedIds.clear();
    this.cutTargetIds.clear();
    this.trapDraftIds.clear();
    this.rachelDraftIds.clear();
    this.hectorBurnMode = false;
    this.hectorBurnIds.clear();
    this.ogierRevolutionArmed = false;
    this.charlesSwitchMode = false;
    this.wildDraft = null;
    this.bluffDraft = null;
    this.hintCursor = 0;
    this.hintStateKey = "";
    this.lastRachelPoolKey = "";
    this.lastDecreeKey = "";
    this.resetSurrenderConfirm();
    this.closeHeroInspector();
  }

  private shortSkill(id: CharacterId): string {
    if (id === "lahire") return "地主出满 10 张、农民合计出满 13 张后觉醒。觉醒后，接牌者要连压两手。";
    if (id === "s_k_david") return "顺子、连对、飞机也能隔一点出，例如 33、55、77。";
    if (id === "caesar") return "每局可削牌 2 次，共 4 张。出牌后，在响应时间内剪掉桌上的牌，改变牌型。";
    return getCharacterDefinition(id).summary;
  }

  private requestLeave(): void {
    if (this.match?.complete || this.spectateMode || !this.roomInfo || this.roomInfo.tutorialGuide) {
      void this.returnToSelect();
      return;
    }
    this.resetSurrenderConfirm();
    const finished = this.screen === "result" || this.snapshot?.phase === "round_end";
    queryRequired("#leave-copy").textContent = "已结算的筹码会保留。本场未打满，离开后不计入对局记录。";
    queryRequired("#leave-cancel").textContent = finished ? "留在牌桌" : "继续游戏";
    this.leaveDialog.returnValue = "";
    this.leaveDialog.showModal();
  }

  private async returnToSelect(): Promise<void> {
    await this.teardownSession();
    this.clearPendingResultReveal();
    this.revealedResultKey = null;
    this.clearCountdownInterval();
    Motion.interrupt();
    this.purgeEphemeralCards();
    this.resetLocalSkillDrafts();
    this.snapshot = null;
    this.roomInfo = null;
    this.screen = "select";
    this.visualMode = "select";
    this.lastKnownAwakened = false;
    void this.home?.refresh();
    this.zones = {
      left: [],
      right: [],
      hand: [],
      stock: [],
      played: [],
      discard: [...this.cards],
    };
    this.hideAllInlineBars();
    this.heroDraftPanel.hidden = true;
    this.selectedDraftHero = null;
    this.lastDraftKey = "";
    this.lastUnoSkipKey = "";
    this.tableDirectionRing.hidden = true;
    this.unoAnchorPillEl.hidden = true;
    this.unoCoachBarEl.hidden = true;
    queryRequired<HTMLButtonElement>(".action-play").classList.remove("tut-target-btn");
    queryRequired<HTMLButtonElement>(".action-pass").classList.remove("tut-target-btn");
    this.rulesStripEl.hidden = true;
    this.doubleEl.hidden = true;
    this.turnClockEl.hidden = true;
    this.playOriginBadgeEl.hidden = true;
    this.statusEl.textContent = "";
    this.toastEl.hidden = true;
    this.app.append(this.toastEl);
    this.reactionToggle.hidden = true;
    this.roomHud.hidden = true;
    this.itemBagBtn.hidden = true;
    this.unoGuideBtn.hidden = true;
    this.closeTableItemBag();
    this.app.classList.remove("cut-mode");
    this.vfx.setPureUnoMode(false);
    delete this.app.dataset.ruleMode;
    this.app.dataset.screen = "select";
    this.app.dataset.mode = "select";
    this.updateSelectScreenUI();
    this.layout();
    this.startBtn.focus({ preventScroll: true });
  }

  private hideAllInlineBars(): void {
    this.decreeBar.hidden = true;
    this.wildBar.hidden = true;
    this.trapBar.hidden = true;
    this.rachelBar.hidden = true;
    this.hectorBar.hidden = true;
    this.bluffBar.hidden = true;
    this.challengeBar.hidden = true;
    this.judithBar.hidden = true;
    this.caesarBar.hidden = true;
    this.unoSkipBar.hidden = true;
    this.unoColorBar.hidden = true;
    this.syncTableUiClasses();
  }

  private syncTableUiClasses(): void {
    const anyBarOpen =
      !this.decreeBar.hidden ||
      !this.wildBar.hidden ||
      !this.trapBar.hidden ||
      !this.rachelBar.hidden ||
      !this.hectorBar.hidden ||
      !this.bluffBar.hidden ||
      !this.challengeBar.hidden ||
      !this.judithBar.hidden ||
      !this.caesarBar.hidden ||
      !this.unoSkipBar.hidden ||
      !this.unoColorBar.hidden ||
      !this.unoCoachBarEl.hidden;
    this.app.classList.toggle("has-caesar-bar", anyBarOpen);

    const toastVisible = !this.toastEl.hidden;
    const toastParent = this.toastEl.parentElement;
    if (this.lastToastHost && this.lastToastHost !== toastParent) {
      this.lastToastHost.classList.remove("has-active-toast");
    }
    this.lastToastHost = toastParent;
    if (toastParent && (toastParent === this.doubleEl || toastParent === this.statusEl.parentElement)) {
      toastParent.classList.toggle("has-active-toast", toastVisible);
    }
    const toastInTable = toastVisible && toastParent !== null && this.table.contains(toastParent);
    this.table.classList.toggle("has-table-banner", toastInTable || !this.doubleEl.hidden);
  }

  private refreshHoveredHandCards(prev: AnimatedCard | null, next: AnimatedCard | null): void {
    const pile = this.zones.hand;
    const len = pile.length;
    if (len === 0) return;
    if (prev && prev.zone === "hand") {
      const idx = pile.indexOf(prev);
      if (idx >= 0) Motion.aim(prev, this.targetPose(prev, "hand", idx, len));
    }
    if (next && next.zone === "hand") {
      const idx = pile.indexOf(next);
      if (idx >= 0) Motion.aim(next, this.targetPose(next, "hand", idx, len));
    }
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

  private clearPendingResultReveal(): void {
    if (this.pendingResultReveal) {
      clearTimeout(this.pendingResultReveal.timer);
      this.pendingResultReveal = null;
    }
    this.queuedSettlementReveal = null;
  }

  private formatFinalHandStatus(snapshot: PlayerViewState): string {
    const s = snapshot.settlement;
    if (!s) return "本轮结束 · 即将结算…";
    if (s.eliminatedBy !== null && s.eliminatedBy !== undefined) {
      return `${this.getRelativeLabelForSeat(s.eliminatedBy)} 触发张雪峰淘汰 · 即将结算…`;
    }
    const winnerLabel = this.getRelativeLabelForSeat(s.winnerSeat);
    if (snapshot.tableCards.length > 0) {
      const isSingleUnoAction =
        snapshot.tableCards.length === 1 && Boolean(snapshot.tableCards[0]?.unoAction);
      const handText =
        isSingleUnoAction || snapshot.unoState?.extractedComboActive || !snapshot.tableCombo
          ? snapshot.tableCards.map((c) => c.label).join(" ")
          : formatComboLabel(snapshot.tableCombo);
      return `${winnerLabel}打出最后一手：${handText} · 即将结算…`;
    }
    return `${winnerLabel}出完手牌 · 即将结算…`;
  }

  private async teardownSession(): Promise<void> {
    this.match = null;
    this.clearPendingResultReveal();
    this.revealedResultKey = null;
    this.clearAlexandreHold();
    this.dismissHeroIntro();
    this.heroDraftPanel.hidden = true;
    this.selectedDraftHero = null;
    this.lastDraftKey = "";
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
    const hasBombEvent = events.some((ev) => ev.type === "BOMB_TRIGGERED");
    const hasUnoReverseEvent = events.some(
      (ev) => ev.type === "UNO_ACTION_PLAYED" && ev.action === "reverse",
    );
    const hasHeavyFinishEvent = events.some(
      (ev) =>
        ev.type === "BOMB_TRIGGERED" ||
        ev.type === "LONG_COMBO_SURGED" ||
        ev.type === "SEAT_ELIMINATED",
    );
    let lastPlayedInBatch: { seat: SeatIndex; cards: readonly Card[] } | null = null;

    for (const event of events) {
      switch (event.type) {
        case "HERO_DRAFT_STARTED":
          this.clearPendingResultReveal();
          this.revealedResultKey = null;
          this.clearAlexandreHold();
          this.vfx.interrupt();
          this.purgeEphemeralCards();
          this.resetLocalSkillDrafts();
          this.selectedDraftHero = null;
          this.lastDraftKey = "";
          this.lastKnownAwakened = false;
          PaperSound.play("ui_tab", { seat: "center" });
          break;
        case "HERO_DRAFT_PICKED": {
          const side = this.getRelativeSeatKey(event.seat);
          PaperSound.play("ui_tap", { seat: side });
          break;
        }
        case "DEALT":
          this.clearPendingResultReveal();
          this.revealedResultKey = null;
          this.clearAlexandreHold();
          this.vfx.interrupt();
          this.purgeEphemeralCards();
          this.resetLocalSkillDrafts();
          this.lastKnownAwakened = false;
          this.dealingAnimationActive = true;
          PaperSound.playDealSequence(10, "center");
          if (event.redealCount > 0) {
            this.showToast(`无人叫地主 · 第 ${event.redealCount} 次重新发牌`);
          }
          break;
        case "INTRO_CONFIRMED": {
          const side = this.getRelativeSeatKey(event.seat);
          PaperSound.play("ui_tap", { seat: side });
          break;
        }
        case "BIDDING_STARTED": {
          this.dismissHeroIntro();
          break;
        }
        case "BID_PLACED": {
          const side = this.getRelativeSeatKey(event.seat);
          const charId = this.getSeatCharacterId(event.seat);
          const isSelf = this.roomInfo ? event.seat === this.roomInfo.mySeat : event.seat === 0;
          if (event.sealed && !isSelf) {
            PaperSound.play("ui_tap", { seat: side });
          } else {
            this.vfx.playBid(side, event.bid, charId);
          }
          break;
        }
        case "BID_ROUND_RESOLVED": {
          for (const s of [0, 1, 2] as const) {
            const v = event.bids[s];
            if (v === null) continue;
            this.showSeatBubbleByAbsoluteSeat(s, v === 0 ? "不叫" : `${v}×`, 1500, v > 0);
          }
          break;
        }
        case "BID_TIE_RUNOFF": {
          PaperSound.play("ui_warn", { seat: "center" });
          break;
        }
        case "LANDLORD_DECIDED": {
          const side = this.getRelativeSeatKey(event.landlordSeat);
          const charId = this.getSeatCharacterId(event.landlordSeat);
          PaperSound.play("landlord_fanfare", {
            seat: side,
            intensity: Math.max(0.5, event.bid / 3),
          });
          this.vfx.playLandlordDecided(side, charId, event.bid);
          break;
        }
        case "DOUBLE_CHOSEN": {
          const text =
            event.factor === 4 ? "超级加倍 ×4!!" : event.factor === 2 ? "加倍 ×2!" : "不加倍";
          PaperSound.playBid(event.factor === 4 ? 6 : event.factor === 2 ? 4 : 0, this.getRelativeSeatKey(event.seat));
          this.showSeatBubbleByAbsoluteSeat(event.seat, text, 1800, event.factor > 1);
          break;
        }
        case "PLAYER_SURRENDERED": {
          PaperSound.play("ui_warn", { seat: this.getRelativeSeatKey(event.seat) });
          this.showSeatBubbleByAbsoluteSeat(event.seat, "已投降", 1600, true);
          break;
        }
        case "CARDS_PLAYED": {
          this.clearAlexandreHold();
          lastPlayedInBatch = { seat: event.seat, cards: event.cards };
          this.pendingPlayFly = {
            seat: event.seat,
            cardIds: new Set(event.cards.map((c) => c.id)),
            comboKind: event.combo.kind,
          };
          const side = this.getRelativeSeatKey(event.seat);
          const charId = this.getSeatCharacterId(event.seat);
          this.triggerDirectionalPlayCue(side, event.seat);
          PaperSound.playCardPlay(
            event.combo.kind,
            event.cards.length,
            side,
            this.snapshot?.tableCombo !== null && this.snapshot?.tableCombo !== undefined,
          );
          if (!event.faceDown) {
            this.vfx.playCombo(
              event.combo,
              event.cards,
              side,
              charId,
              this.snapshot?.multiplier ?? 1,
              hasBombEvent,
            );
          }
          if (event.remainingCount === 1 || event.remainingCount === 2) {
            const rem = event.remainingCount;
            Motion.after(220, () => {
              this.vfx.playLowCardAlert(side, rem);
            });
          }
          break;
        }
        case "BOMB_TRIGGERED":
          {
          const side = this.getRelativeSeatKey(event.seat);
          if (event.kind === "rocket") {
            this.vfx.playRocket(event.multiplier, side);
          } else {
            this.vfx.playBomb(event.multiplier, side);
          }
          break;
          }
        case "LONG_COMBO_SURGED":
          this.vfx.playLongComboSurge(event.multiplier, this.getRelativeSeatKey(event.seat));
          break;
        case "PASSED": {
          const side = this.getRelativeSeatKey(event.seat);
          this.vfx.playPass(side, event.trickCleared);
          break;
        }
        case "LA_HIRE_AWAKENED": {
          const side = this.getRelativeSeatKey(event.seat);
          this.vfx.playLaHireAwakened(side);
          this.showSeatBubbleByAbsoluteSeat(event.seat, "觉醒双接！", 1600, true);
          break;
        }
        case "DOUBLE_RECEIVE_UPDATED":
          if (event.status === "activated" || event.status === "progressed") {
            this.popElement(this.doubleEl);
            this.vfx.playDoubleReceivePulse(
              event.status,
              this.getRelativeSeatKey(event.targetSeat),
            );
          } else if (event.status === "transferred") {
            this.popElement(this.doubleEl);
            this.vfx.playDoubleReceivePulse(
              "activated",
              this.getRelativeSeatKey(event.targetSeat),
            );
            this.showSeatBubbleByAbsoluteSeat(event.targetSeat, "顺延双接", 1400, true);
          } else if (event.status === "broken_by_bomb") {
            this.vfx.playDoubleReceivePulse(
              "broken_by_bomb",
              this.getRelativeSeatKey(event.targetSeat),
            );
            this.showSeatBubbleByAbsoluteSeat(event.targetSeat, "炸破双接！", 1400, true);
          }
          break;
        case "RESPONSE_WINDOW_OPENED":
          if (this.roomInfo && event.responderSeat === this.roomInfo.mySeat) {
            if (event.kind === "caesar_cut") {
              this.cutTargetIds.clear();
              this.snipIcon();
            }
            PaperSound.play("ui_tap", { seat: this.getRelativeSeatKey(event.responderSeat) });
          }
          break;
        case "CAESAR_CUT": {
          this.snipIcon();
          for (const removed of event.removedCards) {
            const anim = this.cardById.get(removed.id);
            if (anim) this.splitCardAnimation(anim);
          }
          const remainingLabel = formatComboLabel(event.remainingCombo);
          this.vfx.playCaesarCut(
            this.getRelativeSeatKey(event.seat),
            event.removedCards.length,
            remainingLabel,
          );
          this.showSeatBubbleByAbsoluteSeat(event.seat, `剪去 ${event.removedCards.length} 张`, 1500, true);
          break;
        }
        case "REACTION_HESITATED":
          if (this.getSeatCharacterId(event.seat) === "caesar") {
            PaperSound.playCaesarHesitation(this.getRelativeSeatKey(event.seat));
          }
          this.showSeatBubbleByAbsoluteSeat(event.seat, "暂且放过…", 750, true);
          break;
        case "RESPONSE_WINDOW_CLOSED":
          if (this.roomInfo && event.responderSeat === this.roomInfo.mySeat) {
            this.cutTargetIds.clear();
          }
          break;
        case "ARGINE_MISSION_ASSIGNED":
          if (this.roomInfo && event.seat === this.roomInfo.mySeat) {
            this.showToast(`♣Q 密文任务：${event.mission.label}`, 2200);
          }
          break;
        case "ARGINE_AWAKENED":
          this.vfx.playArgineAwakened(this.getRelativeSeatKey(event.seat), event.chargesLeft);
          this.showSeatBubbleByAbsoluteSeat(event.seat, "密文觉醒！", 1600, true);
          break;
        case "ARGINE_LETTER_ADDED":
          this.vfx.playArgineLetterAdded(
            this.getRelativeSeatKey(event.seat),
            event.card?.rank ?? "A",
          );
          if (event.card) {
            this.pendingGeneratedIds.add(event.card.id);
            this.showSeatBubbleByAbsoluteSeat(event.seat, `密文 +${event.card.label}`, 1300);
          } else {
            this.showSeatBubbleByAbsoluteSeat(event.seat, "密文 +1", 1100);
          }
          break;
        case "PALLAS_TRAPS_PLACED": {
          const side = this.getRelativeSeatKey(event.seat);
          PaperSound.play("ui_tap", { seat: side });
          if (event.placedCount > 0) {
            this.vfx.playHeroCutIn({
              characterId: "s_q_pallas",
              tier: "snap",
              tone: "blue",
              kicker: "PALLAS · HIDDEN AMBUSH",
              titleTokens: [
                { text: "伏兵", tone: "card", tilt: -4 },
                { text: "布阵", tone: "red", tilt: 4 },
                { text: `×${event.placedCount}`, tone: "mint", tilt: -5, mono: true },
              ],
              subtitle: `暗中埋伏 ${event.placedCount} 张陷阱牌`,
              side,
              holdMs: 680,
            });
            this.showSeatBubbleByAbsoluteSeat(event.seat, `伏兵 ×${event.placedCount}`, 1500, true);
          }
          break;
        }
        case "PALLAS_TRAP_TRIGGERED": {
          const comboLabel = formatComboLabel(event.combo);
          this.vfx.playPallasTrapTriggered(
            this.getRelativeSeatKey(event.ownerSeat),
            comboLabel,
          );
          this.showSeatBubbleByAbsoluteSeat(event.ownerSeat, "伏兵反客！", 1600, true);
          break;
        }
        case "PALLAS_TRAP_DISARMED":
          this.vfx.playPallasTrapDisarmed(this.getRelativeSeatKey(event.disarmedBySeat));
          this.showSeatBubbleByAbsoluteSeat(event.disarmedBySeat, "裁破伏兵！", 1400, true);
          break;
        case "OGIER_REVOLUTION_TRIGGERED": {
          this.vfx.playOgierRevolution(this.getRelativeSeatKey(event.seat), event.active);
          this.showSeatBubbleByAbsoluteSeat(
            event.seat,
            event.active ? "全局革命！" : "秩序复原！",
            1900,
            true,
          );
          break;
        }
        case "LANCELOT_AWAKENED": {
          this.vfx.playLancelotAwakened(this.getRelativeSeatKey(event.seat));
          this.showSeatBubbleByAbsoluteSeat(event.seat, "红黑觉醒！", 1900, true);
          break;
        }
        case "LANCELOT_COLOR_LOCKED": {
          const bubbleText =
            event.pattern === "all_red"
              ? "锁全红"
              : event.pattern === "all_black"
                ? "锁全黑"
                : "锁混色";
          this.vfx.playLancelotColorLock(this.getRelativeSeatKey(event.seat), event.pattern);
          this.showSeatBubbleByAbsoluteSeat(event.seat, bubbleText, 1600);
          break;
        }
        case "ALEXANDRE_TRICK_CLEARED": {
          const playedCards =
            lastPlayedInBatch && lastPlayedInBatch.seat === event.seat
              ? lastPlayedInBatch.cards
              : [];
          const playedLabels = playedCards.map((c) => c.label);
          if (playedCards.length > 0) {
            this.startAlexandreHold(playedCards);
          }
          this.vfx.playAlexandreTrickCleared(
            this.getRelativeSeatKey(event.seat),
            event.reason,
            playedLabels,
          );
          this.showSeatBubbleByAbsoluteSeat(
            event.seat,
            playedLabels.length > 0 ? playedLabels.join(" ") : "圣数斩墩！",
            2200,
            true,
          );
          break;
        }
        case "CHARLES_KING_SKIPPED": {
          this.showSeatBubbleByAbsoluteSeat(event.skippedSeat, "敕封禁出", 1800, true);
          break;
        }
        case "RACHEL_DRAWN":
          this.vfx.playRachelDrawn(
            this.getRelativeSeatKey(event.seat),
            (event.cards ?? []).map((c) => c.label),
          );
          if (!event.cards) {
            this.showSeatBubbleByAbsoluteSeat(event.seat, "拼贴抽牌…", 1100);
          }
          break;
        case "RACHEL_PICKED":
          this.vfx.playRachelPicked(this.getRelativeSeatKey(event.seat), event.pickedCount);
          if (event.cards) {
            for (const c of event.cards) this.pendingGeneratedIds.add(c.id);
          } else if (event.pickedCount === 0) {
            this.showSeatBubbleByAbsoluteSeat(event.seat, "拼贴弃选", 1200);
          } else {
            this.showSeatBubbleByAbsoluteSeat(event.seat, `拼贴 +${event.pickedCount}`, 1200);
          }
          break;
        case "HECTOR_BURNED": {
          const toLabel = VALUE_TO_RANK_LABEL[event.boostedRank] ?? String(event.boostedRank);
          const side = this.getRelativeSeatKey(event.seat);
          this.burnCardsAnimation(event.burnedCards, side, toLabel);
          this.vfx.playHectorBurned(
            side,
            event.burnedCards.map((c) => c.label),
            toLabel,
          );
          this.showSeatBubbleByAbsoluteSeat(event.seat, `焚稿→${toLabel}`, 1600, true);
          break;
        }
        case "DIRECTION_REVERSED": {
          // UNO Reverse has its own dedicated paper-cut vortex VFX; reserve playDirectionReversed for Red Joker only
          if (hasUnoReverseEvent) break;
          const dirText = event.direction === 1 ? "逆时针" : "顺时针";
          this.vfx.playDirectionReversed(this.getRelativeSeatKey(event.seat), event.direction);
          this.showSeatBubbleByAbsoluteSeat(event.seat, dirText, 1400, true);
          break;
        }
        case "BLUFF_PLAYED": {
          const claimedLabel = formatComboLabel(event.claimedCombo);
          this.vfx.playBluffPlayed(this.getRelativeSeatKey(event.seat), claimedLabel);
          this.showSeatBubbleByAbsoluteSeat(event.seat, `明牌：${claimedLabel}`, 1600, true);
          break;
        }
        case "BLUFF_CHALLENGE_RESULT": {
          const ownerLabel = this.getRelativeLabelForSeat(event.ownerSeat);
          const challengerLabel = this.getRelativeLabelForSeat(event.challengerSeat);
          const realText = event.realCards.map((c) => c.label).join(" ");
          if (event.caughtLying) {
            this.vfx.playBluffVerdict(
              true,
              this.getRelativeSeatKey(event.challengerSeat),
              `真实牌 [${realText}] 撒谎 · ${ownerLabel}倒收 ${event.penaltyCardCount} 张`,
            );
            this.showSeatBubbleByAbsoluteSeat(event.challengerSeat, "质疑成功！", 1700, true);
          } else {
            this.vfx.playBluffVerdict(
              false,
              this.getRelativeSeatKey(event.ownerSeat),
              `明牌为真 [${realText}] · ${challengerLabel}本墩禁出`,
            );
            this.showSeatBubbleByAbsoluteSeat(event.challengerSeat, "质疑失败！", 1700, true);
          }
          break;
        }
        case "JUDITH_THORN_TRIGGERED": {
          const charId = this.getSeatCharacterId(event.seat);
          if (event.choice === "take_min" && event.card) {
            this.vfx.playJudithThorn(
              this.getRelativeSeatKey(event.seat),
              this.getRelativeSeatKey(event.targetSeat),
              "take_min",
              event.card.label,
              charId,
            );
            this.showSeatBubbleByAbsoluteSeat(
              event.seat,
              `抽牌 ${event.card.label}`,
              1600,
              true,
            );
          } else if (event.choice === "give_prev" && event.card) {
            this.vfx.playJudithThorn(
              this.getRelativeSeatKey(event.seat),
              this.getRelativeSeatKey(event.targetSeat),
              "give_prev",
              event.card.label,
              charId,
            );
            this.showSeatBubbleByAbsoluteSeat(
              event.seat,
              `弃塞 ${event.card.label}`,
              1600,
              true,
            );
          }
          break;
        }
        case "CHARLES_DECREE_CHOSEN": {
          this.vfx.playCharlesDecree(this.getRelativeSeatKey(event.seat), event.label);
          this.showSeatBubbleByAbsoluteSeat(
            event.seat,
            event.isSwitch ? `改敕：${event.label}` : `敕令：${event.label}`,
            1800,
            true,
          );
          break;
        }
        case "JOKER_RED_WILD_PLAYED": {
          const label = this.getRelativeLabelForSeat(event.seat);
          const side = this.getRelativeSeatKey(event.seat);
          this.wildMorphCardAnimation(event.originalCard, event.disguisedCard, side);
          this.vfx.playHeroCutIn({
            characterId: "joker_red",
            tier: "ultimate",
            tone: "red",
            kicker: "RED JOKER · SHAPESHIFTER",
            titleTokens: [
              { text: "百变", tone: "red", tilt: -6, scale: 1.12 },
              { text: `${event.originalCard.rank}→${event.asRank}`, tone: "card", tilt: 4, mono: true },
            ],
            subtitle: `${label}将 ${event.originalCard.label} 伪装成 ${event.asRank}（剩 ${event.chargesLeft} 次）`,
            side,
          });
          this.showSeatBubbleByAbsoluteSeat(
            event.seat,
            `百变 ${event.originalCard.label}→${event.asRank}`,
            1800,
            true,
          );
          break;
        }
        case "PROP_THROWN": {
          const viewerSeat = this.snapshot?.viewerSeat ?? 0;
          const fromSide = this.getRelativeSeatKey(event.fromSeat);
          const toSide = this.getRelativeSeatKey(event.targetSeat);
          if (event.fromSeat === viewerSeat && this.home) {
            if (event.fromInventory) {
              this.home.consumeItem(event.prop);
            } else if (event.cost > 0) {
              this.home.spendChips(event.cost);
              this.updateSeatScore("player", this.home.balance);
            }
          } else if (event.fromSeat !== viewerSeat) {
            this.showSeatBubbleByAbsoluteSeat(
              event.fromSeat,
              event.prop === "egg" ? "吃我一蛋！" : "请喝卡布奇诺！",
              1600,
              event.prop === "cappuccino",
            );
          }
          this.vfx.playPropThrow(event.prop, fromSide, toSide);
          const targetBust = document.querySelector<HTMLElement>(`[data-seat="${toSide}"] .bust`);
          if (targetBust) {
            setTimeout(() => {
              targetBust.animate(
                [
                  { transform: "scale(1) rotate(0deg)" },
                  { transform: "scale(0.92) rotate(-7deg) translateY(4px)", offset: 0.25 },
                  { transform: "scale(1.06) rotate(5deg) translateY(-3px)", offset: 0.58 },
                  { transform: "scale(1) rotate(0deg)" },
                ],
                { duration: 360, easing: "cubic-bezier(0.22, 1.35, 0.36, 1)" },
              );
            }, 420);
          }
          break;
        }
        case "TACTICAL_ITEM_USED": {
          const viewerSeat = this.snapshot?.viewerSeat ?? 0;
          const fromSide = this.getRelativeSeatKey(event.fromSeat);
          const toSide = this.getRelativeSeatKey(event.targetSeat);
          const fromLabel = this.getRelativeLabelForSeat(event.fromSeat);
          const toLabel = this.getRelativeLabelForSeat(event.targetSeat);
          const def = TACTICAL_ITEM_DEFINITIONS[event.item];
          if (event.fromSeat === viewerSeat && this.home) {
            if (event.purchased) {
              this.home.recordDirectBuyAndUse(event.item);
              this.updateSeatScore("player", this.home.balance);
            } else {
              this.home.consumeItem(event.item);
            }
          }
          this.vfx.playTacticalItem(event.item, fromSide, toSide, {
            affectedCount: event.affectedCount,
            durationTurns: event.durationTurns,
          });
          const targetBust = document.querySelector<HTMLElement>(`[data-seat="${toSide}"] .bust`);
          if (targetBust) {
            setTimeout(() => {
              targetBust.animate(
                [
                  { transform: "scale(1) rotate(0deg)" },
                  { transform: "scale(0.88) rotate(-10deg) translateY(6px)", offset: 0.28 },
                  { transform: "scale(1.08) rotate(7deg) translateY(-4px)", offset: 0.62 },
                  { transform: "scale(1) rotate(0deg)" },
                ],
                { duration: 440, easing: "cubic-bezier(0.22, 1.35, 0.36, 1)" },
              );
            }, 340);
          }
          const detail =
            event.item === "fog_of_war"
              ? `蒙雾 ${event.durationTurns} 回合`
              : event.item === "dayun_truck"
                ? `${event.affectedCount ?? 0} 张濒死 · ${event.durationTurns} 回合`
                : event.item === "zhang_xuefeng"
                  ? `10 秒必接 · ${event.durationTurns} 回合`
                  : `打乱手牌 · ${event.durationTurns} 回合`;
          this.showSeatBubbleByAbsoluteSeat(event.targetSeat, `中了 ${def.nameZh}！`, 2400, true);
          const spentNote = event.purchased && event.cost ? `花 ${event.cost.toLocaleString("zh-CN")} 筹码` : "";
          this.showToast(`${fromLabel}${spentNote}对${toLabel}丢 ${def.nameZh}：${detail}`, 3200);
          break;
        }
        case "FOG_PLAY_FAILED": {
          const side = this.getRelativeSeatKey(event.seat);
          const label = this.getRelativeLabelForSeat(event.seat);
          this.vfx.playFogPlayFailed(side);
          this.showSeatBubbleByAbsoluteSeat(event.seat, "迷雾失手！", 2000, true);
          this.showToast(
            `${label}迷雾盲出 ${event.attemptedCount} 张失败，浪费本回合！`,
            2800,
          );
          break;
        }
        case "FOG_NEIGHBORS_REVEALED": {
          const viewerSeat = this.snapshot?.viewerSeat ?? 0;
          if (event.seat === viewerSeat) {
            PaperSound.play("item_fog_reveal", { seat: "player" });
            const suffix = event.hintLockedNow ? "，提示已扣" : "";
            this.showToast(
              event.revealedCount > 0
                ? `迷雾出牌成功，揭露相邻 ${event.revealedCount} 张${suffix}`
                : `迷雾出牌成功${suffix}`,
              2800,
            );
          }
          break;
        }
        case "SEAT_ELIMINATED": {
          const side = this.getRelativeSeatKey(event.seat);
          const victimLabel = this.getRelativeLabelForSeat(event.seat);
          this.vfx.playZhangXuefengElimination(side, victimLabel);
          const causeText =
            event.cause === "timeout_with_legal_move"
              ? "10 秒超时未出"
              : event.cause === "fog_miss_with_legal_move"
                ? "迷雾盲出失手"
                : "能出未出";
          this.showToast(`${victimLabel}触发张雪峰裁决，${causeText}，直接淘汰！`, 3800);
          break;
        }
        case "TACTICAL_EFFECT_EXPIRED": {
          const viewerSeat = this.snapshot?.viewerSeat ?? 0;
          if (event.seat === viewerSeat) {
            this.showToast(`${TACTICAL_ITEM_DEFINITIONS[event.item].nameZh} 效果已解除`, 2000);
          }
          break;
        }
        case "UNO_CARDS_DRAWN": {
          const side = this.getRelativeSeatKey(event.seat);
          this.vfx.playUnoDrawFlight(side, event.count, event.reason, null);
          PaperSound.playDealSequence(Math.min(4, event.count), side);
          if (event.cards) {
            for (const c of event.cards) this.pendingGeneratedIds.add(c.id);
          }
          const bubbleText =
            event.reason === "bomb_penalty"
              ? `炸弹吃罚 +${event.count}！`
              : event.reason === "penalty"
                ? `领罚 +${event.count}！`
                : `摸 UNO +${event.count}`;
          this.showSeatBubbleByAbsoluteSeat(
            event.seat,
            bubbleText,
            event.count >= 2 ? 2000 : 1200,
            event.count >= 2,
          );
          if (event.reshuffled) {
            this.showToast("UNO 弃牌堆已自动重洗补回摸牌堆", 2200);
          }
          break;
        }
        case "UNO_ACTION_PLAYED": {
          const side = this.getRelativeSeatKey(event.seat);
          const color = event.action === "draw4" && event.chosenColor ? event.chosenColor : (event.card.unoColor ?? "wild");
          const colorZh = UNO_COLOR_LABEL_ZH[color];
          const actionZh = UNO_ACTION_LABEL_ZH[event.action];
          const cueText =
            event.action === "draw2"
              ? `${colorZh}+2！累计 +${event.pendingDraw}`
              : event.action === "draw4"
                ? event.chosenColor
                  ? `黑 +4 · 指定${UNO_COLOR_LABEL_ZH[event.chosenColor]}${SUIT_SYMBOL[UNO_COLOR_TO_SUIT[event.chosenColor]]}！+${event.pendingDraw}`
                  : `黑 +4！累计 +${event.pendingDraw}`
                : event.action === "reverse"
                  ? `${colorZh}反转 · ${event.direction === 1 ? "逆时针" : "顺时针"}`
                  : `${colorZh}${actionZh}！`;
          if (event.action === "reverse") {
            const revColor = color === "wild" ? "red" : color;
            this.vfx.playUnoReverse(side, revColor, event.direction);
            this.popElement(this.tableDirectionRing.querySelector<HTMLElement>("#table-direction-pill")!);
          } else {
            this.vfx.playUnoActionCue(cueText, side, color, event.action === "draw4" || event.pendingDraw >= 4);
          }
          this.showSeatBubbleByAbsoluteSeat(event.seat, cueText, 1800, true);
          break;
        }
        case "UNO_SEAT_SKIPPED": {
          const skippedLabel = this.getRelativeLabelForSeat(event.skippedSeat);
          this.showSeatBubbleByAbsoluteSeat(event.skippedSeat, "被跳过！", 1700, true);
          this.showToast(`${skippedLabel}本回合被跳过`, 1800);
          break;
        }
        case "UNO_ACTION_COUNTERED": {
          const side = this.getRelativeSeatKey(event.seat);
          const who = this.getRelativeLabelForSeat(event.seat);
          const text = event.action === "skip" ? "炸破跳过！" : "炸弹取消反转！";
          this.vfx.playUnoActionCue(`${who}${text}`, side, "wild", true);
          this.showSeatBubbleByAbsoluteSeat(event.seat, text, 2000, true);
          break;
        }
        case "UNO_PENALTY_PASSED_BY_BOMB": {
          const side = this.getRelativeSeatKey(event.fromSeat);
          const targetLabel = this.getRelativeLabelForSeat(event.targetSeat);
          const text = `炸弹传牌！+${event.pendingDraw} 甩给${targetLabel}`;
          this.vfx.playUnoActionCue(text, side, "red", true);
          this.showSeatBubbleByAbsoluteSeat(event.fromSeat, `传 +${event.pendingDraw}！`, 2000, true);
          this.showToast(text, 2800);
          break;
        }
        case "ROUND_SETTLED": {
          this.clearAlexandreHold();
          this.dismissHeroIntro();
          const viewerSeat = this.snapshot?.viewerSeat ?? 0;
          const myRole = this.snapshot?.landlordSeat === viewerSeat ? "landlord" : "farmers";
          const won = event.settlement.winnerSide === myRole;
          if (this.screen === "table" && event.settlement.surrenderedBy === null) {
            this.queuedSettlementReveal = {
              won,
              delayMs: hasHeavyFinishEvent ? 2000 : 1650,
            };
          } else {
            this.queuedSettlementReveal = null;
            this.vfx.playRoundSettlement(won);
          }
          break;
        }
      }
    }
  }

  private handleSnapshot(snapshot: PlayerViewState, roomInfo: SessionRoomInfo): void {
    const prevScreen = this.screen;
    this.snapshot = snapshot;
    this.roomInfo = roomInfo;
    if (snapshot.phase !== "character_select" && !this.hasInitializedScores) {
      const seats = getRelativeSeats(snapshot.viewerSeat);
      this.displayedScores = {
        player: this.home ? this.home.balance : snapshot.seats[seats.self].score,
        left: snapshot.seats[seats.left].score,
        right: snapshot.seats[seats.right].score,
      };
      this.hasInitializedScores = true;
    }
    if (this.home && snapshot.phase !== "character_select" && !roomInfo.tutorialGuide) {
      if (this.onlineDialog.open) this.onlineDialog.close();
      if (!this.match) {
        this.match = new StandardMatch(
          roomInfo.mode,
          snapshot.roundLimit ?? this.home.roundLimit,
          snapshot.ruleMode,
        );
        const seats = getRelativeSeats(snapshot.viewerSeat);
        this.displayedScores = {
          player: this.home.balance, left: snapshot.seats[seats.left].score, right: snapshot.seats[seats.right].score,
        };
      }
      const settled = this.match.settle(snapshot);
      if (settled) this.home.saveRound(settled.delta, settled.record);
    }
    PaperSound.updateGameState({
      phase: snapshot.phase,
      multiplier: snapshot.multiplier,
      handCounts: snapshot.seats.map((seat) => seat.handCount),
      revolutionActive: snapshot.tableRuleState.revolutionActive,
      responseWindowActive: snapshot.pendingResolve !== null,
    });

    if (snapshot.phase !== "round_end") {
      this.clearPendingResultReveal();
      this.revealedResultKey = null;
    }

    if (snapshot.phase === "character_select") {
      this.screen = "select";
      this.visualMode = "select";
    } else if (snapshot.phase === "hero_draft") {
      this.screen = "draft";
      this.visualMode = "draft";
    } else if (snapshot.phase === "dealing" || snapshot.phase === "hero_intro" || snapshot.phase === "bidding") {
      this.screen = "auction";
      const canBidNow =
        snapshot.phase === "bidding" &&
        snapshot.bidEligibleSeats.includes(snapshot.viewerSeat) &&
        snapshot.bids[snapshot.viewerSeat] === null;
      this.visualMode = canBidNow ? "bid" : "bid-ai";
    } else if (snapshot.phase === "landlord_reveal") {
      this.screen = "landlord";
      this.visualMode = "landlord";
    } else if (snapshot.phase === "doubling") {
      this.screen = "doubling";
      this.visualMode = snapshot.currentSeat === snapshot.viewerSeat ? "double" : "double-ai";
    } else if (snapshot.phase === "round_end") {
      const s = snapshot.settlement;
      const roundKey = s
        ? `${snapshot.roundNumber}:${s.winnerSeat}:${s.newScores.join(",")}`
        : `${snapshot.roundNumber}:end`;
      if (this.revealedResultKey === roundKey) {
        this.screen = "result";
        this.visualMode = "result";
      } else if (this.pendingResultReveal && this.pendingResultReveal.roundKey === roundKey) {
        this.screen = "table";
        this.visualMode = "ready";
      } else {
        const queued = this.queuedSettlementReveal;
        this.queuedSettlementReveal = null;
        const shouldDelay =
          queued !== null ||
          (prevScreen === "table" && s !== null && s.surrenderedBy === null);
        if (shouldDelay) {
          const myRole = snapshot.landlordSeat === snapshot.viewerSeat ? "landlord" : "farmers";
          const won = queued ? queued.won : s?.winnerSide === myRole;
          const delayMs = queued ? queued.delayMs : 1650;
          this.clearPendingResultReveal();
          const timer = setTimeout(() => {
            if (this.pendingResultReveal?.roundKey !== roundKey) return;
            this.pendingResultReveal = null;
            this.revealedResultKey = roundKey;
            if (!this.snapshot || !this.roomInfo || this.snapshot.phase !== "round_end") return;
            this.vfx.playRoundSettlement(won);
            this.handleSnapshot(this.snapshot, this.roomInfo);
          }, delayMs);
          this.pendingResultReveal = { roundKey, timer, won };
          this.screen = "table";
          this.visualMode = "ready";
        } else {
          this.revealedResultKey = roundKey;
          this.screen = "result";
          this.visualMode = "result";
        }
      }
    } else {
      this.screen = "table";
      this.visualMode = this.isMyCaesarWindow()
        ? "cut"
        : this.isMyTrapSetup()
          ? "trap-setup"
          : this.isMyDecreeSetup()
            ? "decree-setup"
            : "ready";
    }

    if (this.app.dataset.screen !== this.screen) this.app.dataset.screen = this.screen;
    if (this.app.dataset.mode !== this.visualMode) this.app.dataset.mode = this.visualMode;
    if (this.app.dataset.ruleMode !== snapshot.ruleMode) this.app.dataset.ruleMode = snapshot.ruleMode;
    this.vfx.setPureUnoMode(snapshot.ruleMode === "uno");

    const mySeatView = snapshot.seats[snapshot.viewerSeat];
    if (isPlayableCharacterId(mySeatView.characterId)) {
      this.selectedHero = mySeatView.characterId;
    }
    if (this.app.dataset.hero !== this.selectedHero) this.app.dataset.hero = this.selectedHero;

    if (prevScreen === "select" && this.screen !== "select") {
      this.measure();
    }

    // Prune stale local selections/drafts (and dying cards struck by Dayun Truck)
    const myHandIdSet = new Set(snapshot.myHand.map((c) => c.id));
    const myDyingIdSet = new Set(snapshot.seats[snapshot.viewerSeat].statusEffects.dayunTruck?.dyingCardIds ?? []);
    for (const id of [...this.selectedIds]) {
      if (!myHandIdSet.has(id) || myDyingIdSet.has(id)) this.selectedIds.delete(id);
    }
    for (const id of [...this.trapDraftIds]) {
      if (!myHandIdSet.has(id)) this.trapDraftIds.delete(id);
    }
    for (const id of [...this.hectorBurnIds]) {
      if (!myHandIdSet.has(id) || myDyingIdSet.has(id)) this.hectorBurnIds.delete(id);
    }
    if (!this.isMyTrapSetup()) this.trapDraftIds.clear();
    if (snapshot.phase !== "turn_play" || snapshot.currentSeat !== snapshot.viewerSeat) {
      this.hectorBurnMode = false;
      this.hectorBurnIds.clear();
      this.ogierRevolutionArmed = false;
      this.charlesSwitchMode = false;
      this.wildDraft = null;
      this.bluffDraft = null;
    }

    const tableIdSet = new Set(snapshot.tableCards.map((c) => c.id));
    for (const id of [...this.cutTargetIds]) {
      if (!tableIdSet.has(id)) this.cutTargetIds.delete(id);
    }
    if (!this.isMyCaesarWindow()) this.cutTargetIds.clear();
    if (!this.isMyJudithWindow()) {
      this.judithGiveCardId = null;
    } else if (this.judithGiveCardId && !myHandIdSet.has(this.judithGiveCardId)) {
      this.judithGiveCardId = null;
    }

    if (snapshot.phase === "hero_draft") {
      this.renderHeroDraft(snapshot, roomInfo);
    } else {
      this.heroDraftPanel.hidden = true;
      this.selectedDraftHero = null;
      this.lastDraftKey = "";
    }

    if (snapshot.phase === "hero_intro") {
      this.renderHeroIntro(snapshot);
    } else if (this.heroIntroActive) {
      this.dismissHeroIntro();
    }

    // Auto-select Rachel's mandatory picked cards in hand for effortless play!
    if (
      snapshot.phase === "turn_play" &&
      snapshot.currentSeat === snapshot.viewerSeat &&
      mySeatView.skillState.kind === "rachel" &&
      mySeatView.skillState.mandatoryCardIds.length > 0
    ) {
      for (const reqId of mySeatView.skillState.mandatoryCardIds) {
        if (myHandIdSet.has(reqId)) this.selectedIds.add(reqId);
      }
    }

    this.reconcileCardZones(snapshot);
    this.syncHUD(snapshot, roomInfo);
    this.syncCountdownTimer(roomInfo);
    if (this.inspectedSeat) {
      this.renderHeroInspector();
    }
  }

  private reconcileCardZones(snapshot: PlayerViewState): void {
    const handHost = queryRequired<HTMLElement>("#hand");
    const rel = getRelativeSeats(snapshot.viewerSeat);
    const openHands = this.roomInfo?.openHands;
    const effectiveTableCards =
      snapshot.tableCards.length > 0 ? snapshot.tableCards : this.alexandreHoldCards;
    const cardsToRegister: Card[] = [
      ...snapshot.myHand,
      ...effectiveTableCards,
      ...snapshot.discardCards,
      ...snapshot.revealedBottomCards,
    ];
    if (openHands) {
      cardsToRegister.push(...(openHands[rel.left] ?? []), ...(openHands[rel.right] ?? []));
    }
    for (const card of cardsToRegister) {
      const existing = this.cardById.get(card.id);
      if (!existing) {
        this.registerAnimatedCard(card, handHost);
      } else if (
        existing.card.rank !== card.rank ||
        existing.card.suit !== card.suit ||
        existing.card.isUno !== card.isUno ||
        existing.card.unoColor !== card.unoColor ||
        existing.card.unoAction !== card.unoAction ||
        existing.card.wildFromRank !== card.wildFromRank ||
        existing.card.isBluffDisguise !== card.isBluffDisguise
      ) {
        const fresh = createCardElement(card);
        const freshFace = fresh.querySelector<HTMLElement>(".face");
        if (freshFace) existing.face.innerHTML = freshFace.innerHTML;
        existing.face.classList.toggle("uno-face", Boolean(card.isUno));
        existing.element.classList.toggle("red-card", card.isRed);
        existing.element.classList.toggle("clubs", card.suit === "C");
        existing.element.classList.toggle("generated-card", Boolean(card.isGenerated));
        existing.element.classList.toggle("wild-disguised-card", Boolean(card.wildFromRank));
        existing.element.classList.toggle("bluff-disguise-card", Boolean(card.isBluffDisguise));
        existing.element.classList.toggle("uno-card", Boolean(card.isUno));
        existing.element.classList.toggle("uno-action-card", Boolean(card.unoAction));
        if (card.isUno && card.unoColor) existing.element.dataset.unoColor = card.unoColor;
        else delete existing.element.dataset.unoColor;
        existing.element.setAttribute("aria-label", fresh.getAttribute("aria-label") ?? card.label);
        existing.card = card;
      }
    }

    const handIds = snapshot.myHand.map((c) => c.id);
    const playedIds = effectiveTableCards.map((c) => c.id);
    const allocated = new Set<string>([...handIds, ...playedIds]);

    let leftCards: AnimatedCard[];
    let rightCards: AnimatedCard[];
    if (openHands) {
      leftCards = (openHands[rel.left] ?? [])
        .filter((c) => !allocated.has(c.id))
        .map((c) => this.cardById.get(c.id))
        .filter((c): c is AnimatedCard => c !== undefined);
      for (const c of leftCards) allocated.add(c.id);
      rightCards = (openHands[rel.right] ?? [])
        .filter((c) => !allocated.has(c.id))
        .map((c) => this.cardById.get(c.id))
        .filter((c): c is AnimatedCard => c !== undefined);
      for (const c of rightCards) allocated.add(c.id);
    } else {
      const prevLeft = this.zones.left.filter((c) => !allocated.has(c.id) && !c.id.startsWith("BLUFF-MASK-"));
      const prevRight = this.zones.right.filter((c) => !allocated.has(c.id) && !c.id.startsWith("BLUFF-MASK-"));
      leftCards = prevLeft.slice(0, snapshot.seats[rel.left].handCount);
      rightCards = prevRight.slice(0, snapshot.seats[rel.right].handCount);
      for (const c of [...leftCards, ...rightCards]) allocated.add(c.id);
    }

    const prevStock = this.zones.stock.filter((c) => !allocated.has(c.id) && !c.id.startsWith("BLUFF-MASK-"));
    const stockTargetCount = snapshot.bottomCount;
    const stockCards = prevStock.slice(0, stockTargetCount);
    for (const c of stockCards) allocated.add(c.id);

    const unusedPool = this.cards.filter((c) => !allocated.has(c.id) && !c.id.startsWith("BLUFF-MASK-"));
    const takeFromPool = (list: AnimatedCard[], needed: number): void => {
      while (list.length < needed && unusedPool.length > 0) {
        const next = unusedPool.shift();
        if (next) list.push(next);
      }
    };

    if (!openHands) {
      takeFromPool(leftCards, snapshot.seats[rel.left].handCount);
      takeFromPool(rightCards, snapshot.seats[rel.right].handCount);
    }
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
      discard: this.cards.filter(
        (c) =>
          !newHand.includes(c) &&
          !newPlayed.includes(c) &&
          !leftCards.includes(c) &&
          !rightCards.includes(c) &&
          !stockCards.includes(c),
      ),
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
          this.setCardZIndex(item, String(420 + idx));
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
      if (dealOrder.length > 0) {
        const settleMs = 60 + (dealOrder.length - 1) * 14 + 310;
        Motion.after(settleMs, () => this.syncZoneZIndices());
      }
    } else if (this.pendingPlayFly || (newPlayed.length > 0 && snapshot.lastPlaySeat !== null)) {
      const prevPlayedSet = new Set(prevZones.played.map((c) => c.id));
      const flyInfo = this.pendingPlayFly;
      this.pendingPlayFly = null;
      const incomingPlayed = newPlayed.filter((card) =>
        flyInfo ? flyInfo.cardIds.has(card.id) || !prevPlayedSet.has(card.id) : !prevPlayedSet.has(card.id),
      );
      if (incomingPlayed.length > 0) {
        const originSeat = flyInfo ? flyInfo.seat : snapshot.lastPlaySeat!;
        const originSide: RelativeSeatKey =
          originSeat === rel.self ? "player" : originSeat === rel.left ? "left" : "right";
        const comboKind = flyInfo?.comboKind ?? snapshot.tableCombo?.kind ?? "single";
        const isDomino = comboKind === "straight" || comboKind === "double_straight";
        const isHeavy =
          comboKind === "bomb" ||
          comboKind === "rocket" ||
          comboKind === "four_two_singles" ||
          comboKind === "four_two_pairs";
        const total = incomingPlayed.length;

        incomingPlayed.forEach((card, orderIdx) => {
          const idx = newPlayed.indexOf(card);
          const staggerIdx = originSide === "right" ? total - 1 - orderIdx : orderIdx;
          motions.set(card, (item, goal) => {
            let startX = item.pose.x;
            if (originSide !== "player") {
              const seatPose = this.desk.seats[originSide];
              const edgeShift = originSide === "left" ? this.desk.mat.width * 0.04 : -this.desk.mat.width * 0.04;
              const launchPose = createPose(
                seatPose.x + edgeShift,
                seatPose.y + (orderIdx - (total - 1) / 2) * 5,
                Math.max(seatPose.size * 1.15, this.desk.middle.size * 0.56),
                originSide === "left" ? -24 + orderIdx * 2.5 : 24 - orderIdx * 2.5,
                115,
                18,
                1,
              );
              if (!prevZones[originSide].includes(item) || !this.roomInfo?.openHands) {
                Motion.snap(item, launchPose);
              }
              startX = item.pose.x;
            } else if (!prevZones.hand.includes(item)) {
              const handCenterX = (this.desk.handStart + this.desk.handEnd) / 2;
              const launchPose = createPose(
                handCenterX + (orderIdx - (total - 1) / 2) * 24,
                this.desk.height * 0.84,
                this.desk.middle.size * 0.88,
                (orderIdx - (total - 1) / 2) * 4,
                0,
                22,
                1,
              );
              Motion.snap(item, launchPose);
              startX = launchPose.x;
            }

            // Bias curve slightly toward origin side so the directional sweep from left/right/bottom is unmistakable
            const viaPoint =
              originSide === "player"
                ? null
                : { x: startX + (goal.x - startX) * 0.34 };

            this.setCardZIndex(item, String(520 + (idx >= 0 ? idx : orderIdx)));
            if (isDomino) {
              Motion.fly(item, goal, 300, staggerIdx * 28, 48, 28, "domino", viaPoint);
            } else if (isHeavy) {
              Motion.fly(item, goal, 340, staggerIdx * 18, 66, 42, "heavy", viaPoint);
            } else {
              Motion.fly(item, goal, 330, staggerIdx * 24, 44, 26, "slam", viaPoint);
            }
          });
        });
        const maxFlightMs =
          (isDomino ? 300 + (total - 1) * 28 : isHeavy ? 340 + (total - 1) * 18 : 330 + (total - 1) * 24) + 40;
        Motion.after(maxFlightMs, () => this.syncZoneZIndices(["played", "hand"]));
      }
    }

    if (this.pendingGeneratedIds.size > 0) {
      const generatedNow = [...this.pendingGeneratedIds];
      this.pendingGeneratedIds.clear();
      for (const genId of generatedNow) {
        const anim = this.cardById.get(genId);
        if (!anim || !newHand.includes(anim)) continue;
        motions.set(anim, (item, goal) => {
          Motion.snap(item, { ...this.desk.middle, flip: 180, alpha: 1 });
          this.setCardZIndex(item, "560");
          Motion.fly(item, { ...goal, alpha: 1 }, 320, 40, 68, 24);
        });
      }
      Motion.after(380, () => this.syncZoneZIndices(["hand"]));
    }

    this.layout(motions);
  }

  private measure(): void {
    this.cachedVfxBaseAnchors = null;
    this.vfx.withZeroedShake(() => {
      const vp = syncStageViewport(this.app, { spectate: this.spectateMode });
      const appRect = getCachedStageRect(this.app);
      const width = this.app.clientWidth || vp.width;
      const height = this.app.clientHeight || vp.height;
      this.vfx.resize(width, height);
      const compact = vp.compactLandscape;
      const mat = toStageRect(this.app, this.table.getBoundingClientRect(), appRect);
      const center = mat.x + mat.width / 2;
      const clip = toStageRect(this.app, this.drawButton.getBoundingClientRect(), appRect);
      const deck = createPose(
        clip.left + clip.width / 2,
        clip.y + clip.height * 0.42,
        Math.max(32, clip.height * 0.51),
        0,
        180,
        3,
      );
      const middle = createPose(
        center,
        mat.y + mat.height * 0.515,
        Math.max(44, Math.min(mat.height * (compact ? 0.295 : 0.278), mat.width * 0.148)),
        0,
        0,
        6,
      );
      const stack = createPose(center, mat.y + mat.height * 0.5, middle.size * 0.91, 0, 180, 3);
      const playerBox = toStageRect(this.app, queryRequired<HTMLElement>(".player").getBoundingClientRect(), appRect);
      const railBox = toStageRect(this.app, queryRequired<HTMLElement>(".action-rail").getBoundingClientRect(), appRect);
      const handStart = compact
        ? Math.max(72, playerBox.right + 12)
        : Math.max(140, playerBox.right + 36);
      const railVisible = railBox.width > 4;
      const handEnd = compact
        ? railVisible
          ? Math.min(width - 92, railBox.left - 14)
          : Math.max(handStart + 260, width - handStart)
        : railVisible
          ? Math.min(width - 180, railBox.left - 44)
          : Math.max(handStart + 360, width - handStart);
      const leftBox = toStageRect(this.app, queryRequired<HTMLElement>("#left-stack").getBoundingClientRect(), appRect);
      const rightBox = toStageRect(this.app, queryRequired<HTMLElement>("#right-stack").getBoundingClientRect(), appRect);
      const leftWing: WingRect = {
        left: 16,
        right: Math.max(200, mat.left - 18),
        top: Math.max(leftBox.top + 38, mat.top + mat.height * 0.44),
      };
      const rightWing: WingRect = {
        left: Math.min(width - 200, mat.right + 18),
        right: width - 16,
        top: Math.max(rightBox.top + 38, mat.top + mat.height * 0.44),
      };

      this.desk = {
        width,
        height,
        compact,
        mat,
        center,
        deck,
        middle,
        stack,
        seats: {
          left: createPose(
            leftBox.left + leftBox.width / 2,
            leftBox.top + leftBox.height * (compact ? 0.16 : 0.23),
            Math.max(compact ? 22 : 28, leftBox.width * (compact ? 0.25 : 0.275)),
            0,
            180,
          ),
          right: createPose(
            rightBox.left + rightBox.width / 2,
            rightBox.top + rightBox.height * (compact ? 0.16 : 0.23),
            Math.max(compact ? 22 : 28, rightBox.width * (compact ? 0.25 : 0.275)),
            0,
            180,
          ),
        },
        handStart,
        handEnd,
        leftWing,
        rightWing,
      };
    });
  }

  private isBottomSkillDockActive(): boolean {
    if (this.spectateMode || this.screen !== "table" || !this.snapshot) return false;
    const isMyTurn =
      this.snapshot.phase === "turn_play" && this.snapshot.currentSeat === this.snapshot.viewerSeat;
    const mySkill = this.snapshot.seats[this.snapshot.viewerSeat]?.skillState;
    return (
      this.isMyCaesarWindow() ||
      this.isMyUnoSkipWindow() ||
      this.isMyChallengeWindow() ||
      this.isMyJudithWindow() ||
      this.isMyTrapSetup() ||
      Boolean(this.roomInfo?.tutorialGuide && !this.roomInfo.tutorialGuide.completed) ||
      this.getSelectedPlayableDraw4(this.snapshot) !== null ||
      (isMyTurn && this.wildDraft !== null && mySkill?.kind === "joker_red") ||
      (isMyTurn && this.hectorBurnMode) ||
      (isMyTurn && this.bluffDraft !== null) ||
      (isMyTurn && mySkill?.kind === "rachel" && mySkill.draftPool.length > 0)
    );
  }

  private targetPose(card: AnimatedCard, zone: CardZone, index: number, length: number): CardPose {
    const { width, height, mat, deck, middle, stack, seats, compact, handStart, handEnd } = this.desk;
    const offset = index - (length - 1) / 2;
    const unit = length > 1 ? offset / ((length - 1) / 2) : 0;

    if (zone === "hand") {
      const columns = length;
      const position = index - (columns - 1) / 2;
      const arc = position / Math.max(4, (columns - 1) / 2);
      const size = compact
        ? Math.max(46, Math.min(height * 0.155, width * 0.088))
        : Math.min(height * 0.139, width * 0.087);
      const spread = Math.max(size, handEnd - handStart - size);
      const step = Math.min(size * 0.84, spread / Math.max(1, columns - 1));
      const myFx = !this.spectateMode ? this.snapshot?.seats[this.snapshot.viewerSeat]?.statusEffects : null;
      const isDying = Boolean(myFx?.dayunTruck?.dyingCardIds.includes(card.id));
      const isFogged = Boolean(myFx?.fogOfWar && !myFx.fogOfWar.revealedCardIds.includes(card.id));
      const focus = !isDying && this.hovered === card && !this.drag;
      const isWildTarget = this.wildDraft?.cardId === card.id;
      const raised =
        !isDying &&
        (this.selectedIds.has(card.id) ||
          this.trapDraftIds.has(card.id) ||
          this.hectorBurnIds.has(card.id) ||
          (this.isMyRedJokerThornWindow() && this.getSelectedRedJokerGiveCardId() === card.id));
      const isTutTarget = Boolean(
        this.roomInfo?.tutorialGuide &&
          !this.roomInfo.tutorialGuide.waitingForAI &&
          !this.roomInfo.tutorialGuide.completed &&
          this.roomInfo.tutorialGuide.targetCardIds.includes(card.id),
      );
      const lift = raised
        ? size * (compact ? 0.24 : 0.275) + (isWildTarget ? size * 0.075 : 0)
        : focus
          ? size * 0.115
          : isTutTarget
            ? size * 0.085
            : 0;
      const x = (handStart + handEnd) / 2 + position * step;
      const y = height * (compact ? 0.825 : 0.83) + (isDying ? size * 0.1 : 0);
      const dyingTilt = isDying ? (index % 2 === 0 ? -9 : 9) : 0;
      return createPose(
        x,
        y + size * (compact ? 0.095 : 0.138) * arc * arc - lift,
        size,
        arc * (compact ? 5.2 : 7) + (focus ? -1.5 : 0) + dyingTilt,
        isFogged ? 180 : 0,
        isDying ? 1 : 5 + lift * 0.65,
        this.screen === "select" ? 0 : 1,
      );
    }

    if (zone === "played") {
      if (this.screen === "result" || this.screen === "select") {
        return { ...middle, alpha: 0, lift: 0 };
      }
      const dockActive = this.isBottomSkillDockActive();
      const baseSize = middle.size * (length > 9 ? 0.83 : 1);
      const size = dockActive && compact ? Math.max(44, baseSize * 0.88) : baseSize;
      const step = Math.min(
        size * 1.075,
        (mat.width * (compact ? 0.72 : 0.61) - size) / Math.max(1, length - 1),
      );
      const spread = length < 5 ? 6 : 4;
      const isMarkedCut = this.cutTargetIds.has(card.id);
      const baseY = dockActive
        ? mat.y + mat.height * (compact ? 0.34 : 0.39)
        : middle.y;
      return createPose(
        middle.x + offset * step,
        baseY + Math.abs(unit) * size * 0.057 - (isMarkedCut ? size * (compact ? 0.12 : 0.16) : 0),
        size,
        unit * spread - 1.35 + (isMarkedCut ? -4 : 0),
        0,
        isMarkedCut ? 18 : 6,
        1,
      );
    }

    if (zone === "stock") {
      if (this.screen === "select") return { ...stack, alpha: 0, lift: 0 };
      if (length > 4) return { ...stack, y: stack.y - index * 0.126, alpha: 1 };
      return {
        ...deck,
        x: deck.x + offset * deck.size * (length === 4 ? 0.56 : 0.66),
        y: deck.y + Math.abs(offset) * 3,
        angle: offset * (length === 4 ? 7 : 9) - 2,
        lift: card === this.hovered ? 13 : 2,
        alpha: 1,
      };
    }

    if (zone === "left" || zone === "right") {
      if (this.screen === "select") return { ...seats[zone], alpha: 0, lift: 0 };
      if (this.roomInfo?.openHands) {
        const wing = zone === "left" ? this.desk.leftWing : this.desk.rightWing;
        const wingWidth = Math.max(140, wing.right - wing.left);
        const rows = length > 10 ? 2 : 1;
        const cols = rows === 2 ? Math.ceil(length / 2) : Math.max(1, length);
        const row = Math.floor(index / cols);
        const col = index % cols;
        const rowLen = row === 0 ? Math.min(cols, length) : length - cols;
        const cardW = Math.max(44, Math.min(60, width * 0.032, height * 0.056));
        const cardH = cardW * 1.4;
        const availW = Math.max(cardW, wingWidth - cardW - 6);
        const stepX = rowLen > 1 ? Math.min(cardW * 0.56, availW / (rowLen - 1)) : 0;
        const rowSpanW = (rowLen - 1) * stepX;
        const wingCenterX = (wing.left + wing.right) / 2;
        const x = wingCenterX - rowSpanW / 2 + col * stepX;
        const y = wing.top + cardH * 0.52 + row * (cardH * 0.62);
        return createPose(x, y, cardW, 0, 0, 3 + row * 1.5, 1);
      }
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

  private setCardZIndex(card: AnimatedCard, zStr: string): void {
    const prevUi = this.cardUiCache.get(card);
    if (!prevUi || prevUi.z !== zStr || card.element.style.zIndex !== zStr) {
      card.element.style.zIndex = zStr;
      if (prevUi) prevUi.z = zStr;
    }
  }

  private syncZoneZIndices(
    zones: readonly CardZone[] = ["discard", "left", "right", "stock", "played", "hand"],
  ): void {
    for (const zone of zones) {
      const pile = this.zones[zone];
      for (let index = 0; index < pile.length; index += 1) {
        const card = pile[index];
        if (!card) continue;
        this.setCardZIndex(card, String(ZONE_DEPTHS[zone] + index));
      }
    }
  }

  private layout(
    motions?: Map<AnimatedCard, (item: AnimatedCard, goal: CardPose, index: number) => void>,
    instant = false,
  ): void {
    const canCutTable = !this.spectateMode && this.isMyCaesarWindow();
    const canTouchHand = !this.spectateMode && this.screen === "table";
    const mySkill = this.snapshot?.seats[this.snapshot.viewerSeat]?.skillState;
    const myFx = !this.spectateMode ? this.snapshot?.seats[this.snapshot.viewerSeat]?.statusEffects : null;
    const myFog = myFx?.fogOfWar ?? null;
    const fogRevealedSet = new Set<string>(myFog?.revealedCardIds ?? []);
    const dyingSet = new Set<string>(myFx?.dayunTruck?.dyingCardIds ?? []);
    const isScrambledHand = Boolean(myFx?.troublemaker);
    const confirmedTraps = new Set<string>([
      ...(mySkill?.kind === "pallas" ? mySkill.trappedCardIds : []),
      ...(this.roomInfo?.openTrappedCardIds ?? []),
    ]);
    const mandatoryIds = new Set<string>([
      ...(mySkill?.kind === "rachel" ? mySkill.mandatoryCardIds : []),
      ...(this.roomInfo?.openMandatoryCardIds ?? []),
    ]);

    const isMyWild = !this.spectateMode && this.wildDraft !== null && this.screen === "table";
    const judithGiveId =
      !this.spectateMode && this.isMyRedJokerThornWindow() ? this.getSelectedRedJokerGiveCardId() : null;
    const tutGuide = this.roomInfo?.tutorialGuide ?? null;
    const tutTargetSet = new Set<string>(
      tutGuide && !tutGuide.waitingForAI && !tutGuide.completed ? tutGuide.targetCardIds : [],
    );

    for (const zone of ["discard", "left", "right", "stock", "played", "hand"] as const) {
      const pile = this.zones[zone];
      pile.forEach((card, index) => {
        const goal = this.targetPose(card, zone, index, pile.length);
        const interactive =
          (canTouchHand && zone === "hand") || (canCutTable && zone === "played");
        const isSelected =
          this.selectedIds.has(card.id) ||
          this.trapDraftIds.has(card.id) ||
          this.hectorBurnIds.has(card.id);
        const isHandZone =
          zone === "hand" ||
          (Boolean(this.roomInfo?.openHands) && (zone === "left" || zone === "right"));
        const isTrapped =
          isHandZone && (this.trapDraftIds.has(card.id) || confirmedTraps.has(card.id));
        const isBurn = zone === "hand" && this.hectorBurnIds.has(card.id);
        const isMandatory = isHandZone && mandatoryIds.has(card.id);
        const isWildTarget = isMyWild && zone === "hand" && this.wildDraft?.cardId === card.id;
        const isGiveTarget = zone === "hand" && judithGiveId === card.id;
        const isCutSelectable = canCutTable && zone === "played";
        const isCutTarget = this.cutTargetIds.has(card.id);
        const isFogged = zone === "hand" && myFog !== null && !fogRevealedSet.has(card.id);
        const isFogRevealed = zone === "hand" && myFog !== null && fogRevealedSet.has(card.id);
        const isDying = zone === "hand" && dyingSet.has(card.id);
        const isScrambled = zone === "hand" && isScrambledHand;
        const isTutTarget = zone === "hand" && tutTargetSet.has(card.id);
        const zStr = String(ZONE_DEPTHS[zone] + index);
        const peStr = interactive ? "auto" : "none";
        const tabIdx = interactive && !isDying ? 0 : -1;
        const ahStr = String(zone !== "hand" && !(zone === "played" && this.screen === "table"));
        const apStr = String(isSelected || isCutTarget);
        const flags =
          (isSelected ? 1 : 0) |
          (isTrapped ? 2 : 0) |
          (isBurn ? 4 : 0) |
          (isMandatory ? 8 : 0) |
          (isWildTarget ? 16 : 0) |
          (isGiveTarget ? 32 : 0) |
          (isCutSelectable ? 64 : 0) |
          (isCutTarget ? 128 : 0) |
          (isFogged ? 256 : 0) |
          (isFogRevealed ? 512 : 0) |
          (isDying ? 1024 : 0) |
          (isScrambled ? 2048 : 0) |
          (isTutTarget ? 4096 : 0);

        const prevUi = this.cardUiCache.get(card);
        if (!prevUi || prevUi.zone !== zone) card.element.dataset.zone = zone;
        if (!prevUi || prevUi.z !== zStr || card.element.style.zIndex !== zStr) {
          card.element.style.zIndex = zStr;
        }
        if (!prevUi || prevUi.pe !== peStr) card.element.style.pointerEvents = peStr;
        if (!prevUi || prevUi.tab !== tabIdx) card.element.tabIndex = tabIdx;
        if (!prevUi || prevUi.ah !== ahStr) card.element.setAttribute("aria-hidden", ahStr);
        if (!prevUi || prevUi.ap !== apStr) card.element.setAttribute("aria-pressed", apStr);
        if (!prevUi || prevUi.flags !== flags) {
          const diff = prevUi ? prevUi.flags ^ flags : 0x1fff;
          const cl = card.element.classList;
          if (diff & 1) cl.toggle("selected", isSelected);
          if (diff & 2) cl.toggle("is-trapped", isTrapped);
          if (diff & 4) cl.toggle("burn-target", isBurn);
          if (diff & 8) cl.toggle("mandatory-card", isMandatory);
          if (diff & 16) cl.toggle("wild-target", isWildTarget);
          if (diff & 32) cl.toggle("give-target", isGiveTarget);
          if (diff & 64) cl.toggle("cut-selectable", isCutSelectable);
          if (diff & 128) cl.toggle("cut-target", isCutTarget);
          if (diff & 256) {
            cl.toggle("is-fogged", isFogged);
            card.element.setAttribute("aria-label", isFogged ? "迷雾遮蔽牌" : card.card.label);
          }
          if (diff & 512) cl.toggle("is-fog-revealed", isFogRevealed);
          if (diff & 1024) cl.toggle("is-dying", isDying);
          if (diff & 2048) cl.toggle("is-scrambled", isScrambled);
          if (diff & 4096) cl.toggle("tut-target-card", isTutTarget);
        }
        if (prevUi) {
          prevUi.zone = zone;
          prevUi.z = zStr;
          prevUi.pe = peStr;
          prevUi.tab = tabIdx;
          prevUi.ah = ahStr;
          prevUi.ap = apStr;
          prevUi.flags = flags;
        } else {
          this.cardUiCache.set(card, { zone, z: zStr, pe: peStr, tab: tabIdx, ah: ahStr, ap: apStr, flags });
        }
        card.zone = zone;

        const custom = motions?.get(card);
        if (instant) Motion.snap(card, goal);
        else if (custom) custom(card, goal, index);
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

    this.roomHud.hidden = this.screen === "select";
    const round = queryRequired<HTMLElement>("#table-round");
    round.hidden = !this.match || this.screen === "draft" || this.screen === "result";
    round.textContent = roundLabel(snapshot);
    const isTutorial = Boolean(roomInfo.tutorialGuide);
    const canSurrender =
      !this.spectateMode &&
      !isTutorial &&
      snapshot.landlordSeat !== null &&
      snapshot.phase !== "character_select" &&
      snapshot.phase !== "dealing" &&
      snapshot.phase !== "bidding" &&
      snapshot.phase !== "round_end";
    const exit = queryRequired<HTMLButtonElement>("#back-to-select");
    exit.hidden = this.screen === "result" && !this.spectateMode;
    exit.textContent = isTutorial ? "退出教学" : "离开牌桌";
    this.surrenderBtn.hidden = !canSurrender;
    if (!canSurrender) this.resetSurrenderConfirm();
    const showItemBag =
      !this.spectateMode && !isTutorial && this.screen === "table" && snapshot.phase !== "round_end";
    this.itemBagBtn.hidden = !showItemBag;
    this.unoGuideBtn.hidden =
      this.spectateMode || this.screen === "select" || snapshot.ruleMode === "skill";
    if (showItemBag) {
      const totalItems = SHOP_ITEM_IDS.reduce((sum, id) => sum + (snapshot.myItemInventory[id] ?? 0), 0);
      this.tableBagCountEl.textContent = String(totalItems);
      if (!this.tableItemBagEl.hidden) this.renderTableItemBag();
    } else {
      this.closeTableItemBag();
    }
    if (this.spectateMode) {
      this.roomCodePill.hidden = !roomInfo.roomCode;
      if (roomInfo.roomCode) {
        this.roomCodePill.textContent = roomInfo.roomCode;
        this.roomCodePill.title = roomInfo.roomCode;
      }
    } else if (roomInfo.mode === "online" && roomInfo.roomCode) {
      this.roomCodePill.hidden = false;
      this.roomCodePill.textContent = `房号 ${roomInfo.roomCode}`;
      this.roomCodePill.title = "点击复制 6 位房号";
    } else {
      this.roomCodePill.hidden = true;
    }

    if (roomInfo.mode === "online" && roomInfo.waitingForPlayers) {
      this.onlineBar.hidden = true;
      const nickBar = document.querySelector<HTMLElement>("#online-nickname-bar");
      if (nickBar) nickBar.hidden = true;
      this.lobbyPanel.hidden = false;
      queryRequired("#online-rounds").textContent = `${RULE_MODE_LABEL[snapshot.ruleMode]} · ${snapshot.roundLimit ?? this.home?.roundLimit} 轮`;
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
            : "";
        }
      }
      const readyBtn = queryRequired<HTMLButtonElement>("#btn-lobby-ready");
      readyBtn.textContent = selfSeat.ready ? "取消准备" : "准备";
      const fillAiBtn = queryRequired<HTMLButtonElement>("#btn-fill-ai");
      fillAiBtn.hidden = roomInfo.hostSeat !== snapshot.viewerSeat;
    }

    this.reactionToggle.hidden =
      this.spectateMode ||
      this.screen !== "table" ||
      snapshot.phase === "round_end" ||
      selfSeat.skillState.kind !== "caesar";
    for (const btn of this.reactionToggle.querySelectorAll<HTMLButtonElement>("[data-reaction-mode]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.reactionMode === snapshot.myReactionMode));
    }

    applyCharacterBustImage(queryRequired<HTMLImageElement>("#player-art"), selfSeat.characterId);
    applyCharacterBustImage(queryRequired<HTMLImageElement>("#left-art"), leftSeat.characterId);
    applyCharacterBustImage(queryRequired<HTMLImageElement>("#right-art"), rightSeat.characterId);

    queryRequired<HTMLElement>("#left-name").textContent = this.spectateMode
      ? leftSeat.name
      : `左家 · ${leftSeat.name}`;
    queryRequired<HTMLElement>("#right-name").textContent = this.spectateMode
      ? rightSeat.name
      : `右家 · ${rightSeat.name}`;
    const playerNameEl = document.querySelector<HTMLElement>("#player-name");
    if (playerNameEl) {
      if (snapshot.ruleMode === "uno") {
        playerNameEl.textContent = selfSeat.name || "我方";
      } else {
        const selfDef = getCharacterDefinition(selfSeat.characterId);
        const selfTag = `${selfDef.cardCode} ${selfDef.nameZh}`;
        playerNameEl.textContent = this.spectateMode
          ? selfSeat.name
          : selfSeat.name === "我方" || !selfSeat.name
            ? `我方 · ${selfTag}`
            : `${selfSeat.name} · ${selfTag}`;
      }
    }
    this.updateOpponentSkillTag("left", leftSeat, snapshot.ruleMode);
    this.updateOpponentSkillTag("right", rightSeat, snapshot.ruleMode);

    queryRequired<HTMLElement>("#left-count").textContent = `×${leftSeat.handCount}`;
    queryRequired<HTMLElement>("#right-count").textContent = `×${rightSeat.handCount}`;

    const seatPairs: Array<[RelativeSeatKey, SeatIndex]> = [
      ["player", rel.self],
      ["left", rel.left],
      ["right", rel.right],
    ];
    for (const [key, absSeat] of seatPairs) {
      const el = queryRequired<HTMLElement>(`[data-seat="${key}"]`);
      const seatObj = snapshot.seats[absSeat];
      el.classList.toggle("landlord", snapshot.landlordSeat === absSeat);
      const isTurn =
        ((snapshot.phase === "turn_play" ||
          snapshot.phase === "decree_setup" ||
          snapshot.phase === "trap_setup") &&
          snapshot.currentSeat === absSeat) ||
        (snapshot.phase === "pending_resolve" && snapshot.pendingResolve?.responderSeat === absSeat);
      el.classList.toggle("is-turn", isTurn);
      const fx = seatObj.statusEffects;
      el.classList.toggle("has-fog", fx.fogOfWar !== null);
      el.classList.toggle("has-dayun", fx.dayunTruck !== null);
      el.classList.toggle("has-zxf", fx.zhangXuefeng !== null);
      el.classList.toggle("has-troublemaker", fx.troublemaker !== null);
      this.syncSeatDebuffBadges(key, seatObj);
      if (!this.pendingResultReveal) {
        this.updateSeatScore(key, key === "player" && this.home ? this.home.balance : seatObj.score);
      }
    }

    const multEl = queryRequired<HTMLElement>("#multiplier-value");
    const multText = `×${snapshot.multiplier}`;
    if (multEl.textContent !== multText) {
      multEl.textContent = multText;
      multEl.style.fontSize =
        snapshot.multiplier >= 100
          ? `min(calc(${6 / multText.length} * var(--sw)), calc(${10 / multText.length} * var(--sh)))`
          : "";
      if (!this.silentSync && multEl.parentElement) this.popElement(multEl.parentElement);
    }

    queryRequired<HTMLElement>("#played").hidden = snapshot.tableCards.length > 0;
    this.syncPlayOriginBadge(snapshot);

    const stockFan = queryRequired<HTMLElement>("#stock-fan");
    const deckCap = queryRequired<HTMLElement>("#deck-caption");
    if (snapshot.revealedBottomCards.length >= 3) {
      stockFan.style.visibility = "visible";
      const fanKey = snapshot.revealedBottomCards.map((c) => c.id).join(",");
      if (stockFan.dataset.cards !== fanKey) {
        stockFan.dataset.cards = fanKey;
        stockFan.replaceChildren(...snapshot.revealedBottomCards.map(createPreviewCard));
      }
      deckCap.textContent = snapshot.revealedBottomCards.length > 3 ? "底牌+UNO" : "底牌";
    } else {
      stockFan.style.visibility = "hidden";
      stockFan.dataset.cards = "";
      stockFan.replaceChildren();
      deckCap.textContent = "底牌封存";
    }
    this.drawButton.disabled = snapshot.phase !== "landlord_reveal";

    this.syncSkillTicket(selfSeat);
    this.syncTableRulesStrip(snapshot, selfSeat);
    this.syncUnoTableHud(snapshot);

    if (this.screen === "auction") {
      queryRequired<HTMLElement>("#round-number").textContent = roundLabel(snapshot);
      const isMyBid =
        snapshot.phase === "bidding" &&
        snapshot.bidEligibleSeats.includes(snapshot.viewerSeat) &&
        snapshot.bids[snapshot.viewerSeat] === null;
      const submittedCount = snapshot.bidEligibleSeats.filter((s) => snapshot.bids[s] !== null).length;
      const totalEligible = snapshot.bidEligibleSeats.length;

      queryRequired<HTMLElement>("#auction-title").textContent =
        snapshot.bidTieRound > 0
          ? `并列加抢（第 ${snapshot.bidTieRound}/2 轮）`
          : "同时抢地主";

      queryRequired<HTMLElement>("#auction-turn-label").textContent =
        snapshot.phase === "hero_intro"
          ? "等待三人确认角色介绍"
          : snapshot.bidTieRound > 0
            ? `当前累积 ${snapshot.bidTieFloor}× · 本轮相乘 · 已选 ${submittedCount}/${totalEligible}`
            : `比倍数大小 · 已选 ${submittedCount}/${totalEligible}`;

      queryRequired<HTMLElement>("#bid-name-left").textContent = leftSeat.name;
      queryRequired<HTMLElement>("#bid-name-right").textContent = rightSeat.name;
      queryRequired<HTMLElement>("#bid-name-player").textContent = selfSeat.name;

      for (const [key, absSeat] of seatPairs) {
        const eligible = snapshot.bidEligibleSeats.includes(absSeat);
        const val = snapshot.bids[absSeat];
        let text: string;
        if (!eligible) {
          text = "观战";
        } else if (val === null) {
          text = "思考中…";
        } else if (val === -1) {
          text = "已出价";
        } else if (val === 0) {
          text = "不叫";
        } else {
          text = `已选 ${val}×`;
        }
        queryRequired<HTMLElement>(`#bid-${key}`).textContent = text;
        queryRequired<HTMLElement>(`[data-bid-seat="${key}"]`).classList.toggle(
          "is-active",
          eligible && val === null,
        );
      }

      for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-bid]")) {
        btn.disabled = !isMyBid;
      }
    }

    if (this.screen === "landlord" && snapshot.landlordSeat !== null) {
      const landlordLabel = this.getRelativeLabelForSeat(snapshot.landlordSeat);
      queryRequired<HTMLElement>("#landlord-title").textContent = `${landlordLabel}成为地主`;
      queryRequired<HTMLElement>("#landlord-bid").textContent = `抢倍 ${snapshot.highestBid}×`;
      const revealedHost = queryRequired<HTMLElement>("#revealed-bottom");
      const key = snapshot.revealedBottomCards.map((c) => c.id).join(",");
      if (revealedHost.dataset.cards !== key) {
        revealedHost.dataset.cards = key;
        revealedHost.replaceChildren(...snapshot.revealedBottomCards.map(createPreviewCard));
      }
    }

    if (this.screen === "doubling" && snapshot.landlordSeat !== null) {
      const isMyDouble = snapshot.currentSeat === snapshot.viewerSeat;
      queryRequired<HTMLElement>("#doubling-turn-label").textContent =
        isMyDouble && !this.spectateMode
          ? ""
          : `${this.getRelativeLabelForSeat(snapshot.currentSeat)} 思考中`;
      queryRequired<HTMLElement>("#double-name-left").textContent = leftSeat.name;
      queryRequired<HTMLElement>("#double-name-right").textContent = rightSeat.name;
      queryRequired<HTMLElement>("#double-name-player").textContent = selfSeat.name;

      for (const [key, absSeat] of seatPairs) {
        const dc = snapshot.doubleChoices[absSeat];
        queryRequired<HTMLElement>(`#double-${key}`).textContent =
          dc === null ? "待定" : dc === 1 ? "不加倍" : dc === 2 ? "加倍 ×2" : "超级加倍 ×4";
        queryRequired<HTMLElement>(`[data-double-seat="${key}"]`).classList.toggle(
          "is-active",
          snapshot.currentSeat === absSeat,
        );
      }

      for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-double]")) {
        btn.disabled = !isMyDouble;
      }
    }

    if (this.screen === "result" && snapshot.settlement) {
      const scoreboardEl = queryRequired<HTMLElement>(".result-scoreboard");
      const summaryEl = queryRequired<HTMLElement>("#match-summary");
      if (roomInfo.tutorialGuide?.completed) {
        queryRequired<HTMLElement>("#result-role").textContent = "UNO 实战教学 · 全部通关";
        queryRequired<HTMLElement>("#result-title").textContent = "教学通关";
        queryRequired<HTMLElement>("#result-breakdown").textContent =
          "已亲手掌握过牌摸 UNO、逐张同色与权重提取、+2 连环叠加、炸弹顺位传牌、反转转向与扑克双轨绝杀（教学局不计筹码与战绩）。";
        scoreboardEl.hidden = true;
        summaryEl.hidden = true;
        this.rematchBtn.hidden = false;
        this.rematchBtn.disabled = false;
        this.rematchBtnLabel.textContent = "实战 UNO";
        this.rematchBtn.title = "立即开始一局纯 UNO 模式";
        this.rematchBtn.setAttribute("aria-label", "实战 UNO");
      } else {
        scoreboardEl.hidden = false;
        const s = snapshot.settlement;
        const myRole = snapshot.landlordSeat === snapshot.viewerSeat ? "landlord" : "farmers";
        const myDelta = s.deltas[snapshot.viewerSeat];

        queryRequired<HTMLElement>("#result-title").textContent = s.winnerSide === "landlord" ? "地主获胜" : "农民获胜";
        queryRequired<HTMLElement>("#result-role").textContent = this.spectateMode
          ? `${selfSeat.name}（${myRole === "landlord" ? "地主" : "农民"}）`
          : `${roundLabel(snapshot)} · 你是${myRole === "landlord" ? "地主" : "农民"}`;

        const parts = [`抢倍 ${s.bid}×`];
        if (s.surrenderedBy !== null && s.surrenderedBy !== undefined) {
          parts.unshift(`${this.getRelativeLabelForSeat(s.surrenderedBy)}投降`);
        } else if (s.eliminatedBy !== null && s.eliminatedBy !== undefined && s.eliminationReason === "zhang_xuefeng") {
          parts.unshift(`${this.getRelativeLabelForSeat(s.eliminatedBy)}触发张雪峰淘汰`);
        }
        const totalBombs = s.bombCount + s.rocketCount;
        if (totalBombs > 0) parts.push(`炸弹/王炸 ×${2 ** totalBombs}`);
        if (s.longComboSurgeCount > 0) parts.push(`帝国重赏 ×${2 ** s.longComboSurgeCount}`);
        if (s.spring) parts.push("春天 ×2");
        else if (s.antiSpring) parts.push("反春 ×2");

        const totalDouble = s.doubleFactors[0] * s.doubleFactors[1] * s.doubleFactors[2];
        if (totalDouble > 1) {
          parts.push(`全场加倍 ×${totalDouble}`);
        }

        const capSuffix = s.capped && s.maxMultiplier ? `（封顶 ×${s.maxMultiplier}）` : "";
        const landlord = snapshot.landlordSeat!;
        const farmers = ([0, 1, 2] as const).filter(seat => seat !== landlord);
        const landlordWon = s.winnerSide === "landlord";
        const remSummary = landlordWon
          ? `农民剩 ${farmers.map(seat => s.remainingCards[seat]).join("、")} 张`
          : `地主剩 ${s.remainingCards[landlord]} 张`;
        const changes = farmers.map(seat => {
          const points = Math.abs(s.deltas[seat]);
          const count = Math.max(1, s.remainingCards[landlordWon ? seat : landlord]);
          const mult = s.seatMultipliers[seat];
          const base = s.baseScore;
          return `${this.getRelativeLabelForSeat(seat)}${landlordWon ? "扣" : "赢"} ${points} 筹码（${count} 张 × ${base} × ${mult}）`;
        });
        const same = s.deltas[farmers[0]!] === s.deltas[farmers[1]!];
        const outcome = same
          ? `两位农民各${landlordWon ? "扣" : "赢"} ${Math.abs(s.deltas[farmers[0]!])} 筹码`
          : farmers.map(seat => `${this.getRelativeLabelForSeat(seat)}${landlordWon ? "扣" : "赢"} ${Math.abs(s.deltas[seat])} 筹码`).join("，");
        const reason =
          s.surrenderedBy != null
            ? `${this.getRelativeLabelForSeat(s.surrenderedBy)}投降 · `
            : s.eliminatedBy != null && s.eliminationReason === "zhang_xuefeng"
              ? `${this.getRelativeLabelForSeat(s.eliminatedBy)}触发张雪峰淘汰 · `
              : "";
        queryRequired<HTMLElement>("#result-breakdown").textContent = `${reason}${remSummary}，${outcome}`;
        const landlordSummary = landlordWon
          ? `地主合计 ${signedChips(s.deltas[landlord])} 筹码`
          : `地主合计 ${signedChips(s.deltas[landlord])} 筹码（${Math.max(1, s.remainingCards[landlord])} 张 × 2 × ${s.baseScore} × ${s.multiplier}，平分两家）`;
        this.scoreDetails = [parts.join(" · ") + capSuffix, ...changes, landlordSummary].join("\n");

        queryRequired<HTMLElement>("#result-delta").textContent = signedChips(myDelta);
        queryRequired<HTMLElement>("#result-total").textContent = (this.home?.balance ?? selfSeat.score).toLocaleString("en-US");
        queryRequired<HTMLElement>("#result-factor").textContent = `×${s.multiplier}`;

        this.renderMatchResult(snapshot, roomInfo);
      }
    }

    this.syncUnoCoachBar(roomInfo);
    this.syncInteractionControls(snapshot);
  }

  private syncUnoCoachBar(roomInfo: SessionRoomInfo): void {
    const guide = roomInfo.tutorialGuide;
    if (!guide || this.screen !== "table" || guide.completed) {
      this.unoCoachBarEl.hidden = true;
      return;
    }
    this.unoCoachBarEl.hidden = false;
    this.unoCoachBarEl.classList.toggle("is-waiting", guide.waitingForAI);
    this.unoCoachStepEl.textContent = guide.waitingForAI
      ? `演示中 · ${guide.stepIndex + 1} / ${guide.totalSteps}`
      : `教学 ${guide.stepIndex + 1} / ${guide.totalSteps}`;
    this.unoCoachTitleEl.textContent = guide.title;
    this.unoCoachDescEl.textContent =
      guide.waitingForAI && guide.statusNote ? guide.statusNote : guide.instruction;
    const exactSelected =
      guide.targetCardIds.length > 0 &&
      this.selectedIds.size === guide.targetCardIds.length &&
      guide.targetCardIds.every((id) => this.selectedIds.has(id));
    this.unoCoachSelectBtn.hidden =
      guide.waitingForAI || guide.targetCardIds.length === 0 || exactSelected;
  }

  private syncSkillTicket(selfSeat: PlayerViewState["seats"][number]): void {
    const labelEl = queryRequired<HTMLElement>("#skill-action-label");
    const countEl = queryRequired<HTMLElement>("#skill-action-counter");
    const sk = selfSeat.skillState;

    let awakened = false;
    let armed = false;

    switch (sk.kind) {
      case "lahire":
        labelEl.textContent = "DOUBLE";
        countEl.textContent = `${pad2(sk.progress)}/${sk.threshold}`;
        awakened = sk.awakened;
        this.cutButton.title = `狂热冲锋 · 己方已出 ${sk.progress}/${sk.threshold} 张`;
        break;
      case "caesar":
        labelEl.textContent = this.isMyCaesarWindow() ? "削牌" : "削牌说明";
        countEl.textContent = `${sk.charges}次 / ${sk.quota}张`;
        this.cutButton.title = `分而治之 · 剩余 ${sk.charges} 次 / ${sk.quota} 张`;
        break;
      case "argine":
        labelEl.textContent = sk.awakened ? "ANAGRAM" : "MISSION";
        countEl.textContent = sk.awakened
          ? `${pad2(sk.chargesLeft)}/${pad2(sk.maxCharges)}`
          : sk.mission?.targetRank
            ? `单${sk.mission.targetRank}`
            : "任务";
        awakened = sk.awakened;
        this.cutButton.title = sk.awakened
          ? `密文重铸 · 剩余 ${sk.chargesLeft} 次复制字母牌`
          : `密文任务：${sk.mission?.label ?? "随机牌型"}`;
        break;
      case "pallas":
        labelEl.textContent = "TRAP";
        countEl.textContent = `${pad2(sk.trappedCardIds.length)}/${pad2(sk.maxTraps)}`;
        awakened = this.isMyTrapSetup() || sk.trappedCardIds.length > 0;
        this.cutButton.title = `智计伏兵 · 手中剩余 ${sk.trappedCardIds.length} 张陷阱牌`;
        break;
      case "ogier":
        labelEl.textContent = this.snapshot?.tableRuleState.revolutionActive ? "复原秩序" : "逆转革命";
        countEl.textContent = `${pad2(sk.charges)}/${pad2(sk.maxCharges)}`;
        armed = false;
        awakened = Boolean(this.snapshot?.tableRuleState.revolutionActive);
        this.cutButton.title = `逆转革命（任意时刻立即发动）· 剩余 ${sk.charges} 次（点击立即切换全局 3 最大 / 2 最小）`;
        break;
      case "lancelot": {
        const doneCount = Number(sk.seenBlack) + Number(sk.seenRed);
        labelEl.textContent = sk.awakened ? "同色觉醒" : "DUOCOLOR";
        countEl.textContent = sk.awakened
          ? "无限次"
          : `${sk.seenBlack ? "黑" : "·"}${sk.seenRed ? "红" : "·"} ${doneCount}/2`;
        awakened = sk.awakened;
        this.cutButton.title = sk.awakened
          ? "纹章同色已觉醒（无限次）：出牌后他人接牌须匹配全红/全黑/混色"
          : `纹章同色未觉醒（${doneCount}/2）：打出过黑牌和红牌即可觉醒`;
        break;
      }
      case "alexandre":
        labelEl.textContent = "SACRED";
        countEl.textContent = `${pad2(sk.triggersLeft)}/${pad2(sk.maxTriggers)}`;
        awakened = sk.noSingleNextLead;
        this.cutButton.title = `圣数斩墩 · 剩余 ${sk.triggersLeft} 次（面值和为 3 的倍数或含 8 牌型清桌连出）`;
        break;
      case "rachel":
        labelEl.textContent = sk.draftPool.length > 0 ? "PICK" : "COLLAGE";
        countEl.textContent = `${pad2(sk.charges)}/${pad2(sk.maxCharges)}`;
        armed = sk.draftPool.length > 0 || sk.mandatoryCardIds.length > 0;
        this.cutButton.title = `剪纸拼贴 · 剩余 ${sk.charges} 次（先手点击生成 3 张牌，选 1–3 张必打）`;
        break;
      case "david":
        labelEl.textContent = "HARP";
        countEl.textContent = "跳格连牌";
        awakened = true;
        this.cutButton.title =
          "竖琴跳音 · 顺子/连对/飞机皆支持隔一跳格（如 33-55-77），同时保留全部常规合法牌型";
        break;
      case "hector":
        labelEl.textContent = this.hectorBurnMode ? "选废牌" : "BURN+2";
        countEl.textContent = `${pad2(sk.charges)}/${pad2(sk.maxCharges)}`;
        armed = this.hectorBurnMode;
        this.cutButton.title = `焚稿升阶 · 剩余 ${sk.charges} 次（先选主牌，再点技能选 1–2 张废牌明弃 +2/+4 阶）`;
        break;
      case "joker_red":
        labelEl.textContent = this.wildDraft ? "伪装中" : "WILD";
        countEl.textContent = `${pad2(sk.charges)}/${pad2(sk.maxCharges)}`;
        armed = this.wildDraft !== null;
        this.cutButton.title = `百变小丑（主动 2 次）· 剩余 ${sk.charges} 次：选牌后点技能可将 1 张普通牌伪装为 3~2（不可凑炸弹）`;
        break;
      case "joker_black":
        labelEl.textContent = this.bluffDraft ? "伪装中" : "BLUFF";
        countEl.textContent = `${pad2(sk.charges)}/${pad2(sk.maxCharges)}`;
        armed = this.bluffDraft !== null;
        this.cutButton.title = `薛定谔的明牌 · 剩余 ${sk.charges} 次（选 1–5 张牌后点击明牌伪装打出）`;
        break;
      case "judith":
        labelEl.textContent = "THORN";
        countEl.textContent = `${pad2(sk.chargesLeft)}/${pad2(sk.maxCharges)}`;
        awakened = this.isMyJudithWindow();
        this.cutButton.title = `带刺蔷薇（被动 3 次）· 剩余 ${sk.chargesLeft} 次：被高 ≥4 阶或炸弹压死时随机抽对手 1 张手牌或弃手牌 1 张塞给对手`;
        break;
      case "charles":
        labelEl.textContent = this.charlesSwitchMode ? "选新敕" : "DECREE";
        countEl.textContent = sk.chosenDecree ? `改敕 ${sk.switchesLeft}/${sk.maxSwitches}` : "待立宪";
        awakened = sk.chosenDecree !== null;
        armed = this.charlesSwitchMode;
        this.cutButton.title = sk.chosenDecree
          ? `律法雕刻 · 当前敕令：${getCharlesDecreeInfo(sk.chosenDecree).label}（自己出牌时可改敕，剩 ${sk.switchesLeft}/${sk.maxSwitches} 次）`
          : "律法雕刻 · 开局 3 选 1 全场敕令，自己出牌时可改敕 3 次";
        break;
      default:
        labelEl.textContent = "SKILL";
        countEl.textContent = "--";
        break;
    }

    if (awakened && !this.lastKnownAwakened && (sk.kind === "lahire" || sk.kind === "argine") && !this.reducedMotion.matches) {
      this.cutButton.animate({ transform: ["rotateX(180deg)", "rotateX(0deg)"] }, 390);
    }
    if (sk.kind === "lahire" || sk.kind === "argine") {
      this.lastKnownAwakened = awakened;
    }
    this.cutButton.setAttribute("aria-label", this.cutButton.title);
    this.cutButton.classList.toggle("awakened", awakened);
    this.cutButton.classList.toggle("is-armed", armed);
  }

  private syncTableRulesStrip(snapshot: PlayerViewState, selfSeat: PlayerViewState["seats"][number]): void {
    if (this.screen !== "table") {
      this.rulesStripEl.hidden = true;
      return;
    }
    const pills: Array<{ text: string; tone?: "alert" | "mint" | "ink" }> = [];

    if (selfSeat.skillState.kind === "argine") {
      const sk = selfSeat.skillState;
      pills.push({
        text: sk.awakened
          ? `密文已觉醒 · 剩 ${sk.chargesLeft}/${sk.maxCharges}`
          : `密文任务：${sk.mission?.label ?? "随机"}`,
        tone: sk.awakened ? "alert" : undefined,
      });
    }
    if (selfSeat.skillState.kind === "david") {
      pills.push({ text: "竖琴跳音：顺子/连对/飞机皆可隔一跳格（常规亦合法）", tone: "mint" });
    }
    if (selfSeat.skillState.kind === "lancelot") {
      const sk = selfSeat.skillState;
      if (sk.awakened) {
        pills.push({ text: "纹章同色已觉醒：出牌锁定全红/全黑/混色", tone: "alert" });
      } else {
        pills.push({
          text: `纹章觉醒进度：${sk.seenBlack ? "已出黑牌" : "待出黑牌"} · ${sk.seenRed ? "已出红牌" : "待出红牌"}`,
        });
      }
    }
    if (selfSeat.skillState.kind === "alexandre" && selfSeat.skillState.noSingleNextLead) {
      pills.push({ text: "斩墩连出：本手禁止出单张", tone: "alert" });
    }
    if (selfSeat.skillState.kind === "rachel" && selfSeat.skillState.mandatoryCardIds.length > 0) {
      pills.push({
        text: `♦Q 拼贴必打：须含全部 ${selfSeat.skillState.mandatoryCardIds.length} 张「贴」牌`,
        tone: "alert",
      });
    }
    for (const dec of snapshot.activeDecrees) {
      const info = getCharlesDecreeInfo(dec);
      pills.push({ text: `敕令：${info.label}（${info.shortLabel}）`, tone: "mint" });
    }
    if (snapshot.tableRuleState.revolutionActive) {
      pills.push({ text: "全局革命：本局 3 最大 · 2 最小", tone: "alert" });
    }
    if (snapshot.tableRuleState.lockedColorPattern) {
      const pat = snapshot.tableRuleState.lockedColorPattern;
      pills.push({
        text:
          pat === "all_red"
            ? "同色锁：全红接牌（♥/♦/大王）"
            : pat === "all_black"
              ? "同色锁：全黑接牌（♠/♣/小王）"
              : "同色锁：红黑混色接牌",
        tone: pat === "all_red" ? "alert" : pat === "mixed" ? "mint" : "ink",
      });
    }
    for (const absSeat of [0, 1, 2] as const) {
      const dc = snapshot.doubleChoices[absSeat];
      if (dc && dc > 1) {
        pills.push({
          text: `${this.getRelativeLabelForSeat(absSeat)}${dc === 4 ? "超级加倍 ×4" : "加倍 ×2"}`,
          tone: dc === 4 ? "alert" : "mint",
        });
      }
    }
    if (snapshot.turnDirection === -1) {
      pills.push({ text: "顺时针出牌", tone: "ink" });
    }
    if (snapshot.tableBluff && !snapshot.tableBluff.revealed && snapshot.tableBluff.ownerRealCards) {
      const realText = snapshot.tableBluff.ownerRealCards.map((c) => c.label).join(" ");
      pills.push({
        text: `明牌伪装中：${formatComboLabel(snapshot.tableBluff.claimedCombo)}（真实：${realText}）`,
        tone: "ink",
      });
    }
    const myFx = selfSeat.statusEffects;
    if (myFx.fogOfWar) {
      pills.push({
        text: `迷雾 · 剩 ${myFx.fogOfWar.turnsLeft} 回合 · ${myFx.fogOfWar.hintLocked ? "提示已扣" : "首出可提示"}`,
        tone: "ink",
      });
    }
    if (myFx.dayunTruck) {
      pills.push({
        text: `大运 · 剩 ${myFx.dayunTruck.turnsLeft} 回合 · ${myFx.dayunTruck.dyingCount} 张濒死`,
        tone: "alert",
      });
    }
    if (myFx.zhangXuefeng) {
      pills.push({
        text: `张雪峰 · 剩 ${myFx.zhangXuefeng.turnsLeft} 回合 · 10 秒必接`,
        tone: "alert",
      });
    }
    if (myFx.troublemaker) {
      pills.push({
        text: `捣蛋鬼 · 剩 ${myFx.troublemaker.turnsLeft} 回合 · 手牌打乱`,
        tone: "ink",
      });
    }

    if (pills.length === 0) {
      this.rulesStripEl.hidden = true;
      this.rulesStripEl.replaceChildren();
      return;
    }

    this.rulesStripEl.hidden = false;
    this.rulesStripEl.replaceChildren(
      ...pills.map((p) => {
        const span = document.createElement("span");
        span.className = `rule-pill${p.tone ? ` is-${p.tone}` : ""}`;
        span.textContent = p.text;
        return span;
      }),
    );
  }

  private syncUnoTableHud(snapshot: PlayerViewState): void {
    const uno = snapshot.unoState;
    const showTableUno = this.screen === "table" && uno !== null;
    this.tableDirectionRing.hidden = !showTableUno;
    if (!showTableUno || !uno) {
      this.unoAnchorPillEl.hidden = true;
      return;
    }

    const dirStr = String(snapshot.turnDirection);
    if (this.tableDirectionRing.dataset.dir !== dirStr) {
      this.tableDirectionRing.dataset.dir = dirStr;
    }
    const dirKicker = snapshot.turnDirection === 1 ? "出牌方向" : "方向反转";
    const dirLabel = snapshot.turnDirection === 1 ? "逆时针 ↺" : "顺时针 ↻";
    if (this.tableDirectionKicker.textContent !== dirKicker) {
      this.tableDirectionKicker.textContent = dirKicker;
    }
    if (this.tableDirectionLabel.textContent !== dirLabel) {
      this.tableDirectionLabel.textContent = dirLabel;
    }

    if (snapshot.phase === "round_end") {
      this.unoAnchorPillEl.hidden = true;
      return;
    }

    const buildColorDots = (colors: readonly ConcreteUnoColor[]): string =>
      colors
        .map((c) => {
          const suitId = UNO_COLOR_TO_SUIT[c];
          return `<span class="uno-color-dot c-${c}"><svg class="uno-suit-svg" viewBox="0 0 32 32" aria-hidden="true"><use href="#${suitId}"/></svg>${UNO_COLOR_LABEL_ZH[c]}</span>`;
        })
        .join("");

    const setAnchorBadge = (
      kind: "color" | "extracted" | "penalty",
      emblemHref: "#uno-anchor-fan" | "#uno-anchor-crown" | "#uno-anchor-burst",
      copyText: string,
      colors: readonly ConcreteUnoColor[] = [],
    ): void => {
      this.unoAnchorPillEl.hidden = false;
      this.unoAnchorPillEl.dataset.kind = kind;
      if (this.unoAnchorEmblemUse.getAttribute("href") !== emblemHref) {
        this.unoAnchorEmblemUse.setAttribute("href", emblemHref);
      }
      if (this.unoAnchorCopyEl.textContent !== copyText) {
        this.unoAnchorCopyEl.textContent = copyText;
      }
      const nextHtml = colors.length > 0 ? buildColorDots(colors) : "";
      if (this.unoAnchorSwatchesEl.innerHTML !== nextHtml) {
        this.unoAnchorSwatchesEl.innerHTML = nextHtml;
      }
    };

    if (uno.pendingDraw > 0) {
      if (uno.pendingDrawKind === "bomb") {
        setAnchorBadge(
          "penalty",
          "#uno-anchor-burst",
          uno.tableActionColor
            ? `炸弹传 +${uno.pendingDraw} · 吃牌须接`
            : `炸弹传 +${uno.pendingDraw} · 出更大炸弹传下家或领罚`,
          uno.tableActionColor ? [uno.tableActionColor] : [],
        );
      } else if (uno.tableActionColor) {
        setAnchorBadge(
          "penalty",
          "#uno-anchor-burst",
          uno.pendingDrawKind === "draw4"
            ? `必须接 +${uno.pendingDraw} · 指定花色`
            : `必须接 +${uno.pendingDraw} · 吃牌须接`,
          [uno.tableActionColor],
        );
      } else {
        setAnchorBadge(
          "penalty",
          "#uno-anchor-burst",
          `必须接 +${uno.pendingDraw} · 叠 +2/+4 或出炸弹传下家`,
        );
      }
    } else if (uno.tableActionCard && uno.tableActionColor) {
      const label =
        uno.tableActionCard === "draw4"
          ? "黑 +4 指定花色"
          : uno.tableActionCard === "draw2"
            ? "须接 +2 花色"
            : `不炸按花色接${uno.reverseCancellable ? "（炸弹撤反转）" : ""}`;
      setAnchorBadge("color", "#uno-anchor-fan", label, [uno.tableActionColor]);
    } else if (uno.extractedComboActive && snapshot.tableCombo) {
      setAnchorBadge(
        "extracted",
        "#uno-anchor-crown",
        `斗地主目标：${formatComboLabel(snapshot.tableCombo)}`,
        uno.anchorColors,
      );
    } else if (uno.anchorColors.length > 0 && snapshot.tableCards.length > 0) {
      setAnchorBadge("color", "#uno-anchor-fan", "功能牌可接色", uno.anchorColors);
    } else {
      this.unoAnchorPillEl.hidden = true;
    }
  }

  private updateOpponentSkillTag(
    side: "left" | "right",
    seat: PlayerViewState["seats"][number],
    ruleMode: PlayerViewState["ruleMode"] = "skill",
  ): void {
    const tag = queryRequired<HTMLElement>(`#${side}-skill`);
    if (ruleMode === "uno") {
      tag.hidden = true;
      return;
    }
    const sk = seat.skillState;
    tag.hidden = false;
    tag.classList.remove("awakened-tag");
    switch (sk.kind) {
      case "lahire":
        tag.classList.toggle("awakened-tag", sk.awakened);
        tag.textContent = sk.awakened ? "双接觉醒" : `双接 ${pad2(sk.progress)}/${sk.threshold}`;
        break;
      case "caesar":
        tag.textContent = `削牌 ${sk.charges}次/${sk.quota}张`;
        break;
      case "argine":
        tag.classList.toggle("awakened-tag", sk.awakened);
        tag.textContent = sk.awakened ? `密文 ${sk.chargesLeft}/${sk.maxCharges}` : sk.mission?.label ?? "密文任务";
        break;
      case "pallas":
        tag.classList.toggle("awakened-tag", sk.triggeredCount > 0);
        tag.textContent = !sk.setupDone ? "布伏待定" : `伏兵 ${sk.placedCount} · 触发 ${sk.triggeredCount}`;
        break;
      case "ogier":
        tag.textContent = `革命 ${sk.charges}/${sk.maxCharges}`;
        break;
      case "lancelot": {
        const doneCount = Number(sk.seenBlack) + Number(sk.seenRed);
        tag.classList.toggle("awakened-tag", sk.awakened);
        tag.textContent = sk.awakened ? "同色觉醒" : `红黑 ${doneCount}/2`;
        break;
      }
      case "alexandre":
        tag.classList.toggle("awakened-tag", sk.noSingleNextLead);
        tag.textContent = `斩墩 ${sk.triggersLeft}/${sk.maxTriggers}`;
        break;
      case "rachel":
        tag.textContent = `拼贴 ${sk.charges}/${sk.maxCharges}`;
        break;
      case "david":
        tag.textContent = "可隔点连牌";
        break;
      case "hector":
        tag.textContent = `焚稿 ${sk.charges}/${sk.maxCharges}`;
        break;
      case "joker_red":
        tag.classList.toggle("awakened-tag", sk.usedCount > 0);
        tag.textContent = `百变 ${sk.charges}/${sk.maxCharges}`;
        break;
      case "joker_black":
        tag.textContent = `明牌 ${sk.charges}/${sk.maxCharges}`;
        break;
      case "judith":
        tag.classList.toggle("awakened-tag", sk.triggersCount > 0);
        tag.textContent = `蔷薇 ${sk.chargesLeft}/${sk.maxCharges}`;
        break;
      case "charles":
        tag.classList.toggle("awakened-tag", sk.chosenDecree !== null);
        tag.textContent = sk.chosenDecree
          ? `${getCharlesDecreeInfo(sk.chosenDecree).shortLabel} · 改${sk.switchesLeft}`
          : "立宪待定";
        break;
      default:
        tag.hidden = true;
    }
  }

  private syncInteractionControls(snapshot: PlayerViewState): void {
    if (this.spectateMode) {
      this.hideAllInlineBars();
      this.app.classList.remove("cut-mode");
      if (snapshot.doubleReceive && this.screen === "table") {
        const dr = snapshot.doubleReceive;
        const step = dr.completed + 1;
        this.doubleEl.hidden = false;
        this.doubleLabel.textContent = `${this.getRelativeLabelForSeat(dr.targetSeat)}需双接 · ${step}/2`;
      } else {
        this.doubleEl.hidden = true;
      }
      if (this.screen === "table") {
        if (snapshot.phase === "round_end") {
          this.statusEl.textContent = this.formatFinalHandStatus(snapshot);
        } else if (snapshot.phase === "decree_setup") {
          this.statusEl.textContent = `${this.getRelativeLabelForSeat(snapshot.currentSeat)} 正在钦定开局敕令…`;
        } else if (snapshot.phase === "trap_setup") {
          this.statusEl.textContent = `${this.getRelativeLabelForSeat(snapshot.currentSeat)} 正在暗置开局伏兵…`;
        } else if (snapshot.phase === "pending_resolve" && snapshot.pendingResolve) {
          const who = this.getRelativeLabelForSeat(snapshot.pendingResolve.responderSeat);
          const actionText =
            snapshot.pendingResolve.kind === "bluff_challenge"
              ? "决定是否掀牌质疑"
              : snapshot.pendingResolve.kind === "judith_thorn"
                ? "决定是否发动带刺蔷薇"
                : "考虑是否削牌";
          this.statusEl.textContent = `${who} 正在${actionText}…`;
        } else {
          const activeLabel = this.getRelativeLabelForSeat(snapshot.currentSeat);
          this.statusEl.textContent = snapshot.tableCombo
            ? `轮到 ${activeLabel} 接牌 · 桌牌：${formatComboLabel(snapshot.tableCombo)}`
            : `轮到 ${activeLabel} 先手出牌`;
        }
      } else {
        this.statusEl.textContent = "";
      }
      return;
    }

    const isMyTurn = snapshot.phase === "turn_play" && snapshot.currentSeat === snapshot.viewerSeat;
    const isCaesarWindow = this.isMyCaesarWindow();
    const isUnoSkipWindow = this.isMyUnoSkipWindow();
    const isChallengeWindow = this.isMyChallengeWindow();
    const isJudithWindow = this.isMyJudithWindow();
    const isDecreeSetup = this.isMyDecreeSetup();
    const isTrapSetup = this.isMyTrapSetup();
    const mySeat = snapshot.seats[snapshot.viewerSeat];
    const isRachelPicking =
      isMyTurn && mySeat.skillState.kind === "rachel" && mySeat.skillState.draftPool.length > 0;

    this.app.classList.toggle("cut-mode", isCaesarWindow);
    this.cutButton.setAttribute(
      "aria-pressed",
      String(
        isCaesarWindow ||
          isTrapSetup ||
          isDecreeSetup ||
          isRachelPicking ||
          this.ogierRevolutionArmed ||
          this.charlesSwitchMode ||
          this.wildDraft !== null ||
          this.hectorBurnMode ||
          this.bluffDraft !== null,
      ),
    );

    // 1. Charles Decree Setup OR Own-Turn Decree Switch Bar
    const isCharlesSwitching =
      this.charlesSwitchMode &&
      isMyTurn &&
      mySeat.skillState.kind === "charles" &&
      mySeat.skillState.switchesLeft > 0;
    if ((isDecreeSetup || isCharlesSwitching) && this.screen === "table" && mySeat.skillState.kind === "charles") {
      this.decreeBar.hidden = false;
      const sk = mySeat.skillState;
      const choices: CharlesDecreeId[] = isDecreeSetup
        ? [...sk.offeredDecrees]
        : CHARLES_DECREES.map((d) => d.id).filter((id) => id !== sk.chosenDecree);
      const modeTag = isDecreeSetup ? "setup" : `switch:${sk.chosenDecree ?? ""}:${sk.switchesLeft}`;
      const key = `${modeTag}|${choices.join(",")}`;
      this.decreeHeadingEl.textContent = isDecreeSetup
        ? "♥K 查理 · 律法雕刻：钦定 1 条全场帝国敕令"
        : `♥K 查理 · 转换敕令（剩余 ${sk.switchesLeft}/${sk.maxSwitches} 次，立即全局生效）`;
      this.decreeSwitchActionsEl.hidden = isDecreeSetup;
      if (key !== this.lastDecreeKey) {
        this.lastDecreeKey = key;
        this.decreeChoicesEl.replaceChildren(
          ...choices.map((decId: CharlesDecreeId) => {
            const info = getCharlesDecreeInfo(decId);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "decree-slip";
            btn.dataset.decreeId = decId;
            btn.innerHTML = `<strong>${info.label}</strong><small>${info.description}</small>`;
            btn.addEventListener("click", () => {
              if (isDecreeSetup) {
                void this.dispatchAction({ type: "choose_decree", decreeId: decId });
              } else {
                this.charlesSwitchMode = false;
                void this.dispatchAction({ type: "switch_decree", decreeId: decId });
              }
            });
            return btn;
          }),
        );
      }
    } else {
      this.decreeBar.hidden = true;
    }

    // 1b. Red Joker Wild Disguise Bar (百变小丑 — direct hand-card selection + legal ranks only)
    if (this.wildDraft && isMyTurn && this.screen === "table" && mySeat.skillState.kind === "joker_red") {
      const selectedCards = this.getSelectedCards(snapshot);
      const normalSelected = selectedCards.filter((c) => c.suit !== "JOKER");
      if (normalSelected.length === 0) {
        this.wildDraft = null;
        this.wildBar.hidden = true;
      } else {
        if (!normalSelected.some((c) => c.id === this.wildDraft!.cardId)) {
          this.wildDraft = this.pickBestWildDraft(selectedCards, normalSelected, snapshot);
        }
        const wildCard = normalSelected.find((c) => c.id === this.wildDraft!.cardId) ?? normalSelected[0]!;
        const validRanks = findValidJokerRedWildRanks(selectedCards, wildCard.id, snapshot);
        const validSet = new Set<NormalCardRank>(validRanks);
        if (this.wildDraft.asRank && !validSet.has(this.wildDraft.asRank)) {
          this.wildDraft.asRank = validRanks[0] ?? null;
        } else if (!this.wildDraft.asRank && validRanks.length > 0) {
          this.wildDraft.asRank = validRanks[0]!;
        }

        this.wildBar.hidden = false;
        this.wildRankRow.hidden = validRanks.length === 0;
        this.wildRankRow.replaceChildren(
          ...validRanks.map((rank) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `wild-chip is-legal${this.wildDraft?.asRank === rank ? " is-selected" : ""}`;
            btn.textContent = rank;
            btn.addEventListener("click", () => {
              if (!this.wildDraft) return;
              this.wildDraft.asRank = rank;
              PaperSound.play("card_select", { selectedCount: 1 });
              this.syncInteractionControls(snapshot);
            });
            return btn;
          }),
        );

        const switchTip = normalSelected.length > 1 ? " · 点已选手牌可换变身牌" : "";
        if (this.wildDraft.asRank) {
          this.wildPreviewEl.textContent = `${wildCard.label} → 伪装成 ${this.wildDraft.asRank}${switchTip}`;
          this.wildPreviewEl.className = "caesar-preview is-legal";
          this.wildConfirmBtn.disabled = false;
        } else {
          this.wildPreviewEl.textContent = `${wildCard.label} 暂无合法非炸弹变身 · 点手牌切换或增减选牌`;
          this.wildPreviewEl.className = "caesar-preview is-illegal";
          this.wildConfirmBtn.disabled = true;
        }
      }
    } else {
      this.wildBar.hidden = true;
    }

    // 2. Pallas Trap Setup Bar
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

    // 3. Rachel Collage Pick Bar
    if (isRachelPicking && this.screen === "table" && mySeat.skillState.kind === "rachel") {
      this.rachelBar.hidden = false;
      const pool = mySeat.skillState.draftPool;
      const poolKey = pool.map((c) => c.id).join(",");
      if (poolKey !== this.lastRachelPoolKey) {
        this.lastRachelPoolKey = poolKey;
        this.rachelDraftIds.clear();
        this.rachelCardsEl.replaceChildren(
          ...pool.map((card) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "rachel-pick-card";
            btn.dataset.pickId = card.id;
            btn.setAttribute("aria-pressed", "false");
            btn.append(createPreviewCard(card));
            btn.addEventListener("click", () => {
              if (this.rachelDraftIds.has(card.id)) this.rachelDraftIds.delete(card.id);
              else this.rachelDraftIds.add(card.id);
              PaperSound.play("card_select", { selectedCount: this.rachelDraftIds.size });
              this.syncInteractionControls(snapshot);
            });
            return btn;
          }),
        );
      }
      for (const btn of this.rachelCardsEl.querySelectorAll<HTMLButtonElement>(".rachel-pick-card")) {
        btn.setAttribute("aria-pressed", String(this.rachelDraftIds.has(btn.dataset.pickId ?? "")));
      }
      const n = this.rachelDraftIds.size;
      this.rachelPreviewEl.textContent =
        n === 0
          ? "♦Q 剪纸拼贴 · 任选 0–3 张拿走（拿走的本手必须全打出，也可全都不要）"
          : `已选 ${n}/3 张拼贴牌 · 拿走后本手必须全部打出`;
      this.rachelConfirmBtn.textContent = `确认拿走 (${n}/3)`;
      this.rachelConfirmBtn.disabled = n === 0;
      this.rachelSkipBtn.disabled = false;
    } else {
      this.rachelBar.hidden = true;
    }

    // 4. Hector Burn Bar
    if (this.hectorBurnMode && isMyTurn && this.screen === "table") {
      this.hectorBar.hidden = false;
      const mainCards = this.getSelectedCards(snapshot);
      const baseCombo = analyzeCombo(mainCards, buildComboRuleContextFromView(snapshot));
      const burnCount = this.hectorBurnIds.size;
      if (baseCombo && burnCount > 0) {
        const boostedRank = boostRankInOrder(
          baseCombo.mainRank,
          burnCount * 2,
          snapshot.tableRuleState.revolutionActive,
        );
        const boostedLabel = VALUE_TO_RANK_LABEL[boostedRank] ?? String(boostedRank);
        this.hectorPreviewEl.textContent = `主牌 ${formatComboLabel(baseCombo)} + 明弃 ${burnCount} 张 → 虚拟升阶至 ${boostedLabel}`;
        this.hectorConfirmBtn.disabled = false;
      } else {
        this.hectorPreviewEl.textContent = "♦J 焚稿升阶 · 点选手中 1–2 张废牌标记为「焚」（每张主牌 +2 阶）";
        this.hectorConfirmBtn.disabled = true;
      }
    } else {
      this.hectorBar.hidden = true;
    }

    // 5. Black Joker Bluff Bar
    if (this.bluffDraft && isMyTurn && this.screen === "table") {
      this.bluffBar.hidden = false;
      const claim = this.buildCurrentBluffClaim();
      const combo = claim ? buildComboFromBluffClaim(claim, this.bluffDraft.cardIds.length) : null;
      const isLead = snapshot.tableCombo === null;
      const ruleCtx = buildComboRuleContextFromView(snapshot);
      const beatTarget = getActiveBeatTarget(snapshot, snapshot.viewerSeat);
      const legal = combo !== null && (isLead || canBeat(combo, beatTarget, ruleCtx));
      this.bluffKindBtn.textContent = combo ? formatComboLabel(combo).split(" ")[0] ?? "牌型" : "牌型";
      this.bluffRankReadout.textContent = VALUE_TO_RANK_LABEL[this.bluffDraft.mainRank] ?? String(this.bluffDraft.mainRank);
      this.bluffPreviewEl.textContent = combo
        ? legal
          ? `明牌伪装 ${this.bluffDraft.cardIds.length} 张 · 展示为：${formatComboLabel(combo)}`
          : `展示牌型 ${formatComboLabel(combo)} 无法压过桌牌，请调高点数`
        : "请选择合法展示牌型";
      this.bluffPreviewEl.className = `caesar-preview ${legal ? "is-legal" : "is-illegal"}`;
      this.bluffConfirmBtn.disabled = !legal;
    } else {
      this.bluffBar.hidden = true;
    }

    // 6. Bluff Challenge Response Bar
    if (isChallengeWindow && snapshot.pendingResolve?.kind === "bluff_challenge" && this.screen === "table") {
      this.challengeBar.hidden = false;
      const ownerLabel = this.getRelativeLabelForSeat(snapshot.pendingResolve.sourceSeat);
      this.challengePreviewEl.textContent = `${ownerLabel}明牌打出「${formatComboLabel(snapshot.pendingResolve.claimedCombo)}」（${snapshot.pendingResolve.cardCount} 张）· 是否质疑真伪？`;
    } else {
      this.challengeBar.hidden = true;
    }

    // 7. Judith Thorn Response Bar (♥Q 带刺蔷薇 — 3 charges hand-transfer)
    if (isJudithWindow && snapshot.pendingResolve?.kind === "judith_thorn" && this.screen === "table") {
      this.judithBar.hidden = false;
      const myDef = getCharacterDefinition(mySeat.characterId);
      const chargesSuffix =
        mySeat.skillState.kind === "judith" ? `（剩余 ${mySeat.skillState.chargesLeft} 次）` : "";
      const giveCard = this.getSelectedRedJokerGiveCard();
      this.judithPreviewEl.textContent = `${myDef.cardCode} ${myDef.nameZh} · 带刺蔷薇触发${chargesSuffix}！点选手牌可换弃牌目标`;
      this.judithTakeBtn.textContent = "① 随机抽对手 1 张手牌";
      if (giveCard) {
        this.judithGiveBtn.hidden = false;
        this.judithGiveBtn.textContent = `② 弃手牌 ${giveCard.label} 塞给对手`;
      } else {
        this.judithGiveBtn.hidden = true;
      }
    } else {
      this.judithBar.hidden = true;
    }

    // 8. Caesar Cut Response Bar (slim dock — tap table cards directly to mark & cut)
    if (isCaesarWindow && snapshot.pendingResolve?.kind === "caesar_cut") {
      this.caesarBar.hidden = false;
      const maxRem = snapshot.pendingResolve.maxRemovable;
      const caesarCtx = buildCaesarRuleContext(snapshot.activeDecrees);
      const selectedList = [...this.cutTargetIds];
      if (selectedList.length === 0) {
        this.caesarPreviewEl.textContent = `直接点选场上 1–${maxRem} 张牌裁切`;
        this.caesarPreviewEl.className = "caesar-preview";
        this.caesarConfirmBtn.disabled = true;
      } else {
        const preview = previewCaesarCut(snapshot.tableCards, selectedList, maxRem, caesarCtx);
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

    // 9. UNO Skip Smart Bomb Counter Bar
    if (isUnoSkipWindow && snapshot.pendingResolve?.kind === "uno_skip_counter" && this.screen === "table") {
      this.unoSkipBar.hidden = false;
      const srcLabel = this.getRelativeLabelForSeat(snapshot.pendingResolve.sourceSeat);
      this.unoSkipPreviewEl.textContent = `${srcLabel}打出 ${snapshot.pendingResolve.skipCard.label}！你有炸弹可立即反制无效化`;
      const myFxSkip = mySeat.statusEffects;
      const playableForBomb = getPlayableHandCards(snapshot.myHand, myFxSkip.dayunTruck?.dyingCardIds);
      const bombs = findBombsAndRockets(playableForBomb);
      const skipKey = bombs.map((b) => b.map((c) => c.id).join(",")).join("|");
      if (skipKey !== this.lastUnoSkipKey) {
        this.lastUnoSkipKey = skipKey;
        const btns: HTMLButtonElement[] = bombs.slice(0, 3).map((bombCards) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "paper-btn primary";
          const label =
            bombCards.length === 2
              ? "王炸反制"
              : `炸弹 ${VALUE_TO_RANK_LABEL[bombCards[0]!.rankValue] ?? bombCards[0]!.rank} 反制`;
          btn.textContent = label;
          btn.addEventListener("click", () => {
            PaperSound.play("ui_tap");
            void this.dispatchAction({
              type: "uno_skip_bomb",
              cardIds: bombCards.map((c) => c.id),
            });
          });
          return btn;
        });
        const passSkipBtn = document.createElement("button");
        passSkipBtn.type = "button";
        passSkipBtn.className = "paper-btn ghost";
        passSkipBtn.textContent = "接受跳过";
        passSkipBtn.addEventListener("click", () => {
          PaperSound.play("ui_tap");
          void this.dispatchAction({ type: "reaction_pass" });
        });
        btns.push(passSkipBtn);
        this.unoSkipActionsEl.replaceChildren(...btns);
      }
    } else {
      this.unoSkipBar.hidden = true;
      this.lastUnoSkipKey = "";
    }

    // 10. Black +4 Inline Color / Suit Picker Bar
    const selectedDraw4 =
      this.screen === "table" &&
      !isRachelPicking &&
      !this.hectorBurnMode &&
      this.bluffDraft === null &&
      !this.charlesSwitchMode &&
      this.wildDraft === null
        ? this.getSelectedPlayableDraw4(snapshot)
        : null;
    if (selectedDraw4) {
      this.unoColorBar.hidden = false;
      const nextDraw = (snapshot.unoState?.pendingDraw ?? 0) + 4;
      this.unoColorPreviewEl.textContent = `点选指定花色立即打出（累计 +${nextDraw}）`;
      const remaining = snapshot.myHand.filter((c) => c.id !== selectedDraw4.id);
      const counts: Record<ConcreteUnoColor, number> = { red: 0, yellow: 0, blue: 0, green: 0 };
      for (const c of remaining) {
        const col = getCardUnoColor(c);
        if (col) counts[col] += 1;
      }
      const recommended = pickPreferredUnoColorForHand(remaining);
      for (const btn of this.unoColorChoicesEl.querySelectorAll<HTMLButtonElement>("[data-uno-pick-color]")) {
        const col = btn.dataset.unoPickColor as ConcreteUnoColor | undefined;
        if (!col) continue;
        btn.classList.toggle("is-recommended", col === recommended && counts[col] > 0);
        const cntEl = btn.querySelector<HTMLElement>(`[data-uno-color-count="${col}"]`);
        if (cntEl) cntEl.textContent = counts[col] > 0 ? `×${counts[col]}` : "";
      }
    } else {
      this.unoColorBar.hidden = true;
    }

    // Double-receive banner
    if (snapshot.doubleReceive && this.screen === "table") {
      const dr = snapshot.doubleReceive;
      const step = dr.completed + 1;
      const isMeTarget = dr.targetSeat === snapshot.viewerSeat;
      this.doubleEl.hidden = false;
      this.doubleLabel.textContent = isMeTarget
        ? dr.completed === 0
          ? `你需双接 · 1/2（可用炸弹直接破除）`
          : `你需双接 · 2/2（再压过 ${formatComboLabel(dr.baseCombo)}，取两手最大留桌）`
        : `${this.getRelativeLabelForSeat(dr.targetSeat)}需双接 · ${step}/2`;
    } else {
      this.doubleEl.hidden = true;
    }
    this.syncTableUiClasses();

    // Play / Pass / Skill buttons
    const playBtn = queryRequired<HTMLButtonElement>(".action-play");
    const passBtn = queryRequired<HTMLButtonElement>(".action-pass");
    const isLead = isUnoTableEmpty(snapshot.tableCards, snapshot.tableCombo, snapshot.unoState);
    const ruleCtx = buildComboRuleContextFromView(snapshot);
    const preview = isMyTurn ? this.previewPlay(snapshot) : null;
    if (preview && !preview.ok && !this.doubleEl.hidden) {
      this.doubleLabel.textContent = preview.message;
    }

    const myFx = mySeat.statusEffects;
    const playableHand = getPlayableHandCards(snapshot.myHand, myFx.dayunTruck?.dyingCardIds);
    const allCardsDying = playableHand.length === 0 && snapshot.myHand.length > 0;
    const hintLocked = snapshot.myHintLocked;
    const isZxfActive = myFx.zhangXuefeng !== null;
    const unoPenalty = snapshot.unoState?.pendingDraw ?? 0;

    let mustContinueDoubleReceive = false;
    if (
      isMyTurn &&
      snapshot.doubleReceive &&
      snapshot.doubleReceive.targetSeat === snapshot.viewerSeat &&
      snapshot.doubleReceive.completed === 1
    ) {
      mustContinueDoubleReceive = hasAnyBeatingMove(playableHand, snapshot.doubleReceive.baseCombo, ruleCtx);
    }

    const blockedByInlineBar =
      isRachelPicking ||
      this.hectorBurnMode ||
      this.bluffDraft !== null ||
      this.charlesSwitchMode ||
      this.wildDraft !== null;
    playBtn.disabled = blockedByInlineBar || !preview?.ok;
    this.hintButton.disabled = !isMyTurn || blockedByInlineBar || hintLocked || allCardsDying;
    this.hintButton.classList.toggle("is-locked-out", hintLocked);
    this.hintButton.title = hintLocked
      ? "提示键已扣"
      : myFx.fogOfWar
        ? "迷雾首出可提示，成功出牌后扣提示"
        : "自动抬起可出牌";
    passBtn.disabled = !isMyTurn || (isLead && !allCardsDying) || mustContinueDoubleReceive || blockedByInlineBar;
    const guide = this.roomInfo?.tutorialGuide ?? null;
    const guideExactSelected = Boolean(
      guide &&
        !guide.waitingForAI &&
        guide.expectedAction === "play" &&
        guide.targetCardIds.length > 0 &&
        this.selectedIds.size === guide.targetCardIds.length &&
        guide.targetCardIds.every((id) => this.selectedIds.has(id)),
    );
    passBtn.classList.toggle(
      "tut-target-btn",
      Boolean(guide && !guide.waitingForAI && guide.expectedAction === "pass" && !passBtn.disabled),
    );
    playBtn.classList.toggle("tut-target-btn", guideExactSelected && !playBtn.disabled);
    if (this.roomInfo) this.syncUnoCoachBar(this.roomInfo);
    passBtn.classList.toggle("is-zxf-danger", isMyTurn && isZxfActive && !isLead && !allCardsDying);
    passBtn.classList.toggle("is-uno-penalty", isMyTurn && unoPenalty > 0);
    passBtn.classList.toggle("is-uno-draw-pass", snapshot.unoState !== null && !isLead && unoPenalty === 0);
    const passLabelSpan = passBtn.querySelector("span");
    if (passLabelSpan) {
      if (snapshot.unoState !== null && unoPenalty > 0) {
        passLabelSpan.innerHTML = `领罚 <em>+${unoPenalty}</em>`;
      } else if (snapshot.unoState !== null && !isLead) {
        passLabelSpan.innerHTML = `过牌 <em>+1</em>`;
      } else {
        passLabelSpan.innerHTML = `过牌 <small>PASS</small>`;
      }
    }
    passBtn.title = allCardsDying
      ? "当前所有手牌濒死，点击跳过本回合"
      : isLead
        ? "先手必须出牌"
        : unoPenalty > 0
          ? `点击放弃接牌并从 UNO 牌堆抽取 ${unoPenalty} 张惩罚牌`
          : isZxfActive
            ? "张雪峰生效中：有牌必接！能出却过牌将直接淘汰！"
            : mustContinueDoubleReceive
              ? "双接第 2 手必须继续压制"
              : snapshot.unoState !== null
                ? "过牌并从 UNO 牌堆抽 1 张牌"
                : "过牌";

    const isOgierAnytime =
      mySeat.skillState.kind === "ogier" &&
      mySeat.skillState.charges > 0 &&
      (snapshot.phase === "turn_play" ||
        snapshot.phase === "pending_resolve" ||
        snapshot.phase === "decree_setup" ||
        snapshot.phase === "trap_setup");

    this.cutButton.disabled =
      this.screen !== "table" ||
      snapshot.ruleMode === "uno" ||
      (!isCaesarWindow &&
        !isMyTurn &&
        !isTrapSetup &&
        !isDecreeSetup &&
        !isJudithWindow &&
        !isOgierAnytime);

    // Table status hint
    if (this.screen === "table") {
      if (snapshot.phase === "round_end") {
        this.statusEl.textContent = this.formatFinalHandStatus(snapshot);
      } else if (isDecreeSetup) {
        this.statusEl.textContent = "♥K 律法雕刻 · 请从 3 条帝国敕令中钦定 1 条";
      } else if (snapshot.phase === "decree_setup") {
        this.statusEl.textContent = `${this.getRelativeLabelForSeat(snapshot.currentSeat)} 正在钦定开局敕令…`;
      } else if (isTrapSetup) {
        this.statusEl.textContent = "♠Q 智计伏兵 · 点选手牌标记最多 2 张陷阱牌后确认";
      } else if (snapshot.phase === "trap_setup") {
        this.statusEl.textContent = `${this.getRelativeLabelForSeat(snapshot.currentSeat)} 正在暗置开局伏兵…`;
      } else if (isUnoSkipWindow) {
        this.statusEl.textContent = "UNO 跳过反制窗口 · 可出炸弹无效化跳过";
      } else if (isChallengeWindow) {
        this.statusEl.textContent = "小王明牌质疑窗口 · 选择质疑真伪或放行相信";
      } else if (isJudithWindow) {
        this.statusEl.textContent = "♥Q 带刺蔷薇响应窗口 · 选择摘刺或塞刺";
      } else if (isCaesarWindow) {
        this.statusEl.textContent = "分而治之 · 直接点选场上牌后确认剪牌";
      } else if (snapshot.phase === "pending_resolve" && snapshot.pendingResolve) {
        const who = this.getRelativeLabelForSeat(snapshot.pendingResolve.responderSeat);
        const actionText =
          snapshot.pendingResolve.kind === "bluff_challenge"
            ? "决定是否掀牌质疑"
            : snapshot.pendingResolve.kind === "judith_thorn"
              ? "决定是否发动带刺蔷薇"
              : snapshot.pendingResolve.kind === "uno_skip_counter"
                ? "决定是否炸弹反制跳过"
                : "考虑是否削牌";
        this.statusEl.textContent = `${who} 正在${actionText}…`;
      } else if (isMyTurn) {
        if (preview) {
          this.statusEl.textContent = preview.message;
        } else if (snapshot.unoState && snapshot.unoState.pendingDraw > 0) {
          this.statusEl.textContent =
            snapshot.unoState.pendingDrawKind === "bomb"
              ? `炸弹传牌（+${snapshot.unoState.pendingDraw}）· 出更大炸弹传给下家，或领罚 +${snapshot.unoState.pendingDraw}`
              : `累计惩罚 +${snapshot.unoState.pendingDraw} · 叠 +2/+4、出炸弹传给下家，或领罚`;
        } else if (snapshot.unoState && snapshot.unoState.tableActionCard && snapshot.unoState.tableActionColor) {
          const cZh = UNO_COLOR_LABEL_ZH[snapshot.unoState.tableActionColor];
          const sSym = SUIT_SYMBOL[UNO_COLOR_TO_SUIT[snapshot.unoState.tableActionColor]];
          this.statusEl.textContent =
            snapshot.unoState.tableActionCard === "draw4"
              ? `轮到你接牌 · 黑 +4 指定 ${cZh}${sSym}，不炸请出 ${cZh}${sSym} 牌、同色功能牌、+4 或炸弹`
              : snapshot.unoState.tableActionCard === "draw2"
                ? `轮到你接牌 · 须接上一个 +2 的 ${cZh}${sSym} 花色（或出 +2/+4/炸弹）`
                : `轮到你接牌 · 不炸按花色出 ${cZh}${sSym} 牌、同功能牌、+4 或炸弹`;
        } else {
          this.statusEl.textContent = isLead
            ? "轮到你先手出牌"
            : snapshot.doubleReceive &&
                snapshot.doubleReceive.targetSeat === snapshot.viewerSeat &&
                snapshot.doubleReceive.completed === 1
              ? `双接第 2 手 · 再压过 ${formatComboLabel(snapshot.doubleReceive.baseCombo)}（取两手最大留桌）`
              : snapshot.unoState?.extractedComboActive && snapshot.tableCombo
                ? `轮到你接牌 · 斗地主压制目标：${formatComboLabel(snapshot.tableCombo)}（或出纯 UNO 对应牌）`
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
    const hideClock =
      this.spectateMode ||
      this.screen === "select" ||
      this.screen === "result" ||
      this.snapshot?.phase === "round_end" ||
      this.heroIntroActive ||
      !timer ||
      timer.kind === "landlord_reveal";

    const decisionRow = this.doubleEl.hidden ? this.statusEl.parentElement! : this.doubleEl;
    const toastHost = !hideClock && timer.kind === "turn" ? decisionRow : this.app;
    if (this.toastEl.parentElement !== toastHost) toastHost.append(this.toastEl);
    this.syncTableUiClasses();

    if (hideClock) {
      if (this.lastInlineClockHost) {
        this.lastInlineClockHost.classList.remove("has-inline-clock");
        this.lastInlineClockHost = null;
      }
      this.turnClockEl.hidden = true;
      this.turnClockEl.classList.remove("is-urgent");
    this.turnClockEl.classList.remove("is-zxf-pressure");
      this.countdownTimerKey = "";
      this.lastCountdownSecond = -1;
      return;
    }

    const timerKey = `${timer.kind}:${timer.startedAt}:${timer.durationMs}:${timer.seat}`;
    if (timerKey !== this.countdownTimerKey) {
      this.countdownTimerKey = timerKey;
      this.lastCountdownSecond = -1;
    }

    const isPendingSelf = timer.kind === "pending_resolve" && timer.seat === roomInfo.mySeat;
    const ring = isPendingSelf
      ? this.isMyCaesarWindow()
        ? this.caesarTimerRing
        : this.isMyUnoSkipWindow()
          ? this.unoSkipTimerRing
          : this.isMyChallengeWindow()
            ? this.challengeTimerRing
            : this.isMyJudithWindow()
              ? this.judithTimerRing
              : null
      : null;
    const secEl = isPendingSelf
      ? this.isMyCaesarWindow()
        ? this.caesarTimerSec
        : this.isMyUnoSkipWindow()
          ? this.unoSkipTimerSec
          : this.isMyChallengeWindow()
            ? this.challengeTimerSec
            : this.isMyJudithWindow()
              ? this.judithTimerSec
              : null
      : null;

    const totalSec = Math.max(1, Math.round(timer.durationMs / 1000));
    const seatKey = this.getRelativeSeatKey(timer.seat);
    const who = this.getRelativeLabelForSeat(timer.seat);
    const kindTag =
      timer.kind === "hero_draft"
        ? `限时选将 · ${totalSec}s`
        : timer.kind === "bid"
          ? `抢地主 · ${totalSec}s`
          : timer.kind === "doubling"
            ? `${who}加倍`
            : timer.kind === "decree_setup"
              ? `${who}敕令`
              : timer.kind === "trap_setup"
                ? `${who}布伏`
                : timer.kind === "pending_resolve"
                  ? this.snapshot?.pendingResolve?.kind === "caesar_cut"
                    ? `${who}剪牌`
                    : `${who}响应`
                  : timer.seat === roomInfo.mySeat
                    ? `你出牌`
                    : `${who}思考`;

    // Keep the active seat's countdown in the row that owns the decision.
    let host: HTMLElement = this.app;
    if (this.screen === "draft") {
      host = queryRequired<HTMLElement>("#hero-draft-panel .hero-draft-topline");
    } else if (this.screen === "auction" || this.screen === "doubling") {
      host = queryRequired<HTMLElement>(`#${this.screen}-panel .phase-topline`);
    } else if (timer.kind === "turn") {
      host = decisionRow;
    }
    if (this.turnClockEl.parentElement !== host) host.append(this.turnClockEl);
    const isInline = host !== this.app;
    this.turnClockEl.classList.toggle("inline-clock", isInline);
    if (this.lastInlineClockHost && this.lastInlineClockHost !== host) {
      this.lastInlineClockHost.classList.remove("has-inline-clock");
    }
    this.lastInlineClockHost = isInline ? host : null;
    if (isInline && host.classList.contains("phase-topline")) {
      host.classList.add("has-inline-clock");
    }
    if (this.turnClockEl.dataset.seat !== seatKey) this.turnClockEl.dataset.seat = seatKey;
    const activeSeatZxf =
      timer.kind === "turn" && Boolean(this.snapshot?.seats[timer.seat]?.statusEffects.zhangXuefeng);
    this.turnClockEl.classList.toggle("is-zxf-pressure", activeSeatZxf);
    if (this.turnClockLabelEl.textContent !== kindTag) this.turnClockLabelEl.textContent = kindTag;
    this.turnClockEl.hidden = false;

    const totalMs = Math.max(1000, timer.durationMs);
    const endTime = timer.startedAt + timer.bufferMs + timer.durationMs;
    let lastSecText = "";
    let lastSweepDeg = -1;
    let lastUrgent = false;
    const clockTotalSec = Math.max(1, Math.round(totalMs / 1000));
    const pendingUrgentMs = totalMs >= 10_000 ? 3000 : 2000;
    const tick = (): void => {
      const remainingMs = Math.max(0, endTime - Date.now());
      const seconds = Math.max(0, Math.min(clockTotalSec, Math.ceil(remainingMs / 1000)));

      const secText = `${seconds}s`;
      if (secText !== lastSecText) {
        lastSecText = secText;
        this.turnClockSecEl.textContent = secText;
        if (!this.reducedMotion.matches) {
          const sweepDeg = Math.round(((clockTotalSec - seconds) / clockTotalSec) * 360);
          if (sweepDeg !== lastSweepDeg) {
            lastSweepDeg = sweepDeg;
            this.turnClockHandEl.style.transform = `rotate(${sweepDeg}deg)`;
          }
        }
      }

      const urgent =
        remainingMs > 0 &&
        ((timer.kind === "pending_resolve" && remainingMs <= pendingUrgentMs) ||
          (timer.kind !== "pending_resolve" && timer.seat === roomInfo.mySeat && remainingMs <= 5000));
      if (urgent !== lastUrgent) {
        lastUrgent = urgent;
        this.turnClockEl.classList.toggle("is-urgent", urgent);
      }

      if (ring && secEl) {
        if (remainingMs <= pendingUrgentMs && remainingMs > 0) {
          ring.hidden = false;
          const rSec = String(seconds);
          if (secEl.textContent !== rSec) secEl.textContent = rSec;
        } else if (!ring.hidden) {
          ring.hidden = true;
        }
      }

      if (urgent && seconds !== this.lastCountdownSecond) {
        this.lastCountdownSecond = seconds;
        PaperSound.play("countdown", { seat: this.getRelativeSeatKey(timer.seat) });
      }

      if (remainingMs <= 0) {
        this.clearCountdownInterval();
      }
    };
    tick();
    this.countdownInterval = setInterval(tick, 200);
  }

  private clearCountdownInterval(): void {
    if (this.countdownInterval !== null) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
    this.turnClockEl.classList.remove("is-urgent");
    this.turnClockEl.classList.remove("is-zxf-pressure");
    this.caesarTimerRing.hidden = true;
    this.unoSkipTimerRing.hidden = true;
    this.challengeTimerRing.hidden = true;
    this.judithTimerRing.hidden = true;
  }

  private syncPlayOriginBadge(snapshot: PlayerViewState): void {
    const hasTable = snapshot.tableCards.length > 0 || this.alexandreHoldCards.length > 0;
    if (this.screen !== "table" || !hasTable || snapshot.lastPlaySeat === null) {
      this.playOriginBadgeEl.hidden = true;
      return;
    }
    const side = this.getRelativeSeatKey(snapshot.lastPlaySeat);
    const label = this.getRelativeLabelForSeat(snapshot.lastPlaySeat);
    const arrowText =
      side === "left" ? `${label}出牌 →` : side === "right" ? `← ${label}出牌` : `${label}出牌`;
    const nextClass = `play-origin-badge from-${side}`;
    if (this.playOriginBadgeEl.textContent !== arrowText || this.playOriginBadgeEl.className !== nextClass) {
      this.playOriginBadgeEl.className = nextClass;
      this.playOriginBadgeEl.textContent = arrowText;
    }
    this.playOriginBadgeEl.hidden = false;
  }

  private triggerDirectionalPlayCue(side: RelativeSeatKey, absSeat: SeatIndex): void {
    if (this.reducedMotion.matches) return;
    // 1. Directional seat bust lunge toward the table
    const bust = document.querySelector<HTMLElement>(`[data-seat="${side}"] .bust`);
    if (bust) {
      const dx = side === "left" ? 16 : side === "right" ? -16 : 0;
      const dy = side === "player" ? -12 : 4;
      bust.animate(
        [
          { transform: "translate(0, 0) scale(1)" },
          { transform: `translate(${dx}px, ${dy}px) scale(1.045)`, offset: 0.32 },
          { transform: "translate(0, 0) scale(1)" },
        ],
        { duration: 300, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
    }

    // 2. Paper-cut directional wind streak sweeping from that seat into the felt center
    const vfxLayer = document.querySelector<HTMLElement>("#table-vfx-layer");
    if (vfxLayer) {
      const streak = document.createElement("span");
      streak.className = `play-direction-streak from-${side}`;
      vfxLayer.append(streak);
      setTimeout(() => streak.remove(), 460);
    }

    // 3. Re-trigger origin badge entrance animation immediately without forced sync reflow
    const label = this.getRelativeLabelForSeat(absSeat);
    const arrowText =
      side === "left" ? `${label}出牌 →` : side === "right" ? `← ${label}出牌` : `${label}出牌`;
    this.playOriginBadgeEl.hidden = false;
    this.playOriginBadgeEl.textContent = arrowText;
    this.playOriginBadgeEl.className = `play-origin-badge from-${side}`;
    const enterTransform =
      side === "left"
        ? "translateX(-28px) scale(0.86)"
        : side === "right"
          ? "translateX(28px) scale(0.86)"
          : "translateY(22px) scale(0.86)";
    this.playOriginBadgeEl.animate(
      [
        { opacity: 0, transform: enterTransform },
        { opacity: 1, transform: "translate(0, 0) scale(1)" },
      ],
      { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }

  private isMyCaesarWindow(): boolean {
    return (
      this.snapshot?.phase === "pending_resolve" &&
      this.snapshot.pendingResolve?.kind === "caesar_cut" &&
      this.snapshot.pendingResolve.canAct
    );
  }

  private isMyUnoSkipWindow(): boolean {
    return (
      this.snapshot?.phase === "pending_resolve" &&
      this.snapshot.pendingResolve?.kind === "uno_skip_counter" &&
      this.snapshot.pendingResolve.canAct
    );
  }

  private isMyChallengeWindow(): boolean {
    return (
      this.snapshot?.phase === "pending_resolve" &&
      this.snapshot.pendingResolve?.kind === "bluff_challenge" &&
      this.snapshot.pendingResolve.canAct
    );
  }

  private isMyJudithWindow(): boolean {
    return (
      this.snapshot?.phase === "pending_resolve" &&
      this.snapshot.pendingResolve?.kind === "judith_thorn" &&
      this.snapshot.pendingResolve.canAct
    );
  }

  private isMyRedJokerThornWindow(): boolean {
    if (!this.isMyJudithWindow() || !this.snapshot) return false;
    return this.snapshot.seats[this.snapshot.viewerSeat].skillState.kind === "judith";
  }

  private getSelectedRedJokerGiveCard(): Card | null {
    if (!this.snapshot || !this.isMyRedJokerThornWindow() || this.snapshot.myHand.length === 0) {
      return null;
    }
    if (this.judithGiveCardId) {
      const found = this.snapshot.myHand.find((c) => c.id === this.judithGiveCardId);
      if (found) return found;
    }
    return sortCardsAsc(this.snapshot.myHand)[0] ?? null;
  }

  private getSelectedRedJokerGiveCardId(): CardId | null {
    return this.getSelectedRedJokerGiveCard()?.id ?? null;
  }

  private selectRedJokerGiveCard(id: CardId): void {
    this.judithGiveCardId = id;
    PaperSound.play("card_select", { selectedCount: 1, seat: "player" });
    if (this.snapshot && this.roomInfo) {
      this.syncInteractionControls(this.snapshot);
    }
  }

  private syncVfxSpeedButton(): void {
    const speed = this.vfx.getSkillSpeed();
    queryRequired("#settings-speed").textContent = `${speed}×`;
    this.vfxSpeedToggle.dataset.speed = String(speed);
    const label = this.vfxSpeedToggle.querySelector("span");
    if (label) label.textContent = `动画 ${speed}×`;
  }

  private renderHeroDraft(snapshot: PlayerViewState, roomInfo: SessionRoomInfo): void {
    const pickedCount = snapshot.draftPicked.filter(Boolean).length;
    this.heroDraftRoundEl.textContent = `${roundLabel(snapshot)} · 限时选将`;
    this.heroDraftProgressEl.textContent = `已锁定 ${pickedCount}/3`;
    this.heroDraftPanel.hidden = false;

    // Broadcast Studio God-View: show all 3 players' 3 random candidate heroes & live lock-in status
    if (this.spectateMode && roomInfo.spectateDraft) {
      this.heroDraftTitleEl.textContent = "三家随机选将（允许重复）";
      this.heroDraftActions.hidden = true;
      this.heroDraftGrid.classList.add("is-spectate-draft");
      const rel = getRelativeSeats(snapshot.viewerSeat);
      const entries: ReadonlyArray<{ readonly seat: SeatIndex; readonly tag: string; readonly isSelf: boolean }> = [
        { seat: rel.left, tag: "左座", isSelf: false },
        { seat: rel.self, tag: "底座", isSelf: true },
        { seat: rel.right, tag: "右座", isSelf: false },
      ];
      const { options, picks } = roomInfo.spectateDraft;
      this.heroDraftGrid.replaceChildren(
        ...entries.map(({ seat, tag, isSelf }) => {
          const seatView = snapshot.seats[seat];
          const seatOpts = options[seat] ?? [];
          const picked = picks[seat];
          const col = document.createElement("article");
          col.className = `hero-intro-card spectate-draft-col${isSelf ? " is-self" : ""}`;

          const head = document.createElement("div");
          head.className = "spectate-draft-head";
          const seatLabel = document.createElement("strong");
          seatLabel.className = "hero-intro-name";
          seatLabel.textContent = `${tag} · ${seatView.name}`;
          const statusPill = document.createElement("span");
          statusPill.className = `hero-intro-status${picked ? " is-ready" : ""}`;
          statusPill.textContent = picked ? "已锁定" : "选将中…";
          head.append(seatLabel, statusPill);

          const optList = document.createElement("div");
          optList.className = "spectate-draft-list";
          for (const charId of seatOpts) {
            const def = getCharacterDefinition(charId);
            const item = document.createElement("div");
            item.className = `spectate-draft-opt${picked === charId ? " is-picked" : picked ? " is-dim" : ""}`;
            const img = document.createElement("img");
            img.className = "spectate-draft-bust";
            img.alt = def.nameZh;
            applyCharacterBustImage(img, def.id);
            const info = document.createElement("div");
            info.className = "spectate-draft-opt-meta";
            const title = document.createElement("strong");
            title.textContent = `${def.cardCode} ${def.nameZh}`;
            const skill = document.createElement("small");
            skill.textContent = def.skillNameZh;
            info.append(title, skill);
            item.append(img, info);
            if (picked === charId) {
              const tagEl = document.createElement("span");
              tagEl.className = "spectate-draft-badge";
              tagEl.textContent = "出战";
              item.append(tagEl);
            }
            optList.append(item);
          }

          col.append(head, optList);
          return col;
        }),
      );
      return;
    }

    this.heroDraftGrid.classList.remove("is-spectate-draft");
    this.heroDraftTitleEl.textContent = "随机三选一";
    this.heroDraftActions.hidden = false;

    const myOptions = snapshot.myDraftOptions.filter((id): id is PlayableCharacterId => isPlayableCharacterId(id));
    const myLocked = snapshot.myDraftPick && isPlayableCharacterId(snapshot.myDraftPick) ? snapshot.myDraftPick : null;
    if (myLocked) {
      this.selectedDraftHero = myLocked;
    } else if (this.selectedDraftHero && !myOptions.includes(this.selectedDraftHero)) {
      this.selectedDraftHero = null;
    }

    const draftKey = `${snapshot.roundNumber}:${myOptions.join(",")}`;
    if (draftKey !== this.lastDraftKey) {
      this.lastDraftKey = draftKey;
      this.heroDraftGrid.replaceChildren(
        ...myOptions.map((charId) => {
          const def = getCharacterDefinition(charId);
          const card = document.createElement("button");
          card.type = "button";
          card.className = "hero-intro-card hero-draft-card";
          card.dataset.draftHero = def.id;
          card.setAttribute("aria-pressed", "false");

          const head = document.createElement("div");
          head.className = "hero-intro-card-head";
          const img = document.createElement("img");
          img.className = "hero-intro-bust";
          img.alt = def.nameZh;
          applyCharacterBustImage(img, def.id);
          const meta = document.createElement("div");
          meta.className = "hero-intro-meta";
          const seatLine = document.createElement("span");
          seatLine.className = "hero-intro-seat";
          seatLine.textContent = def.cardCode;
          const nameLine = document.createElement("strong");
          nameLine.className = "hero-intro-name";
          nameLine.textContent = def.nameZh;
          meta.append(seatLine, nameLine);

          const statusPill = document.createElement("span");
          statusPill.className = "hero-draft-pick-pill";
          statusPill.textContent = "候选";

          head.append(img, meta, statusPill);

          const skillRow = document.createElement("div");
          skillRow.className = "hero-intro-skill-row";
          const skillName = document.createElement("span");
          skillName.className = "hero-intro-skill-name";
          skillName.textContent = def.skillNameZh;
          const skillType = document.createElement("span");
          skillType.className = "hero-intro-skill-type";
          skillType.textContent = def.skillType === "active" ? "主动" : "被动";
          skillRow.append(skillName, skillType);

          const desc = document.createElement("p");
          desc.className = "hero-intro-desc";
          desc.textContent = this.shortSkill(def.id);

          card.append(head, skillRow, desc);
          card.addEventListener("click", () => {
            if (!this.snapshot || this.snapshot.phase !== "hero_draft" || this.snapshot.myDraftPick !== null) {
              return;
            }
            if (this.selectedDraftHero === def.id) {
              PaperSound.play("ui_tap");
              this.confirmHeroDraft();
              return;
            }
            this.selectedDraftHero = def.id;
            PaperSound.play("card_select", { selectedCount: 1, seat: "player" });
            this.syncHeroDraftSelectionUI(this.snapshot);
          });
          return card;
        }),
      );
    }

    this.syncHeroDraftSelectionUI(snapshot);
  }

  private syncHeroDraftSelectionUI(snapshot: PlayerViewState): void {
    const pickedCount = snapshot.draftPicked.filter(Boolean).length;
    const myLocked = snapshot.myDraftPick;
    const activeId = myLocked ?? this.selectedDraftHero;

    for (const btn of this.heroDraftGrid.querySelectorAll<HTMLButtonElement>(".hero-draft-card")) {
      const id = btn.dataset.draftHero ?? "";
      const isSelected = id === activeId;
      btn.classList.toggle("is-self", isSelected);
      btn.classList.toggle("is-selected", isSelected);
      btn.classList.toggle("is-locked", Boolean(myLocked && isSelected));
      btn.classList.toggle("is-dim", Boolean(myLocked && !isSelected));
      btn.disabled = Boolean(myLocked);
      btn.setAttribute("aria-pressed", String(isSelected));
      const pill = btn.querySelector<HTMLElement>(".hero-draft-pick-pill");
      if (pill) {
        pill.textContent = myLocked ? (isSelected ? "已锁定" : "未选") : isSelected ? "已选中" : "候选";
      }
    }

    if (myLocked) {
      const def = getCharacterDefinition(myLocked);
      this.heroDraftConfirmBtn.disabled = true;
      this.heroDraftBtnLabel.textContent = `已锁定 ${def.nameZh} · 等待 (${pickedCount}/3)`;
    } else if (this.selectedDraftHero) {
      const def = getCharacterDefinition(this.selectedDraftHero);
      this.heroDraftConfirmBtn.disabled = false;
      this.heroDraftBtnLabel.textContent = `锁定出战 · ${def.nameZh}`;
    } else {
      this.heroDraftConfirmBtn.disabled = true;
      this.heroDraftBtnLabel.textContent = "点击角色选择出战";
    }
  }

  private confirmHeroDraft(): void {
    if (
      !this.snapshot ||
      this.snapshot.phase !== "hero_draft" ||
      this.snapshot.myDraftPick !== null ||
      !this.selectedDraftHero
    ) {
      return;
    }
    void this.dispatchAction({
      type: "pick_draft_hero",
      characterId: this.selectedDraftHero,
    });
  }

  private renderHeroIntro(snapshot: PlayerViewState): void {
    const rel = getRelativeSeats(snapshot.viewerSeat);
    const entries: ReadonlyArray<{ readonly seat: SeatIndex; readonly tag: string; readonly isSelf: boolean }> = [
      { seat: rel.left, tag: "左家", isSelf: false },
      { seat: rel.self, tag: "我方", isSelf: true },
      { seat: rel.right, tag: "右家", isSelf: false },
    ];

    const confirmedCount = snapshot.introConfirmed.filter(Boolean).length;
    const myConfirmed = snapshot.introConfirmed[snapshot.viewerSeat];

    this.heroIntroRoundEl.textContent = roundLabel(snapshot);
    this.heroIntroGrid.replaceChildren(
      ...entries.map(({ seat, tag, isSelf }) => {
        const seatView = snapshot.seats[seat];
        const def = getCharacterDefinition(seatView.characterId);
        const ready = snapshot.introConfirmed[seat];
        const card = document.createElement("article");
        card.className = `hero-intro-card${isSelf ? " is-self" : ""}`;

        const head = document.createElement("div");
        head.className = "hero-intro-card-head";
        const img = document.createElement("img");
        img.className = "hero-intro-bust";
        img.alt = def.nameZh;
        applyCharacterBustImage(img, def.id);
        const meta = document.createElement("div");
        meta.className = "hero-intro-meta";
        const seatLine = document.createElement("span");
        seatLine.className = "hero-intro-seat";
        const seatTag =
          isSelf && seatView.name && seatView.name !== "我方"
            ? seatView.name
            : !isSelf && !seatView.isAI && seatView.name
              ? `${tag} · ${seatView.name}`
              : tag;
        seatLine.textContent = `${seatTag} · ${def.cardCode}`;
        const nameLine = document.createElement("strong");
        nameLine.className = "hero-intro-name";
        nameLine.textContent = def.nameZh;
        meta.append(seatLine, nameLine);

        const statusPill = document.createElement("span");
        statusPill.className = `hero-intro-status${ready ? " is-ready" : ""}`;
        statusPill.textContent = ready ? "已确认" : "阅读中…";

        head.append(img, meta, statusPill);

        const skillRow = document.createElement("div");
        skillRow.className = "hero-intro-skill-row";
        const skillName = document.createElement("span");
        skillName.className = "hero-intro-skill-name";
        skillName.textContent = def.skillNameZh;
        const skillType = document.createElement("span");
        skillType.className = "hero-intro-skill-type";
        skillType.textContent = def.skillType === "active" ? "主动" : "被动";
        skillRow.append(skillName, skillType);

        const desc = document.createElement("p");
        desc.className = "hero-intro-desc";
        desc.textContent = this.shortSkill(def.id);

        card.append(head, skillRow, desc);
        return card;
      }),
    );

    this.heroIntroActive = true;
    this.heroIntroPanel.hidden = false;
    this.app.dataset.intro = "1";

    if (this.spectateMode) {
      this.heroIntroContinueBtn.disabled = true;
      this.heroIntroBtnLabel.textContent = `等待确认 (${confirmedCount}/3)`;
    } else if (myConfirmed) {
      this.heroIntroContinueBtn.disabled = true;
      this.heroIntroBtnLabel.textContent = `已确认 · 等待 (${confirmedCount}/3)`;
    } else {
      this.heroIntroContinueBtn.disabled = false;
      this.heroIntroBtnLabel.textContent = "准备";
    }
  }

  private confirmHeroIntro(): void {
    if (!this.snapshot || this.snapshot.phase !== "hero_intro") {
      this.dismissHeroIntro();
      return;
    }
    if (this.spectateMode || this.snapshot.introConfirmed[this.snapshot.viewerSeat]) return;
    void this.dispatchAction({ type: "confirm_intro" });
  }

  private dismissHeroIntro(): void {
    this.heroIntroActive = false;
    this.heroIntroPanel.hidden = true;
    delete this.app.dataset.intro;
  }

  private renderMatchResult(snapshot: PlayerViewState, roomInfo: SessionRoomInfo): void {
    if (!this.match) return;
    const { wins, delta } = tally(this.match.rounds);
    const humanSeats = snapshot.seats.filter(s => !s.isAI && s.connected);
    const summary = queryRequired<HTMLElement>("#match-summary");
    summary.hidden = false;
    summary.textContent = `${this.match.complete ? "全场结束" : "本场累计"} · ${wins} 胜 ${this.match.rounds.length - wins} 负 · ${signedChips(delta)} 筹码`;
    this.rematchBtn.hidden = this.match.complete && roomInfo.mode === "online";
    this.rematchBtn.disabled = false;
    if (this.match.complete) {
      this.rematchBtnLabel.textContent = "再来一把";
    } else if (roomInfo.mode === "online" && humanSeats.length > 1) {
      const readyHumans = humanSeats.filter((s) => s.ready).length;
      this.rematchBtn.disabled = snapshot.seats[snapshot.viewerSeat].ready;
      this.rematchBtnLabel.textContent = `${this.rematchBtn.disabled ? "已准备" : "准备下一轮"} (${readyHumans}/${humanSeats.length})`;
    } else {
      this.rematchBtnLabel.textContent = "下一轮";
    }
    this.rematchBtn.title = this.rematchBtnLabel.textContent;
    this.rematchBtn.setAttribute("aria-label", this.rematchBtnLabel.textContent);
  }

  private cancelCharlesSwitch(): void {
    this.charlesSwitchMode = false;
    this.lastDecreeKey = "";
    if (this.snapshot && this.roomInfo) {
      this.syncHUD(this.snapshot, this.roomInfo);
    }
  }

  private pickBestWildDraft(
    selectedCards: readonly Card[],
    normalSelected: readonly Card[],
    snapshot: PlayerViewState,
  ): { cardId: CardId; asRank: NormalCardRank | null } {
    for (const c of normalSelected) {
      const ranks = findValidJokerRedWildRanks(selectedCards, c.id, snapshot);
      if (ranks.length > 0) {
        return { cardId: c.id, asRank: ranks[0]! };
      }
    }
    return { cardId: normalSelected[0]!.id, asRank: null };
  }

  private handleWildDraftHandCardTap(card: AnimatedCard): void {
    if (!this.snapshot || !this.wildDraft) return;
    if (this.selectedIds.has(card.id)) {
      if (card.card.suit === "JOKER") {
        this.toggleHandCardSelection(card.id, false);
        this.showToast("大小王不可伪装变身，已取消选中", 1500);
        return;
      }
      if (this.wildDraft.cardId === card.id) {
        this.toggleHandCardSelection(card.id, false);
        return;
      }
      // Directly switch which selected normal card is disguised
      this.wildDraft = { cardId: card.id, asRank: null };
      PaperSound.play("card_select", { selectedCount: 1, seat: "player" });
      return;
    }
    // Tap an unselected hand card to include it in the combo
    this.toggleHandCardSelection(card.id, true);
    if (!this.wildDraft.asRank) {
      const selectedCards = this.getSelectedCards(this.snapshot);
      const normalSelected = selectedCards.filter((c) => c.suit !== "JOKER");
      if (normalSelected.length > 0) {
        this.wildDraft = this.pickBestWildDraft(selectedCards, normalSelected, this.snapshot);
      }
    }
  }

  private openJokerRedWildDraft(): void {
    if (!this.snapshot) return;
    const selectedCards = this.getSelectedCards(this.snapshot);
    const normalSelected = selectedCards.filter((c) => c.suit !== "JOKER");
    if (normalSelected.length === 0) {
      this.showToast("请先选中要打出的牌（须含至少 1 张普通牌），再点「百变小丑」选择伪装点数", 2400);
      return;
    }
    this.wildDraft = this.pickBestWildDraft(selectedCards, normalSelected, this.snapshot);
    PaperSound.play("ui_tab");
    if (this.roomInfo) {
      this.syncHUD(this.snapshot, this.roomInfo);
    }
    this.layout();
  }

  private cancelJokerRedWildDraft(): void {
    this.wildDraft = null;
    if (this.snapshot && this.roomInfo) {
      this.syncHUD(this.snapshot, this.roomInfo);
    }
    this.layout();
  }

  private async confirmJokerRedWildPlay(): Promise<void> {
    if (!this.snapshot || !this.wildDraft || !this.wildDraft.asRank) return;
    const cardIds = this.snapshot.myHand
      .filter((c) => this.selectedIds.has(c.id))
      .map((c) => c.id);
    if (cardIds.length === 0) return;
    const wild = { cardId: this.wildDraft.cardId, asRank: this.wildDraft.asRank };
    this.wildDraft = null;
    await this.dispatchAction({
      type: "play_cards",
      cardIds,
      options: { jokerRedWild: wild },
    });
  }

  private startAlexandreHold(cards: readonly Card[]): void {
    this.clearAlexandreHold();
    this.alexandreHoldCards = cards.slice();
    const holdMs = Math.min(2800, this.vfx.scaleSkillMs(1550));
    this.alexandreHoldTimer = setTimeout(() => {
      this.alexandreHoldTimer = null;
      if (this.alexandreHoldCards.length === 0) return;
      this.alexandreHoldCards = [];
      if (this.snapshot && this.snapshot.tableCards.length === 0) {
        this.reconcileCardZones(this.snapshot);
        this.syncPlayOriginBadge(this.snapshot);
      }
    }, holdMs);
  }

  private clearAlexandreHold(): void {
    if (this.alexandreHoldTimer !== null) {
      clearTimeout(this.alexandreHoldTimer);
      this.alexandreHoldTimer = null;
    }
    this.alexandreHoldCards = [];
  }

  private isMyDecreeSetup(): boolean {
    return (
      this.snapshot?.phase === "decree_setup" &&
      this.snapshot.currentSeat === this.snapshot.viewerSeat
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
      PaperSound.play("card_deselect", { selectedCount: this.trapDraftIds.size + 1 });
      return;
    }
    if (this.trapDraftIds.size >= 2) {
      this.showToast("最多只能标记 2 张陷阱牌", 1400);
      return;
    }
    this.trapDraftIds.add(id);
    PaperSound.play("card_select", { selectedCount: this.trapDraftIds.size });
  }

  private async confirmTrapSetup(skip: boolean): Promise<void> {
    if (!this.isMyTrapSetup()) return;
    const cardIds = skip ? [] : [...this.trapDraftIds];
    this.trapDraftIds.clear();
    await this.dispatchAction({ type: "confirm_traps", cardIds });
  }

  private async confirmRachelPick(skip = false): Promise<void> {
    if (!skip && this.rachelDraftIds.size === 0) return;
    const cardIds = skip ? [] : [...this.rachelDraftIds];
    this.rachelDraftIds.clear();
    await this.dispatchAction({ type: "rachel_pick", cardIds });
  }

  private toggleHectorBurnCard(id: string): void {
    if (!this.hectorBurnMode) return;
    if (this.selectedIds.has(id)) {
      this.showToast("这张牌已选为主牌，请点击其他废牌来焚毁", 1300);
      return;
    }
    if (this.hectorBurnIds.has(id)) {
      this.hectorBurnIds.delete(id);
      PaperSound.play("card_deselect", { selectedCount: this.hectorBurnIds.size + 1 });
      return;
    }
    if (this.hectorBurnIds.size >= 2) {
      this.showToast("每次焚稿最多明弃 2 张废牌", 1300);
      return;
    }
    this.hectorBurnIds.add(id);
    PaperSound.play("card_select", { selectedCount: this.hectorBurnIds.size });
  }

  private cancelHectorBurn(): void {
    this.hectorBurnMode = false;
    this.hectorBurnIds.clear();
    this.layout();
  }

  private async confirmHectorPlay(): Promise<void> {
    if (!this.snapshot || !this.hectorBurnMode || this.hectorBurnIds.size === 0) return;
    const cardIds = this.snapshot.myHand
      .filter((c) => this.selectedIds.has(c.id))
      .map((c) => c.id);
    const hectorBurnCardIds = [...this.hectorBurnIds];
    this.hectorBurnMode = false;
    this.hectorBurnIds.clear();
    await this.dispatchAction({
      type: "play_cards",
      cardIds,
      options: { hectorBurnCardIds },
    });
  }

  private openBluffDraft(): void {
    if (!this.snapshot) return;
    const cardIds = this.snapshot.myHand
      .filter((c) => this.selectedIds.has(c.id))
      .map((c) => c.id);
    if (cardIds.length < 1 || cardIds.length > 5) {
      this.showToast("请先选中 1–5 张要扣置打出的手牌", 1600);
      return;
    }
    if (cardIds.length >= this.snapshot.myHand.length) {
      this.showToast("暗牌至少须留 1 张手牌，不能直接扣置收尾", 1600);
      return;
    }

    const kindOptions = bluffKindOptionsForCount(cardIds.length);
    let kindIdx = 0;
    let mainRank = 14; // default A

    const tc = getActiveBeatTarget(this.snapshot, this.snapshot.viewerSeat);
    if (tc) {
      const matchIdx = kindOptions.indexOf(tc.kind);
      if (matchIdx >= 0) {
        kindIdx = matchIdx;
        const [minR, maxR] = bluffRankBoundsForKind(kindOptions[kindIdx]!);
        mainRank = this.snapshot.tableRuleState.revolutionActive
          ? Math.max(minR, tc.mainRank - 1)
          : Math.min(maxR, tc.mainRank + 1);
      } else if (kindOptions.includes("bomb")) {
        kindIdx = kindOptions.indexOf("bomb");
        mainRank = tc.bombTier === 1 ? Math.min(15, tc.mainRank + 1) : 14;
      } else if (kindOptions.includes("rocket")) {
        kindIdx = kindOptions.indexOf("rocket");
        mainRank = 17;
      }
    } else {
      const [minR, maxR] = bluffRankBoundsForKind(kindOptions[kindIdx]!);
      mainRank = Math.max(minR, Math.min(maxR, mainRank));
    }

    this.bluffDraft = { cardIds, kindOptions, kindIdx, mainRank };
    this.layout();
  }

  private cycleBluffKind(): void {
    if (!this.bluffDraft) return;
    this.bluffDraft.kindIdx = (this.bluffDraft.kindIdx + 1) % this.bluffDraft.kindOptions.length;
    const kind = this.bluffDraft.kindOptions[this.bluffDraft.kindIdx]!;
    const [minR, maxR] = bluffRankBoundsForKind(kind);
    this.bluffDraft.mainRank = Math.max(minR, Math.min(maxR, this.bluffDraft.mainRank));
    PaperSound.play("ui_tab");
    if (this.snapshot) this.syncInteractionControls(this.snapshot);
  }

  private stepBluffRank(delta: number): void {
    if (!this.bluffDraft) return;
    const kind = this.bluffDraft.kindOptions[this.bluffDraft.kindIdx]!;
    const [minR, maxR] = bluffRankBoundsForKind(kind);
    this.bluffDraft.mainRank = Math.max(minR, Math.min(maxR, this.bluffDraft.mainRank + delta));
    PaperSound.play("ui_tab");
    if (this.snapshot) this.syncInteractionControls(this.snapshot);
  }

  private buildCurrentBluffClaim(): BluffClaimInput | null {
    if (!this.bluffDraft) return null;
    const kind = this.bluffDraft.kindOptions[this.bluffDraft.kindIdx]!;
    const len = this.bluffDraft.cardIds.length;
    return {
      kind,
      mainRank: this.bluffDraft.mainRank,
      length: len,
      chainLength: kind === "straight" ? len : 1,
    };
  }

  private cancelBluffDraft(): void {
    this.bluffDraft = null;
    this.layout();
  }

  private async confirmBluffPlay(): Promise<void> {
    if (!this.bluffDraft) return;
    const claim = this.buildCurrentBluffClaim();
    if (!claim) return;
    const cardIds = this.bluffDraft.cardIds.slice();
    this.bluffDraft = null;
    await this.dispatchAction({
      type: "play_cards",
      cardIds,
      options: { bluffClaim: claim },
    });
  }

  private getSelectedCards(snapshot: PlayerViewState): Card[] {
    return snapshot.myHand.filter((c) => this.selectedIds.has(c.id));
  }

  private previewPlay(snapshot: PlayerViewState): { ok: boolean; message: string } | null {
    const cards = this.getSelectedCards(snapshot);
    if (!cards.length) return null;
    const myFx = snapshot.seats[snapshot.viewerSeat].statusEffects;
    const dyingSet = new Set(myFx.dayunTruck?.dyingCardIds ?? []);
    if (cards.some((c) => dyingSet.has(c.id))) {
      return { ok: false, message: "濒死手牌无法打出" };
    }
    // Under Fog of War: allow blind-clicking & playing ANY selected cards without leaking combo validity!
    if (myFx.fogOfWar !== null) {
      return { ok: true, message: `迷雾盲出 · 已选 ${cards.length} 张（不合法将浪费本回合）` };
    }
    const ctx = buildComboRuleContextFromView(snapshot);
    const rule = this.ogierRevolutionArmed ? { ...ctx, revolutionActive: !ctx.revolutionActive } : ctx;
    if (rule.mandatoryCardIds?.some(id => !this.selectedIds.has(id))) {
      return { ok: false, message: "请选中全部拼贴牌" };
    }
    const target = getActiveBeatTarget(snapshot, snapshot.viewerSeat);
    const playableHand = getPlayableHandCards(snapshot.myHand, myFx.dayunTruck?.dyingCardIds);

    if (snapshot.unoState !== null) {
      const unoRes = validateUnoPlay(cards, {
        tableCards: snapshot.tableCards,
        tableCombo: snapshot.tableCombo,
        beatTarget: target,
        unoState: snapshot.unoState,
        ruleCtx: rule,
      });
      if (!unoRes.ok) {
        return { ok: false, message: unoRes.message };
      }
      if (unoRes.mode === "uno_action") {
        const nextDraw =
          unoRes.action === "draw2"
            ? snapshot.unoState.pendingDraw + 2
            : unoRes.action === "draw4"
              ? snapshot.unoState.pendingDraw + 4
              : 0;
        const extra =
          unoRes.action === "draw4"
            ? `（累计 +${nextDraw} · 点上方花色指定颜色打出）`
            : nextDraw > 0
              ? `（累计 +${nextDraw}）`
              : unoRes.action === "reverse"
                ? "（反转方向）"
                : "（跳过下家）";
        return { ok: true, message: `UNO 功能牌：${unoRes.card.label}${extra}` };
      }
      if (unoRes.mode === "uno_pure") {
        const suffix = unoRes.extracted
          ? `（提取目标：${formatComboLabel(unoRes.combo)}）`
          : `：${formatComboLabel(unoRes.combo)}`;
        return { ok: true, message: `UNO 规则出牌${suffix}` };
      }
      if (unoRes.passesPenaltyBomb) {
        return {
          ok: true,
          message: `炸弹传牌：${formatComboLabel(unoRes.combo)}（+${snapshot.unoState.pendingDraw} 传给下家）`,
        };
      }
      if (unoRes.cancelsReverse) {
        return { ok: true, message: `炸弹反制：${formatComboLabel(unoRes.combo)}（取消反转）` };
      }
      return { ok: true, message: `斗地主出牌：${formatComboLabel(unoRes.combo)}` };
    }

    const combo = analyzeCombo(cards, rule);
    if (!combo) return { ok: false, message: cards.length === 2 ? "这两张不能一起出" : "这些牌不能一起出" };
    if (target) {
      if (!canBeat(combo, target, rule)) return { ok: false, message: `要大过${formatComboLabel(target)}` };
      const check = checkTableRuleConstraints(cards, combo, false, rule);
      if (!check.ok) return { ok: false, message: check.message };
      const dr = snapshot.doubleReceive;
      const skill = snapshot.seats[snapshot.viewerSeat].skillState;
      if (dr?.completed === 0 && dr.targetSeat === snapshot.viewerSeat && !combo.bombTier &&
          !(skill.kind === "alexandre" && skill.triggersLeft > 0 && checkAlexandreSacredCut(cards) !== null)) {
        const rest = playableHand.filter(card => !this.selectedIds.has(card.id));
        if (rest.length && !hasAnyBeatingMove(rest, dr.baseCombo, rule)) {
          return { ok: false, message: "双接还需留一手能压过的牌" };
        }
      }
    } else if (rule.forbidSingleLead && combo.kind === "single" &&
        generateLegalMoves(playableHand, null, { ruleCtx: { ...rule, forbidSingleLead: false }, maxMoves: 60 })
          .some(move => move.length > 1)) {
      return { ok: false, message: "圣数斩墩后不能先出单张" };
    }
    const suffix = this.ogierRevolutionArmed ? (ctx.revolutionActive ? "（恢复牌序）" : "（革命）") : "";
    return { ok: true, message: `准备打出：${formatComboLabel(combo)}${suffix}` };
  }

  private getSelectedPlayableDraw4(snapshot: PlayerViewState): Card | null {
    if (
      this.spectateMode ||
      snapshot.phase !== "turn_play" ||
      snapshot.currentSeat !== snapshot.viewerSeat ||
      snapshot.unoState === null ||
      snapshot.myHand.length <= 1 ||
      this.selectedIds.size !== 1
    ) {
      return null;
    }
    const onlyId = [...this.selectedIds][0];
    const card = snapshot.myHand.find((c) => c.id === onlyId);
    if (!card || card.unoAction !== "draw4") return null;
    const myFx = snapshot.seats[snapshot.viewerSeat].statusEffects;
    if (myFx.dayunTruck?.dyingCardIds.includes(card.id)) return null;
    const ctx = buildComboRuleContextFromView(snapshot);
    const target = getActiveBeatTarget(snapshot, snapshot.viewerSeat);
    const check = validateUnoPlay([card], {
      tableCards: snapshot.tableCards,
      tableCombo: snapshot.tableCombo,
      beatTarget: target,
      unoState: snapshot.unoState,
      ruleCtx: ctx,
    });
    return check.ok && check.mode === "uno_action" && check.action === "draw4" ? card : null;
  }

  private async playDraw4WithColor(chosenColor: ConcreteUnoColor): Promise<void> {
    if (!this.snapshot) return;
    const draw4 = this.getSelectedPlayableDraw4(this.snapshot);
    if (!draw4) return;
    const options = {
      ...(this.ogierRevolutionArmed ? { ogierRevolution: true } : {}),
      unoChosenColor: chosenColor,
    };
    const prevRev = this.ogierRevolutionArmed;
    this.ogierRevolutionArmed = false;
    const res = await this.session?.dispatch({
      type: "play_cards",
      cardIds: [draw4.id],
      options,
    });
    if (res && !res.ok) {
      this.ogierRevolutionArmed = prevRev;
      this.syncHUD(this.snapshot, this.roomInfo!);
      PaperSound.play("ui_invalid");
    }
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
      PaperSound.play("ui_invalid");
      return;
    }

    if (queryRequired<HTMLButtonElement>(".action-play").disabled) {
      PaperSound.play("ui_invalid");
      return;
    }

    if (this.getSelectedPlayableDraw4(this.snapshot) !== null) {
      this.popElement(this.unoColorBar);
      this.showToast("请点选上方花色（红♥ / 黄♦ / 蓝♠ / 绿♣）以打出黑 +4", 2400);
      const rec =
        this.unoColorChoicesEl.querySelector<HTMLButtonElement>(".uno-color-btn.is-recommended") ??
        this.unoColorChoicesEl.querySelector<HTMLButtonElement>(".uno-color-btn");
      rec?.focus({ preventScroll: true });
      PaperSound.play("ui_tap");
      return;
    }
    const options = this.ogierRevolutionArmed ? { ogierRevolution: true } : undefined;

    const prevRev = this.ogierRevolutionArmed;
    this.ogierRevolutionArmed = false;

    const res = await this.session?.dispatch({ type: "play_cards", cardIds, options });
    if (res && !res.ok) {
      this.ogierRevolutionArmed = prevRev;
      this.syncHUD(this.snapshot, this.roomInfo!);
      PaperSound.play("ui_invalid");
    }
  }

  private onHintClick(): void {
    if (!this.snapshot || this.snapshot.phase !== "turn_play") return;
    if (this.snapshot.currentSeat !== this.snapshot.viewerSeat) return;
    const guide = this.roomInfo?.tutorialGuide;
    if (guide && !guide.waitingForAI && !guide.completed) {
      if (guide.expectedAction === "pass") {
        PaperSound.play("ui_tap");
        this.showToast("本步教学请点击右下角高亮的「过牌 +1」", 2200);
        return;
      }
      if (guide.targetCardIds.length > 0) {
        this.selectTutorialTargetCards();
        return;
      }
    }
    if (this.snapshot.myHintLocked) {
      PaperSound.play("ui_invalid");
      this.showToast("提示键已被道具扣除，本回合无法使用提示！", 2000);
      return;
    }

    const myFx = this.snapshot.seats[this.snapshot.viewerSeat].statusEffects;
    const playableHand = getPlayableHandCards(this.snapshot.myHand, myFx.dayunTruck?.dyingCardIds);
    if (playableHand.length === 0) {
      PaperSound.play("ui_invalid");
      this.showToast("当前所有手牌均处于濒死状态，请点击过牌跳过", 2200);
      return;
    }

    const baseCtx = buildComboRuleContextFromView(this.snapshot);
    const ruleCtx = {
      ...baseCtx,
      revolutionActive: this.ogierRevolutionArmed
        ? !baseCtx.revolutionActive
        : baseCtx.revolutionActive,
    };

    const beatTarget = getActiveBeatTarget(this.snapshot, this.snapshot.viewerSeat);
    const stateKey = [
      playableHand.map((c) => c.id).join(","),
      this.snapshot.tableCards.map((c) => c.id).join(","),
      beatTarget ? `${beatTarget.kind}:${beatTarget.mainRank}:${beatTarget.length}` : "LEAD",
      this.snapshot.unoState
        ? `U${this.snapshot.unoState.pendingDraw}:${this.snapshot.unoState.pendingDrawKind ?? ""}:${this.snapshot.unoState.tableActionCard ?? ""}:${this.snapshot.unoState.tableActionColor ?? ""}`
        : "STD",
      ruleCtx.revolutionActive ? "R1" : "R0",
      ruleCtx.lockedColorPattern ?? "N",
    ].join("|");

    if (stateKey !== this.hintStateKey) {
      this.hintStateKey = stateKey;
      this.hintCursor = 0;
    }

    const dr = this.snapshot.doubleReceive;
    const isDoubleReceiveFirst =
      dr !== null && dr.targetSeat === this.snapshot.viewerSeat && dr.completed === 0;
    const mySkill = this.snapshot.seats[this.snapshot.viewerSeat].skillState;
    const isLead = isUnoTableEmpty(this.snapshot.tableCards, this.snapshot.tableCombo, this.snapshot.unoState);
    const rev = ruleCtx.revolutionActive ?? false;

    if (this.snapshot.unoState !== null) {
      const unoCtx = {
        tableCards: this.snapshot.tableCards,
        tableCombo: this.snapshot.tableCombo,
        beatTarget,
        unoState: this.snapshot.unoState,
        ruleCtx,
      };
      const unoMoves = generateUnoLegalMoves(playableHand, unoCtx, 96);
      if (unoMoves.length === 0) {
        this.selectedIds.clear();
        this.layout();
        PaperSound.play("ui_invalid");
        this.showToast(
          this.snapshot.unoState.pendingDraw > 0
            ? `无可接牌，请点「领罚 +${this.snapshot.unoState.pendingDraw}」`
            : "当前无合法可出牌，请点「过牌 +1」抽一张 UNO 牌",
          2400,
        );
        return;
      }
      unoMoves.sort((a, b) => {
        const va = validateUnoPlay(a, unoCtx);
        const vb = validateUnoPlay(b, unoCtx);
        const tier = (v: ReturnType<typeof validateUnoPlay>): number => {
          if (!v.ok) return 99;
          if (v.mode === "uno_pure") return 0;
          if (v.mode === "ddz") return v.combo.bombTier >= 1 ? 3 + v.combo.bombTier : 1;
          return 2;
        };
        const ta = tier(va);
        const tb = tier(vb);
        if (ta !== tb) return ta - tb;
        return a.length - b.length;
      });
      const chosenUno = myFx.fogOfWar ? unoMoves[0]! : unoMoves[this.hintCursor % unoMoves.length]!;
      if (!myFx.fogOfWar) this.hintCursor = (this.hintCursor + 1) % unoMoves.length;
      else this.showToast("迷雾首次提示已选中一组可出牌，成功出牌后提示键将被扣除！", 2600);
      this.selectedIds = new Set(chosenUno.map((c) => c.id));
      PaperSound.play("card_select", { selectedCount: this.selectedIds.size });
      this.layout();
      return;
    }

    const rawMoves = generateLegalMoves(playableHand, beatTarget, {
      maxMoves: 96,
      ruleCtx,
    });

    const scored = rawMoves
      .map((move) => ({ move, combo: analyzeCombo(move, ruleCtx) }))
      .filter((x): x is { move: Card[]; combo: NonNullable<ReturnType<typeof analyzeCombo>> } => {
        if (x.combo === null) return false;
        if (!isDoubleReceiveFirst || !dr || x.combo.bombTier >= 1) return true;
        const moveSet = new Set(x.move.map((c) => c.id));
        const rem = playableHand.filter((c) => !moveSet.has(c.id));
        if (rem.length === 0) return true;
        if (mySkill.kind === "alexandre" && mySkill.triggersLeft > 0 && checkAlexandreSacredCut(x.move) !== null) {
          return true;
        }
        return hasAnyBeatingMove(rem, dr.baseCombo, ruleCtx);
      });

    if (scored.length === 0) {
      this.selectedIds.clear();
      this.layout();
      PaperSound.play("ui_invalid");
      this.showToast(
        isDoubleReceiveFirst
          ? "当前手牌无法完成拉海尔双接（缺少第 2 手或炸弹），可点击「过牌」"
          : "压不过，点「过牌」。",
        2400,
      );
      return;
    }

    scored.sort((a, b) => {
      // Keep bombs & rockets toward the end so hints suggest economical plays first
      if (a.combo.bombTier !== b.combo.bombTier) return a.combo.bombTier - b.combo.bombTier;
      if (isLead) {
        // On lead: prefer multi-card non-bomb combos slightly before singles, smaller rank first
        const aMulti = a.move.length >= 2 ? 0 : 1;
        const bMulti = b.move.length >= 2 ? 0 : 1;
        if (aMulti !== bMulti) return aMulti - bMulti;
        if (a.move.length !== b.move.length) return b.move.length - a.move.length;
      }
      const ra = effectiveCompareRank(a.combo.mainRank, rev);
      const rb = effectiveCompareRank(b.combo.mainRank, rev);
      if (ra !== rb) return ra - rb;
      return a.move.length - b.move.length;
    });

    // Under Fog of War (before 1st successful play), only highlight 1 suggested combo without cycling through all cards
    const chosen = myFx.fogOfWar ? scored[0] : scored[this.hintCursor % scored.length];
    if (!chosen) return;
    if (!myFx.fogOfWar) {
      this.hintCursor = (this.hintCursor + 1) % scored.length;
    } else {
      this.showToast("迷雾首次提示已选中一组可出牌，成功出牌后提示键将被扣除！", 2600);
    }

    this.selectedIds = new Set(chosen.move.map((c) => c.id));
    PaperSound.play("card_select", { selectedCount: this.selectedIds.size });
    this.layout();
  }

  private resetSurrenderConfirm(): void {
    this.surrenderConfirmUntil = 0;
    if (this.surrenderResetTimer !== null) {
      clearTimeout(this.surrenderResetTimer);
      this.surrenderResetTimer = null;
    }
    this.surrenderBtn.classList.remove("is-confirming");
    this.surrenderBtn.textContent = "投降";
  }

  private onSurrenderClick(): void {
    if (!this.snapshot || this.snapshot.landlordSeat === null) return;
    const now = Date.now();
    if (now > this.surrenderConfirmUntil) {
      this.surrenderConfirmUntil = now + 3500;
      this.surrenderBtn.classList.add("is-confirming");
      this.surrenderBtn.textContent = "确认投降?";
      PaperSound.play("ui_warn");
      this.showToast("再次点击「确认投降?」将立即认输并按当前余牌结算", 3200);
      if (this.surrenderResetTimer !== null) clearTimeout(this.surrenderResetTimer);
      this.surrenderResetTimer = setTimeout(() => this.resetSurrenderConfirm(), 3600);
      return;
    }
    this.resetSurrenderConfirm();
    void this.dispatchAction({ type: "surrender" });
  }

  private toggleHeroInspector(side: RelativeSeatKey): void {
    if (!this.snapshot) return;
    if (this.inspectedSeat === side) {
      this.closeHeroInspector();
      return;
    }
    this.inspectedSeat = side;
    PaperSound.play("ui_tap", { seat: side });
    this.renderHeroInspector();
  }

  private closeHeroInspector(): void {
    this.inspectedSeat = null;
    this.heroInspectorEl.hidden = true;
  }

  private throwPropAtSeat(targetSeat: SeatIndex, prop: TablePropKind): void {
    if (this.spectateMode || !this.snapshot || this.snapshot.phase === "character_select") return;
    const now = Date.now();
    if (now - this.lastPropThrowAt < 650) return;

    const stock = this.snapshot.myItemInventory[prop] ?? 0;
    const cost = TABLE_PROP_COSTS[prop];
    const availableScore = this.home ? this.home.balance : this.snapshot.seats[this.snapshot.viewerSeat].score;
    if (stock <= 0 && cost > 0 && availableScore < cost) {
      PaperSound.play("ui_invalid");
      this.showToast(`筹码不足，需 ${cost} 筹码`, 1800);
      return;
    }

    this.lastPropThrowAt = now;
    this.closeHeroInspector();
    this.closeTableItemBag();
    void this.dispatchAction({ type: "throw_prop", targetSeat, prop });
  }

  private throwPropAtInspected(prop: TablePropKind): void {
    if (this.spectateMode || !this.snapshot || !this.inspectedSeat || this.inspectedSeat === "player") return;
    const rel = getRelativeSeats(this.snapshot.viewerSeat);
    const targetSeat: SeatIndex = this.inspectedSeat === "left" ? rel.left : rel.right;
    this.throwPropAtSeat(targetSeat, prop);
  }

  private useTacticalItemAtSeat(targetSeat: SeatIndex, item: TacticalItemId): void {
    if (this.spectateMode || !this.snapshot) return;
    if (this.snapshot.phase !== "turn_play" && this.snapshot.phase !== "pending_resolve") {
      PaperSound.play("ui_invalid");
      this.showToast("出牌阶段开始后才能释放战术道具", 2000);
      return;
    }
    const now = Date.now();
    if (now - this.lastPropThrowAt < 650) return;

    const count = this.snapshot.myItemInventory[item] ?? 0;
    const def = TACTICAL_ITEM_DEFINITIONS[item];
    const buyIfEmpty = count <= 0;
    if (buyIfEmpty) {
      const dailyRemaining = this.home ? this.home.getDailyRemainingQuota(item) : def.dailyLimit;
      if (dailyRemaining <= 0) {
        PaperSound.play("ui_invalid");
        this.showToast(`${def.nameZh} 今日限购 ${def.dailyLimit} 个`, 2200);
        return;
      }
      const availableScore = this.home ? this.home.balance : this.snapshot.seats[this.snapshot.viewerSeat].score;
      if (availableScore < def.price) {
        PaperSound.play("ui_invalid");
        this.showToast(`筹码不足，直购 ${def.nameZh} 需 ${def.price.toLocaleString("zh-CN")} 筹码`, 2200);
        return;
      }
    }

    this.lastPropThrowAt = now;
    this.closeHeroInspector();
    this.closeTableItemBag();
    void this.dispatchAction({
      type: "use_tactical_item",
      targetSeat,
      item,
      ...(buyIfEmpty ? { buyIfEmpty: true } : {}),
    });
  }

  private toggleTableItemBag(): void {
    if (this.spectateMode || !this.snapshot || this.screen !== "table") return;
    if (!this.tableItemBagEl.hidden) {
      this.closeTableItemBag();
      return;
    }
    this.closeHeroInspector();
    this.renderTableItemBag();
    this.tableItemBagEl.hidden = false;
    this.itemBagBtn.classList.add("is-open");
    PaperSound.play("ui_tap");
  }

  private closeTableItemBag(): void {
    this.tableItemBagEl.hidden = true;
    this.itemBagBtn.classList.remove("is-open");
  }

  private renderTableItemBag(): void {
    if (!this.snapshot) return;
    const rel = getRelativeSeats(this.snapshot.viewerSeat);
    const inPlay = this.snapshot.phase === "turn_play" || this.snapshot.phase === "pending_resolve";
    const availableScore = this.home ? this.home.balance : this.snapshot.seats[this.snapshot.viewerSeat].score;
    this.tableItemBagHintEl.textContent = inPlay
      ? "有库存优先消耗库存，无库存也可扣筹码直购丢给对手"
      : "互动道具随时可用，战术道具在出牌阶段可用";

    const rows: HTMLElement[] = [];
    for (const id of SHOP_ITEM_IDS) {
      const def = SHOP_ITEM_DEFINITIONS[id];
      const count = this.snapshot.myItemInventory[id] ?? 0;
      const isTactical = def.category === "tactical";
      const dailyRemaining = isTactical
        ? this.home
          ? this.home.getDailyRemainingQuota(id as TacticalItemId)
          : (def.dailyLimit ?? 3)
        : null;
      const canDirectBuy =
        count === 0 &&
        (dailyRemaining === null || dailyRemaining > 0) &&
        (def.price === 0 || availableScore >= def.price);
      const canUse = (isTactical ? inPlay : this.snapshot.phase !== "character_select") && (count > 0 || canDirectBuy);

      const badgeText =
        count > 0
          ? `×${count}`
          : dailyRemaining === 0
            ? "今日已满"
            : def.price === 0
              ? "免费直丢"
              : availableScore >= def.price
                ? `直购 ${def.price.toLocaleString("zh-CN")}`
                : `需 ${def.price.toLocaleString("zh-CN")}`;
      const badgeClass = count > 0 ? "" : canDirectBuy ? "is-direct" : "is-zero";

      const row = document.createElement("div");
      row.className = `bag-item-row${!canUse ? " is-empty" : ""}`;
      row.innerHTML = `
        <svg class="bag-item-icon paper" aria-hidden="true"><use href="${SHOP_ITEM_ICON_SYMBOL[id]}"/></svg>
        <div class="bag-item-info">
          <strong>${def.nameZh}<em class="${badgeClass}">${badgeText}</em></strong>
          <small title="${def.summary}">${def.tagline}</small>
        </div>
        <div class="bag-item-targets">
          <button type="button" class="bag-target-btn" data-bag-target="left"${canUse ? "" : " disabled"}>左家</button>
          <button type="button" class="bag-target-btn" data-bag-target="right"${canUse ? "" : " disabled"}>右家</button>
        </div>
      `;
      row.querySelector<HTMLButtonElement>('[data-bag-target="left"]')?.addEventListener("click", () => {
        if (isTactical) this.useTacticalItemAtSeat(rel.left, id as TacticalItemId);
        else this.throwPropAtSeat(rel.left, id as TablePropKind);
      });
      row.querySelector<HTMLButtonElement>('[data-bag-target="right"]')?.addEventListener("click", () => {
        if (isTactical) this.useTacticalItemAtSeat(rel.right, id as TacticalItemId);
        else this.throwPropAtSeat(rel.right, id as TablePropKind);
      });
      rows.push(row);
    }
    this.tableItemBagListEl.replaceChildren(...rows);
  }

  private syncSeatDebuffBadges(side: RelativeSeatKey, seat: PlayerViewState["seats"][number]): void {
    const host = document.querySelector<HTMLElement>(`#${side}-debuffs`);
    if (!host) return;
    const fx = seat.statusEffects;
    const pills: Array<{ text: string; cls: string; title: string }> = [];
    if (fx.fogOfWar) {
      pills.push({
        text: `迷雾 ${fx.fogOfWar.turnsLeft}`,
        cls: "is-fog",
        title: `战争迷雾：剩余 ${fx.fogOfWar.turnsLeft} 回合`,
      });
    }
    if (fx.dayunTruck) {
      pills.push({
        text: `大运 ${fx.dayunTruck.turnsLeft}·${fx.dayunTruck.dyingCount}濒死`,
        cls: "is-dayun",
        title: `大运撞击：${fx.dayunTruck.dyingCount} 张手牌濒死，剩余 ${fx.dayunTruck.turnsLeft} 回合`,
      });
    }
    if (fx.zhangXuefeng) {
      pills.push({
        text: `张雪峰 ${fx.zhangXuefeng.turnsLeft}·10s`,
        cls: "is-zxf",
        title: `张雪峰：剩余 ${fx.zhangXuefeng.turnsLeft} 回合，10 秒必接，漏出即淘汰`,
      });
    }
    if (fx.troublemaker) {
      pills.push({
        text: `捣蛋 ${fx.troublemaker.turnsLeft}`,
        cls: "is-troublemaker",
        title: `捣蛋鬼：手牌随机打乱，剩余 ${fx.troublemaker.turnsLeft} 回合`,
      });
    }
    if (pills.length === 0) {
      host.hidden = true;
      if (host.childElementCount > 0) host.replaceChildren();
      return;
    }
    const key = pills.map((p) => p.text).join("|");
    if (host.dataset.key !== key) {
      host.dataset.key = key;
      host.replaceChildren(
        ...pills.map((p) => {
          const el = document.createElement("span");
          el.className = `seat-debuff-pill ${p.cls}`;
          el.textContent = p.text;
          el.title = p.title;
          return el;
        }),
      );
    }
    host.hidden = false;
  }

  private describeLiveSkillState(seat: PlayerViewState["seats"][number]): string {
    const sk = seat.skillState;
    switch (sk.kind) {
      case "lahire":
        return sk.awakened
          ? `当前状态：已觉醒（${sk.progress}/${sk.threshold}），出牌令接牌者须双接`
          : `当前状态：未觉醒，己方阵营已出 ${sk.progress}/${sk.threshold} 张`;
      case "caesar":
        return `当前状态：剩余 ${sk.charges}/${sk.maxCharges} 次发动 · 剩余 ${sk.quota}/${sk.maxQuota} 张削牌额度`;
      case "argine":
        return sk.awakened
          ? `当前状态：已觉醒，剩余 ${sk.chargesLeft}/${sk.maxCharges} 次复制字母牌`
          : `当前状态：待完成任务「${sk.mission?.label ?? "随机牌型"}」`;
      case "pallas":
        return !sk.setupDone
          ? "当前状态：开局待布伏"
          : `当前状态：开局暗置 ${sk.placedCount} 张伏兵 · 本局已触发 ${sk.triggeredCount} 次`;
      case "ogier":
        return `当前状态：剩余 ${sk.charges}/${sk.maxCharges} 次全局逆转革命`;
      case "lancelot":
        return sk.awakened
          ? "当前状态：已觉醒（无限次）· 出牌自动锁定全红/全黑/混色"
          : `当前状态：觉醒进度 ${sk.seenBlack ? "已出黑牌" : "待出黑牌"} / ${sk.seenRed ? "已出红牌" : "待出红牌"}`;
      case "alexandre":
        return `当前状态：剩余 ${sk.triggersLeft}/${sk.maxTriggers} 次圣数斩墩${sk.noSingleNextLead ? "（本手先手禁单张）" : ""}`;
      case "rachel":
        return `当前状态：剩余 ${sk.charges}/${sk.maxCharges} 次剪纸拼贴`;
      case "david":
        return "当前状态：常驻生效 · 顺子/连对/飞机皆可隔一跳格，常规牌型照常合法";
      case "hector":
        return `当前状态：剩余 ${sk.charges}/${sk.maxCharges} 次焚稿升阶`;
      case "joker_red":
        return `当前状态：剩余 ${sk.charges}/${sk.maxCharges} 次百变小丑（出牌时可将 1 张普通牌伪装为 3~2，不可凑炸弹）`;
      case "joker_black":
        return `当前状态：剩余 ${sk.charges}/${sk.maxCharges} 次薛定谔的明牌`;
      case "judith":
        return `当前状态：剩余 ${sk.chargesLeft}/${sk.maxCharges} 次带刺蔷薇（已触发 ${sk.triggersCount} 次）`;
      case "charles":
        return sk.chosenDecree
          ? `当前敕令：【${getCharlesDecreeInfo(sk.chosenDecree).label}】${getCharlesDecreeInfo(sk.chosenDecree).description}（剩余改敕 ${sk.switchesLeft}/${sk.maxSwitches} 次）`
          : "当前状态：开局待钦定全场敕令";
      default:
        return "当前状态：无特殊状态";
    }
  }

  private renderHeroInspector(): void {
    if (!this.snapshot || !this.inspectedSeat) return;
    const rel = getRelativeSeats(this.snapshot.viewerSeat);
    const absSeat: SeatIndex =
      this.inspectedSeat === "player" ? rel.self : this.inspectedSeat === "left" ? rel.left : rel.right;
    const seatView = this.snapshot.seats[absSeat];
    const def = getCharacterDefinition(seatView.characterId);

    const bustEl = queryRequired<HTMLImageElement>("#inspector-bust");
    applyCharacterBustImage(bustEl, seatView.characterId);
    const isPureUno = this.snapshot.ruleMode === "uno";
    queryRequired<HTMLElement>("#inspector-code").textContent = isPureUno ? "UNO" : def.cardCode;
    queryRequired<HTMLElement>("#inspector-name").textContent = isPureUno
      ? seatView.name
      : `${def.nameZh}（${seatView.name}）`;

    const roleEl = queryRequired<HTMLElement>("#inspector-role");
    const roleLabel =
      seatView.role === "landlord" ? "地主" : seatView.role === "farmer" ? "农民" : "待定";
    roleEl.textContent = roleLabel;
    roleEl.classList.toggle("is-landlord", seatView.role === "landlord");

    if (isPureUno) {
      queryRequired<HTMLElement>("#inspector-skill-name").textContent = "UNO 斗地主模式";
      queryRequired<HTMLElement>("#inspector-type").textContent = "无武将技能";
      queryRequired<HTMLElement>("#inspector-summary").textContent =
        "过牌必抽 1 张 UNO 牌；纯 UNO 牌按逐张同色/同数字压制，含扑克牌按斗地主规则压制；炸弹可顺位传递 +2/+4 惩罚或反制跳过与反转。";
      queryRequired<HTMLElement>("#inspector-live").textContent =
        `当前手牌 ${seatView.handCount} 张`;
    } else {
      queryRequired<HTMLElement>("#inspector-skill-name").textContent = def.skillNameZh;
      queryRequired<HTMLElement>("#inspector-type").textContent =
        def.skillType === "active" ? "主动技能" : "被动技能";
      queryRequired<HTMLElement>("#inspector-summary").textContent = def.summary;
      queryRequired<HTMLElement>("#inspector-live").textContent = this.describeLiveSkillState(seatView);
    }

    const propsWrap = queryRequired<HTMLElement>("#inspector-props");
    const canThrowProps =
      !this.spectateMode && this.inspectedSeat !== "player" && this.snapshot.phase !== "character_select";
    propsWrap.hidden = !canThrowProps;
    if (canThrowProps) {
      const availableScore = this.home ? this.home.balance : this.snapshot.seats[this.snapshot.viewerSeat].score;
      const eggQty = this.snapshot.myItemInventory.egg ?? 0;
      const capQty = this.snapshot.myItemInventory.cappuccino ?? 0;
      const eggCostEl = queryRequired<HTMLElement>("#inspector-egg-cost");
      eggCostEl.textContent = eggQty > 0 ? `库存 ×${eggQty}` : "免费直丢";

      const capBtn = queryRequired<HTMLButtonElement>("#btn-throw-cappuccino");
      const capCostEl = queryRequired<HTMLElement>("#inspector-cap-cost");
      const capCost = TABLE_PROP_COSTS.cappuccino;
      const canUseCap = capQty > 0 || availableScore >= capCost;
      capBtn.disabled = !canUseCap;
      capCostEl.textContent = capQty > 0 ? `库存 ×${capQty}` : `直买 ${capCost}`;
      capCostEl.classList.toggle("is-free", capQty > 0);
      capBtn.title =
        capQty > 0
          ? `消耗仓库库存，剩 ${capQty}`
          : canUseCap
            ? `扣 ${capCost} 筹码直买卡布奇诺`
            : `筹码不足，需 ${capCost} 筹码`;

      const inPlay = this.snapshot.phase === "turn_play" || this.snapshot.phase === "pending_resolve";
      const targetSeat: SeatIndex = this.inspectedSeat === "left" ? rel.left : rel.right;
      const btns: HTMLElement[] = [];
      for (const id of TACTICAL_ITEM_IDS) {
        const itemDef = TACTICAL_ITEM_DEFINITIONS[id];
        const qty = this.snapshot.myItemInventory[id] ?? 0;
        const dailyRemaining = this.home ? this.home.getDailyRemainingQuota(id) : itemDef.dailyLimit;
        const canDirectBuy = qty === 0 && dailyRemaining > 0 && availableScore >= itemDef.price;
        const canCast = inPlay && (qty > 0 || canDirectBuy);
        const subText =
          qty > 0
            ? `库存 ×${qty}`
            : dailyRemaining <= 0
              ? "今日已满"
              : availableScore >= itemDef.price
                ? `直购 ${itemDef.price.toLocaleString("zh-CN")}`
                : `需 ${itemDef.price.toLocaleString("zh-CN")}`;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `inspector-tactical-btn${canDirectBuy ? " is-direct-buy" : ""}`;
        btn.disabled = !canCast;
        btn.title = !inPlay
          ? `${itemDef.summary} · 出牌阶段可用`
          : qty > 0
            ? itemDef.summary
            : dailyRemaining <= 0
              ? `今日限购 ${itemDef.dailyLimit} 个已用完`
              : availableScore >= itemDef.price
                ? `${itemDef.summary} · 扣 ${itemDef.price.toLocaleString("zh-CN")} 筹码直购，今日剩 ${dailyRemaining}/${itemDef.dailyLimit}`
                : `筹码不足，需 ${itemDef.price.toLocaleString("zh-CN")} 筹码`;
        btn.innerHTML = `
          <svg class="paper" aria-hidden="true"><use href="${SHOP_ITEM_ICON_SYMBOL[id]}"/></svg>
          <span>
            <strong>${itemDef.nameZh}</strong>
            <small>${subText}</small>
          </span>
        `;
        btn.addEventListener("click", () => this.useTacticalItemAtSeat(targetSeat, id));
        btns.push(btn);
      }
      this.inspectorTacticalGridEl.replaceChildren(...btns);
    }

    this.heroInspectorEl.hidden = false;
  }

  private onTableCardClick(animated: AnimatedCard): void {
    if (!this.isMyCaesarWindow() || this.snapshot?.pendingResolve?.kind !== "caesar_cut") return;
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
    PaperSound.play("card_select", { selectedCount: this.cutTargetIds.size });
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
    const isMyTurn =
      this.snapshot.phase === "turn_play" && this.snapshot.currentSeat === this.snapshot.viewerSeat;
    const sk = selfSeat.skillState;

    const SKILL_TOAST_MS = 6000;

    switch (sk.kind) {
      case "lahire": {
        const gap = Math.max(0, sk.threshold - sk.progress);
        this.showToast(
          sk.awakened
            ? "♥J 狂热冲锋已觉醒 · 每次出牌令接牌者须连出两手（下家过则顺延下下家，炸弹可无视双接）"
            : `♥J 狂热冲锋 · 还需己方阵营累计出牌 ${gap} 张觉醒（觉醒后接牌者须双接，炸弹可破）`,
          SKILL_TOAST_MS,
        );
        return;
      }
      case "caesar":
        if (this.isMyCaesarWindow()) {
          if (this.cutTargetIds.size > 0) void this.confirmCaesarCut();
          else this.showToast("请直接点击场上的牌标记裁切，再点「确认剪牌」", SKILL_TOAST_MS);
        } else {
          this.showToast(
            `剩余 ${sk.charges} 次，共可剪 ${sk.quota} 张。出现削牌提示时，点桌牌再确认。`,
            SKILL_TOAST_MS,
          );
        }
        return;
      case "argine": {
        const mission = sk.mission?.label ?? "随机牌型";
        this.showToast(
          sk.awakened
            ? `♣Q 密文重铸已觉醒 · 剩余 ${sk.chargesLeft} 次，每次出牌复制 1 张已有 J/Q/K/A 入手`
            : `♣Q 密文任务：${mission} · 完成后觉醒获 6 次字母牌复制`,
          SKILL_TOAST_MS,
        );
        return;
      }
      case "pallas":
        if (this.isMyTrapSetup()) void this.confirmTrapSetup(false);
        else {
          this.showToast(
            `♠Q 智计伏兵 · 手中剩余 ${sk.trappedCardIds.length} 张陷阱牌（他人接含陷阱牌时，其出牌归你所有）`,
            SKILL_TOAST_MS,
          );
        }
        return;
      case "ogier": {
        if (sk.charges <= 0) {
          this.showToast("逆转革命次数已用尽", 3200);
          return;
        }
        const canRevoltNow =
          this.snapshot.phase === "turn_play" ||
          this.snapshot.phase === "pending_resolve" ||
          this.snapshot.phase === "decree_setup" ||
          this.snapshot.phase === "trap_setup";
        if (!canRevoltNow) {
          this.showToast(
            `♠J 逆转革命（剩 ${sk.charges} 次）· 牌局开打后任意时刻点击均可立即切换全局大小倒转！`,
            SKILL_TOAST_MS,
          );
          return;
        }
        PaperSound.play("ui_tab");
        void this.dispatchAction({ type: "ogier_revolution" });
        return;
      }
      case "lancelot": {
        const prog = `${sk.seenBlack ? "已出黑牌" : "待出黑牌"} / ${sk.seenRed ? "已出红牌" : "待出红牌"}`;
        this.showToast(
          sk.awakened
            ? "♣J 纹章同色已觉醒（无限次被动）· 你每次出牌，他人非炸弹接牌必须匹配相同红黑色型（全红/全黑/混色）"
            : `♣J 纹章同色（无限次被动）· 打出过黑牌与红牌即觉醒（一手含红黑直接觉醒）。当前进度：${prog}`,
          SKILL_TOAST_MS,
        );
        return;
      }
      case "alexandre":
        this.showToast(
          `♣K 圣数斩墩 · 剩余 ${sk.triggersLeft} 次：打出面值和为 3 的倍数（不含王）或含 8 的合法牌型即清桌连出（下手禁单张）`,
          SKILL_TOAST_MS,
        );
        return;
      case "rachel":
        if (!isMyTurn || this.snapshot.tableCombo !== null) {
          this.showToast("♦Q 剪纸拼贴 · 仅可在先手（自由领出）时发动，生成 3 张牌任选 0–3 张（拿走的本手必打）", SKILL_TOAST_MS);
          return;
        }
        if (sk.draftPool.length > 0) {
          this.showToast("请先从桌面抽出的 3 张牌中选择 0–3 张拿走（或点全都不要）", 3600);
          return;
        }
        if (sk.mandatoryCardIds.length > 0) {
          this.showToast("你已拿走拼贴牌，本手必须将其全部打出", 3600);
          return;
        }
        if (sk.charges <= 0) {
          this.showToast("剪纸拼贴次数已用尽", 3200);
          return;
        }
        void this.dispatchAction({ type: "rachel_draw" });
        return;
      case "david":
        this.showToast(
          "♠K 竖琴跳音（常驻被动）· 顺子、连对（如 33-55-77）、飞机（如 333-555）皆支持隔一跳格，且全部常规牌型照常合法！",
          SKILL_TOAST_MS,
        );
        return;
      case "hector":
        if (!isMyTurn) {
          this.showToast("♦J 焚稿升阶 · 轮到你出牌时，先选好主牌再点技能，明弃 1–2 张废牌使主牌 +2/+4 阶", SKILL_TOAST_MS);
          return;
        }
        if (this.hectorBurnMode) {
          this.cancelHectorBurn();
          return;
        }
        if (sk.charges <= 0) {
          this.showToast("焚稿升阶次数已用尽", 3200);
          return;
        }
        if (this.selectedIds.size === 0) {
          this.showToast("请先选中要打出的主牌，再点「焚稿升阶」挑 1–2 张废牌", 3600);
          return;
        }
        if (!analyzeCombo(this.getSelectedCards(this.snapshot), buildComboRuleContextFromView(this.snapshot))) {
          this.showToast("已选主牌不是合法牌型，请先选合法主牌再焚稿", 3200);
          return;
        }
        this.hectorBurnMode = true;
        this.hectorBurnIds.clear();
        PaperSound.play("ui_tab");
        this.layout();
        return;
      case "joker_red":
        if (!isMyTurn) {
          this.showToast(
            `大王 百变小丑（主动 2 次，剩 ${sk.charges} 次）· 轮到你出牌时先选牌再点技能，将其中 1 张普通牌伪装成任意 3~2（不可凑炸弹）`,
            SKILL_TOAST_MS,
          );
          return;
        }
        if (this.wildDraft) {
          this.cancelJokerRedWildDraft();
          return;
        }
        if (sk.charges <= 0) {
          this.showToast("百变小丑次数已用尽", 3200);
          return;
        }
        this.openJokerRedWildDraft();
        return;
      case "joker_black":
        if (!isMyTurn) {
          this.showToast("小王 薛定谔的明牌 · 轮到你出牌时，先选 1–5 张牌再点技能即可明牌伪装打出", SKILL_TOAST_MS);
          return;
        }
        if (this.bluffDraft) {
          this.cancelBluffDraft();
          return;
        }
        if (sk.charges <= 0) {
          this.showToast("薛定谔的明牌次数已用尽", 3200);
          return;
        }
        this.openBluffDraft();
        return;
      case "judith":
        this.showToast(
          `♥Q 带刺蔷薇（被动 3 次，剩 ${sk.chargesLeft} 次）· 被对手用高 ≥4 阶大牌或炸弹压死时，二选一随机抽对手 1 张手牌或弃自己手牌 1 张塞给对手`,
          SKILL_TOAST_MS,
        );
        return;
      case "charles":
        if (isMyTurn && sk.chosenDecree && sk.switchesLeft > 0) {
          this.charlesSwitchMode = !this.charlesSwitchMode;
          this.lastDecreeKey = "";
          PaperSound.play("ui_tab");
          this.syncHUD(this.snapshot, this.roomInfo!);
          return;
        }
        if (sk.chosenDecree) {
          const info = getCharlesDecreeInfo(sk.chosenDecree);
          this.showToast(
            `♥K 当前全场敕令【${info.label}】（剩改敕 ${sk.switchesLeft}/${sk.maxSwitches} 次，轮到自己出牌时点击技能即可改敕）：${info.description}`,
            SKILL_TOAST_MS,
          );
        } else {
          this.showToast("♥K 律法雕刻 · 开局从 3 条强力帝国敕令中钦定 1 条全场生效，自己出牌时还可改敕 3 次", SKILL_TOAST_MS);
        }
        return;
    }
  }

  private isCardDying(id: string): boolean {
    if (!this.snapshot) return false;
    const dying = this.snapshot.seats[this.snapshot.viewerSeat].statusEffects.dayunTruck?.dyingCardIds;
    return Boolean(dying && dying.includes(id));
  }

  private toggleHandCardSelection(id: string, force?: boolean): void {
    const next = force ?? !this.selectedIds.has(id);
    if (next && this.isCardDying(id)) return;
    if (this.selectedIds.has(id) === next) return;
    const countBefore = this.selectedIds.size;
    if (next) this.selectedIds.add(id);
    else this.selectedIds.delete(id);
    PaperSound.playCardSelection(next, next ? this.selectedIds.size : countBefore, "player");
  }

  private clearSelections(): void {
    if (this.drag && this.app.hasPointerCapture(this.drag.id)) {
      this.app.releasePointerCapture(this.drag.id);
    }
    this.drag = null;
    this.hovered = null;
    this.selectedIds.clear();
    this.trapDraftIds.clear();
    this.hectorBurnMode = false;
    this.hectorBurnIds.clear();
    this.wildDraft = null;
    this.bluffDraft = null;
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
    if (this.isMyRedJokerThornWindow()) {
      this.selectRedJokerGiveCard(card.id);
      this.layout();
      return;
    }
    if (this.isMyTrapSetup()) {
      this.toggleTrapDraft(card.id);
      this.layout();
      return;
    }
    if (this.hectorBurnMode) {
      this.toggleHectorBurnCard(card.id);
      this.layout();
      return;
    }
    if (this.wildDraft) {
      this.handleWildDraftHandCardTap(card);
      this.layout();
      return;
    }
    if (this.bluffDraft) {
      return;
    }
    if (this.isCardDying(card.id)) {
      const turnsLeft = this.snapshot?.seats[this.snapshot.viewerSeat].statusEffects.dayunTruck?.turnsLeft ?? 1;
      PaperSound.play("ui_invalid");
      this.showToast(`该牌已被大运撞击濒死，剩 ${turnsLeft} 回合恢复`, 2200);
      return;
    }
    const pt = toStagePoint(this.app, event.clientX, event.clientY);
    this.drag = {
      id: event.pointerId,
      start: card,
      x: pt.x,
      y: pt.y,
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
    const pt = toStagePoint(this.app, event.clientX, event.clientY);
    const x = pt.x;
    const y = pt.y;
    if (this.cornersEl && this.screen !== "select") {
      this.pendingParallaxX = (x / this.desk.width - 0.5) * 7;
      this.pendingParallaxY = (y / this.desk.height - 0.5) * 7;
      if (this.parallaxRafId === 0) {
        this.parallaxRafId = requestAnimationFrame(() => {
          this.parallaxRafId = 0;
          if (!this.cornersEl) return;
          const px = this.pendingParallaxX;
          const py = this.pendingParallaxY;
          if (
            Math.abs(px - this.lastParallaxX) < 0.8 &&
            Math.abs(py - this.lastParallaxY) < 0.8
          ) {
            return;
          }
          this.lastParallaxX = px;
          this.lastParallaxY = py;
          if (!this.cornerSvgs) {
            this.cornerSvgs = Array.from(this.cornersEl.querySelectorAll<SVGSVGElement>("svg"));
          }
          const pos = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
          const neg = `translate(${(-px).toFixed(1)}px, ${(-py).toFixed(1)}px)`;
          for (let i = 0; i < this.cornerSvgs.length; i += 1) {
            const svg = this.cornerSvgs[i];
            if (svg) svg.style.transform = i === 1 || i === 2 ? neg : pos;
          }
        });
      }
    }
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
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>(".card");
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
    const pt = toStagePoint(this.app, event.clientX, event.clientY);
    if (cancel) {
      this.selectedIds = new Set(action.before);
    } else if (
      action.up &&
      pt.y < this.desk.mat.bottom &&
      pt.y > this.desk.mat.top &&
      pt.x > this.desk.mat.left &&
      pt.x < this.desk.mat.right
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
    const scale = size / 120;

    // 1. Crisp diagonal paper-cut flash line along the cut seam
    const flash = document.createElement("span");
    flash.className = "caesar-cut-flash";
    const flashLen = size * 1.48;
    flash.style.width = `${flashLen}px`;
    flash.style.left = `${x - flashLen / 2}px`;
    flash.style.top = `${y - 2}px`;
    flash.style.transform = `rotate(${angle - 34}deg) scaleX(0.15)`;
    this.app.append(flash);

    // 2. Two clean cardstock halves peeling and fluttering apart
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

    // 3. Tiny Pantone cardstock offcuts fluttering away from the cut seam
    const scrapColors = ["#fdfdfb", "#e14e3b", "#294e8f", "#92c5b5"];
    const scraps = scrapColors.map((color, idx) => {
      const el = document.createElement("span");
      el.className = "caesar-cut-scrap";
      el.style.background = color;
      this.app.append(el);
      const dir = idx % 2 === 0 ? -1 : 1;
      return {
        el,
        vx: dir * (38 + idx * 20),
        vy: -34 - idx * 14,
        rot: dir * (110 + idx * 55),
      };
    });

    Motion.effect(
      560,
      (progress) => {
        const easeOut = 1 - (1 - progress) ** 3;
        const flashOpacity = progress < 0.28 ? progress / 0.28 : Math.max(0, 1 - (progress - 0.28) / 0.36);
        flash.style.opacity = String(flashOpacity);
        flash.style.transform = `rotate(${angle - 34}deg) scaleX(${0.2 + easeOut * 0.95})`;

        halves.forEach((half, idx) => {
          const side = idx ? 1 : -1;
          const horizontal = x + side * size * easeOut * 0.44;
          const vertical = y + size * (progress ** 2 * 0.72 + side * easeOut * 0.32);
          half.style.transform = `translate(${horizontal - 60}px,${vertical - 86}px) rotate(${angle + side * easeOut * 22}deg) scale(${scale})`;
          half.style.opacity = String(Math.min(1, (1 - progress) * 2.1));
          if (progress === 1) half.remove();
        });

        scraps.forEach((scrap) => {
          const sx = x + scrap.vx * easeOut;
          const sy = y + scrap.vy * easeOut + 95 * progress * progress;
          scrap.el.style.transform = `translate(${sx}px,${sy}px) rotate(${scrap.rot * progress}deg) scale(${1 - progress * 0.45})`;
          scrap.el.style.opacity = String(Math.max(0, 1 - progress * 1.2));
          if (progress === 1) scrap.el.remove();
        });

        if (progress === 1) flash.remove();
      },
      () => {
        flash.remove();
        halves.forEach((half) => half.remove());
        scraps.forEach((scrap) => scrap.el.remove());
      },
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

  private burnCardsAnimation(burnedCards: readonly Card[], side: RelativeSeatKey, boostedLabel: string): void {
    if (burnedCards.length === 0) return;
    const { mat, center, seats, width, height } = this.desk;
    const targetY = Math.min(height * 0.69, mat.top + mat.height * 0.8);
    const cardScale = Math.max(0.72, Math.min(0.92, (mat.height * 0.26) / 120));
    const cardSpacing = Math.round(128 * cardScale);

    const originX =
      side === "left" ? seats.left.x + 80 : side === "right" ? seats.right.x - 80 : center;
    const originY =
      side === "player" ? height * 0.82 : seats[side].y + 40;

    const stage = document.createElement("div");
    stage.className = "hector-burn-stage";
    stage.style.left = "0";
    stage.style.top = "0";
    stage.style.width = `${width}px`;
    stage.style.height = `${height}px`;
    this.app.append(stage);

    const items = burnedCards.map((card, idx) => {
      const existing = this.cardById.get(card.id);
      const startX = existing && existing.pose.alpha > 0.2 ? existing.pose.x : originX;
      const startY = existing && existing.pose.alpha > 0.2 ? existing.pose.y : originY;
      const endX = center + (idx - (burnedCards.length - 1) / 2) * cardSpacing;
      const endTilt = (idx - (burnedCards.length - 1) / 2) * 8 - 3;

      const wrap = document.createElement("div");
      wrap.className = "hector-burn-card-wrap";
      const cardEl = createCardElement(card, false);
      cardEl.classList.add("burn-target", "hector-burn-card");
      cardEl.disabled = true;
      cardEl.style.position = "relative";
      cardEl.style.left = "0";
      cardEl.style.top = "0";
      cardEl.style.transform = "none";
      const back = cardEl.querySelector<HTMLElement>(".back");
      if (back) back.style.visibility = "hidden";

      const flames = document.createElement("div");
      flames.className = "hector-burn-flames";
      flames.innerHTML = `<svg viewBox="0 0 120 96" preserveAspectRatio="none" aria-hidden="true">
        <polygon points="0,96 14,34 32,62 52,14 70,54 90,20 108,58 120,30 120,96" fill="#E14E3B" stroke="#FDFDFB" stroke-width="3"/>
        <polygon points="10,96 28,50 48,72 64,34 84,68 102,44 114,96" fill="#FDFDFB" stroke="#1B1C1E" stroke-width="2.2"/>
        <polygon points="24,96 44,66 62,52 80,68 98,96" fill="#1B1C1E"/>
      </svg>`;

      wrap.append(cardEl, flames);
      stage.append(wrap);
      return { wrap, cardEl, flames, startX, startY, endX, endTilt };
    });

    const tag = document.createElement("div");
    tag.className = "hector-burn-tag";
    tag.textContent = `焚稿明弃 ${burnedCards.map((c) => c.label).join(" ")}  → 升阶 ${boostedLabel}`;
    tag.style.left = `${center}px`;
    tag.style.top = `${targetY + Math.round(92 * cardScale)}px`;
    stage.append(tag);

    const emberColors = ["#E14E3B", "#1B1C1E", "#FDFDFB", "#E14E3B", "#294E8F"];
    const embers = Array.from({ length: 14 }, (_, idx) => {
      const el = document.createElement("span");
      el.className = "hector-burn-ember";
      el.style.background = emberColors[idx % emberColors.length]!;
      stage.append(el);
      const lane = items[idx % items.length]!;
      return {
        el,
        baseX: lane.endX + ((idx % 5) - 2) * 22,
        baseY: targetY + 18,
        driftX: ((idx % 2 === 0 ? 1 : -1) * (14 + (idx % 4) * 11)),
        rise: 72 + (idx % 5) * 24,
        rot: (idx % 2 === 0 ? 1 : -1) * (120 + idx * 18),
        delay: (idx % 4) * 0.06,
      };
    });

    Motion.effect(
      1480,
      (p) => {
        const flyP = Math.min(1, p / 0.18);
        const flyEase = 1 - (1 - flyP) ** 3;
        const burnP = Math.max(0, Math.min(1, (p - 0.54) / 0.46));
        const shake = p > 0.18 && p < 0.78 ? Math.sin(p * 62) * (1.8 + burnP * 3.2) : 0;

        for (const it of items) {
          const cx = it.startX + (it.endX - it.startX) * flyEase + shake;
          const cy = it.startY + (targetY - it.startY) * flyEase - burnP * 26;
          const s = (0.52 + (cardScale - 0.52) * flyEase) * (1 - burnP * 0.14);
          const rot = it.endTilt * flyEase + shake * 0.7;
          const fadeOut = burnP > 0.55 ? Math.max(0, 1 - (burnP - 0.55) / 0.45) : 1;
          it.wrap.style.transform = `translate(${(cx - 60).toFixed(1)}px, ${(cy - 86).toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${s.toFixed(4)})`;
          it.wrap.style.opacity = String(Math.min(1, flyP * 2.2) * fadeOut);

          // Scorch & dissolve card face from bottom up during burnP
          const cutPct = Math.min(100, Math.round(burnP * 118));
          if (burnP > 0.02) {
            const topY = Math.max(0, 100 - cutPct);
            const jagA = Math.max(0, topY - 6);
            const jagB = Math.min(100, topY + 5);
            it.cardEl.style.clipPath = `polygon(0 0, 100% 0, 100% ${topY}%, 78% ${jagA}%, 52% ${jagB}%, 26% ${jagA}%, 0 ${topY}%)`;
            it.cardEl.style.filter = `contrast(${1 + burnP * 0.35}) brightness(${1 - burnP * 0.32})`;
          } else {
            it.cardEl.style.clipPath = "";
            it.cardEl.style.filter = "";
          }

          const flameRise = p < 0.18 ? 0 : Math.min(1, (p - 0.18) / 0.32);
          const flameFade = burnP > 0.62 ? Math.max(0, 1 - (burnP - 0.62) / 0.38) : 1;
          const flameY = (1 - burnP) * 28 - burnP * 42;
          it.flames.style.opacity = String(flameRise * flameFade);
          it.flames.style.transform = `translateY(${flameY.toFixed(1)}px) scaleY(${(0.55 + flameRise * 0.55 + Math.sin(p * 48) * 0.08).toFixed(3)})`;
        }

        const tagIn = Math.min(1, Math.max(0, (p - 0.1) / 0.14));
        const tagOut = p > 0.78 ? Math.max(0, 1 - (p - 0.78) / 0.22) : 1;
        tag.style.opacity = String(tagIn * tagOut);
        tag.style.transform = `translate(-50%, 0) scale(${(0.86 + tagIn * 0.14).toFixed(3)})`;

        for (const em of embers) {
          const ep = Math.max(0, Math.min(1, (p - 0.24 - em.delay) / 0.68));
          if (ep <= 0 || ep >= 1) {
            em.el.style.opacity = "0";
          } else {
            const ex = em.baseX + em.driftX * ep;
            const ey = em.baseY - em.rise * (1 - (1 - ep) ** 2);
            em.el.style.transform = `translate(${ex.toFixed(1)}px, ${ey.toFixed(1)}px) rotate(${(em.rot * ep).toFixed(1)}deg) scale(${(1 - ep * 0.55).toFixed(3)})`;
            em.el.style.opacity = String(ep < 0.2 ? ep / 0.2 : Math.max(0, 1 - (ep - 0.2) / 0.8));
          }
        }

        if (p === 1) stage.remove();
      },
      () => {
        stage.remove();
      },
    );
  }

  private wildMorphCardAnimation(originalCard: Card, disguisedCard: Card, side: RelativeSeatKey): void {
    const { mat, center, seats, width, height } = this.desk;
    const targetY = Math.min(height * 0.69, mat.top + mat.height * 0.8);
    const cardScale = Math.max(0.7, Math.min(0.88, (mat.height * 0.24) / 120));
    const offset = Math.round(84 * cardScale);

    const originX =
      side === "left" ? seats.left.x + 80 : side === "right" ? seats.right.x - 80 : center;
    const originY = side === "player" ? height * 0.82 : seats[side].y + 40;

    const stage = document.createElement("div");
    stage.className = "hector-burn-stage";
    stage.style.left = "0";
    stage.style.top = "0";
    stage.style.width = `${width}px`;
    stage.style.height = `${height}px`;
    this.app.append(stage);

    const makeCardWrap = (card: Card, extraClass: string) => {
      const wrap = document.createElement("div");
      wrap.className = "hector-burn-card-wrap";
      const el = createCardElement(card, false);
      el.classList.add(extraClass, "hector-burn-card");
      el.disabled = true;
      el.style.position = "relative";
      el.style.left = "0";
      el.style.top = "0";
      el.style.transform = "none";
      const back = el.querySelector<HTMLElement>(".back");
      if (back) back.style.visibility = "hidden";
      wrap.append(el);
      stage.append(wrap);
      return wrap;
    };

    const leftWrap = makeCardWrap(originalCard, "wild-target");
    const rightWrap = makeCardWrap(disguisedCard, "wild-disguised-card");

    const arrow = document.createElement("div");
    arrow.className = "wild-morph-arrow";
    arrow.textContent = "→";
    arrow.style.left = `${center}px`;
    arrow.style.top = `${targetY}px`;
    stage.append(arrow);

    const tag = document.createElement("div");
    tag.className = "hector-burn-tag is-wild";
    tag.textContent = `百变伪装 ${originalCard.label} → ${disguisedCard.label}`;
    tag.style.left = `${center}px`;
    tag.style.top = `${targetY + Math.round(90 * cardScale)}px`;
    stage.append(tag);

    Motion.effect(
      1380,
      (p) => {
        const flyP = Math.min(1, p / 0.18);
        const flyEase = 1 - (1 - flyP) ** 3;
        const morphP = Math.max(0, Math.min(1, (p - 0.22) / 0.22));
        const morphEase = 1 - (1 - morphP) ** 3;
        const fadeOut = p > 0.78 ? Math.max(0, 1 - (p - 0.78) / 0.22) : 1;

        const lx = originX + (center - offset - originX) * flyEase;
        const ly = originY + (targetY - originY) * flyEase;
        const rx = center + offset * morphEase;
        const s = 0.55 + (cardScale - 0.55) * flyEase;

        leftWrap.style.transform = `translate(${(lx - 60).toFixed(1)}px, ${(ly - 86).toFixed(1)}px) rotate(-6deg) scale(${s.toFixed(4)})`;
        leftWrap.style.opacity = String(Math.min(1, flyP * 2.2) * fadeOut * (1 - morphEase * 0.22));

        rightWrap.style.transform = `translate(${(rx - 60).toFixed(1)}px, ${(targetY - 86).toFixed(1)}px) rotate(${(6 * morphEase).toFixed(2)}deg) scale(${(s * (0.76 + morphEase * 0.28)).toFixed(4)})`;
        rightWrap.style.opacity = String(morphEase * fadeOut);

        arrow.style.opacity = String(morphEase * fadeOut);
        arrow.style.transform = `translate(-50%, -50%) scale(${(0.7 + morphEase * 0.3).toFixed(3)})`;

        tag.style.opacity = String(Math.min(1, flyP * 2) * fadeOut);
        tag.style.transform = `translate(-50%, 0) scale(${(0.88 + flyEase * 0.12).toFixed(3)})`;

        if (p === 1) stage.remove();
      },
      () => {
        stage.remove();
      },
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
    if (this.silentSync) return;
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
    this.syncTableUiClasses();
    if (!message) return;
    let lastOp = "1";
    this.toastEl.style.opacity = "1";
    this.toastCancel = Motion.effect(duration, (progress) => {
      const nextOp = Math.min(1, (1 - progress) * 8).toFixed(2);
      if (nextOp !== lastOp) {
        lastOp = nextOp;
        this.toastEl.style.opacity = nextOp;
      }
      if (progress === 1) {
        this.toastEl.hidden = true;
        this.syncTableUiClasses();
      }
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
    if (this.spectateMode) {
      const name = this.snapshot?.seats[absSeat]?.name;
      if (name) return name;
    }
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

  private getSeatCharacterId(absSeat: SeatIndex): CharacterId {
    const found = this.snapshot?.seats[absSeat]?.characterId;
    if (found) return found;
    if (absSeat === (this.snapshot?.viewerSeat ?? 0)) return this.selectedHero;
    return "lahire";
  }

  private shockCardsOnImpact(tier: ShakeTier): void {
    const scale = tier === "heavy" ? 1.55 : 1;
    const cx = this.desk.center;
    for (const card of this.zones.played) {
      const dx = card.pose.x - cx;
      const dir = dx === 0 ? (Math.random() > 0.5 ? 1 : -1) : Math.sign(dx);
      Motion.impulse(
        card,
        dir * (110 + Math.random() * 140) * scale,
        (-160 - Math.random() * 140) * scale,
        dir * (48 + Math.random() * 44) * scale,
        140 * scale,
        70 * scale,
      );
    }
    for (let i = 0; i < this.zones.hand.length; i += 1) {
      const card = this.zones.hand[i];
      if (!card) continue;
      const spread = i - (this.zones.hand.length - 1) / 2;
      Motion.impulse(
        card,
        spread * 11 * scale,
        (-75 - Math.abs(spread) * 6) * scale,
        spread * 3.5 * scale,
        45 * scale,
      );
    }
  }

  private buildVfxAnchors(): VfxAnchors {
    let base = this.cachedVfxBaseAnchors;
    if (!base) {
      base = this.vfx.withZeroedShake(() => {
        const appRect = getCachedStageRect(this.app);
        const width = this.desk?.width || this.app.clientWidth || window.innerWidth;
        const height = this.desk?.height || this.app.clientHeight || window.innerHeight;
        const compact = this.desk?.compact ?? false;

        const rawMat = toStageRect(this.app, this.table.getBoundingClientRect(), appRect);
        const mat =
          rawMat.width > 10 && rawMat.height > 10
            ? rawMat
            : new DOMRect(
                width * 0.155,
                height * 0.18,
                Math.min(width * 0.69, height * 1.28),
                height * 0.47,
              );
        const centerX = mat.left + mat.width / 2;
        const centerY = mat.top + mat.height * 0.49;

        const multBox = toStageRect(
          this.app,
          queryRequired<HTMLElement>(".multiplier").getBoundingClientRect(),
          appRect,
        );
        const multiplierRect =
          multBox.width > 4
            ? multBox
            : new DOMRect(centerX - 42, mat.top - 24, 84, 96);

        const leftStack = toStageRect(
          this.app,
          queryRequired<HTMLElement>("#left-stack").getBoundingClientRect(),
          appRect,
        );
        const rightStack = toStageRect(
          this.app,
          queryRequired<HTMLElement>("#right-stack").getBoundingClientRect(),
          appRect,
        );
        const leftBust = toStageRect(
          this.app,
          queryRequired<HTMLElement>('[data-seat="left"] .bust').getBoundingClientRect(),
          appRect,
        );
        const rightBust = toStageRect(
          this.app,
          queryRequired<HTMLElement>('[data-seat="right"] .bust').getBoundingClientRect(),
          appRect,
        );
        const playerBust = toStageRect(
          this.app,
          queryRequired<HTMLElement>('[data-seat="player"] .bust').getBoundingClientRect(),
          appRect,
        );

        const validHandBounds =
          this.desk.handEnd > this.desk.handStart + 80 && rawMat.width > 10;
        const handLeft = validHandBounds ? this.desk.handStart : width * 0.2;
        const handRight = validHandBounds ? this.desk.handEnd : width * 0.8;
        const handCenterX = (handLeft + handRight) / 2;
        const cardSize = compact
          ? Math.max(46, Math.min(height * 0.155, width * 0.088))
          : Math.min(height * 0.139, width * 0.087);
        const handCenterY = height * (compact ? 0.825 : 0.83);
        const handTopY = handCenterY - cardSize * 0.56;

        const computed: Omit<VfxAnchors, "playedCardCenters"> = {
          width,
          height,
          mobile: compact,
          mat,
          centerX,
          centerY,
          multiplierRect,
          seats: {
            left: {
              cardAnchorX: leftStack.width > 4 ? leftStack.left + leftStack.width / 2 : width * 0.095,
              cardAnchorY: leftStack.height > 4 ? leftStack.top + leftStack.height * 0.38 : height * 0.48,
              bustCenterX: leftBust.width > 4 ? leftBust.left + leftBust.width / 2 : width * 0.095,
              bustCenterY: leftBust.height > 4 ? leftBust.top + leftBust.height * 0.46 : height * 0.34,
            },
            right: {
              cardAnchorX: rightStack.width > 4 ? rightStack.left + rightStack.width / 2 : width * 0.905,
              cardAnchorY: rightStack.height > 4 ? rightStack.top + rightStack.height * 0.38 : height * 0.48,
              bustCenterX: rightBust.width > 4 ? rightBust.left + rightBust.width / 2 : width * 0.905,
              bustCenterY: rightBust.height > 4 ? rightBust.top + rightBust.height * 0.46 : height * 0.34,
            },
            player: {
              cardAnchorX: handCenterX,
              cardAnchorY: handTopY + 22,
              bustCenterX: playerBust.width > 4 ? playerBust.left + playerBust.width / 2 : width * 0.085,
              bustCenterY: playerBust.height > 4 ? playerBust.top + playerBust.height * 0.46 : height * 0.82,
            },
          },
          handBand: {
            left: handLeft,
            right: handRight,
            topY: handTopY,
            centerX: handCenterX,
            centerY: handCenterY,
          },
        };
        if (rawMat.width > 10 && rawMat.height > 10) {
          this.cachedVfxBaseAnchors = computed;
        }
        return computed;
      });
    }

    return {
      ...base,
      playedCardCenters: this.zones.played.map((c) => ({
        x: c.pose.x,
        y: c.pose.y,
        rank: c.card.rank,
        isRed: c.card.isRed,
      })),
    };
  }

  /**
   * Non-intrusive visual & audio showcase hook for verification (`window.SkillPoker.triggerVfxDemo`).
   * Never mutates core game state or snapshots.
   */
  private triggerVfxDemo(rawName: string): boolean {
    const name = rawName.trim().toLowerCase();
    PaperSound.unlock();

    const makeDemoCards = (ranks: readonly Card["rank"][]): Card[] =>
      ranks.map((rank, idx) => {
        const suit: Card["suit"] =
          rank === "BJ" || rank === "RJ"
            ? "JOKER"
            : (["S", "H", "C", "D"] as const)[idx % 4]!;
        const rankValueMap: Record<Card["rank"], number> = {
          "3": 3,
          "4": 4,
          "5": 5,
          "6": 6,
          "7": 7,
          "8": 8,
          "9": 9,
          "10": 10,
          J: 11,
          Q: 12,
          K: 13,
          A: 14,
          "2": 15,
          BJ: 16,
          RJ: 17,
          UNO_REVERSE: 21,
          UNO_SKIP: 22,
          UNO_DRAW2: 23,
          UNO_DRAW4: 24,
        };
        return {
          id: `DEMO-${suit}-${rank}-${idx}`,
          suit,
          rank,
          rankValue: rankValueMap[rank],
          isRed: suit === "H" || suit === "D" || rank === "RJ",
          label: `${rank}`,
        };
      });

    switch (name) {
      case "clear":
        this.vfx.interrupt();
        return true;
      case "bomb":
        this.vfx.playBomb((this.snapshot?.multiplier ?? 1) * 2);
        return true;
      case "rocket":
        this.vfx.playRocket((this.snapshot?.multiplier ?? 1) * 2);
        return true;
      case "straight":
        this.vfx.playStraight(makeDemoCards(["5", "6", "7", "8", "9"]), "straight");
        return true;
      case "double_straight":
        this.vfx.playStraight(
          makeDemoCards(["5", "5", "6", "6", "7", "7"]),
          "double_straight",
        );
        return true;
      case "airplane":
        this.vfx.playAirplane("airplane", "player");
        return true;
      case "airplane_single":
        this.vfx.playAirplane("airplane_single", "left");
        return true;
      case "airplane_pair":
        this.vfx.playAirplane("airplane_pair", "right");
        return true;
      case "four_two":
        this.vfx.playFourWithTwo();
        return true;
      case "long_combo":
        this.vfx.playLongComboSurge((this.snapshot?.multiplier ?? 1) * 2);
        return true;
      case "pass_left":
        this.vfx.playPass("left", false);
        return true;
      case "pass_right":
        this.vfx.playPass("right", false);
        return true;
      case "pass_player":
        this.vfx.playPass("player", false);
        return true;
      case "trick_clear":
        this.vfx.playPass("right", true);
        return true;
      case "bid0":
        this.vfx.playBid("left", 0, this.selectedHero);
        return true;
      case "bid1":
        this.vfx.playBid("right", 1, this.selectedHero);
        return true;
      case "bid2":
        this.vfx.playBid("player", 2, this.selectedHero);
        return true;
      case "bid3":
        this.vfx.playBid("player", 3, this.selectedHero);
        return true;
      case "landlord":
        this.vfx.playLandlordDecided("player", this.selectedHero, 3);
        return true;
      case "last1":
        this.vfx.playLowCardAlert("left", 1);
        return true;
      case "last2":
        this.vfx.playLowCardAlert("right", 2);
        return true;
      case "victory":
        this.vfx.playRoundSettlement(true);
        return true;
      case "defeat":
        this.vfx.playRoundSettlement(false);
        return true;
      // All 14 Paris-Canon Characters
      case "lahire":
        this.vfx.playLaHireAwakened("player");
        return true;
      case "caesar":
        this.vfx.playCaesarCut("player", 2, "顺子 5-9");
        return true;
      case "c_q_argine":
        this.vfx.playArgineAwakened("player", 6);
        return true;
      case "argine_letter":
        this.vfx.playArgineLetterAdded("player", "A");
        return true;
      case "s_q_pallas":
        this.vfx.playPallasTrapTriggered("player", "对 A");
        return true;
      case "pallas_disarm":
        this.vfx.playPallasTrapDisarmed("right");
        return true;
      case "s_j_ogier":
        this.vfx.playOgierRevolution("player", true);
        return true;
      case "c_j_lancelot":
        this.vfx.playLancelotColorLock("player", "all_red");
        return true;
      case "c_k_alexandre":
        this.vfx.playAlexandreTrickCleared("player", "sum_mult3");
        return true;
      case "d_q_rachel":
        this.vfx.playRachelDrawn("player", ["♦Q", "♠A", "♥K"]);
        return true;
      case "rachel_pick":
        this.vfx.playRachelPicked("player", 2);
        return true;
      case "s_k_david":
        this.vfx.playDavidHarpStraight(makeDemoCards(["3", "5", "7", "9", "J"]), "player");
        return true;
      case "d_j_hector":
        this.vfx.playHectorBurned("player", ["♣3", "♦4"], "A");
        return true;
      case "joker_red":
        this.vfx.playJudithThorn("player", "right", "take_min", "♥A", "joker_red");
        return true;
      case "joker_black":
      case "joker_black_liar":
        this.vfx.playBluffVerdict(true, "left", "真实牌 [♣3 ♦5] 撒谎 · 倒收 4 张");
        return true;
      case "joker_black_truth":
        this.vfx.playBluffVerdict(false, "player", "暗牌为真 [♠A ♥A] · 质疑者本墩禁出");
        return true;
      case "joker_black_play":
        this.vfx.playBluffPlayed("player", "对 2");
        return true;
      case "h_q_judith":
        this.vfx.playJudithThorn("player", "right", "take_min", "♥K", "h_q_judith");
        return true;
      case "h_k_charles":
        this.vfx.playCharlesDecree("player", "帝国重赏");
        return true;
      default:
        return false;
    }
  }

  private exposeDebugHandle(): void {
    window.COURT_ART_MANIFEST = COURT_ART_MANIFEST;
    window.SkillPoker = Object.freeze({
      getState: () => ({
        screen: this.screen,
        mode: this.visualMode,
        playMode: this.home?.playMode ?? "local",
        roundLimit: this.match?.limit ?? this.home?.roundLimit,
        hero: this.selectedHero,
        selected: [...this.selectedIds],
        cutTargets: [...this.cutTargetIds],
        snapshot: this.snapshot,
        roomInfo: this.roomInfo,
        moving: Motion.busy,
      }),
      triggerVfxDemo: (name: string) => this.triggerVfxDemo(name),
    });
    if (this.sandboxEnabled) {
      window.__SKILL_POKER_AUDIO__ = Object.freeze({
        play: (cue, options) => PaperSound.play(cue, options),
        setBgmMood: (mood) => PaperSound.setBgmMood(mood),
        getDiagnostics: () => PaperSound.getDiagnostics(),
      });
    }
  }
}
