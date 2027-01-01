import {
  PLAYABLE_CHARACTER_IDS,
  STANDARD_DECK,
  STANDARD_UNO_DECK,
  createGameState,
  dispatch as engineDispatch,
  getCardById,
  projectStateForSeat,
  sortCardsDesc,
  type Card,
  type CardId,
  type ClientAction,
  type GameEvent,
  type GameState,
  type SeatIndex,
} from "@skill-poker/game-core";
import type {
  GameSessionAdapter,
  SessionConnectOptions,
  SessionDispatchOutcome,
  SessionListener,
  SessionRoomInfo,
  TutorialGuideState,
} from "./types.js";

interface TutorialStepSpec {
  readonly title: string;
  readonly instruction: string;
  readonly expectedAction: "pass" | "play";
  readonly targetCardIds: readonly CardId[];
  readonly wrongHint: string;
  readonly afterPlayNote: string;
  readonly scriptAfterPlayer: readonly ScriptedBotMove[];
}

type ScriptedBotMove =
  | { readonly seat: SeatIndex; readonly type: "pass"; readonly note: string; readonly delayMs?: number }
  | {
      readonly seat: SeatIndex;
      readonly type: "play_cards";
      readonly cardIds: readonly CardId[];
      readonly note: string;
      readonly delayMs?: number;
    };

