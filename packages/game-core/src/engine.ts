import { hasAnyLegalCaesarCut, previewCaesarCut } from "./caesar.js";
import { createStandardDeck, getCardById, nextSeat, shuffleCards, sortCardsDesc } from "./cards.js";
import { analyzeCombo, canBeat, hasAnyBeatingMove } from "./combos.js";
import { createInitialSkillState, getCharacterDefinition } from "./characters.js";
import { GameCommandSchema } from "./schemas.js";
import { assignArgineMission, triggerSkillHook } from "./skills.js";
import type {
  Card,
  CharacterId,
  CharacterSkillState,
  DispatchError,
  DispatchResult,
  GameCommand,
  GameEvent,
  GameState,
  MatchConfig,
  RoundSettlement,
  SeatIndex,
  SeatState,
  TeamSide,
} from "./types.js";

export const DEFAULT_MATCH_CONFIG: MatchConfig = Object.freeze({
  baseScore: 1,
  maxMultiplier: 256,
  startingScore: 1000,
  defaultResponseDurationMs: 6000,
});

export interface CreateSeatInit {
  readonly name?: string;
  readonly characterId?: CharacterId;
  readonly isAI?: boolean;
  readonly connected?: boolean;
  readonly ready?: boolean;
  readonly score?: number;
}

export interface CreateGameOptions {
  readonly seed?: number;
  readonly config?: Partial<MatchConfig>;
  readonly seats?: readonly [CreateSeatInit?, CreateSeatInit?, CreateSeatInit?];
  readonly startingBidder?: SeatIndex;
}

function createSeatState(seat: SeatIndex, init: CreateSeatInit | undefined, startingScore: number): SeatState {
  const characterId: CharacterId = init?.characterId ?? (seat === 0 ? "lahire" : seat === 1 ? "caesar" : "h_q_judith");
  const def = getCharacterDefinition(characterId);
  return {
    seat,
    name: init?.name ?? (seat === 0 ? "我方" : `${def.cardCode} ${def.nameZh}`),
    characterId,
    isAI: init?.isAI ?? seat !== 0,
    connected: init?.connected ?? true,
    ready: init?.ready ?? (init?.isAI ?? seat !== 0),
    hand: [],
    score: init?.score ?? startingScore,
    skillState: createInitialSkillState(characterId),
    reactionMode: "AUTO",
    playedHandsCount: 0,
    turnResponseCount: 0,
    matchResponseMuted: false,
  };
}

export function createGameState(options?: CreateGameOptions): GameState {
  const config: MatchConfig = {
    baseScore: options?.config?.baseScore ?? DEFAULT_MATCH_CONFIG.baseScore,
    maxMultiplier:
      options?.config?.maxMultiplier !== undefined
        ? options.config.maxMultiplier
        : DEFAULT_MATCH_CONFIG.maxMultiplier,
    startingScore: options?.config?.startingScore ?? DEFAULT_MATCH_CONFIG.startingScore,
    defaultResponseDurationMs:
      options?.config?.defaultResponseDurationMs ?? DEFAULT_MATCH_CONFIG.defaultResponseDurationMs,
  };

  const seat0 = createSeatState(0, options?.seats?.[0], config.startingScore);
  const seat1 = createSeatState(1, options?.seats?.[1], config.startingScore);
  const seat2 = createSeatState(2, options?.seats?.[2], config.startingScore);

  return {
    config,
    phase: "character_select",
    roundNumber: 0,
    redealCount: 0,
    startingBidder: options?.startingBidder ?? 0,
    currentSeat: options?.startingBidder ?? 0,
    landlordSeat: null,
    highestBid: 0,
    highestBidder: null,
    bids: [null, null, null],
    seats: [seat0, seat1, seat2],
    bottomCards: [],
    revealedBottomCards: [],
    tableCards: [],
    tableCombo: null,
    lastPlaySeat: null,
    passCount: 0,
    discardPile: [],
    doubleReceive: null,
    pendingResolve: null,
    activeTableTrap: null,
    generatedCardsCount: 0,
    bombCount: 0,
    rocketCount: 0,
    multiplier: 1,
    settlement: null,
    rngState: (options?.seed ?? 0x13579bdf) >>> 0,
  };
}

function cloneSkillStateDeep(skill: CharacterSkillState): CharacterSkillState {
  if (skill.kind === "argine") {
    return { ...skill, mission: skill.mission ? { ...skill.mission } : null };
  }
  if (skill.kind === "pallas") {
    return { ...skill, trappedCardIds: skill.trappedCardIds.slice() };
  }
  return { ...skill };
}