const TUTORIAL_STEPS: readonly TutorialStepSpec[] = [
  {
    title: "过牌必抽 1 张 UNO 牌",
    instruction: "左家打出了 ♠2。在 UNO 模式里，每次点「过牌 +1」都会额外摸 1 张 UNO 牌——现在点击右下角「过牌 +1」体验！",
    expectedAction: "pass",
    targetCardIds: [],
    wrongHint: "第 1 步先点右下角高亮的「过牌 +1」，体验过牌抽 UNO 牌。",
    afterPlayNote: "你抽到了「红2」！右家过牌，左家先手甩出 5 张顺子…",
    scriptAfterPlayer: [
      { seat: 1, type: "pass", note: "右家过牌并摸 1 张 UNO，牌权回到左家…" },
      {
        seat: 2,
        type: "play_cards",
        cardIds: ["H-8", "S-9", "C-10", "S-J", "H-Q"],
        note: "左家打出了 5 张扑克顺子（♥8 ♠9 ♣10 ♠J ♥Q）！",
      },
    ],
  },
  {
    title: "纯 UNO 轨道：逐张同色 + 提取最高权重",
    instruction: "纯 UNO 牌不要求连张，只要与桌牌张数相同且逐张同色/同数即可！选中高亮的 5 张 UNO 牌（红2、蓝6、绿6、红8、蓝9）打出，系统会自动提取「对子 6」。",
    expectedAction: "play",
    targetCardIds: ["UNO-R-2-1", "UNO-B-6-1", "UNO-G-6-1", "UNO-R-8-1", "UNO-B-9-1"],
    wrongHint: "请选中高亮的 5 张纯 UNO 牌（可点「一键选牌」），然后点击「出牌」。",
    afterPlayNote: "漂亮！5 张纯 UNO 逐张同色接住了顺子，系统自动提取最高权重「对子 6」！",
    scriptAfterPlayer: [
      {
        seat: 1,
        type: "play_cards",
        cardIds: ["D-8", "C-8"],
        note: "看！右家用扑克「对 8」走斗地主轨道压过了提取出的「对 6」…",
        delayMs: 1150,
      },
      { seat: 2, type: "pass", note: "左家过牌抽 1 张 UNO，轮到你应对 ♦8 ♣8！", delayMs: 850 },
    ],
  },
  {
    title: "彩色功能牌：匹配上家最大牌颜色",
    instruction: "桌上最大牌是 ♦8（黄色）与 ♣8（绿色），彩色功能牌须匹配其中之一。打出高亮的「黄 +2」，给下家施加 +2 惩罚！",
    expectedAction: "play",
    targetCardIds: ["UNO-Y-D2-1"],
    wrongHint: "请选中高亮的「黄 +2」牌并点击「出牌」，匹配 ♦8 的黄色。",
    afterPlayNote: "黄 +2 生效！观察右家和左家的连环叠加…",
    scriptAfterPlayer: [
      {
        seat: 1,
        type: "play_cards",
        cardIds: ["UNO-B-D2-1"],
        note: "右家叠加了「蓝 +2」，惩罚升至 +4！",
        delayMs: 920,
      },
      {
        seat: 2,
        type: "play_cards",
        cardIds: ["UNO-R-D2-1"],
        note: "左家再叠「红 +2」，累计 +6 惩罚落到你头上！",
        delayMs: 920,
      },
    ],
  },
  {
    title: "炸弹破除 +N 并顺位传牌",
    instruction: "面临 +6 惩罚时不能出跳过/反转，但「炸弹」可以跳过惩罚并把 +6 顺位甩给下家！打出高亮的炸弹 7777 把 +6 传给右家！",
    expectedAction: "play",
    targetCardIds: ["S-7", "H-7", "C-7", "D-7"],
    wrongHint: "请选中高亮的四张 7（可点「一键选牌」）点击「出牌」，体验炸弹顺位传牌！",
    afterPlayNote: "轰！炸弹将 +6 顺位传给右家，看看右家能不能反炸…",
    scriptAfterPlayer: [
      {
        seat: 1,
        type: "pass",
        note: "右家没有更大炸弹，连吃 6 张 UNO 罚牌！吃 + 牌后须接上一个「红 +2」的红色/红桃花色…",
        delayMs: 1120,
      },
      {
        seat: 1,
        type: "play_cards",
        cardIds: ["H-4"],
        note: "右家按红桃/红色花色打出 ♥4，轮到左家…",
        delayMs: 920,
      },
      {
        seat: 2,
        type: "pass",
        note: "左家过牌摸 1 张 UNO，现在轮到你应对 ♥4！",
        delayMs: 820,
      },
    ],
  },
  {
    title: "反转转向：改变出牌顺序",
    instruction: "桌上 ♥4 对应红色！打出高亮的「红反转」，桌沿方向光环会立即变红并翻转为顺时针，改由左家先接牌。",
    expectedAction: "play",
    targetCardIds: ["UNO-R-REV-1"],
    wrongHint: "请选中高亮的「红反转」牌并点击「出牌」，感受顺时针转向！",
    afterPlayNote: "方向已切换为顺时针！现在轮到左家按红色花色接牌…",
    scriptAfterPlayer: [
      {
        seat: 2,
        type: "play_cards",
        cardIds: ["UNO-R-3-1"],
        note: "不炸就按花色接：左家打出同色「红 3」！",
        delayMs: 960,
      },
      {
        seat: 1,
        type: "pass",
        note: "顺时针轮到右家过牌抽 1 张 UNO，马上轮到你收官！",
        delayMs: 840,
      },
    ],
  },
  {
    title: "含扑克走斗地主轨道 · 终结收官",
    instruction: "左家出的是纯 UNO「红 3」。虽然你最后一张 ♦4 不是红色，但含扑克牌走斗地主轨道（4 > 3）可直接压过！打出 ♦4 通关教学！",
    expectedAction: "play",
    targetCardIds: ["D-4"],
    wrongHint: "选中最后一张扑克「♦4」并点击「出牌」，完成教学收官！",
    afterPlayNote: "教学通关！你已掌握 UNO 模式的全部核心机制！",
    scriptAfterPlayer: [],
  },
];

function mustCard(id: CardId): Card {
  const card = getCardById(id);
  if (!card) throw new Error(`Tutorial card not found: ${id}`);
  return card;
}

function pickThreeRandomTutorialHeroes(): [
  (typeof PLAYABLE_CHARACTER_IDS)[number],
  (typeof PLAYABLE_CHARACTER_IDS)[number],
  (typeof PLAYABLE_CHARACTER_IDS)[number],
] {
  const pool = [...PLAYABLE_CHARACTER_IDS];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }
  return [pool[0]!, pool[1]!, pool[2]!];
}

function buildCuratedTutorialState(playerName: string): GameState {
  const [hero0, hero1, hero2] = pickThreeRandomTutorialHeroes();
  const state = createGameState({
    seed: 20260777,
    config: {
      ruleMode: "uno",
    },
    seats: [
      { name: playerName || "我方", characterId: hero0, score: 1000, isAI: false, connected: true, ready: true },
      { name: "教学陪练甲", characterId: hero1, score: 1000, isAI: true, connected: true, ready: true },
      { name: "教学陪练乙", characterId: hero2, score: 1000, isAI: true, connected: true, ready: true },
    ],
  });

  const seat0Ids: readonly CardId[] = [
    "UNO-B-6-1",
    "UNO-G-6-1",
    "UNO-R-8-1",
    "UNO-B-9-1",
    "UNO-Y-D2-1",
    "S-7",
    "H-7",
    "C-7",
    "D-7",
    "UNO-R-REV-1",
    "D-4",
  ];
  const seat1Ids: readonly CardId[] = [
    "D-8",
    "C-8",
    "UNO-B-D2-1",
    "S-3",
    "H-4",
    "C-9",
    "D-10",
    "D-J",
    "C-Q",
    "C-K",
  ];
  const bottomIds: readonly CardId[] = ["C-3", "H-6", "D-K", "UNO-G-SKIP-1"];
  const seat2Ids: readonly CardId[] = [
    "H-8",
    "S-9",
    "C-10",
    "S-J",
    "H-Q",
    "UNO-R-D2-1",
    "UNO-R-3-1",
    ...bottomIds,
  ];
  const tableId: CardId = "S-2";
  const topUnoDrawId: CardId = "UNO-R-2-1";

  const usedPoker = new Set<string>([tableId, ...seat0Ids, ...seat1Ids, ...seat2Ids]);
  const usedUno = new Set<string>([topUnoDrawId, ...seat0Ids, ...seat1Ids, ...seat2Ids]);

  const remainingPokerDiscard = STANDARD_DECK.filter((c) => !usedPoker.has(c.id));
  const remainingUnoDraw = [
    ...STANDARD_UNO_DECK.filter((c) => !usedUno.has(c.id)),
    mustCard(topUnoDrawId), // Last element is popped FIRST by drawUnoCardsForSeat()!
  ];

  state.phase = "turn_play";
  state.roundNumber = 1;
  state.landlordSeat = 2;
  state.currentSeat = 0;
  state.lastPlaySeat = 2;
  state.highestBid = 3;
  state.multiplier = 3;
  state.turnDirection = 1;
  state.passCount = 0;
  state.bids = [1, 2, 3];
  state.doubleChoices = [1, 1, 1];
  state.bottomCards = bottomIds.map(mustCard);
  state.tableCards = [mustCard(tableId)];
  state.tableCombo = {
    kind: "single",
    mainRank: 15,
    length: 1,
    chainLength: 1,
    bombTier: 0,
  };
  state.discardPile = remainingPokerDiscard;
  state.unoDrawPile = remainingUnoDraw;
  state.unoDiscardPile = [];
  state.unoState = {
    drawPileCount: remainingUnoDraw.length,
    discardPileCount: 0,
    pendingDraw: 0,
    pendingDrawKind: null,
    tableActionCard: null,
    tableActionColor: null,
    reverseCancellable: false,
    extractedComboActive: false,
    anchorColors: ["blue"],
  };

  state.seats[0].hand = sortCardsDesc(seat0Ids.map(mustCard));
  state.seats[1].hand = sortCardsDesc(seat1Ids.map(mustCard));
  state.seats[2].hand = sortCardsDesc(seat2Ids.map(mustCard));
  state.seats[2].playedHandsCount = 1;

  return state;
}