function cloneState(state: GameState): GameState {
  return {
    config: { ...state.config },
    phase: state.phase,
    roundNumber: state.roundNumber,
    redealCount: state.redealCount,
    startingBidder: state.startingBidder,
    currentSeat: state.currentSeat,
    landlordSeat: state.landlordSeat,
    highestBid: state.highestBid,
    highestBidder: state.highestBidder,
    bids: [state.bids[0], state.bids[1], state.bids[2]],
    seats: state.seats.map((seat) => ({
      ...seat,
      hand: seat.hand.slice(),
      skillState: cloneSkillStateDeep(seat.skillState),
    })) as [SeatState, SeatState, SeatState],
    bottomCards: state.bottomCards.slice(),
    revealedBottomCards: state.revealedBottomCards.slice(),
    tableCards: state.tableCards.slice(),
    tableCombo: state.tableCombo ? { ...state.tableCombo } : null,
    lastPlaySeat: state.lastPlaySeat,
    passCount: state.passCount,
    discardPile: state.discardPile.slice(),
    doubleReceive: state.doubleReceive ? { ...state.doubleReceive } : null,
    pendingResolve: state.pendingResolve
      ? { ...state.pendingResolve, queue: state.pendingResolve.queue.slice() }
      : null,
    activeTableTrap: state.activeTableTrap
      ? {
          ownerSeat: state.activeTableTrap.ownerSeat,
          trapCardIds: state.activeTableTrap.trapCardIds.slice(),
        }
      : null,
    generatedCardsCount: state.generatedCardsCount,
    bombCount: state.bombCount,
    rocketCount: state.rocketCount,
    multiplier: state.multiplier,
    settlement: state.settlement
      ? {
          ...state.settlement,
          deltas: [...state.settlement.deltas] as [number, number, number],
          newScores: [...state.settlement.newScores] as [number, number, number],
        }
      : null,
    rngState: state.rngState,
  };
}

export function computeMultiplier(
  bid: number,
  bombCount: number,
  rocketCount: number,
  springFactor: 1 | 2,
  maxMultiplier: number | null,
): { readonly rawMultiplier: number; readonly multiplier: number; readonly capped: boolean } {
  const rawMultiplier = Math.max(1, bid) * 2 ** (bombCount + rocketCount) * springFactor;
  if (maxMultiplier !== null && rawMultiplier > maxMultiplier) {
    return { rawMultiplier, multiplier: maxMultiplier, capped: true };
  }
  return { rawMultiplier, multiplier: rawMultiplier, capped: false };
}

function getResponseWindowDurationMs(defaultMs: number, windowIndexInTurn: number): number {
  if (windowIndexInTurn <= 0) return defaultMs;
  if (windowIndexInTurn === 1) return Math.min(defaultMs, 4000);
  return Math.min(defaultMs, 3000);
}

function fail(originalState: GameState, code: string, message: string): DispatchResult {
  const error: DispatchError = { code, message };
  return { ok: false, state: originalState, events: [], error };
}

function dealRoundInternal(
  state: GameState,
  events: GameEvent[],
  options: { readonly isRedeal: boolean; readonly seed?: number; readonly startingBidder?: SeatIndex },
): void {
  state.phase = "dealing";
  if (options.seed !== undefined) {
    state.rngState = options.seed >>> 0;
  }
  if (!options.isRedeal) {
    state.roundNumber += 1;
    state.redealCount = 0;
    if (options.startingBidder !== undefined) {
      state.startingBidder = options.startingBidder;
    }
  }

  const { deck, nextRngState } = shuffleCards(createStandardDeck(), state.rngState);
  state.rngState = nextRngState;

  state.seats[0].hand = sortCardsDesc(deck.slice(0, 17));
  state.seats[1].hand = sortCardsDesc(deck.slice(17, 34));
  state.seats[2].hand = sortCardsDesc(deck.slice(34, 51));
  state.bottomCards = deck.slice(51, 54);
  state.revealedBottomCards = [];
  state.tableCards = [];
  state.tableCombo = null;
  state.lastPlaySeat = null;
  state.passCount = 0;
  state.discardPile = [];
  state.doubleReceive = null;
  state.pendingResolve = null;
  state.activeTableTrap = null;
  state.generatedCardsCount = 0;
  state.landlordSeat = null;
  state.highestBid = 0;
  state.highestBidder = null;
  state.bids = [null, null, null];
  state.bombCount = 0;
  state.rocketCount = 0;
  state.multiplier = 1;
  state.settlement = null;

  for (const seat of state.seats) {
    seat.skillState = createInitialSkillState(seat.characterId);
    seat.playedHandsCount = 0;
    seat.turnResponseCount = 0;
    seat.matchResponseMuted = false;
  }

  events.push({
    type: "DEALT",
    roundNumber: state.roundNumber,
    redealCount: state.redealCount,
    firstBidder: state.startingBidder,
  });

  // Assign random per-round awakening mission for any Argine seat right after dealing
  for (const seat of state.seats) {
    if (seat.skillState.kind === "argine") {
      assignArgineMission(state, seat.seat, events);
    }
  }

  state.phase = "bidding";
  state.currentSeat = state.startingBidder;
}

function findNextPendingPallasSeat(state: GameState, startSeat: SeatIndex): SeatIndex | null {
  const order: SeatIndex[] = [startSeat, nextSeat(startSeat), nextSeat(nextSeat(startSeat))];
  for (const s of order) {
    const skill = state.seats[s].skillState;
    if (skill.kind === "pallas" && !skill.setupDone) {
      return s;
    }
  }
  return null;
}

function finalizeLandlord(
  state: GameState,
  landlordSeat: SeatIndex,
  bid: 1 | 2 | 3,
  forced: boolean,
  events: GameEvent[],
): void {
  state.landlordSeat = landlordSeat;
  state.highestBid = bid;
  state.highestBidder = landlordSeat;
  state.multiplier = computeMultiplier(bid, 0, 0, 1, state.config.maxMultiplier).multiplier;
  state.revealedBottomCards = state.bottomCards.slice();
  state.phase = "landlord_reveal";
  state.currentSeat = landlordSeat;

  triggerSkillHook(state, "onGameStart", landlordSeat, events);

  events.push({
    type: "LANDLORD_DECIDED",
    landlordSeat,
    bid,
    bottomCards: state.revealedBottomCards.slice(),
    forced,
  });
}

function settleRound(state: GameState, winnerSeat: SeatIndex, events: GameEvent[]): void {
  const landlordSeat = state.landlordSeat ?? 0;
  const winnerSide: TeamSide = winnerSeat === landlordSeat ? "landlord" : "farmers";

  const farmers = ([0, 1, 2] as const).filter((s) => s !== landlordSeat);
  const f1 = farmers[0]!;
  const f2 = farmers[1]!;

  const spring =
    winnerSide === "landlord" &&
    state.seats[f1].playedHandsCount === 0 &&
    state.seats[f2].playedHandsCount === 0;
  const antiSpring =
    winnerSide === "farmers" && state.seats[landlordSeat].playedHandsCount <= 1;
  const springFactor: 1 | 2 = spring || antiSpring ? 2 : 1;

  const bid = Math.max(1, state.highestBid);
  const mult = computeMultiplier(
    bid,
    state.bombCount,
    state.rocketCount,
    springFactor,
    state.config.maxMultiplier,
  );
  state.multiplier = mult.multiplier;

  const unitScore = state.config.baseScore * mult.multiplier;
  const deltas: [number, number, number] = [0, 0, 0];
  for (const s of [0, 1, 2] as const) {
    if (s === landlordSeat) {
      deltas[s] = winnerSide === "landlord" ? unitScore * 2 : -unitScore * 2;
    } else {
      deltas[s] = winnerSide === "landlord" ? -unitScore : unitScore;
    }
    state.seats[s].score += deltas[s];
  }

  const settlement: RoundSettlement = {
    winnerSide,
    winnerSeat,
    baseScore: state.config.baseScore,
    bid,
    bombCount: state.bombCount,
    rocketCount: state.rocketCount,
    spring,
    antiSpring,
    springFactor,
    rawMultiplier: mult.rawMultiplier,
    multiplier: mult.multiplier,
    maxMultiplier: state.config.maxMultiplier,
    capped: mult.capped,
    deltas,
    newScores: [state.seats[0].score, state.seats[1].score, state.seats[2].score],
  };

  state.settlement = settlement;
  state.pendingResolve = null;
  state.doubleReceive = null;
  state.activeTableTrap = null;
  state.phase = "round_end";

  events.push({
    type: "ROUND_SETTLED",
    settlement,
  });
}

function advanceTurn(state: GameState, events: GameEvent[]): void {
  state.phase = "turn_advance";
  state.pendingResolve = null;

  if (state.doubleReceive !== null && state.doubleReceive.completed === 1) {
    state.currentSeat = state.doubleReceive.targetSeat;
  } else {
    state.currentSeat = nextSeat(state.lastPlaySeat ?? state.currentSeat);
  }

  state.phase = "turn_play";
  triggerSkillHook(state, "onTurn", state.currentSeat, events);
}

function findEligibleCaesarResponders(state: GameState, sourceSeat: SeatIndex): SeatIndex[] {
  // Condition 4: endgame anti-resurrection protection
  if (state.seats[sourceSeat].hand.length === 0) return [];
  // Condition 2a: table must have at least 2 cards
  if (state.tableCards.length < 2) return [];

  const order: SeatIndex[] = [nextSeat(sourceSeat), nextSeat(nextSeat(sourceSeat)), sourceSeat];
  const eligible: SeatIndex[] = [];

  for (const candidateSeat of order) {
    const seatState = state.seats[candidateSeat];
    // Condition 1: Caesar with remaining charges and quota
    if (seatState.skillState.kind !== "caesar") continue;
    if (seatState.skillState.charges <= 0 || seatState.skillState.quota <= 0) continue;

    // Condition 3: response switch is not OFF and not muted by budget
    if (seatState.matchResponseMuted || seatState.reactionMode === "OFF") continue;
    if (seatState.reactionMode === "AUTO" && candidateSeat === sourceSeat) continue;

    // Condition 2b: at least one legal Caesar cut subset exists
    const maxRemovable = Math.min(3, seatState.skillState.quota, state.tableCards.length - 1);
    if (maxRemovable < 1 || !hasAnyLegalCaesarCut(state.tableCards, maxRemovable)) continue;

    eligible.push(candidateSeat);
  }

  return eligible;
}