export interface UnoGuidedTutorialOptions {
  readonly aiDelayMs?: number;
}

export class UnoGuidedTutorialSession implements GameSessionAdapter {
  readonly mode = "local" as const;

  private readonly aiDelayMs: number;
  private state: GameState | null = null;
  private listeners = new Set<SessionListener>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private stepIndex = 0;
  private waitingForAI = false;
  private completed = false;
  private statusNote: string | undefined = undefined;
  private disconnected = false;

  constructor(options?: UnoGuidedTutorialOptions) {
    this.aiDelayMs = options?.aiDelayMs ?? 760;
  }

  async connect(options?: SessionConnectOptions): Promise<void> {
    this.clearTimers();
    this.disconnected = false;
    this.stepIndex = 0;
    this.waitingForAI = false;
    this.completed = false;
    this.statusNote = undefined;
    this.state = buildCuratedTutorialState(options?.playerName ?? "我方");
    this.emitSnapshot();
  }

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    if (this.state) {
      listener.onSnapshot(projectStateForSeat(this.state, 0), this.buildRoomInfo());
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  async dispatch(action: ClientAction): Promise<SessionDispatchOutcome> {
    if (!this.state || this.disconnected) {
      return { ok: false, code: "NOT_CONNECTED", error: "教学局尚未开始" };
    }

    if (action.type === "rematch") {
      await this.connect({ playerName: this.state.seats[0].name });
      return { ok: true };
    }

    if (this.completed) {
      return { ok: false, code: "TUTORIAL_COMPLETE", error: "教程已通关" };
    }
    if (this.waitingForAI || this.state.currentSeat !== 0) {
      return { ok: false, code: "WAIT_BOT", error: "请先看对手演示本步效果…" };
    }

    const step = TUTORIAL_STEPS[this.stepIndex];
    if (!step) {
      return { ok: false, code: "TUTORIAL_COMPLETE", error: "教程已通关" };
    }

    // Validate player action matches current guided step
    if (step.expectedAction === "pass") {
      if (action.type !== "pass") {
        this.emitError("TUTORIAL_GUIDE", step.wrongHint);
        return { ok: false, code: "TUTORIAL_GUIDE", error: step.wrongHint };
      }
    } else if (step.expectedAction === "play") {
      if (action.type !== "play_cards") {
        this.emitError("TUTORIAL_GUIDE", step.wrongHint);
        return { ok: false, code: "TUTORIAL_GUIDE", error: step.wrongHint };
      }
      const expectedSet = new Set<string>(step.targetCardIds);
      const exactMatch =
        action.cardIds.length === expectedSet.size &&
        action.cardIds.every((id) => expectedSet.has(id));
      if (!exactMatch) {
        this.emitError("TUTORIAL_GUIDE", step.wrongHint);
        return { ok: false, code: "TUTORIAL_GUIDE", error: step.wrongHint };
      }
    }

    const cmd =
      action.type === "pass"
        ? ({ type: "pass", seat: 0 } as const)
        : action.type === "play_cards"
          ? ({ type: "play_cards", seat: 0, cardIds: action.cardIds, options: action.options } as const)
          : null;
    if (!cmd) {
      return { ok: false, code: "UNSUPPORTED_TUTORIAL_ACTION", error: step.wrongHint };
    }

    const res = engineDispatch(this.state, cmd);
    if (!res.ok) {
      const msg = res.error?.message ?? step.wrongHint;
      this.emitError(res.error?.code ?? "INVALID_ACTION", msg);
      return { ok: false, code: res.error?.code, error: msg };
    }

    this.state = res.state;
    this.statusNote = step.afterPlayNote;

    if (step.scriptAfterPlayer.length === 0 || this.state.phase === "round_end") {
      this.completed = true;
      this.waitingForAI = false;
      this.emitEventsAndSnapshot(res.events);
      return { ok: true };
    }

    this.waitingForAI = true;
    this.emitEventsAndSnapshot(res.events);
    this.runScriptQueue(step.scriptAfterPlayer, 0);
    return { ok: true };
  }

  async disconnect(): Promise<void> {
    this.disconnected = true;
    this.clearTimers();
    this.listeners.clear();
    this.state = null;
  }

  private runScriptQueue(queue: readonly ScriptedBotMove[], idx: number): void {
    const move = queue[idx];
    if (!move || this.disconnected || !this.state) {
      this.waitingForAI = false;
      this.statusNote = undefined;
      this.stepIndex = Math.min(TUTORIAL_STEPS.length - 1, this.stepIndex + 1);
      this.emitSnapshot();
      return;
    }

    const delay = this.aiDelayMs === 0 ? 0 : (move.delayMs ?? this.aiDelayMs);
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (this.disconnected || !this.state) return;

      const cmd =
        move.type === "pass"
          ? ({ type: "pass", seat: move.seat } as const)
          : ({ type: "play_cards", seat: move.seat, cardIds: move.cardIds } as const);

      const res = engineDispatch(this.state, cmd);
      if (!res.ok) {
        this.waitingForAI = false;
        this.emitError(res.error?.code ?? "SCRIPT_ERROR", res.error?.message ?? "教学演示异常");
        return;
      }

      this.state = res.state;
      this.statusNote = move.note;

      const isLast = idx === queue.length - 1;
      if (isLast) {
        this.waitingForAI = false;
        this.stepIndex = Math.min(TUTORIAL_STEPS.length - 1, this.stepIndex + 1);
        this.statusNote = undefined;
        this.emitEventsAndSnapshot(res.events);
      } else {
        this.emitEventsAndSnapshot(res.events);
        this.runScriptQueue(queue, idx + 1);
      }
    }, delay);