function openPendingResolveForSeat(
  state: GameState,
  responderSeat: SeatIndex,
  sourceSeat: SeatIndex,
  remainingQueue: SeatIndex[],
  nowMs: number,
  events: GameEvent[],
): boolean {
  const responder = state.seats[responderSeat];
  if (responder.skillState.kind !== "caesar") return false;
  const maxRemovable = Math.min(3, responder.skillState.quota, state.tableCards.length - 1);
  if (
    responder.skillState.charges <= 0 ||
    maxRemovable < 1 ||
    !hasAnyLegalCaesarCut(state.tableCards, maxRemovable)
  ) {
    return false;
  }

  const windowIndexInTurn = responder.turnResponseCount;
  const durationMs = getResponseWindowDurationMs(state.config.defaultResponseDurationMs, windowIndexInTurn);

  state.phase = "pending_resolve";
  state.pendingResolve = {
    kind: "caesar_cut",
    responderSeat,
    sourceSeat,
    windowIndexInTurn,
    maxRemovable,
    openedAt: nowMs,
    durationMs,
    queue: remainingQueue,
  };

  events.push({
    type: "RESPONSE_WINDOW_OPENED",
    responderSeat,
    sourceSeat,
    maxRemovable,
    durationMs,
    windowIndexInTurn,
  });

  return true;
}

function closePendingResolveOrAdvance(
  state: GameState,
  sourceSeat: SeatIndex,
  remainingQueue: SeatIndex[],
  nowMs: number,
  events: GameEvent[],
): void {
  const queue = remainingQueue.slice();
  while (queue.length > 0) {
    const nextResponder = queue.shift();
    if (nextResponder === undefined) break;
    if (openPendingResolveForSeat(state, nextResponder, sourceSeat, queue, nowMs, events)) {
      return;
    }
  }
  advanceTurn(state, events);
}

export interface DispatchOptions {
  readonly nowMs?: number;
}

export function dispatch(
  currentState: GameState,
  rawCommand: GameCommand,
  options?: DispatchOptions,
): DispatchResult {
  const parsed = GameCommandSchema.safeParse(rawCommand);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return fail(
      currentState,
      "INVALID_COMMAND",
      firstIssue ? `${firstIssue.path.join(".")}: ${firstIssue.message}` : "指令格式无效",
    );
  }

  const command = parsed.data;
  const nowMs = options?.nowMs ?? Date.now();
  const state = cloneState(currentState);
  const events: GameEvent[] = [];

  switch (command.type) {
    case "select_character": {
      if (state.phase !== "character_select" && state.phase !== "round_end") {
        return fail(currentState, "INVALID_PHASE", "当前阶段不可更换角色");
      }
      const seatState = state.seats[command.seat];
      seatState.characterId = command.characterId;
      seatState.skillState = createInitialSkillState(command.characterId);
      return { ok: true, state, events };
    }

    case "start_round": {
      if (state.phase !== "character_select" && state.phase !== "round_end") {
        return fail(currentState, "INVALID_PHASE", "当前阶段不可开始新局");
      }
      dealRoundInternal(state, events, {
        isRedeal: false,
        seed: command.seed,
        startingBidder: command.startingBidder,
      });
      return { ok: true, state, events };
    }

    case "rematch": {
      if (state.phase !== "round_end") {
        return fail(currentState, "INVALID_PHASE", "仅可在结算后开始下一局");
      }
      dealRoundInternal(state, events, {
        isRedeal: false,
        seed: command.seed,
      });
      return { ok: true, state, events };
    }

    case "set_reaction_mode": {
      state.seats[command.seat].reactionMode = command.mode;
      return { ok: true, state, events };
    }

    case "place_bid": {
      if (state.phase !== "bidding") {
        return fail(currentState, "INVALID_PHASE", "当前不在叫地主阶段");
      }
      if (command.seat !== state.currentSeat) {
        return fail(currentState, "NOT_YOUR_TURN", "尚未轮到该席位叫分");
      }
      if (command.bid !== 0 && command.bid <= state.highestBid) {
        return fail(currentState, "BID_TOO_LOW", `叫分必须高于当前最高分（${state.highestBid} 分）`);
      }

      state.bids[command.seat] = command.bid;
      if (command.bid > state.highestBid) {
        state.highestBid = command.bid;
        state.highestBidder = command.seat;
        state.multiplier = computeMultiplier(
          command.bid,
          0,
          0,
          1,
          state.config.maxMultiplier,
        ).multiplier;
      }

      events.push({
        type: "BID_PLACED",
        seat: command.seat,
        bid: command.bid,
        highestBid: state.highestBid,
      });

      if (command.bid === 3) {
        finalizeLandlord(state, command.seat, 3, false, events);
        return { ok: true, state, events };
      }

      const allBid = state.bids[0] !== null && state.bids[1] !== null && state.bids[2] !== null;
      if (allBid) {
        if (state.highestBidder !== null && state.highestBid > 0) {
          finalizeLandlord(state, state.highestBidder, state.highestBid as 1 | 2 | 3, false, events);
        } else if (state.redealCount < 2) {
          state.redealCount += 1;
          dealRoundInternal(state, events, { isRedeal: true });
        } else {
          finalizeLandlord(state, state.startingBidder, 1, true, events);
        }
        return { ok: true, state, events };
      }

      state.currentSeat = nextSeat(state.currentSeat);
      return { ok: true, state, events };
    }

    case "confirm_landlord": {
      if (state.phase !== "landlord_reveal" || state.landlordSeat === null) {
        return fail(currentState, "INVALID_PHASE", "当前不在底牌揭晓阶段");
      }
      const landlord = state.seats[state.landlordSeat];
      if (state.bottomCards.length > 0) {
        landlord.hand = sortCardsDesc([...landlord.hand, ...state.bottomCards]);
        state.bottomCards = [];
      }
      state.lastPlaySeat = null;
      state.passCount = 0;

      const pendingPallas = findNextPendingPallasSeat(state, state.landlordSeat);
      if (pendingPallas !== null) {
        state.phase = "trap_setup";
        state.currentSeat = pendingPallas;
        return { ok: true, state, events };
      }

      state.phase = "turn_play";
      state.currentSeat = state.landlordSeat;
      triggerSkillHook(state, "onTurn", state.landlordSeat, events);
      return { ok: true, state, events };
    }

    case "confirm_traps": {
      if (state.phase !== "trap_setup" || state.landlordSeat === null) {
        return fail(currentState, "INVALID_PHASE", "仅可在开局布设陷阱阶段标记陷阱牌");
      }
      if (command.seat !== state.currentSeat) {
        return fail(currentState, "NOT_YOUR_TURN", "当前不由该席位布设陷阱");
      }
      const seatState = state.seats[command.seat];
      if (seatState.skillState.kind !== "pallas") {
        return fail(currentState, "NOT_PALLAS", "仅帕拉斯可布设陷阱牌");
      }
      if (seatState.skillState.setupDone) {
        return fail(currentState, "TRAP_ALREADY_SET", "陷阱仅可在开局布设一次");
      }
      if (command.cardIds.length > seatState.skillState.maxTraps) {
        return fail(
          currentState,
          "TOO_MANY_TRAPS",
          `最多只能标记 ${seatState.skillState.maxTraps} 张陷阱牌`,
        );
      }

      const ownedSet = new Set<string>(seatState.hand.map((c) => c.id));
      const uniqueIds = new Set<string>();
      for (const id of command.cardIds) {
        if (uniqueIds.has(id)) {
          return fail(currentState, "DUPLICATE_TRAP_CARD", "不能重复标记同一张牌");
        }
        if (!ownedSet.has(id)) {
          return fail(currentState, "CARD_NOT_IN_HAND", "只能标记自己手牌中的牌作为陷阱");
        }
        uniqueIds.add(id);
      }

      seatState.skillState.trappedCardIds = [...uniqueIds];
      seatState.skillState.placedCount = uniqueIds.size;
      seatState.skillState.setupDone = true;

      events.push({
        type: "PALLAS_TRAPS_PLACED",
        seat: command.seat,
        placedCount: uniqueIds.size,
      });

      const nextPallas = findNextPendingPallasSeat(state, nextSeat(command.seat));
      if (nextPallas !== null) {
        state.currentSeat = nextPallas;
        return { ok: true, state, events };
      }

      state.phase = "turn_play";
      state.currentSeat = state.landlordSeat;
      state.lastPlaySeat = null;
      state.passCount = 0;
      triggerSkillHook(state, "onTurn", state.landlordSeat, events);
      return { ok: true, state, events };
    }

    case "play_cards": {
      if (state.phase !== "turn_play") {
        return fail(currentState, "INVALID_PHASE", "当前不在出牌阶段");
      }
      if (command.seat !== state.currentSeat) {
        return fail(currentState, "NOT_YOUR_TURN", "尚未轮到你出牌");
      }

      const seatState = state.seats[command.seat];
      const handMap = new Map<string, Card>(seatState.hand.map((c) => [c.id, c]));
      const playedCards: Card[] = [];
      const playedIdSet = new Set<string>();

      for (const id of command.cardIds) {
        if (playedIdSet.has(id)) {
          return fail(currentState, "DUPLICATE_CARD", "出牌包含重复卡牌");
        }
        const owned = handMap.get(id);
        if (!owned) {
          const validCard = getCardById(id);
          return fail(
            currentState,
            "CARD_NOT_IN_HAND",
            validCard ? `手牌中不包含 ${validCard.label}` : "手牌中不包含所选牌",
          );
        }
        playedIdSet.add(id);
        playedCards.push(owned);
      }

      const combo = analyzeCombo(playedCards);
      if (!combo) {
        return fail(currentState, "INVALID_COMBO", "不是合法牌型");
      }

      const isLead = state.tableCombo === null;
      if (!isLead && !canBeat(combo, state.tableCombo)) {
        return fail(currentState, "CANNOT_BEAT", "无法压过桌面牌型");
      }

      const remainingHand = seatState.hand.filter((card) => !playedIdSet.has(card.id));

      const isDoubleReceiveFirst =
        state.doubleReceive !== null &&
        state.doubleReceive.targetSeat === command.seat &&
        state.doubleReceive.completed === 0;
      const isDoubleReceiveSecond =
        state.doubleReceive !== null &&
        state.doubleReceive.targetSeat === command.seat &&
        state.doubleReceive.completed === 1;

      // Anti-deadlock constraint for La Hire's double-receive 1st play
      if (isDoubleReceiveFirst && combo.bombTier === 0 && remainingHand.length > 0) {
        if (!hasAnyBeatingMove(remainingHand, combo)) {
          return fail(
            currentState,
            "DOUBLE_RECEIVE_NO_FOLLOWUP",
            "双接第 1 手后无合法后续压制牌，请重选、出炸弹或过牌",
          );
        }
      }

      // Move old table cards to discard pile to preserve strict card conservation
      if (state.tableCards.length > 0) {
        state.discardPile.push(...state.tableCards);
      }

      const prevLastPlaySeat = state.lastPlaySeat;
      const incomingTrap = !isLead ? state.activeTableTrap : null;
      const trapTriggered =
        incomingTrap !== null &&
        incomingTrap.ownerSeat !== command.seat &&
        remainingHand.length > 0;
      const effectivePlaySeat: SeatIndex = trapTriggered ? incomingTrap.ownerSeat : command.seat;

      seatState.hand = remainingHand;
      seatState.playedHandsCount += 1;

      const sortedPlayed = sortCardsDesc(playedCards);
      state.tableCards = sortedPlayed;
      state.tableCombo = combo;
      state.lastPlaySeat = effectivePlaySeat;
      state.passCount = 0;

      // Update Pallas trap state (either hijack triggered, or arm a newly played trap)
      if (trapTriggered && incomingTrap) {
        state.activeTableTrap = null;
        // If the victim also played any of their own marked trap cards, consume those marks cleanly
        if (seatState.skillState.kind === "pallas" && seatState.skillState.trappedCardIds.length > 0) {
          seatState.skillState.trappedCardIds = seatState.skillState.trappedCardIds.filter(
            (id) => !playedIdSet.has(id),
          );
        }
        const trapOwner = state.seats[incomingTrap.ownerSeat];
        if (trapOwner.skillState.kind === "pallas") {
          trapOwner.skillState.triggeredCount += 1;
        }
      } else {
        state.activeTableTrap = null;
        if (seatState.skillState.kind === "pallas" && seatState.skillState.trappedCardIds.length > 0) {
          const playedTraps = seatState.skillState.trappedCardIds.filter((id) => playedIdSet.has(id));
          if (playedTraps.length > 0) {
            seatState.skillState.trappedCardIds = seatState.skillState.trappedCardIds.filter(
              (id) => !playedIdSet.has(id),
            );
            if (remainingHand.length > 0) {
              state.activeTableTrap = {
                ownerSeat: command.seat,
                trapCardIds: playedTraps,
              };
            }
          }
        }
      }

      events.push({
        type: "CARDS_PLAYED",
        seat: command.seat,
        cards: sortedPlayed,
        combo,
        remainingCount: remainingHand.length,
      });

      if (trapTriggered && incomingTrap) {
        events.push({
          type: "PALLAS_TRAP_TRIGGERED",
          ownerSeat: incomingTrap.ownerSeat,
          victimSeat: command.seat,
          cards: sortedPlayed,
          combo,
        });
      }

      if (combo.kind === "bomb" || combo.kind === "rocket") {
        if (combo.kind === "bomb") state.bombCount += 1;
        else state.rocketCount += 1;
        state.multiplier = computeMultiplier(
          Math.max(1, state.highestBid),
          state.bombCount,
          state.rocketCount,
          1,
          state.config.maxMultiplier,
        ).multiplier;
        events.push({
          type: "BOMB_TRIGGERED",
          seat: effectivePlaySeat,
          kind: combo.kind,
          multiplier: state.multiplier,
          bombCount: state.bombCount,
          rocketCount: state.rocketCount,
        });
      }

      if (isLead) {
        triggerSkillHook(state, "onLead", effectivePlaySeat, events, { cards: sortedPlayed, combo });
      } else {
        triggerSkillHook(state, "onBeat", effectivePlaySeat, events, { cards: sortedPlayed, combo });
        if (!trapTriggered && prevLastPlaySeat !== null && prevLastPlaySeat !== command.seat) {
          triggerSkillHook(state, "onBeaten", prevLastPlaySeat, events, {
            cards: sortedPlayed,
            combo,
          });
        }
      }

      // Resolve active doubleReceive state before onAnyPlay potentially triggers a fresh one
      if (trapTriggered && state.doubleReceive) {
        const dr = state.doubleReceive;
        state.doubleReceive = null;
        events.push({
          type: "DOUBLE_RECEIVE_UPDATED",
          status: "cleared_by_trap",
          sourceSeat: dr.sourceSeat,
          targetSeat: dr.targetSeat,
          completed: dr.completed,
          required: 2,
        });
      } else if (isDoubleReceiveFirst && state.doubleReceive) {
        const dr = state.doubleReceive;
        if (remainingHand.length === 0) {
          state.doubleReceive = null;
          events.push({
            type: "DOUBLE_RECEIVE_UPDATED",
            status: "cleared_by_end",
            sourceSeat: dr.sourceSeat,
            targetSeat: dr.targetSeat,
            completed: 1,
            required: 2,
          });
        } else if (combo.bombTier >= 1) {
          state.doubleReceive = null;
          events.push({
            type: "DOUBLE_RECEIVE_UPDATED",
            status: "broken_by_bomb",
            sourceSeat: dr.sourceSeat,
            targetSeat: dr.targetSeat,
            completed: 1,
            required: 2,
          });
        } else {
          dr.completed = 1;
          events.push({
            type: "DOUBLE_RECEIVE_UPDATED",
            status: "progressed",
            sourceSeat: dr.sourceSeat,
            targetSeat: dr.targetSeat,
            completed: 1,
            required: 2,
          });
        }
      } else if (isDoubleReceiveSecond && state.doubleReceive) {
        const dr = state.doubleReceive;
        state.doubleReceive = null;
        events.push({
          type: "DOUBLE_RECEIVE_UPDATED",
          status: "completed",
          sourceSeat: dr.sourceSeat,
          targetSeat: dr.targetSeat,
          completed: 2,
          required: 2,
        });
      }

      // Run global onAnyPlay hooks (La Hire progress/doubleReceive & Argine mission/letter duplication)
      triggerSkillHook(state, "onAnyPlay", effectivePlaySeat, events, { cards: sortedPlayed, combo });

      // Endgame check (zero-deadlock & anti-resurrection protection)
      if (remainingHand.length === 0) {
        settleRound(state, command.seat, events);
        return { ok: true, state, events };
      }

      // Check silent-gated response window (`pending_resolve`)
      const responders = findEligibleCaesarResponders(state, effectivePlaySeat);
      if (responders.length > 0) {
        const firstResponder = responders[0]!;
        if (
          openPendingResolveForSeat(
            state,
            firstResponder,
            effectivePlaySeat,
            responders.slice(1),
            nowMs,
            events,
          )
        ) {
          return { ok: true, state, events };
        }
      }

      advanceTurn(state, events);
      return { ok: true, state, events };
    }

    case "pass": {
      if (state.phase !== "turn_play") {
        return fail(currentState, "INVALID_PHASE", "当前不在出牌阶段");
      }
      if (command.seat !== state.currentSeat) {
        return fail(currentState, "NOT_YOUR_TURN", "尚未轮到你操作");
      }
      if (state.tableCombo === null) {
        return fail(currentState, "CANNOT_PASS_ON_LEAD", "先手回合必须出牌");
      }

      const seatState = state.seats[command.seat];
      if (state.doubleReceive !== null && state.doubleReceive.targetSeat === command.seat) {
        if (state.doubleReceive.completed === 1) {
          // Only allow pass on 2nd hand if Caesar's cut rendered no legal beating move available
          if (hasAnyBeatingMove(seatState.hand, state.tableCombo)) {
            return fail(
              currentState,
              "DOUBLE_RECEIVE_MUST_CONTINUE",
              "双接第 2 手必须继续压制当前桌面牌型",
            );
          }
        }
        const dr = state.doubleReceive;
        state.doubleReceive = null;
        events.push({
          type: "DOUBLE_RECEIVE_UPDATED",
          status: "cleared_by_pass",
          sourceSeat: dr.sourceSeat,
          targetSeat: dr.targetSeat,
          completed: dr.completed,
          required: 2,
        });
      }

      state.passCount += 1;
      triggerSkillHook(state, "onPass", command.seat, events);

      const upcomingSeat = nextSeat(command.seat);
      const trickCleared = state.lastPlaySeat !== null && upcomingSeat === state.lastPlaySeat;
      if (trickCleared) {
        if (state.tableCards.length > 0) {
          state.discardPile.push(...state.tableCards);
        }
        state.tableCards = [];
        state.tableCombo = null;
        state.passCount = 0;
        state.activeTableTrap = null;
        for (const s of state.seats) {
          s.turnResponseCount = 0;
        }
      }

      events.push({
        type: "PASSED",
        seat: command.seat,
        trickCleared,
      });

      state.phase = "turn_advance";
      state.currentSeat = upcomingSeat;
      state.phase = "turn_play";
      triggerSkillHook(state, "onTurn", upcomingSeat, events);

      return { ok: true, state, events };
    }

    case "caesar_cut": {
      if (state.phase !== "pending_resolve" || state.pendingResolve === null) {
        return fail(currentState, "NO_RESPONSE_WINDOW", "当前不在响应削牌窗口内");
      }
      const pending = state.pendingResolve;
      if (command.seat !== pending.responderSeat) {
        return fail(currentState, "NOT_RESPONDER", "当前响应权不属于该席位");
      }
      const responder = state.seats[command.seat];
      if (responder.skillState.kind !== "caesar") {
        return fail(currentState, "NOT_CAESAR", "仅凯撒可发动分而治之");
      }
      if (responder.skillState.charges <= 0 || responder.skillState.quota < command.removeCardIds.length) {
        return fail(currentState, "INSUFFICIENT_RESOURCES", "凯撒技能次数或削牌额度不足");
      }

      const preview = previewCaesarCut(
        state.tableCards,
        command.removeCardIds,
        Math.min(3, responder.skillState.quota, state.tableCards.length - 1),
      );
      if (!preview.legal || !preview.remainingCombo) {
        return fail(
          currentState,
          preview.reason ?? "INVALID_CAESAR_CUT",
          preview.message ?? "削牌后剩余牌型不合法",
        );
      }

      const removeSet = new Set<string>(command.removeCardIds);
      const removedCards = state.tableCards.filter((card) => removeSet.has(card.id));

      // Move removed cards to discard pile -> strict card conservation
      state.discardPile.push(...removedCards);
      state.tableCards = preview.remainingCards.slice();
      state.tableCombo = preview.remainingCombo;

      // If Caesar snipped away every trapped card on the table, disarm Pallas's trap
      if (state.activeTableTrap !== null) {
        const remainingTraps = state.activeTableTrap.trapCardIds.filter((id) => !removeSet.has(id));
        if (remainingTraps.length === 0) {
          events.push({
            type: "PALLAS_TRAP_DISARMED",
            ownerSeat: state.activeTableTrap.ownerSeat,
            disarmedBySeat: command.seat,
          });
          state.activeTableTrap = null;
        } else {
          state.activeTableTrap = {
            ownerSeat: state.activeTableTrap.ownerSeat,
            trapCardIds: remainingTraps,
          };
        }
      }

      responder.skillState.charges -= 1;
      responder.skillState.quota -= removedCards.length;
      responder.turnResponseCount += 1;

      if (state.doubleReceive !== null && state.doubleReceive.completed === 1) {
        state.doubleReceive.disruptedByCaesar = true;
      }

      events.push({
        type: "CAESAR_CUT",
        seat: command.seat,
        removedCards,
        remainingCards: state.tableCards.slice(),
        remainingCombo: preview.remainingCombo,
        chargesLeft: responder.skillState.charges,
        quotaLeft: responder.skillState.quota,
      });

      events.push({
        type: "RESPONSE_WINDOW_CLOSED",
        responderSeat: command.seat,
        reason: "cut",
      });

      closePendingResolveOrAdvance(state, pending.sourceSeat, pending.queue, nowMs, events);
      return { ok: true, state, events };
    }

    case "reaction_pass": {
      if (state.phase !== "pending_resolve" || state.pendingResolve === null) {
        return fail(currentState, "NO_RESPONSE_WINDOW", "当前不在响应窗口内");
      }
      const pending = state.pendingResolve;
      if (command.seat !== pending.responderSeat) {
        return fail(currentState, "NOT_RESPONDER", "当前响应权不属于该席位");
      }

      const responder = state.seats[command.seat];
      responder.turnResponseCount += 1;

      if (command.hesitated) {
        events.push({
          type: "REACTION_HESITATED",
          seat: command.seat,
        });
      }

      events.push({
        type: "RESPONSE_WINDOW_CLOSED",
        responderSeat: command.seat,
        reason: command.timedOut ? "timeout" : "pass",
      });

      closePendingResolveOrAdvance(state, pending.sourceSeat, pending.queue, nowMs, events);
      return { ok: true, state, events };
    }
  }
}

/**
 * Helper used by authoritative server to mute a seat for the rest of the round when its
 * 60s per-match response budget is exhausted.
 */
export function setSeatMatchResponseMuted(state: GameState, seat: SeatIndex, muted: boolean): GameState {
  const next = cloneState(state);
  next.seats[seat].matchResponseMuted = muted;
  return next;
}