    this.timers.add(timer);
  }

  private buildTutorialGuide(): TutorialGuideState {
    const totalSteps = TUTORIAL_STEPS.length;
    if (this.completed) {
      return {
        stepIndex: totalSteps - 1,
        totalSteps,
        title: "UNO 实战教学通关！",
        instruction: "你已经亲手打通了过牌摸 UNO、逐张同色与权重提取、+2 连环叠加、炸弹顺位传牌、反转转向和扑克双轨绝杀！",
        waitingForAI: false,
        completed: true,
        expectedAction: "none",
        targetCardIds: [],
      };
    }

    const step = TUTORIAL_STEPS[this.stepIndex] ?? TUTORIAL_STEPS[0]!;
    return {
      stepIndex: this.stepIndex,
      totalSteps,
      title: step.title,
      instruction: step.instruction,
      statusNote: this.statusNote,
      waitingForAI: this.waitingForAI,
      completed: false,
      expectedAction: this.waitingForAI ? "none" : step.expectedAction,
      targetCardIds: this.waitingForAI ? [] : step.targetCardIds,
    };
  }

  private buildRoomInfo(): SessionRoomInfo {
    return {
      mode: "local",
      hostSeat: 0,
      mySeat: 0,
      connected: !this.disconnected,
      waitingForPlayers: false,
      humanCount: 1,
      timer: null,
      tutorialGuide: this.buildTutorialGuide(),
    };
  }

  private emitSnapshot(): void {
    if (!this.state) return;
    const view = projectStateForSeat(this.state, 0);
    const info = this.buildRoomInfo();
    for (const listener of this.listeners) {
      listener.onSnapshot(view, info);
    }
  }

  private emitEventsAndSnapshot(events: readonly GameEvent[]): void {
    if (!this.state) return;
    if (events.length > 0) {
      for (const listener of this.listeners) {
        listener.onEvents(events);
      }
    }
    this.emitSnapshot();
  }

  private emitError(code: string, message: string): void {
    for (const listener of this.listeners) {
      listener.onError?.(code, message);
    }
  }

  private clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }
}
