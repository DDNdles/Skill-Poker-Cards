import { hasAnyLegalCaesarCut, previewCaesarCut } from "./caesar.js";
import {
  NORMAL_RANKS,
  SUITS,
  createBluffDisguiseCards,
  createGeneratedCard,
  createStandardDeck,
  createStandardUnoDeck,
  createWildDisguisedCard,
  getCardById,
  nextRandom,
  nextSeat,
  restoreRealCard,
  shuffleCards,
  sortCardsAsc,
  sortCardsDesc,
  stepSeat,
} from "./cards.js";
import {
  analyzeCombo,
  boostRankInOrder,
  buildComboFromBluffClaim,
  canBeat,
  checkTableRuleConstraints,
  classifyColorPattern,
  effectiveCompareRank,
  findMovesContainingAllCards,
  generateLegalMoves,
  hasAnyBeatingMove,
  type ComboRuleContext,
} from "./combos.js";
import {
  PLAYABLE_CHARACTER_IDS,
  createInitialSkillState,
  getCharacterDefinition,
  getCharlesDecreeInfo,
} from "./characters.js";
import { GameCommandSchema } from "./schemas.js";
import {
  assignArgineMission,
  checkAlexandreSacredCut,
  nextAvailableGenSeq,
  triggerSkillHook,
} from "./skills.js";
import {
  getHighestCardsAnchorColors,
  hasAnyBombOrRocket,
  hasAnyUnoLegalMove,
  isUnoTableEmpty,
  pickPreferredUnoColorForHand,
  validateUnoPlay,
  type ConcreteUnoColor,
} from "./uno.js";
import {
  TABLE_PROP_COSTS,
  TACTICAL_ITEM_DEFINITIONS,
  areHeroSkillsEnabledForMode,
  createEmptySeatStatusEffects,
  createEmptyUnoTableState,
  isUnoRuleMode,
  normalizeGameRuleMode,
  normalizeItemInventory,
  type BidValue,
  Card,
  CardId,
  CharacterId,
  CharacterSkillState,
  CharlesDecreeId,
  Combo,
  DispatchError,
  DispatchResult,
  DoubleFactor,
  GameCommand,
  GameEvent,
  GameState,
  MatchConfig,
  PlayerViewState,
  RoundSettlement,
  SeatIndex,
  SeatState,
  SeatStatusEffects,
  TableRuleState,
  TacticalItemId,
  TacticalItemInventory,
  TeamSide,
  UnoColor,
} from "./types.js";

export const DEFAULT_CAESAR_RESPONSE_DURATION_MS = 10_000;

export const DEFAULT_MATCH_CONFIG: MatchConfig = Object.freeze({
  baseScore: 1,
  maxMultiplier: 256,
  startingScore: 1000,
  defaultResponseDurationMs: 6000,
  caesarResponseDurationMs: DEFAULT_CAESAR_RESPONSE_DURATION_MS,
});

export interface CreateSeatInit {
  readonly name?: string;
  readonly characterId?: CharacterId;
  readonly isAI?: boolean;
  readonly connected?: boolean;
  readonly ready?: boolean;
  readonly score?: number;
  readonly itemInventory?: Readonly<Partial<TacticalItemInventory>>;
}

export interface CreateGameOptions {
  readonly seed?: number;
  readonly config?: Partial<MatchConfig>;
  readonly seats?: readonly [CreateSeatInit?, CreateSeatInit?, CreateSeatInit?];
  readonly startingBidder?: SeatIndex;
}

function createEmptyTableRuleState(revolutionActive = false): TableRuleState {
  return {
    revolutionActive,
    lockedColorPattern: null,
    lockedOutSeats: [],
  };
}

function createSeatState(
  seat: SeatIndex,
  init: CreateSeatInit | undefined,
  startingScore: number,
  skillsEnabled: boolean,
): SeatState {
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
    skillState: skillsEnabled ? createInitialSkillState(characterId) : { kind: "none" },
    itemInventory: normalizeItemInventory(init?.itemInventory),
    statusEffects: createEmptySeatStatusEffects(),
    reactionMode: "AUTO",
    playedHandsCount: 0,
    turnResponseCount: 0,
    matchResponseMuted: false,
    lastLeadKind: null,
  };
}

export function createGameState(options?: CreateGameOptions): GameState {
  const ruleMode = normalizeGameRuleMode(options?.config?.ruleMode);
  const skillsEnabled = areHeroSkillsEnabledForMode(ruleMode);
  const unoActive = isUnoRuleMode(ruleMode);
  const config: MatchConfig = {
    roundLimit: options?.config?.roundLimit,
    ruleMode,
    baseScore: options?.config?.baseScore ?? DEFAULT_MATCH_CONFIG.baseScore,
    maxMultiplier:
      options?.config?.maxMultiplier !== undefined
        ? options.config.maxMultiplier
        : DEFAULT_MATCH_CONFIG.maxMultiplier,
    startingScore: options?.config?.startingScore ?? DEFAULT_MATCH_CONFIG.startingScore,
    defaultResponseDurationMs:
      options?.config?.defaultResponseDurationMs ?? DEFAULT_MATCH_CONFIG.defaultResponseDurationMs,
    caesarResponseDurationMs:
      options?.config?.caesarResponseDurationMs ??
      (options?.config?.defaultResponseDurationMs !== undefined
        ? Math.max(options.config.defaultResponseDurationMs, DEFAULT_CAESAR_RESPONSE_DURATION_MS)
        : DEFAULT_CAESAR_RESPONSE_DURATION_MS),
  };

  const seat0 = createSeatState(0, options?.seats?.[0], config.startingScore, skillsEnabled);
  const seat1 = createSeatState(1, options?.seats?.[1], config.startingScore, skillsEnabled);
  const seat2 = createSeatState(2, options?.seats?.[2], config.startingScore, skillsEnabled);

  return {
    config,
    phase: "character_select",
    roundNumber: 0,
    redealCount: 0,
    startingBidder: options?.startingBidder ?? 0,
    currentSeat: options?.startingBidder ?? 0,
    turnDirection: 1,
    landlordSeat: null,
    draftOptions: [[], [], []],
    draftPicks: [null, null, null],
    introConfirmed: [false, false, false],
    highestBid: 0,
    highestBidder: null,
    bids: [null, null, null],
    bidEligibleSeats: [0, 1, 2],
    bidTieRound: 0,
    bidTieFloor: 0,
    doubleChoices: [null, null, null],
    seats: [seat0, seat1, seat2],
    bottomCards: [],
    revealedBottomCards: [],
    tableCards: [],
    tableCombo: null,
    lastPlaySeat: null,
    passCount: 0,
    discardPile: [],
    unoDrawPile: [],
    unoDiscardPile: [],
    unoState: unoActive ? createEmptyUnoTableState() : null,
    doubleReceive: null,
    pendingResolve: null,
    activeTableTrap: null,
    activeDecrees: [],
    tableRuleState: createEmptyTableRuleState(),
    tableBluff: null,
    lastBeatenCards: [],
    generatedCardsCount: 0,
    bombCount: 0,
    rocketCount: 0,
    longComboSurgeCount: 0,
    multiplier: 1,
    settlement: null,
    rngState: (options?.seed ?? 0x13579bdf) >>> 0,
  };
}

function cloneSkillStateDeep(skill: CharacterSkillState): CharacterSkillState {
  switch (skill.kind) {
    case "argine":
      return { ...skill, mission: skill.mission ? { ...skill.mission } : null };
    case "pallas":
      return { ...skill, trappedCardIds: skill.trappedCardIds.slice() };
    case "rachel":
      return {
        ...skill,
        draftPool: skill.draftPool.slice(),
        mandatoryCardIds: skill.mandatoryCardIds.slice(),
      };
    case "charles":
      return { ...skill, offeredDecrees: skill.offeredDecrees.slice() };
    default:
      return { ...skill };
  }
}

function cloneStatusEffectsDeep(fx: SeatStatusEffects): SeatStatusEffects {
  return {
    fogOfWar: fx.fogOfWar
      ? {
          ...fx.fogOfWar,
          revealedCardIds: fx.fogOfWar.revealedCardIds.slice(),
        }
      : null,
    dayunTruck: fx.dayunTruck
      ? {
          ...fx.dayunTruck,
          dyingCardIds: fx.dayunTruck.dyingCardIds.slice(),
        }
      : null,
    zhangXuefeng: fx.zhangXuefeng ? { ...fx.zhangXuefeng } : null,
    troublemaker: fx.troublemaker
      ? {
          ...fx.troublemaker,
          shuffledOrder: fx.troublemaker.shuffledOrder.slice(),
        }
      : null,
  };
}

function cloneState(state: GameState): GameState {
  return {
    config: { ...state.config },
    phase: state.phase,
    roundNumber: state.roundNumber,
    redealCount: state.redealCount,
    startingBidder: state.startingBidder,
    currentSeat: state.currentSeat,
    turnDirection: state.turnDirection,
    landlordSeat: state.landlordSeat,
    draftOptions: [
      state.draftOptions[0].slice(),
      state.draftOptions[1].slice(),
      state.draftOptions[2].slice(),
    ],
    draftPicks: [state.draftPicks[0], state.draftPicks[1], state.draftPicks[2]],
    introConfirmed: [state.introConfirmed[0], state.introConfirmed[1], state.introConfirmed[2]],
    highestBid: state.highestBid,
    highestBidder: state.highestBidder,
    bids: [state.bids[0], state.bids[1], state.bids[2]],
    bidEligibleSeats: state.bidEligibleSeats.slice(),
    bidTieRound: state.bidTieRound,
    bidTieFloor: state.bidTieFloor,
    doubleChoices: [state.doubleChoices[0], state.doubleChoices[1], state.doubleChoices[2]],
    seats: state.seats.map((seat) => ({
      ...seat,
      hand: seat.hand.slice(),
      skillState: cloneSkillStateDeep(seat.skillState),
      itemInventory: { ...seat.itemInventory },
      statusEffects: cloneStatusEffectsDeep(seat.statusEffects),
    })) as [SeatState, SeatState, SeatState],
    bottomCards: state.bottomCards.slice(),
    revealedBottomCards: state.revealedBottomCards.slice(),
    tableCards: state.tableCards.slice(),
    tableCombo: state.tableCombo ? { ...state.tableCombo } : null,
    lastPlaySeat: state.lastPlaySeat,
    passCount: state.passCount,
    discardPile: state.discardPile.slice(),
    unoDrawPile: state.unoDrawPile.slice(),
    unoDiscardPile: state.unoDiscardPile.slice(),
    unoState: state.unoState
      ? {
          ...state.unoState,
          anchorColors: state.unoState.anchorColors.slice(),
        }
      : null,
    doubleReceive: state.doubleReceive
      ? {
          ...state.doubleReceive,
          baseCombo: { ...state.doubleReceive.baseCombo },
          firstPlayCards: state.doubleReceive.firstPlayCards
            ? state.doubleReceive.firstPlayCards.slice()
            : null,
          firstPlayCombo: state.doubleReceive.firstPlayCombo
            ? { ...state.doubleReceive.firstPlayCombo }
            : null,
        }
      : null,
    pendingResolve: state.pendingResolve
      ? { ...state.pendingResolve, queue: state.pendingResolve.queue.slice() }
      : null,
    activeTableTrap: state.activeTableTrap
      ? {
          ownerSeat: state.activeTableTrap.ownerSeat,
          trapCardIds: state.activeTableTrap.trapCardIds.slice(),
        }
      : null,
    activeDecrees: state.activeDecrees.slice(),
    tableRuleState: {
      revolutionActive: state.tableRuleState.revolutionActive,
      lockedColorPattern: state.tableRuleState.lockedColorPattern,
      lockedOutSeats: state.tableRuleState.lockedOutSeats.slice(),
    },
    tableBluff: state.tableBluff
      ? {
          ...state.tableBluff,
          realCards: state.tableBluff.realCards.slice(),
          disguisedCards: state.tableBluff.disguisedCards.slice(),
          claimedCombo: { ...state.tableBluff.claimedCombo },
          previousTableCardIds: state.tableBluff.previousTableCardIds.slice(),
          previousTrap: state.tableBluff.previousTrap
            ? {
                ownerSeat: state.tableBluff.previousTrap.ownerSeat,
                trapCardIds: state.tableBluff.previousTrap.trapCardIds.slice(),
              }
            : null,
        }
      : null,
    lastBeatenCards: state.lastBeatenCards.slice(),
    generatedCardsCount: state.generatedCardsCount,
    bombCount: state.bombCount,
    rocketCount: state.rocketCount,
    longComboSurgeCount: state.longComboSurgeCount,
    multiplier: state.multiplier,
    settlement: state.settlement
      ? {
          ...state.settlement,
          doubleFactors: [...state.settlement.doubleFactors] as [DoubleFactor, DoubleFactor, DoubleFactor],
          remainingCards: [...state.settlement.remainingCards] as [number, number, number],
          seatMultipliers: [...state.settlement.seatMultipliers] as [number, number, number],
          deltas: [...state.settlement.deltas] as [number, number, number],
          newScores: [...state.settlement.newScores] as [number, number, number],
        }
      : null,
    rngState: state.rngState,
  };
}

export function buildComboRuleContext(
  state: GameState,
  seatIndex: SeatIndex,
  isLead: boolean,
  overrides?: { readonly revolutionActive?: boolean },
): ComboRuleContext {
  const seat = state.seats[seatIndex];
  return {
    allowStep2Chains: seat.skillState.kind === "david",
    allowShortStraight: state.activeDecrees.includes("short_straight"),
    allowTwoPairChain: state.activeDecrees.includes("two_pair_chain"),
    revolutionActive: overrides?.revolutionActive ?? state.tableRuleState.revolutionActive,
    lockedColorPattern: state.tableRuleState.lockedColorPattern,
    forbidSingleLead: isLead && seat.skillState.kind === "alexandre" && seat.skillState.noSingleNextLead,
    mandatoryCardIds:
      isLead && seat.skillState.kind === "rachel" && seat.skillState.mandatoryCardIds.length > 0
        ? seat.skillState.mandatoryCardIds
        : undefined,
  };
}

export function buildComboRuleContextFromView(view: PlayerViewState): ComboRuleContext {
  const seat = view.seats[view.viewerSeat];
  const isLead = isUnoTableEmpty(view.tableCards, view.tableCombo, view.unoState);
  return {
    allowStep2Chains: seat.skillState.kind === "david",
    allowShortStraight: view.activeDecrees.includes("short_straight"),
    allowTwoPairChain: view.activeDecrees.includes("two_pair_chain"),
    revolutionActive: view.tableRuleState.revolutionActive,
    lockedColorPattern: view.tableRuleState.lockedColorPattern,
    forbidSingleLead: isLead && seat.skillState.kind === "alexandre" && seat.skillState.noSingleNextLead,
    mandatoryCardIds:
      isLead && seat.skillState.kind === "rachel" && seat.skillState.mandatoryCardIds.length > 0
        ? seat.skillState.mandatoryCardIds
        : undefined,
  };
}

/**
 * Returns the target combo `seatIndex` must beat on their turn:
 * - During La Hire double-receive 2nd response (`completed === 1`), the responder only needs to beat
 *   `doubleReceive.baseCombo` (La Hire's original play, NOT their own 1st response).
 * - Otherwise returns `tableCombo`.
 */
export function getActiveBeatTarget(
  stateOrView: Pick<GameState, "tableCombo" | "doubleReceive">,
  seatIndex: SeatIndex,
): Combo | null {
  if (
    stateOrView.doubleReceive !== null &&
    stateOrView.doubleReceive.targetSeat === seatIndex &&
    stateOrView.doubleReceive.completed === 1
  ) {
    return stateOrView.doubleReceive.baseCombo;
  }
  return stateOrView.tableCombo;
}

export function buildCaesarRuleContext(activeDecrees: readonly CharlesDecreeId[]): ComboRuleContext {
  return {
    allowShortStraight: activeDecrees.includes("short_straight"),
    allowTwoPairChain: activeDecrees.includes("two_pair_chain"),
  };
}

/**
 * Helper for Red Joker 【百变小丑】: returns all NormalCardRanks (3~2) that turn `selectedCards`
 * (with `wildCardId` disguised) into a legal, non-bomb/non-rocket combo that satisfies current table beat & rule constraints.
 */
export function findValidJokerRedWildRanks(
  selectedCards: readonly Card[],
  wildCardId: string,
  view: PlayerViewState,
): readonly (Exclude<Card["rank"], "BJ" | "RJ" | "UNO_REVERSE" | "UNO_SKIP" | "UNO_DRAW2" | "UNO_DRAW4">)[] {
  const source = selectedCards.find((c) => c.id === wildCardId);
  if (!source || source.suit === "JOKER" || source.unoAction !== undefined) return [];
  if (selectedCards.some((c) => c.unoAction !== undefined)) return [];

  const isLead =
    isUnoTableEmpty(view.tableCards, view.tableCombo, view.unoState) ||
    view.lastPlaySeat === view.viewerSeat;
  const ruleCtx = buildComboRuleContextFromView(view);
  const beatTarget = getActiveBeatTarget(view, view.viewerSeat);
  const valid: Exclude<
    Card["rank"],
    "BJ" | "RJ" | "UNO_REVERSE" | "UNO_SKIP" | "UNO_DRAW2" | "UNO_DRAW4"
  >[] = [];

  for (const asRank of NORMAL_RANKS) {
    if (asRank === source.rank) continue;
    const wildCard = createWildDisguisedCard(source, asRank);
    const effective = selectedCards.map((c) => (c.id === wildCardId ? wildCard : c));
    const combo = analyzeCombo(effective, ruleCtx);
    if (!combo || combo.kind === "bomb" || combo.kind === "rocket") continue;
    if (!isLead) {
      if (!canBeat(combo, beatTarget, ruleCtx)) continue;
      if (!checkTableRuleConstraints(effective, combo, false, ruleCtx).ok) continue;
    }
    valid.push(asRank);
  }
  return valid;
}

export function computeGlobalDoubleProduct(
  doubleChoices: readonly [DoubleFactor | null, DoubleFactor | null, DoubleFactor | null],
): number {
  return (doubleChoices[0] ?? 1) * (doubleChoices[1] ?? 1) * (doubleChoices[2] ?? 1);
}

export function computeMultiplier(
  bid: number,
  bombCount: number,
  rocketCount: number,
  springFactor: 1 | 2,
  maxMultiplier: number | null,
  longComboSurgeCount = 0,
  doubleFactorProduct = 1,
): { readonly rawMultiplier: number; readonly multiplier: number; readonly capped: boolean } {
  const rawMultiplier =
    Math.max(1, bid) *
    2 ** (bombCount + rocketCount + longComboSurgeCount) *
    springFactor *
    Math.max(1, doubleFactorProduct);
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

function syncUnoCounts(state: GameState): void {
  if (!state.unoState) return;
  state.unoState.drawPileCount = state.unoDrawPile.length;
  state.unoState.discardPileCount = state.unoDiscardPile.length;
}

function pushCardsToDiscard(state: GameState, cards: readonly Card[]): void {
  for (const card of cards) {
    const restored = restoreRealCard(card);
    if (restored.isUno) {
      state.unoDiscardPile.push(restored);
    } else {
      state.discardPile.push(restored);
    }
  }
  syncUnoCounts(state);
}

function drawUnoCardsForSeat(
  state: GameState,
  seat: SeatIndex,
  count: number,
  reason: "pass" | "penalty" | "bomb_penalty" | "fog_miss",
  events: GameEvent[],
): Card[] {
  if (!state.unoState || count <= 0) return [];
  const drawn: Card[] = [];
  let reshuffled = false;

  for (let i = 0; i < count; i += 1) {
    if (state.unoDrawPile.length === 0 && state.unoDiscardPile.length > 0) {
      const shuffled = shuffleCards(state.unoDiscardPile, state.rngState);
      state.unoDrawPile = shuffled.deck;
      state.unoDiscardPile = [];
      state.rngState = shuffled.nextRngState;
      reshuffled = true;
    }
    const nextCard = state.unoDrawPile.pop();
    if (!nextCard) break;
    drawn.push(nextCard);
  }

  syncUnoCounts(state);
  if (drawn.length > 0) {
    const seatState = state.seats[seat];
    seatState.hand = sortCardsDesc([...seatState.hand, ...drawn]);
    syncSeatStatusEffectsWithHand(seatState);
    events.push({
      type: "UNO_CARDS_DRAWN",
      seat,
      count: drawn.length,
      reason,
      cards: drawn.slice(),
      ...(reshuffled ? { reshuffled: true } : {}),
    });
  }
  return drawn;
}

function clearTrickState(state: GameState): void {
  if (state.tableCards.length > 0) {
    pushCardsToDiscard(state, state.tableCards);
  }
  state.tableCards = [];
  state.tableCombo = null;
  state.passCount = 0;
  state.activeTableTrap = null;
  state.tableBluff = null;
  state.lastBeatenCards = [];
  state.doubleReceive = null;
  if (state.unoState) {
    state.unoState.pendingDraw = 0;
    state.unoState.pendingDrawKind = null;
    state.unoState.tableActionCard = null;
    state.unoState.tableActionColor = null;
    state.unoState.reverseCancellable = false;
    state.unoState.extractedComboActive = false;
    state.unoState.anchorColors = [];
    syncUnoCounts(state);
  }
  // Ogier global revolution persists across tricks for the entire round!
  state.tableRuleState = createEmptyTableRuleState(state.tableRuleState.revolutionActive);
  for (const s of state.seats) {
    s.turnResponseCount = 0;
  }
}

function drawThreeDistinctHeroes(rngState: number): {
  readonly heroes: CharacterId[];
  readonly nextRngState: number;
} {
  const pool: CharacterId[] = [...PLAYABLE_CHARACTER_IDS];
  let rng = rngState >>> 0;
  const picked: CharacterId[] = [];
  for (let i = 0; i < 3 && pool.length > 0; i += 1) {
    const [nextRng, roll] = nextRandom(rng);
    rng = nextRng;
    const idx = Math.floor(roll * pool.length);
    const chosen = pool.splice(idx, 1)[0];
    if (chosen) picked.push(chosen);
  }
  return { heroes: picked, nextRngState: rng };
}

function enterHeroDraftInternal(
  state: GameState,
  events: GameEvent[],
  options: { readonly seed?: number; readonly startingBidder?: SeatIndex },
): void {
  if (options.seed !== undefined) {
    state.rngState = options.seed >>> 0;
  }
  state.roundNumber += 1;
  state.redealCount = 0;
  if (options.startingBidder !== undefined) {
    state.startingBidder = options.startingBidder;
  }

  for (const seat of state.seats) {
    seat.hand = [];
    seat.statusEffects = createEmptySeatStatusEffects();
    seat.playedHandsCount = 0;
    seat.turnResponseCount = 0;
    seat.matchResponseMuted = false;
    seat.lastLeadKind = null;
  }
  state.bottomCards = [];
  state.revealedBottomCards = [];
  state.tableCards = [];
  state.tableCombo = null;
  state.lastPlaySeat = null;
  state.passCount = 0;
  state.discardPile = [];
  state.unoDrawPile = [];
  state.unoDiscardPile = [];
  state.unoState = isUnoRuleMode(state.config.ruleMode) ? createEmptyUnoTableState() : null;
  state.doubleReceive = null;
  state.pendingResolve = null;
  state.activeTableTrap = null;
  state.activeDecrees = [];
  state.tableRuleState = createEmptyTableRuleState();
  state.tableBluff = null;
  state.lastBeatenCards = [];
  state.turnDirection = 1;
  state.generatedCardsCount = 0;
  state.landlordSeat = null;
  state.introConfirmed = [false, false, false];
  state.highestBid = 0;
  state.highestBidder = null;
  state.bids = [null, null, null];
  state.bidEligibleSeats = [0, 1, 2];
  state.bidTieRound = 0;
  state.bidTieFloor = 0;
  state.doubleChoices = [null, null, null];
  state.bombCount = 0;
  state.rocketCount = 0;
  state.longComboSurgeCount = 0;
  state.multiplier = 1;
  state.settlement = null;

  // Each of the 3 seats independently draws 3 distinct random heroes from all 14 (duplicates across seats allowed)
  const d0 = drawThreeDistinctHeroes(state.rngState);
  const d1 = drawThreeDistinctHeroes(d0.nextRngState);
  const d2 = drawThreeDistinctHeroes(d1.nextRngState);
  state.rngState = d2.nextRngState;

  state.draftOptions = [d0.heroes, d1.heroes, d2.heroes];
  state.draftPicks = [null, null, null];
  state.phase = "hero_draft";
  state.currentSeat = state.startingBidder;

  events.push({
    type: "HERO_DRAFT_STARTED",
    roundNumber: state.roundNumber,
    optionsBySeat: [d0.heroes.slice(), d1.heroes.slice(), d2.heroes.slice()],
  });
}

function dealRoundInternal(
  state: GameState,
  events: GameEvent[],
  options: {
    readonly isRedeal: boolean;
    readonly seed?: number;
    readonly startingBidder?: SeatIndex;
    readonly keepRoundNumber?: boolean;
  },
): void {
  state.phase = "dealing";
  if (options.seed !== undefined) {
    state.rngState = options.seed >>> 0;
  }
  if (!options.isRedeal) {
    if (!options.keepRoundNumber) {
      state.roundNumber += 1;
    }
    state.redealCount = 0;
    if (options.startingBidder !== undefined) {
      state.startingBidder = options.startingBidder;
    }
  }
  state.draftOptions = [[], [], []];
  state.draftPicks = [null, null, null];

  const { deck, nextRngState } = shuffleCards(createStandardDeck(), state.rngState);
  state.rngState = nextRngState;

  const unoActive = isUnoRuleMode(state.config.ruleMode);
  const skillsEnabled = areHeroSkillsEnabledForMode(state.config.ruleMode);

  state.seats[0].hand = sortCardsDesc(deck.slice(0, 17));
  state.seats[1].hand = sortCardsDesc(deck.slice(17, 34));
  state.seats[2].hand = sortCardsDesc(deck.slice(34, 51));
  const bottom = deck.slice(51, 54);
  if (unoActive) {
    const unoShuffled = shuffleCards(createStandardUnoDeck(), state.rngState);
    state.rngState = unoShuffled.nextRngState;
    const unoDeck = unoShuffled.deck;
    // Landlord bonus: 1 random UNO action card (skip / reverse / +2 / +4) added to bottomCards
    const actionIdx = unoDeck.findIndex((c) => c.unoAction !== undefined);
    if (actionIdx >= 0) {
      const [bonusUnoAction] = unoDeck.splice(actionIdx, 1);
      if (bonusUnoAction) bottom.push(bonusUnoAction);
    }
    state.unoDrawPile = unoDeck;
    state.unoDiscardPile = [];
    state.unoState = createEmptyUnoTableState(unoDeck.length, 0);
  } else {
    state.unoDrawPile = [];
    state.unoDiscardPile = [];
    state.unoState = null;
  }
  state.bottomCards = bottom;
  state.revealedBottomCards = [];
  state.tableCards = [];
  state.tableCombo = null;
  state.lastPlaySeat = null;
  state.passCount = 0;
  state.discardPile = [];
  state.doubleReceive = null;
  state.pendingResolve = null;
  state.activeTableTrap = null;
  state.activeDecrees = [];
  state.tableRuleState = createEmptyTableRuleState();
  state.tableBluff = null;
  state.lastBeatenCards = [];
  state.turnDirection = 1;
  state.generatedCardsCount = 0;
  state.landlordSeat = null;
  const skipIntro = options.isRedeal || !skillsEnabled;
  state.introConfirmed = skipIntro ? [true, true, true] : [false, false, false];
  state.highestBid = 0;
  state.highestBidder = null;
  state.bids = [null, null, null];
  state.bidEligibleSeats = [0, 1, 2];
  state.bidTieRound = 0;
  state.bidTieFloor = 0;
  state.doubleChoices = [null, null, null];
  state.bombCount = 0;
  state.rocketCount = 0;
  state.longComboSurgeCount = 0;
  state.multiplier = 1;
  state.settlement = null;

  if (!skillsEnabled && !options.isRedeal) {
    // Pure UNO mode: randomize 3 distinct character portraits from all 14 Paris-Canon heroes each round
    const pool = [...PLAYABLE_CHARACTER_IDS];
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const [nextRng, randVal] = nextRandom(state.rngState);
      state.rngState = nextRng;
      const j = Math.floor(randVal * (i + 1));
      const tmp = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = tmp;
    }
    state.seats[0].characterId = pool[0]!;
    state.seats[1].characterId = pool[1]!;
    state.seats[2].characterId = pool[2]!;
  }

  for (const seat of state.seats) {
    seat.skillState = skillsEnabled ? createInitialSkillState(seat.characterId) : { kind: "none" };
    seat.statusEffects = createEmptySeatStatusEffects();
    seat.playedHandsCount = 0;
    seat.turnResponseCount = 0;
    seat.matchResponseMuted = false;
    seat.lastLeadKind = null;
  }

  events.push({
    type: "DEALT",
    roundNumber: state.roundNumber,
    redealCount: state.redealCount,
    firstBidder: state.startingBidder,
  });

  if (skillsEnabled) {
    for (const seat of state.seats) {
      if (seat.skillState.kind === "argine") {
        assignArgineMission(state, seat.seat, events);
      }
    }
  }

  state.phase = skipIntro ? "bidding" : "hero_intro";
  state.currentSeat = state.startingBidder;
  if (skipIntro) {
    events.push({ type: "BIDDING_STARTED", roundNumber: state.roundNumber });
  }
}

function findNextPendingCharlesSeat(state: GameState, startSeat: SeatIndex): SeatIndex | null {
  const order: SeatIndex[] = [startSeat, nextSeat(startSeat), nextSeat(nextSeat(startSeat))];
  for (const s of order) {
    const skill = state.seats[s].skillState;
    if (skill.kind === "charles" && !skill.setupDone) {
      return s;
    }
  }
  return null;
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

function enterNextOpeningSetupOrPlay(state: GameState, startSeat: SeatIndex, events: GameEvent[]): void {
  const pendingCharles = findNextPendingCharlesSeat(state, startSeat);
  if (pendingCharles !== null) {
    state.phase = "decree_setup";
    state.currentSeat = pendingCharles;
    return;
  }
  const pendingPallas = findNextPendingPallasSeat(state, state.landlordSeat ?? startSeat);
  if (pendingPallas !== null) {
    state.phase = "trap_setup";
    state.currentSeat = pendingPallas;
    return;
  }
  const landlord = state.landlordSeat ?? 0;
  state.phase = "turn_play";
  state.currentSeat = landlord;
  state.lastPlaySeat = null;
  state.passCount = 0;
  triggerSkillHook(state, "onTurn", landlord, events);
}

function finalizeLandlord(
  state: GameState,
  landlordSeat: SeatIndex,
  bid: number,
  forced: boolean,
  events: GameEvent[],
): void {
  const effectiveBid = Math.max(1, Math.floor(bid));
  state.landlordSeat = landlordSeat;
  state.highestBid = effectiveBid;
  state.highestBidder = landlordSeat;
  state.multiplier = computeMultiplier(effectiveBid, 0, 0, 1, state.config.maxMultiplier, 0).multiplier;
  state.revealedBottomCards = state.bottomCards.slice();
  state.phase = "landlord_reveal";
  state.currentSeat = landlordSeat;

  triggerSkillHook(state, "onGameStart", landlordSeat, events);

  events.push({
    type: "LANDLORD_DECIDED",
    landlordSeat,
    bid: effectiveBid,
    bottomCards: state.revealedBottomCards.slice(),
    forced,
  });
}

function capMultiplier(raw: number, maxMultiplier: number | null): number {
  return maxMultiplier !== null && raw > maxMultiplier ? maxMultiplier : raw;
}

export function getPlayableHandCards(
  hand: readonly Card[],
  dyingCardIds?: readonly CardId[] | null,
): Card[] {
  if (!dyingCardIds || dyingCardIds.length === 0) {
    return hand.slice();
  }
  const dyingSet = new Set(dyingCardIds);
  return hand.filter((c) => !dyingSet.has(c.id));
}

function getSeatPlayableHand(seatState: SeatState): Card[] {
  return getPlayableHandCards(seatState.hand, seatState.statusEffects.dayunTruck?.dyingCardIds);
}

function getSeatOrderedHand(seatState: SeatState): Card[] {
  const tm = seatState.statusEffects.troublemaker;
  if (!tm || tm.turnsLeft <= 0) {
    return sortCardsDesc(seatState.hand);
  }
  const byId = new Map(seatState.hand.map((c) => [c.id, c]));
  const ordered: Card[] = [];
  const seen = new Set<string>();
  for (const id of tm.shuffledOrder) {
    const card = byId.get(id);
    if (card && !seen.has(id)) {
      ordered.push(card);
      seen.add(id);
    }
  }
  for (const card of sortCardsDesc(seatState.hand)) {
    if (!seen.has(card.id)) {
      ordered.push(card);
      seen.add(card.id);
    }
  }
  return ordered;
}

function syncSeatStatusEffectsWithHand(seatState: SeatState): void {
  const handIds = new Set(seatState.hand.map((c) => c.id));
  const fx = seatState.statusEffects;
  if (fx.fogOfWar) {
    fx.fogOfWar.revealedCardIds = fx.fogOfWar.revealedCardIds.filter((id) => handIds.has(id));
  }
  if (fx.dayunTruck) {
    fx.dayunTruck.dyingCardIds = fx.dayunTruck.dyingCardIds.filter((id) => handIds.has(id));
  }
  if (fx.troublemaker) {
    const nextOrder = fx.troublemaker.shuffledOrder.filter((id) => handIds.has(id));
    const existing = new Set(nextOrder);
    for (const card of sortCardsDesc(seatState.hand)) {
      if (!existing.has(card.id)) {
        nextOrder.push(card.id);
        existing.add(card.id);
      }
    }
    fx.troublemaker.shuffledOrder = nextOrder;
  }
}

function tickSeatStatusEffectsAfterTurn(state: GameState, seat: SeatIndex, events: GameEvent[]): void {
  const fx = state.seats[seat].statusEffects;
  if (fx.fogOfWar) {
    fx.fogOfWar.turnsLeft -= 1;
    if (fx.fogOfWar.turnsLeft <= 0) {
      fx.fogOfWar = null;
      events.push({ type: "TACTICAL_EFFECT_EXPIRED", seat, item: "fog_of_war" });
    }
  }
  if (fx.dayunTruck) {
    fx.dayunTruck.turnsLeft -= 1;
    if (fx.dayunTruck.turnsLeft <= 0) {
      fx.dayunTruck = null;
      events.push({ type: "TACTICAL_EFFECT_EXPIRED", seat, item: "dayun_truck" });
    }
  }
  if (fx.zhangXuefeng) {
    fx.zhangXuefeng.turnsLeft -= 1;
    if (fx.zhangXuefeng.turnsLeft <= 0) {
      fx.zhangXuefeng = null;
      events.push({ type: "TACTICAL_EFFECT_EXPIRED", seat, item: "zhang_xuefeng" });
    }
  }
  if (fx.troublemaker) {
    fx.troublemaker.turnsLeft -= 1;
    if (fx.troublemaker.turnsLeft <= 0) {
      fx.troublemaker = null;
      events.push({ type: "TACTICAL_EFFECT_EXPIRED", seat, item: "troublemaker" });
    }
  }
}

export function hasAnyLegalTurnPlay(state: GameState, seat: SeatIndex): boolean {
  const seatState = state.seats[seat];
  const playable = getSeatPlayableHand(seatState);
  if (playable.length === 0) return false;

  const isLead = isUnoTableEmpty(state.tableCards, state.tableCombo, state.unoState);
  if (!isLead && state.tableRuleState.lockedOutSeats.includes(seat)) {
    return false;
  }

  const ruleCtx = buildComboRuleContext(state, seat, isLead);
  const beatTarget = getActiveBeatTarget(state, seat);

  if (state.unoState !== null) {
    if (seatState.skillState.kind === "rachel" && seatState.skillState.mandatoryCardIds.length > 0) {
      const playableIdSet = new Set(playable.map((c) => c.id));
      if (seatState.skillState.mandatoryCardIds.some((id) => !playableIdSet.has(id))) {
        return false;
      }
      const candidates = findMovesContainingAllCards(
        playable,
        seatState.skillState.mandatoryCardIds,
        ruleCtx,
        32,
      );
      return candidates.some(
        (move) =>
          validateUnoPlay(move, {
            tableCards: state.tableCards,
            tableCombo: state.tableCombo,
            beatTarget,
            unoState: state.unoState!,
            ruleCtx,
          }).ok,
      );
    }
    return hasAnyUnoLegalMove(playable, {
      tableCards: state.tableCards,
      tableCombo: state.tableCombo,
      beatTarget,
      unoState: state.unoState,
      ruleCtx,
    });
  }

  if (seatState.skillState.kind === "rachel" && seatState.skillState.mandatoryCardIds.length > 0) {
    const playableIdSet = new Set(playable.map((c) => c.id));
    if (seatState.skillState.mandatoryCardIds.some((id) => !playableIdSet.has(id))) {
      return false;
    }
    const candidates = findMovesContainingAllCards(
      playable,
      seatState.skillState.mandatoryCardIds,
      ruleCtx,
      32,
    );
    if (isLead || !beatTarget) {
      return candidates.length > 0;
    }
    return candidates.some((move) => {
      const combo = analyzeCombo(move, ruleCtx);
      return (
        combo !== null &&
        canBeat(combo, beatTarget, ruleCtx) &&
        checkTableRuleConstraints(move, combo, false, ruleCtx).ok
      );
    });
  }

  if (isLead || !beatTarget) {
    return generateLegalMoves(playable, null, {
      maxMoves: 1,
      ruleCtx: { ...ruleCtx, forbidSingleLead: false },
    }).length > 0;
  }

  const dr = state.doubleReceive;
  if (dr !== null && dr.targetSeat === seat && dr.completed === 0) {
    const candidates = generateLegalMoves(playable, beatTarget, { maxMoves: 64, ruleCtx });
    for (const move of candidates) {
      const combo = analyzeCombo(move, ruleCtx);
      if (!combo) continue;
      if (combo.bombTier >= 1) return true;
      const moveIds = new Set(move.map((c) => c.id));
      const remPlayable = playable.filter((c) => !moveIds.has(c.id));
      if (remPlayable.length === 0) return true;
      if (
        seatState.skillState.kind === "alexandre" &&
        seatState.skillState.triggersLeft > 0 &&
        checkAlexandreSacredCut(move) !== null
      ) {
        return true;
      }
      if (hasAnyBeatingMove(remPlayable, dr.baseCombo, ruleCtx)) {
        return true;
      }
    }
    return false;
  }

  return hasAnyBeatingMove(playable, beatTarget, ruleCtx);
}

function applyFogPlaySuccess(
  seatState: SeatState,
  orderedHandBefore: readonly Card[],
  playedIdSet: ReadonlySet<string>,
  events: GameEvent[],
): void {
  const fog = seatState.statusEffects.fogOfWar;
  if (!fog) return;
  const remainingIdSet = new Set(seatState.hand.map((c) => c.id));
  const newlyRevealed: CardId[] = [];
  for (let i = 0; i < orderedHandBefore.length; i += 1) {
    if (!playedIdSet.has(orderedHandBefore[i]!.id)) continue;
    const leftCard = i > 0 ? orderedHandBefore[i - 1] : undefined;
    if (
      leftCard &&
      remainingIdSet.has(leftCard.id) &&
      !playedIdSet.has(leftCard.id) &&
      !fog.revealedCardIds.includes(leftCard.id)
    ) {
      fog.revealedCardIds.push(leftCard.id);
      newlyRevealed.push(leftCard.id);
    }
    const rightCard = i + 1 < orderedHandBefore.length ? orderedHandBefore[i + 1] : undefined;
    if (
      rightCard &&
      remainingIdSet.has(rightCard.id) &&
      !playedIdSet.has(rightCard.id) &&
      !fog.revealedCardIds.includes(rightCard.id)
    ) {
      fog.revealedCardIds.push(rightCard.id);
      newlyRevealed.push(rightCard.id);
    }
  }
  const hintLockedNow = !fog.hintLocked;
  fog.hintLocked = true;
  events.push({
    type: "FOG_NEIGHBORS_REVEALED",
    seat: seatState.seat,
    revealedCardIds: newlyRevealed,
    revealedCount: newlyRevealed.length,
    hintLockedNow,
  });
}

function eliminateSeatForZhangXuefeng(
  state: GameState,
  seat: SeatIndex,
  cause: "passed_with_legal_move" | "timeout_with_legal_move" | "fog_miss_with_legal_move",
  events: GameEvent[],
): void {
  const landlordSeat = state.landlordSeat ?? 0;
  const sourceSeat = state.seats[seat].statusEffects.zhangXuefeng?.sourceSeat ?? nextSeat(seat);
  events.push({
    type: "SEAT_ELIMINATED",
    seat,
    sourceSeat,
    reason: "zhang_xuefeng",
    cause,
  });
  const winnerSeat: SeatIndex = seat === landlordSeat ? nextSeat(landlordSeat) : landlordSeat;
  settleRound(state, winnerSeat, events, null, {
    eliminatedBy: seat,
    reason: "zhang_xuefeng",
  });
}

function handleFogBlindPlayMiss(
  state: GameState,
  seat: SeatIndex,
  attemptedCount: number,
  isLead: boolean,
  reason: string,
  events: GameEvent[],
): void {
  const seatState = state.seats[seat];
  if (seatState.statusEffects.zhangXuefeng !== null && hasAnyLegalTurnPlay(state, seat)) {
    eliminateSeatForZhangXuefeng(state, seat, "fog_miss_with_legal_move", events);
    return;
  }

  if (state.unoState !== null && state.unoState.pendingDraw > 0) {
    const drawCount = state.unoState.pendingDraw;
    const wasBombPass = state.unoState.pendingDrawKind === "bomb";
    const bombWinner = state.lastPlaySeat;
    drawUnoCardsForSeat(
      state,
      seat,
      drawCount,
      wasBombPass ? "bomb_penalty" : "penalty",
      events,
    );
    clearTrickState(state);
    events.push({
      type: "FOG_PLAY_FAILED",
      seat,
      reason,
      attemptedCount,
      wasLead: false,
      trickCleared: true,
    });
    tickSeatStatusEffectsAfterTurn(state, seat, events);
    const nextSeatAfterPenalty =
      wasBombPass && bombWinner !== null ? bombWinner : stepSeat(seat, state.turnDirection);
    state.phase = "turn_advance";
    state.currentSeat = nextSeatAfterPenalty;
    state.phase = "turn_play";
    triggerSkillHook(state, "onTurn", nextSeatAfterPenalty, events);
    return;
  }

  if (state.unoState !== null) {
    drawUnoCardsForSeat(state, seat, 1, "fog_miss", events);
  }

  let upcomingSeat = stepSeat(seat, state.turnDirection);
  let trickCleared = false;
  if (!isLead) {
    let guard = 0;
    while (
      state.lastPlaySeat !== null &&
      upcomingSeat !== state.lastPlaySeat &&
      state.tableRuleState.lockedOutSeats.includes(upcomingSeat) &&
      guard < 3
    ) {
      upcomingSeat = stepSeat(upcomingSeat, state.turnDirection);
      guard += 1;
    }

    if (state.doubleReceive !== null && state.doubleReceive.targetSeat === seat) {
      const dr = state.doubleReceive;
      if (
        dr.completed === 0 &&
        upcomingSeat !== dr.sourceSeat &&
        upcomingSeat !== state.lastPlaySeat
      ) {
        state.doubleReceive = {
          sourceSeat: dr.sourceSeat,
          targetSeat: upcomingSeat,
          required: 2,
          completed: 0,
          disruptedByCaesar: false,
          baseCombo: { ...dr.baseCombo },
          firstPlayCards: null,
          firstPlayCombo: null,
        };
        events.push({
          type: "DOUBLE_RECEIVE_UPDATED",
          status: "transferred",
          sourceSeat: dr.sourceSeat,
          targetSeat: upcomingSeat,
          completed: 0,
          required: 2,
        });
      } else {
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
    }

    state.passCount += 1;
    triggerSkillHook(state, "onPass", seat, events);
    trickCleared = state.lastPlaySeat !== null && upcomingSeat === state.lastPlaySeat;
    if (trickCleared) {
      clearTrickState(state);
    }
  } else {
    // Blind play failed on lead: turn wasted, lead passes to next seat
    state.passCount = 0;
  }

  events.push({
    type: "FOG_PLAY_FAILED",
    seat,
    reason,
    attemptedCount,
    wasLead: isLead,
    trickCleared,
  });

  tickSeatStatusEffectsAfterTurn(state, seat, events);
  state.phase = "turn_advance";
  state.currentSeat = upcomingSeat;
  state.phase = "turn_play";
  triggerSkillHook(state, "onTurn", upcomingSeat, events);
}

function settleRound(
  state: GameState,
  winnerSeat: SeatIndex,
  events: GameEvent[],
  surrenderedBy: SeatIndex | null = null,
  elimination: { readonly eliminatedBy: SeatIndex; readonly reason: "zhang_xuefeng" } | null = null,
): void {
  const landlordSeat = state.landlordSeat ?? 0;
  const winnerSide: TeamSide = winnerSeat === landlordSeat ? "landlord" : "farmers";

  const farmers = ([0, 1, 2] as const).filter((s) => s !== landlordSeat);
  const f1 = farmers[0]!;
  const f2 = farmers[1]!;

  const spring =
    surrenderedBy === null &&
    elimination === null &&
    winnerSide === "landlord" &&
    state.seats[f1].playedHandsCount === 0 &&
    state.seats[f2].playedHandsCount === 0;
  const antiSpring =
    surrenderedBy === null &&
    elimination === null &&
    winnerSide === "farmers" &&
    state.seats[landlordSeat].playedHandsCount <= 1;
  const springFactor: 1 | 2 = spring || antiSpring ? 2 : 1;

  const doubleFactors: [DoubleFactor, DoubleFactor, DoubleFactor] = [
    state.doubleChoices[0] ?? 1,
    state.doubleChoices[1] ?? 1,
    state.doubleChoices[2] ?? 1,
  ];
  const globalDoubleProduct = computeGlobalDoubleProduct(doubleFactors);

  const bid = Math.max(1, state.highestBid);
  const mult = computeMultiplier(
    bid,
    state.bombCount,
    state.rocketCount,
    springFactor,
    state.config.maxMultiplier,
    state.longComboSurgeCount,
    globalDoubleProduct,
  );
  const totalMult = mult.multiplier;
  state.multiplier = totalMult;

  const remainingCards: [number, number, number] = [
    state.seats[0].hand.length,
    state.seats[1].hand.length,
    state.seats[2].hand.length,
  ];

  // Unified global multiplier shared across all 3 seats:
  // all doubling choices multiply into the single table multiplier.
  const seatMultipliers: [number, number, number] = [totalMult, totalMult, totalMult];

  // Per-remaining-card zero-sum settlement:
  // - Landlord wins: takes each farmer's remaining cards * baseScore * totalMult.
  // - Landlord loses: landlord pays remainingCards * 2 * baseScore * totalMult, split equally to both farmers.
  const deltas: [number, number, number] = [0, 0, 0];
  if (winnerSide === "landlord") {
    const loss1 = Math.max(1, remainingCards[f1]) * state.config.baseScore * totalMult;
    const loss2 = Math.max(1, remainingCards[f2]) * state.config.baseScore * totalMult;
    deltas[f1] = -loss1;
    deltas[f2] = -loss2;
    deltas[landlordSeat] = loss1 + loss2;
  } else {
    const landlordCards = Math.max(1, remainingCards[landlordSeat]);
    const farmerGain = landlordCards * state.config.baseScore * totalMult;
    deltas[f1] = farmerGain;
    deltas[f2] = farmerGain;
    deltas[landlordSeat] = -(farmerGain * 2);
  }

  for (const s of [0, 1, 2] as const) {
    state.seats[s].score += deltas[s];
  }

  const settlement: RoundSettlement = {
    winnerSide,
    winnerSeat,
    surrenderedBy,
    eliminatedBy: elimination?.eliminatedBy ?? null,
    eliminationReason: elimination?.reason ?? null,
    baseScore: state.config.baseScore,
    bid,
    bombCount: state.bombCount,
    rocketCount: state.rocketCount,
    longComboSurgeCount: state.longComboSurgeCount,
    spring,
    antiSpring,
    springFactor,
    doubleFactors,
    remainingCards,
    seatMultipliers,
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
  state.tableBluff = null;
  state.phase = "round_end";

  events.push({
    type: "ROUND_SETTLED",
    settlement,
  });
}

function resolveUnoPenaltyAcceptance(
  state: GameState,
  seat: SeatIndex,
  events: GameEvent[],
  fireOnPassHook: boolean,
): void {
  const unoState = state.unoState;
  if (!unoState || unoState.pendingDraw <= 0) return;

  const drawCount = unoState.pendingDraw;
  const wasBombPass = unoState.pendingDrawKind === "bomb";
  const penaltyColor = unoState.tableActionColor;
  const penaltyAction: "draw2" | "draw4" =
    unoState.tableActionCard === "draw4" || unoState.pendingDrawKind === "draw4"
      ? "draw4"
      : "draw2";
  const prevOwner = state.lastPlaySeat;

  drawUnoCardsForSeat(
    state,
    seat,
    drawCount,
    wasBombPass ? "bomb_penalty" : "penalty",
    events,
  );
  if (fireOnPassHook) {
    triggerSkillHook(state, "onPass", seat, events);
  }

  // Rule: Whoever eats the '+' penalty cards acts immediately next and MUST follow
  // the color/suit of the preceding +2 or +4 (not an unrestricted free lead).
  const nextSeatAfterPenalty: SeatIndex = seat;

  if (penaltyColor !== null && prevOwner !== null && seat !== prevOwner) {
    if (wasBombPass && state.tableCards.length > 0) {
      pushCardsToDiscard(state, state.tableCards);
      state.tableCards = [];
    }
    state.tableCombo = null;
    state.lastPlaySeat = prevOwner;
    state.passCount = 0;
    state.doubleReceive = null;
    state.activeTableTrap = null;
    state.tableBluff = null;
    state.tableRuleState.lockedColorPattern = null;
    state.tableRuleState.lockedOutSeats = [];
    unoState.pendingDraw = 0;
    unoState.pendingDrawKind = null;
    unoState.tableActionCard = penaltyAction;
    unoState.tableActionColor = penaltyColor;
    unoState.reverseCancellable = false;
    unoState.extractedComboActive = false;
    unoState.anchorColors = [penaltyColor];
    syncUnoCounts(state);
    events.push({
      type: "PASSED",
      seat,
      trickCleared: false,
    });
  } else {
    clearTrickState(state);
    events.push({
      type: "PASSED",
      seat,
      trickCleared: true,
    });
  }

  tickSeatStatusEffectsAfterTurn(state, seat, events);
  state.phase = "turn_advance";
  state.currentSeat = nextSeatAfterPenalty;
  state.phase = "turn_play";
  triggerSkillHook(state, "onTurn", nextSeatAfterPenalty, events);
}

function advanceTurn(state: GameState, events: GameEvent[]): void {
  state.phase = "turn_advance";
  state.pendingResolve = null;

  if (state.doubleReceive !== null && state.doubleReceive.completed === 1) {
    state.currentSeat = state.doubleReceive.targetSeat;
  } else {
    const anchor = state.lastPlaySeat ?? state.currentSeat;
    let next = stepSeat(anchor, state.turnDirection);

    // Skip seats locked out for this trick (e.g. failed Black Joker bluff challenge)
    const tableOccupied = !isUnoTableEmpty(state.tableCards, state.tableCombo, state.unoState);
    let guard = 0;
    while (
      tableOccupied &&
      state.lastPlaySeat !== null &&
      next !== state.lastPlaySeat &&
      state.tableRuleState.lockedOutSeats.includes(next) &&
      guard < 3
    ) {
      next = stepSeat(next, state.turnDirection);
      guard += 1;
    }

    if (tableOccupied && state.lastPlaySeat !== null && next === state.lastPlaySeat) {
      clearTrickState(state);
    }
    state.currentSeat = next;
  }

  state.phase = "turn_play";
  triggerSkillHook(state, "onTurn", state.currentSeat, events);
}

function getEffectiveCuttableTableCards(state: GameState): readonly Card[] {
  if (state.tableBluff !== null && !state.tableBluff.revealed) {
    return state.tableBluff.disguisedCards;
  }
  return state.tableCards;
}

function findEligibleCaesarResponders(state: GameState, sourceSeat: SeatIndex): SeatIndex[] {
  if (!areHeroSkillsEnabledForMode(state.config.ruleMode)) return [];
  if (state.seats[sourceSeat].hand.length === 0) return [];
  if (state.unoState && (state.unoState.pendingDraw > 0 || state.unoState.tableActionCard !== null)) {
    return [];
  }
  const cuttableCards = getEffectiveCuttableTableCards(state);
  if (cuttableCards.length < 2 || cuttableCards.some((c) => c.unoAction !== undefined)) return [];

  const s1 = stepSeat(sourceSeat, state.turnDirection);
  const s2 = stepSeat(s1, state.turnDirection);
  const order: SeatIndex[] = [s1, s2, sourceSeat];
  const eligible: SeatIndex[] = [];

  const caesarCtx = buildCaesarRuleContext(state.activeDecrees);
  for (const candidateSeat of order) {
    const seatState = state.seats[candidateSeat];
    if (seatState.skillState.kind !== "caesar") continue;
    if (seatState.skillState.charges <= 0 || seatState.skillState.quota <= 0) continue;
    if (seatState.matchResponseMuted || seatState.reactionMode === "OFF") continue;
    if (seatState.reactionMode === "AUTO" && candidateSeat === sourceSeat) continue;

    const maxRemovable = Math.min(3, seatState.skillState.quota, cuttableCards.length - 1);
    if (maxRemovable < 1 || !hasAnyLegalCaesarCut(cuttableCards, maxRemovable, caesarCtx)) continue;

    eligible.push(candidateSeat);
  }

  return eligible;
}

function openCaesarResolveForSeat(
  state: GameState,
  responderSeat: SeatIndex,
  sourceSeat: SeatIndex,
  remainingQueue: SeatIndex[],
  nowMs: number,
  events: GameEvent[],
): boolean {
  const responder = state.seats[responderSeat];
  if (responder.skillState.kind !== "caesar") return false;
  const cuttableCards = getEffectiveCuttableTableCards(state);
  const maxRemovable = Math.min(3, responder.skillState.quota, cuttableCards.length - 1);
  const caesarCtx = buildCaesarRuleContext(state.activeDecrees);
  if (
    responder.skillState.charges <= 0 ||
    maxRemovable < 1 ||
    !hasAnyLegalCaesarCut(cuttableCards, maxRemovable, caesarCtx)
  ) {
    return false;
  }

  const windowIndexInTurn = responder.turnResponseCount;
  const durationMs = state.config.caesarResponseDurationMs ?? DEFAULT_CAESAR_RESPONSE_DURATION_MS;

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
    kind: "caesar_cut",
    responderSeat,
    sourceSeat,
    maxRemovable,
    durationMs,
    windowIndexInTurn,
  });

  return true;
}

function openBluffChallengeForSeat(
  state: GameState,
  responderSeat: SeatIndex,
  sourceSeat: SeatIndex,
  remainingQueue: SeatIndex[],
  nowMs: number,
  events: GameEvent[],
): boolean {
  if (!state.tableBluff) return false;
  const responder = state.seats[responderSeat];
  const windowIndexInTurn = responder.turnResponseCount;
  const durationMs = getResponseWindowDurationMs(state.config.defaultResponseDurationMs, windowIndexInTurn);

  state.phase = "pending_resolve";
  state.pendingResolve = {
    kind: "bluff_challenge",
    responderSeat,
    sourceSeat,
    windowIndexInTurn,
    openedAt: nowMs,
    durationMs,
    queue: remainingQueue,
    claimedCombo: { ...state.tableBluff.claimedCombo },
    cardCount: state.tableBluff.realCards.length,
  };

  events.push({
    type: "RESPONSE_WINDOW_OPENED",
    kind: "bluff_challenge",
    responderSeat,
    sourceSeat,
    maxRemovable: 0,
    durationMs,
    windowIndexInTurn,
  });

  return true;
}

function openJudithThornWindow(
  state: GameState,
  judithSeat: SeatIndex,
  beaterSeat: SeatIndex,
  nowMs: number,
  events: GameEvent[],
): boolean {
  if (state.tableCards.length === 0) return false;
  const beaterMinCard = sortCardsAsc(state.tableCards)[0];
  if (!beaterMinCard) return false;
  const judithPrevCard = state.lastBeatenCards.length > 0 ? sortCardsAsc(state.lastBeatenCards)[0] ?? null : null;

  const responder = state.seats[judithSeat];
  const windowIndexInTurn = responder.turnResponseCount;
  const durationMs = getResponseWindowDurationMs(state.config.defaultResponseDurationMs, windowIndexInTurn);

  state.phase = "pending_resolve";
  state.pendingResolve = {
    kind: "judith_thorn",
    responderSeat: judithSeat,
    sourceSeat: beaterSeat,
    windowIndexInTurn,
    openedAt: nowMs,
    durationMs,
    queue: [],
    beaterMinCard,
    judithPrevCard,
  };

  events.push({
    type: "RESPONSE_WINDOW_OPENED",
    kind: "judith_thorn",
    responderSeat: judithSeat,
    sourceSeat: beaterSeat,
    maxRemovable: 0,
    durationMs,
    windowIndexInTurn,
  });

  return true;
}

function openUnoSkipCounterWindow(
  state: GameState,
  skippedSeat: SeatIndex,
  sourceSeat: SeatIndex,
  skipCard: Card,
  nowMs: number,
  events: GameEvent[],
): boolean {
  const responder = state.seats[skippedSeat];
  const playable = getSeatPlayableHand(responder);
  if (!hasAnyBombOrRocket(playable)) return false;

  const windowIndexInTurn = responder.turnResponseCount;
  const durationMs = Math.min(5000, getResponseWindowDurationMs(state.config.defaultResponseDurationMs, windowIndexInTurn));

  state.phase = "pending_resolve";
  state.pendingResolve = {
    kind: "uno_skip_counter",
    responderSeat: skippedSeat,
    sourceSeat,
    windowIndexInTurn,
    openedAt: nowMs,
    durationMs,
    queue: [],
    skipCard,
  };

  events.push({
    type: "RESPONSE_WINDOW_OPENED",
    kind: "uno_skip_counter",
    responderSeat: skippedSeat,
    sourceSeat,
    maxRemovable: 0,
    durationMs,
    windowIndexInTurn,
  });

  return true;
}

function openCaesarOrAdvance(
  state: GameState,
  sourceSeat: SeatIndex,
  nowMs: number,
  events: GameEvent[],
): void {
  const responders = findEligibleCaesarResponders(state, sourceSeat);
  if (responders.length > 0) {
    const first = responders[0]!;
    if (openCaesarResolveForSeat(state, first, sourceSeat, responders.slice(1), nowMs, events)) {
      return;
    }
  }
  advanceTurn(state, events);
}

function resolveStandingBluff(
  state: GameState,
  events: GameEvent[],
): SeatIndex {
  const bluff = state.tableBluff!;
  let effectiveOwnerSeat: SeatIndex = bluff.ownerSeat;

  // Trigger Pallas trap if this bluff beat a trapped table play
  const trapTriggered =
    bluff.previousTrap !== null && bluff.previousTrap.ownerSeat !== bluff.ownerSeat;
  if (trapTriggered && bluff.previousTrap) {
    effectiveOwnerSeat = bluff.previousTrap.ownerSeat;
    state.lastPlaySeat = effectiveOwnerSeat;
    const trapOwner = state.seats[effectiveOwnerSeat];
    if (trapOwner.skillState.kind === "pallas") {
      trapOwner.skillState.triggeredCount += 1;
    }
    events.push({
      type: "PALLAS_TRAP_TRIGGERED",
      ownerSeat: effectiveOwnerSeat,
      victimSeat: bluff.ownerSeat,
      cards: bluff.realCards.slice(),
      combo: bluff.claimedCombo,
    });
  }

  if (bluff.claimedCombo.kind === "bomb" || bluff.claimedCombo.kind === "rocket") {
    if (bluff.claimedCombo.kind === "bomb") state.bombCount += 1;
    else state.rocketCount += 1;
    state.tableRuleState.lockedColorPattern = null;
    state.multiplier = computeMultiplier(
      Math.max(1, state.highestBid),
      state.bombCount,
      state.rocketCount,
      1,
      state.config.maxMultiplier,
      state.longComboSurgeCount,
      computeGlobalDoubleProduct(state.doubleChoices),
    ).multiplier;
    events.push({
      type: "BOMB_TRIGGERED",
      seat: effectiveOwnerSeat,
      kind: bluff.claimedCombo.kind,
      multiplier: state.multiplier,
      bombCount: state.bombCount,
      rocketCount: state.rocketCount,
    });
  }

  if (trapTriggered && state.doubleReceive !== null) {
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
  } else if (state.doubleReceive !== null && state.doubleReceive.targetSeat === bluff.ownerSeat) {
    const dr = state.doubleReceive;
    if (dr.completed === 0) {
      if (bluff.claimedCombo.bombTier >= 1) {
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
        dr.firstPlayCards = bluff.realCards.slice();
        dr.firstPlayCombo = { ...bluff.claimedCombo };
        events.push({
          type: "DOUBLE_RECEIVE_UPDATED",
          status: "progressed",
          sourceSeat: dr.sourceSeat,
          targetSeat: dr.targetSeat,
          completed: 1,
          required: 2,
        });
      }
    } else {
      // Completed 2nd response: retain the larger of (1st response, 2nd bluff response) on table
      const revCtx: ComboRuleContext = { revolutionActive: state.tableRuleState.revolutionActive };
      if (
        dr.firstPlayCombo !== null &&
        dr.firstPlayCards !== null &&
        canBeat(dr.firstPlayCombo, bluff.claimedCombo, revCtx)
      ) {
        const firstIdSet = new Set(dr.firstPlayCards.map((c) => c.id));
        const restoredFirst: Card[] = [];
        const remainingDiscard: Card[] = [];
        for (const c of state.discardPile) {
          if (firstIdSet.has(c.id)) {
            restoredFirst.push(c);
            firstIdSet.delete(c.id);
          } else {
            remainingDiscard.push(c);
          }
        }
        if (restoredFirst.length === dr.firstPlayCards.length) {
          state.discardPile = [...remainingDiscard, ...state.tableCards];
          state.tableCards = sortCardsDesc(restoredFirst);
          state.tableCombo = { ...dr.firstPlayCombo };
          state.tableBluff = null;
        }
      }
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
  }

  // Keep La Hire farmer-team card counter & any global onAnyPlay hooks in sync
  triggerSkillHook(state, "onAnyPlay", effectiveOwnerSeat, events, {
    cards: bluff.realCards,
    combo: bluff.claimedCombo,
  });

  return effectiveOwnerSeat;
}

function closeCaesarQueueOrAdvance(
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
    if (openCaesarResolveForSeat(state, nextResponder, sourceSeat, queue, nowMs, events)) {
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
  if (
    (command.type === "start_round" || command.type === "rematch") &&
    currentState.config.roundLimit !== undefined &&
    currentState.roundNumber >= currentState.config.roundLimit
  ) {
    return fail(currentState, "MATCH_FINISHED", "本场已结束");
  }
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
      seatState.skillState = areHeroSkillsEnabledForMode(state.config.ruleMode)
        ? createInitialSkillState(command.characterId)
        : { kind: "none" };
      return { ok: true, state, events };
    }

    case "start_round": {
      if (state.phase !== "character_select" && state.phase !== "round_end") {
        return fail(currentState, "INVALID_PHASE", "当前阶段不可开始新局");
      }
      const skipDraft = Boolean(command.skipDraft) || !areHeroSkillsEnabledForMode(state.config.ruleMode);
      if (skipDraft) {
        dealRoundInternal(state, events, {
          isRedeal: false,
          seed: command.seed,
          startingBidder: command.startingBidder,
        });
      } else {
        enterHeroDraftInternal(state, events, {
          seed: command.seed,
          startingBidder: command.startingBidder,
        });
      }
      return { ok: true, state, events };
    }

    case "rematch": {
      if (state.phase !== "round_end") {
        return fail(currentState, "INVALID_PHASE", "仅可在结算后开始下一局");
      }
      const skipDraft = Boolean(command.skipDraft) || !areHeroSkillsEnabledForMode(state.config.ruleMode);
      if (skipDraft) {
        dealRoundInternal(state, events, {
          isRedeal: false,
          seed: command.seed,
        });
      } else {
        enterHeroDraftInternal(state, events, {
          seed: command.seed,
        });
      }
      return { ok: true, state, events };
    }

    case "pick_draft_hero": {
      if (state.phase !== "hero_draft") {
        return fail(currentState, "INVALID_PHASE", "当前不在每局随机选将阶段");
      }
      if (state.draftPicks[command.seat] !== null) {
        return fail(currentState, "ALREADY_DRAFTED", "本局已锁定出战角色");
      }
      const offered = state.draftOptions[command.seat];
      if (!offered.includes(command.characterId)) {
        return fail(currentState, "INVALID_DRAFT_CHOICE", "所选角色不在本局随机给出的 3 个候选中");
      }

      state.draftPicks[command.seat] = command.characterId;
      const pickedCount = state.draftPicks.filter((p) => p !== null).length;
      events.push({
        type: "HERO_DRAFT_PICKED",
        seat: command.seat,
        characterId: command.characterId,
        pickedCount,
        timedOut: command.timedOut,
      });

      if (
        state.draftPicks[0] !== null &&
        state.draftPicks[1] !== null &&
        state.draftPicks[2] !== null
      ) {
        for (const s of [0, 1, 2] as const) {
          const pickedHero = state.draftPicks[s]!;
          state.seats[s].characterId = pickedHero;
          state.seats[s].skillState = createInitialSkillState(pickedHero);
        }
        dealRoundInternal(state, events, {
          isRedeal: false,
          keepRoundNumber: true,
        });
      }
      return { ok: true, state, events };
    }

    case "set_reaction_mode": {
      state.seats[command.seat].reactionMode = command.mode;
      return { ok: true, state, events };
    }

    case "confirm_intro": {
      if (state.phase !== "hero_intro") {
        return fail(currentState, "INVALID_PHASE", "当前不在角色介绍确认阶段");
      }
      if (!state.introConfirmed[command.seat]) {
        state.introConfirmed[command.seat] = true;
        const confirmedCount = state.introConfirmed.filter(Boolean).length;
        events.push({
          type: "INTRO_CONFIRMED",
          seat: command.seat,
          confirmedCount,
        });
      }
      if (state.introConfirmed[0] && state.introConfirmed[1] && state.introConfirmed[2]) {
        state.phase = "bidding";
        state.currentSeat = state.startingBidder;
        state.bids = [null, null, null];
        state.bidEligibleSeats = [0, 1, 2];
        state.bidTieRound = 0;
        state.bidTieFloor = 0;
        events.push({
          type: "BIDDING_STARTED",
          roundNumber: state.roundNumber,
        });
      }
      return { ok: true, state, events };
    }

    case "place_bid": {
      if (state.phase !== "bidding") {
        return fail(currentState, "INVALID_PHASE", "当前不在叫地主阶段");
      }
      if (!state.bidEligibleSeats.includes(command.seat)) {
        return fail(currentState, "NOT_ELIGIBLE_TO_BID", "本轮加抢仅并列最高倍率的席位参与");
      }
      if (state.bids[command.seat] !== null) {
        return fail(currentState, "ALREADY_BID", "本轮已提交抢地主倍率");
      }

      state.bids[command.seat] = command.bid;

      events.push({
        type: "BID_PLACED",
        seat: command.seat,
        bid: command.bid,
        highestBid: state.highestBid,
        sealed: true,
      });

      const allEligibleBid = state.bidEligibleSeats.every((s) => state.bids[s] !== null);
      if (!allEligibleBid) {
        return { ok: true, state, events };
      }

      const resolvedBids: [number | null, number | null, number | null] = [
        state.bids[0],
        state.bids[1],
        state.bids[2],
      ];
      let maxBid: BidValue = 0;
      for (const s of state.bidEligibleSeats) {
        const val = (state.bids[s] ?? 0) as BidValue;
        if (val > maxBid) maxBid = val;
      }
      const topSeats = state.bidEligibleSeats.filter((s) => (state.bids[s] ?? 0) === maxBid);

      events.push({
        type: "BID_ROUND_RESOLVED",
        bids: resolvedBids,
        maxBid,
        topSeats,
        tieRound: state.bidTieRound,
      });

      const priorFactor = state.bidTieRound > 0 && state.bidTieFloor > 0 ? state.bidTieFloor : 1;

      if (maxBid === 0) {
        if (state.bidTieRound > 0 && state.bidTieFloor > 0) {
          const [nextRng, roll] = nextRandom(state.rngState);
          state.rngState = nextRng;
          const winner =
            state.bidEligibleSeats[Math.floor(roll * state.bidEligibleSeats.length)] ??
            state.bidEligibleSeats[0]!;
          finalizeLandlord(state, winner, state.bidTieFloor, false, events);
          return { ok: true, state, events };
        }
        if (state.redealCount < 2) {
          state.redealCount += 1;
          dealRoundInternal(state, events, { isRedeal: true });
        } else {
          finalizeLandlord(state, state.startingBidder, 1, true, events);
        }
        return { ok: true, state, events };
      }

      const multipliedBid = priorFactor * maxBid;

      if (topSeats.length === 1) {
        finalizeLandlord(state, topSeats[0]!, multipliedBid, false, events);
        return { ok: true, state, events };
      }

      // Tie at highest multiplier: multiply consecutive rounds & allow up to 2 runoff rounds before random tiebreak
      if (state.bidTieRound < 2) {
        state.bidTieRound = (state.bidTieRound + 1) as 1 | 2;
        state.bidEligibleSeats = topSeats;
        state.bidTieFloor = multipliedBid;
        state.highestBid = multipliedBid;
        state.multiplier = computeMultiplier(
          multipliedBid,
          0,
          0,
          1,
          state.config.maxMultiplier,
          0,
        ).multiplier;
        state.highestBidder = null;
        state.bids = [null, null, null];
        events.push({
          type: "BID_TIE_RUNOFF",
          tiedSeats: topSeats,
          tiedBid: maxBid,
          accumulatedBid: multipliedBid,
          tieRound: state.bidTieRound,
          maxTieRounds: 2,
        });
        return { ok: true, state, events };
      }

      const [nextRng, roll] = nextRandom(state.rngState);
      state.rngState = nextRng;
      const winner = topSeats[Math.floor(roll * topSeats.length)] ?? topSeats[0]!;
      finalizeLandlord(state, winner, multipliedBid, false, events);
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

      // Enter doubling phase: Farmer 1 -> Farmer 2 -> Landlord
      state.phase = "doubling";
      state.doubleChoices = [null, null, null];
      state.currentSeat = nextSeat(state.landlordSeat);
      return { ok: true, state, events };
    }

    case "choose_double": {
      if (state.phase !== "doubling" || state.landlordSeat === null) {
        return fail(currentState, "INVALID_PHASE", "当前不在加倍阶段");
      }
      if (command.seat !== state.currentSeat) {
        return fail(currentState, "NOT_YOUR_TURN", "当前不由该席位决定是否加倍");
      }
      state.doubleChoices[command.seat] = command.factor;
      state.multiplier = computeMultiplier(
        Math.max(1, state.highestBid),
        state.bombCount,
        state.rocketCount,
        1,
        state.config.maxMultiplier,
        state.longComboSurgeCount,
        computeGlobalDoubleProduct(state.doubleChoices),
      ).multiplier;
      events.push({
        type: "DOUBLE_CHOSEN",
        seat: command.seat,
        factor: command.factor,
      });

      const allChosen =
        state.doubleChoices[0] !== null &&
        state.doubleChoices[1] !== null &&
        state.doubleChoices[2] !== null;
      if (allChosen) {
        enterNextOpeningSetupOrPlay(state, state.landlordSeat, events);
      } else {
        state.currentSeat = nextSeat(state.currentSeat);
      }
      return { ok: true, state, events };
    }

    case "surrender": {
      if (
        state.landlordSeat === null ||
        state.phase === "character_select" ||
        state.phase === "hero_draft" ||
        state.phase === "dealing" ||
        state.phase === "hero_intro" ||
        state.phase === "bidding" ||
        state.phase === "round_end"
      ) {
        return fail(currentState, "INVALID_PHASE", "当前阶段不可投降");
      }
      if (state.bottomCards.length > 0) {
        const landlord = state.seats[state.landlordSeat];
        landlord.hand = sortCardsDesc([...landlord.hand, ...state.bottomCards]);
        state.bottomCards = [];
      }
      events.push({
        type: "PLAYER_SURRENDERED",
        seat: command.seat,
      });
      const winnerSeat: SeatIndex =
        command.seat === state.landlordSeat ? nextSeat(state.landlordSeat) : state.landlordSeat;
      settleRound(state, winnerSeat, events, command.seat);
      return { ok: true, state, events };
    }

    case "choose_decree": {
      if (state.phase !== "decree_setup" || state.landlordSeat === null) {
        return fail(currentState, "INVALID_PHASE", "当前不在查理律法雕刻阶段");
      }
      if (command.seat !== state.currentSeat) {
        return fail(currentState, "NOT_YOUR_TURN", "当前不由该席位颁布敕令");
      }
      const seatState = state.seats[command.seat];
      if (seatState.skillState.kind !== "charles") {
        return fail(currentState, "NOT_CHARLES", "仅查理可颁布帝国敕令");
      }
      if (seatState.skillState.setupDone) {
        return fail(currentState, "DECREE_ALREADY_CHOSEN", "本局已颁布过敕令");
      }
      if (!seatState.skillState.offeredDecrees.includes(command.decreeId)) {
        return fail(currentState, "INVALID_DECREE", "所选敕令不在本局备选列表中");
      }

      seatState.skillState.chosenDecree = command.decreeId;
      seatState.skillState.setupDone = true;
      seatState.skillState.offeredDecrees = [];
      if (!state.activeDecrees.includes(command.decreeId)) {
        state.activeDecrees.push(command.decreeId);
      }

      const info = getCharlesDecreeInfo(command.decreeId);
      events.push({
        type: "CHARLES_DECREE_CHOSEN",
        seat: command.seat,
        decreeId: command.decreeId,
        label: info.label,
        description: info.description,
      });

      enterNextOpeningSetupOrPlay(state, nextSeat(command.seat), events);
      return { ok: true, state, events };
    }

    case "switch_decree": {
      if (state.phase !== "turn_play" || state.landlordSeat === null) {
        return fail(currentState, "INVALID_PHASE", "仅可在自己出牌回合转换敕令");
      }
      if (command.seat !== state.currentSeat) {
        return fail(currentState, "NOT_YOUR_TURN", "仅可在轮到查理自己出牌时转换敕令");
      }
      const seatState = state.seats[command.seat];
      if (seatState.skillState.kind !== "charles") {
        return fail(currentState, "NOT_CHARLES", "仅查理可转换帝国敕令");
      }
      if (seatState.skillState.switchesLeft <= 0) {
        return fail(currentState, "NO_DECREE_SWITCHES", "本局敕令转换次数（3次）已用尽");
      }
      if (seatState.skillState.chosenDecree === command.decreeId) {
        return fail(currentState, "SAME_DECREE", "当前已是该敕令，请选择其他敕令");
      }

      seatState.skillState.chosenDecree = command.decreeId;
      seatState.skillState.switchesLeft -= 1;

      const nextDecrees: CharlesDecreeId[] = [];
      for (const s of state.seats) {
        if (s.skillState.kind === "charles" && s.skillState.chosenDecree) {
          if (!nextDecrees.includes(s.skillState.chosenDecree)) {
            nextDecrees.push(s.skillState.chosenDecree);
          }
        }
      }
      state.activeDecrees = nextDecrees;

      const info = getCharlesDecreeInfo(command.decreeId);
      events.push({
        type: "CHARLES_DECREE_CHOSEN",
        seat: command.seat,
        decreeId: command.decreeId,
        label: info.label,
        description: info.description,
        isSwitch: true,
        switchesLeft: seatState.skillState.switchesLeft,
      });
      return { ok: true, state, events };
    }

    case "ogier_revolution": {
      if (
        state.landlordSeat === null ||
        (state.phase !== "turn_play" &&
          state.phase !== "pending_resolve" &&
          state.phase !== "decree_setup" &&
          state.phase !== "trap_setup")
      ) {
        return fail(currentState, "INVALID_PHASE", "牌局正式开打后任意时刻才可发动逆转革命");
      }
      const seatState = state.seats[command.seat];
      if (seatState.skillState.kind !== "ogier") {
        return fail(currentState, "NOT_OGIER", "仅奥吉尔可发动逆转革命");
      }
      if (seatState.skillState.charges <= 0) {
        return fail(currentState, "NO_CHARGES", "逆转革命次数已用尽");
      }

      seatState.skillState.charges -= 1;
      state.tableRuleState.revolutionActive = !state.tableRuleState.revolutionActive;
      events.push({
        type: "OGIER_REVOLUTION_TRIGGERED",
        seat: command.seat,
        active: state.tableRuleState.revolutionActive,
        chargesLeft: seatState.skillState.charges,
      });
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

    case "rachel_draw": {
      if (state.phase !== "turn_play") {
        return fail(currentState, "INVALID_PHASE", "当前不在出牌阶段");
      }
      if (command.seat !== state.currentSeat) {
        return fail(currentState, "NOT_YOUR_TURN", "尚未轮到你行动");
      }
      if (!isUnoTableEmpty(state.tableCards, state.tableCombo, state.unoState)) {
        return fail(currentState, "RACHEL_LEAD_ONLY", "♦Q 剪纸拼贴仅可在先手（自由领出）时发动");
      }
      const seatState = state.seats[command.seat];
      if (seatState.skillState.kind !== "rachel") {
        return fail(currentState, "NOT_RACHEL", "仅拉结可发动剪纸拼贴");
      }
      if (seatState.skillState.charges <= 0) {
        return fail(currentState, "NO_CHARGES", "剪纸拼贴次数已用尽");
      }
      if (seatState.skillState.draftPool.length > 0 || seatState.skillState.mandatoryCardIds.length > 0) {
        return fail(currentState, "RACHEL_ALREADY_ACTIVE", "本回合已发动过剪纸拼贴，请先完成选牌并出牌");
      }

      const baseSeq = nextAvailableGenSeq(state);
      const pool: Card[] = [];
      for (let i = 0; i < 3; i += 1) {
        const [rng1, rSuit] = nextRandom(state.rngState);
        const [rng2, rRank] = nextRandom(rng1);
        state.rngState = rng2;
        const suit = SUITS[Math.floor(rSuit * SUITS.length)] ?? "D";
        const rank = NORMAL_RANKS[Math.floor(rRank * NORMAL_RANKS.length)] ?? "8";
        pool.push(createGeneratedCard(suit, rank, state.roundNumber, baseSeq + i));
      }

      seatState.skillState.charges -= 1;
      seatState.skillState.draftPool = pool;

      events.push({
        type: "RACHEL_DRAWN",
        seat: command.seat,
        cards: pool.slice(),
        chargesLeft: seatState.skillState.charges,
      });

      return { ok: true, state, events };
    }

    case "rachel_pick": {
      if (
        state.phase !== "turn_play" ||
        !isUnoTableEmpty(state.tableCards, state.tableCombo, state.unoState)
      ) {
        return fail(currentState, "INVALID_PHASE", "当前不在拉结先手选牌阶段");
      }
      if (command.seat !== state.currentSeat) {
        return fail(currentState, "NOT_YOUR_TURN", "尚未轮到你行动");
      }
      const seatState = state.seats[command.seat];
      if (seatState.skillState.kind !== "rachel" || seatState.skillState.draftPool.length === 0) {
        return fail(currentState, "NO_DRAFT_POOL", "当前没有待选的剪纸拼贴牌");
      }

      const poolMap = new Map<string, Card>(seatState.skillState.draftPool.map((c) => [c.id, c]));
      const picked: Card[] = [];
      const seen = new Set<string>();
      for (const id of command.cardIds) {
        if (seen.has(id)) {
          return fail(currentState, "DUPLICATE_PICK", "不能重复选择同一张拼贴牌");
        }
        const card = poolMap.get(id);
        if (!card) {
          return fail(currentState, "INVALID_PICK_CARD", "所选牌不在本次抽出的 3 张拼贴牌中");
        }
        seen.add(id);
        picked.push(card);
      }

      // Anti-deadlock verification: when picking 1-3 cards, picked cards + current hand MUST have at least 1 legal lead containing ALL picked cards
      if (picked.length > 0) {
        const combinedHand = sortCardsDesc([...seatState.hand, ...picked]);
        const ctx = buildComboRuleContext(state, command.seat, true);
        const possibleMoves = findMovesContainingAllCards(combinedHand, command.cardIds, ctx, 1);
        if (possibleMoves.length === 0) {
          return fail(
            currentState,
            "RACHEL_PICK_UNPLAYABLE",
            "所选的拼贴牌无法与手牌在本手同时组成合法牌型，请减少张数、改选其他牌，或选择全都不要（0 张）",
          );
        }
        seatState.hand = combinedHand;
        state.generatedCardsCount += picked.length;
      }

      seatState.skillState.draftPool = [];
      seatState.skillState.mandatoryCardIds = picked.map((c) => c.id);

      events.push({
        type: "RACHEL_PICKED",
        seat: command.seat,
        pickedCount: picked.length,
        cards: picked.slice(),
      });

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
      const isLead = isUnoTableEmpty(state.tableCards, state.tableCombo, state.unoState);
      const isFogged = seatState.statusEffects.fogOfWar !== null;
      const orderedHandBefore = getSeatOrderedHand(seatState);
      const dyingIdSet = new Set(seatState.statusEffects.dayunTruck?.dyingCardIds ?? []);

      if (!isLead && state.tableRuleState.lockedOutSeats.includes(command.seat)) {
        return fail(currentState, "SEAT_LOCKED_OUT", "质疑失败，本墩内你已被禁止出牌");
      }

      // Rachel must finish picking draftPool before playing, and must include all mandatoryCardIds
      if (seatState.skillState.kind === "rachel") {
        if (seatState.skillState.draftPool.length > 0) {
          return fail(currentState, "RACHEL_MUST_PICK", "请先从抽出的 3 张剪纸拼贴牌中挑选 0–3 张（可全都不要）");
        }
      }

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
        if (dyingIdSet.has(id)) {
          return fail(currentState, "CARD_DYING", "濒死手牌无法打出");
        }
        playedIdSet.add(id);
        playedCards.push(owned);
      }

      const failOrFogMiss = (code: string, message: string): DispatchResult => {
        if (!isFogged) {
          return fail(currentState, code, message);
        }
        handleFogBlindPlayMiss(state, command.seat, playedCards.length, isLead, message, events);
        return { ok: true, state, events };
      };

      if (seatState.skillState.kind === "rachel" && seatState.skillState.mandatoryCardIds.length > 0) {
        for (const reqId of seatState.skillState.mandatoryCardIds) {
          if (!playedIdSet.has(reqId)) {
            return failOrFogMiss(
              "RACHEL_MUST_PLAY_PICKED",
              "♦Q 剪纸拼贴拿走的牌必须在本手全部打出",
            );
          }
        }
      }

      const opts = command.options;

      // ---------- SPECIAL PATH: Black Joker 【薛定谔的暗牌】 ----------
      if (opts?.bluffClaim) {
        if (state.unoState && (state.unoState.pendingDraw > 0 || state.unoState.tableActionCard !== null)) {
          return fail(currentState, "BLUFF_NOT_ALLOWED_ON_UNO_ACTION", "面对 UNO 功能牌或 +牌惩罚时不可扣置暗牌");
        }
        if (playedCards.some((c) => c.unoAction !== undefined)) {
          return fail(currentState, "BLUFF_NO_UNO_ACTION", "UNO 功能牌不可扣置为暗牌");
        }
        if (seatState.skillState.kind !== "joker_black") {
          return fail(currentState, "NOT_BLACK_JOKER", "仅小王黑王可发动薛定谔的暗牌");
        }
        if (seatState.skillState.charges <= 0) {
          return fail(currentState, "NO_CHARGES", "薛定谔的暗牌次数已用尽");
        }
        if (playedCards.length < 1 || playedCards.length > 5) {
          return fail(currentState, "INVALID_BLUFF_COUNT", "暗牌仅可扣置打出 1–5 张牌");
        }
        const remainingHand = seatState.hand.filter((card) => !playedIdSet.has(card.id));
        if (remainingHand.length === 0) {
          return fail(currentState, "BLUFF_CANNOT_WIN_LAST", "最后一手不可扣置暗牌，请明牌出完");
        }

        const claimedCombo = buildComboFromBluffClaim(opts.bluffClaim, playedCards.length);
        if (!claimedCombo) {
          return fail(currentState, "INVALID_BLUFF_CLAIM", "所宣言的暗牌牌型与张数不合法");
        }

        const ruleCtx = buildComboRuleContext(state, command.seat, isLead);
        const beatTarget = getActiveBeatTarget(state, command.seat);
        if (!isLead && !canBeat(claimedCombo, beatTarget, ruleCtx)) {
          return fail(currentState, "BLUFF_CANNOT_BEAT", "所宣言的牌型必须能压过当前目标牌型");
        }

        const realCombo = analyzeCombo(playedCards, ruleCtx);
        const isTruth =
          realCombo !== null &&
          realCombo.kind === claimedCombo.kind &&
          realCombo.mainRank === claimedCombo.mainRank &&
          realCombo.length === claimedCombo.length &&
          realCombo.chainLength === claimedCombo.chainLength &&
          (isLead || checkTableRuleConstraints(playedCards, realCombo, false, ruleCtx).ok);

        const prevTableIds = state.tableCards.map((c) => c.id);
        const prevTrap =
          !isLead && state.activeTableTrap
            ? {
                ownerSeat: state.activeTableTrap.ownerSeat,
                trapCardIds: state.activeTableTrap.trapCardIds.slice(),
              }
            : null;
        if (state.tableCards.length > 0) {
          pushCardsToDiscard(state, state.tableCards);
        }

        seatState.hand = remainingHand;
        seatState.playedHandsCount += 1;
        seatState.skillState.charges -= 1;
        if (isLead) seatState.lastLeadKind = claimedCombo.kind;

        const sortedPlayed = sortCardsDesc(playedCards);
        const disguisedCards = createBluffDisguiseCards(claimedCombo);
        state.tableCards = sortedPlayed;
        state.tableCombo = claimedCombo;
        state.lastPlaySeat = command.seat;
        state.passCount = 0;
        state.activeTableTrap = null;
        state.lastBeatenCards = [];
        state.tableBluff = {
          ownerSeat: command.seat,
          realCards: sortedPlayed,
          disguisedCards,
          claimedCombo,
          isTruth,
          revealed: false,
          previousTableCardIds: prevTableIds,
          hadPreviousTable: !isLead,
          previousTrap: prevTrap,
        };

        events.push({
          type: "CARDS_PLAYED",
          seat: command.seat,
          cards: sortedPlayed,
          combo: claimedCombo,
          remainingCount: remainingHand.length,
          faceDown: true,
        });

        events.push({
          type: "BLUFF_PLAYED",
          seat: command.seat,
          count: sortedPlayed.length,
          claimedCombo,
          chargesLeft: seatState.skillState.charges,
        });

        applyFogPlaySuccess(seatState, orderedHandBefore, playedIdSet, events);
        syncSeatStatusEffectsWithHand(seatState);
        tickSeatStatusEffectsAfterTurn(state, command.seat, events);

        const firstChallenger = stepSeat(command.seat, state.turnDirection);
        const secondChallenger = stepSeat(firstChallenger, state.turnDirection);
        openBluffChallengeForSeat(state, firstChallenger, command.seat, [secondChallenger], nowMs, events);
        return { ok: true, state, events };
      }

      // ---------- NORMAL / ACTIVE-ENHANCED PLAY PATH ----------
      const wantsRevolution = Boolean(opts?.ogierRevolution);
      if (wantsRevolution) {
        if (seatState.skillState.kind !== "ogier" || seatState.skillState.charges <= 0) {
          return fail(currentState, "CANNOT_OGIER_REVOLUTION", "奥吉尔逆转革命次数不足或角色不符");
        }
      }

      const burnIds = opts?.hectorBurnCardIds ?? [];
      const burnedCards: Card[] = [];
      const burnIdSet = new Set<string>();
      if (burnIds.length > 0) {
        if (seatState.skillState.kind !== "hector" || seatState.skillState.charges <= 0) {
          return fail(currentState, "CANNOT_HECTOR_BURN", "赫克托焚稿升阶次数不足或角色不符");
        }
        if (playedCards.some((c) => c.unoAction !== undefined)) {
          return fail(currentState, "CANNOT_HECTOR_BURN_UNO_ACTION", "UNO 功能牌不可搭配焚稿升阶");
        }
        for (const id of burnIds) {
          if (burnIdSet.has(id) || playedIdSet.has(id)) {
            return fail(currentState, "DUPLICATE_BURN_CARD", "焚毁废牌不能与打出主牌重叠或重复");
          }
          const owned = handMap.get(id);
          if (!owned) {
            return fail(currentState, "BURN_CARD_NOT_IN_HAND", "手牌中不包含所选焚毁废牌");
          }
          if (dyingIdSet.has(id)) {
            return fail(currentState, "CARD_DYING", "濒死手牌无法作为焚毁废牌");
          }
          burnIdSet.add(id);
          burnedCards.push(owned);
        }
      }

      const wildSpec = opts?.jokerRedWild;
      let wildOriginalCard: Card | null = null;
      let wildDisguisedCard: Card | null = null;
      let effectivePlayedCards: Card[] = playedCards;
      if (wildSpec) {
        if (seatState.skillState.kind !== "joker_red" || seatState.skillState.charges <= 0) {
          return fail(currentState, "CANNOT_JOKER_RED_WILD", "红王百变小丑次数不足或角色不符");
        }
        if (playedCards.some((c) => c.unoAction !== undefined)) {
          return fail(currentState, "WILD_CANNOT_BE_UNO_ACTION", "百变小丑不可伪装或搭配 UNO 功能牌");
        }
        if (!playedIdSet.has(wildSpec.cardId)) {
          return fail(currentState, "WILD_CARD_NOT_IN_PLAY", "伪装的目标牌必须在本次打出的牌中");
        }
        const sourceCard = playedCards.find((c) => c.id === wildSpec.cardId);
        if (!sourceCard || sourceCard.suit === "JOKER" || sourceCard.unoAction !== undefined) {
          return fail(currentState, "WILD_CANNOT_BE_JOKER", "百变小丑只能伪装普通牌，不能伪装大小王或功能牌");
        }
        if (sourceCard.rank === wildSpec.asRank) {
          return fail(currentState, "WILD_SAME_RANK", "请选择与原牌不同的目标点数");
        }
        wildOriginalCard = sourceCard;
        wildDisguisedCard = createWildDisguisedCard(sourceCard, wildSpec.asRank);
        effectivePlayedCards = playedCards.map((c) => (c.id === sourceCard.id ? wildDisguisedCard! : c));
      }

      const effectiveRev = wantsRevolution
        ? !state.tableRuleState.revolutionActive
        : state.tableRuleState.revolutionActive;
      const ruleCtx = buildComboRuleContext(state, command.seat, isLead, {
        revolutionActive: effectiveRev,
      });

      const isDoubleReceiveFirst =
        state.doubleReceive !== null &&
        state.doubleReceive.targetSeat === command.seat &&
        state.doubleReceive.completed === 0;
      const isDoubleReceiveSecond =
        state.doubleReceive !== null &&
        state.doubleReceive.targetSeat === command.seat &&
        state.doubleReceive.completed === 1;
      const beatTarget = getActiveBeatTarget(state, command.seat);

      // ---------- UNO MODE VALIDATION & ACTION CARD PATH ----------
      let unoValidatedExtracted = false;
      let unoCancelsReverse = false;
      let unoPassesPenaltyBomb = false;
      let unoPlayValidated = false;
      let baseCombo: Combo | null = null;

      if (state.unoState !== null) {
        const unoState = state.unoState;
        const canUseHectorBoostedDdz =
          burnedCards.length > 0 &&
          unoState.pendingDraw === 0 &&
          unoState.tableActionCard === null &&
          !effectivePlayedCards.some((c) => c.unoAction !== undefined) &&
          (isLead || !effectivePlayedCards.every((c) => Boolean(c.isUno)));

        if (!canUseHectorBoostedDdz) {
          const unoValidation = validateUnoPlay(effectivePlayedCards, {
            tableCards: state.tableCards,
            tableCombo: state.tableCombo,
            beatTarget,
            unoState,
            ruleCtx,
          });
          if (!unoValidation.ok) {
            return failOrFogMiss(unoValidation.code, unoValidation.message);
          }

          if (unoValidation.mode === "uno_action") {
            const actionCard = unoValidation.card;
            const actionKind = unoValidation.action;
            const remainingHand = seatState.hand.filter((card) => !playedIdSet.has(card.id));

            if (state.tableCards.length > 0) {
              pushCardsToDiscard(state, state.tableCards);
            }
            seatState.hand = remainingHand;
            seatState.playedHandsCount += 1;
            if (seatState.skillState.kind === "alexandre") {
              seatState.skillState.noSingleNextLead = false;
            }
            if (seatState.skillState.kind === "rachel") {
              seatState.skillState.mandatoryCardIds = [];
            }

            state.tableCards = [actionCard];
            state.tableCombo = null;
            state.lastPlaySeat = command.seat;
            state.passCount = 0;
            state.activeTableTrap = null;
            state.tableBluff = null;
            state.lastBeatenCards = [];
            state.tableRuleState.lockedColorPattern = null;
            if (state.doubleReceive !== null) {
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

            const synthCombo: Combo = {
              kind: "single",
              mainRank: actionCard.rankValue,
              length: 1,
              chainLength: 1,
              bombTier: 0,
            };

            if (actionKind === "draw2") {
              const col = (actionCard.unoColor && actionCard.unoColor !== "wild"
                ? actionCard.unoColor
                : "red") as ConcreteUnoColor;
              unoState.pendingDraw += 2;
              unoState.pendingDrawKind = "draw2";
              unoState.tableActionCard = "draw2";
              unoState.tableActionColor = col;
              unoState.reverseCancellable = false;
              unoState.extractedComboActive = false;
              unoState.anchorColors = [col];
            } else if (actionKind === "draw4") {
              const chosenColor: ConcreteUnoColor =
                command.options?.unoChosenColor ?? pickPreferredUnoColorForHand(remainingHand);
              unoState.pendingDraw += 4;
              unoState.pendingDrawKind = "draw4";
              unoState.tableActionCard = "draw4";
              unoState.tableActionColor = chosenColor;
              unoState.reverseCancellable = false;
              unoState.extractedComboActive = false;
              unoState.anchorColors = [chosenColor];
            } else if (actionKind === "reverse") {
              state.turnDirection = state.turnDirection === 1 ? -1 : 1;
              const col = (actionCard.unoColor && actionCard.unoColor !== "wild"
                ? actionCard.unoColor
                : "red") as Exclude<UnoColor, "wild">;
              unoState.tableActionCard = "reverse";
              unoState.tableActionColor = col;
              unoState.reverseCancellable = true;
              unoState.extractedComboActive = false;
              unoState.anchorColors = [col];
            } else {
              const col = (actionCard.unoColor && actionCard.unoColor !== "wild"
                ? actionCard.unoColor
                : "red") as Exclude<UnoColor, "wild">;
              unoState.tableActionCard = "skip";
              unoState.tableActionColor = col;
              unoState.reverseCancellable = false;
              unoState.extractedComboActive = false;
              unoState.anchorColors = [col];
            }
            syncUnoCounts(state);

            events.push({
              type: "CARDS_PLAYED",
              seat: command.seat,
              cards: [actionCard],
              combo: synthCombo,
              remainingCount: remainingHand.length,
            });
            events.push({
              type: "UNO_ACTION_PLAYED",
              seat: command.seat,
              card: actionCard,
              action: actionKind,
              pendingDraw: unoState.pendingDraw,
              direction: state.turnDirection,
              ...(actionKind === "draw4" && unoState.tableActionColor
                ? { chosenColor: unoState.tableActionColor }
                : {}),
            });
            if (actionKind === "reverse") {
              events.push({
                type: "DIRECTION_REVERSED",
                seat: command.seat,
                direction: state.turnDirection,
                combo: synthCombo,
              });
            }

            if (remainingHand.length === 0) {
              settleRound(state, command.seat, events);
              return { ok: true, state, events };
            }

            applyFogPlaySuccess(seatState, orderedHandBefore, playedIdSet, events);
            syncSeatStatusEffectsWithHand(seatState);
            tickSeatStatusEffectsAfterTurn(state, command.seat, events);

            if (actionKind === "skip") {
              const skippedSeat = stepSeat(command.seat, state.turnDirection);
              if (openUnoSkipCounterWindow(state, skippedSeat, command.seat, actionCard, nowMs, events)) {
                return { ok: true, state, events };
              }
              events.push({
                type: "UNO_SEAT_SKIPPED",
                sourceSeat: command.seat,
                skippedSeat,
                card: actionCard,
              });
              const nextAfterSkipped = stepSeat(skippedSeat, state.turnDirection);
              state.phase = "turn_advance";
              state.currentSeat = nextAfterSkipped;
              state.phase = "turn_play";
              triggerSkillHook(state, "onTurn", nextAfterSkipped, events);
              return { ok: true, state, events };
            }

            advanceTurn(state, events);
            return { ok: true, state, events };
          }

          baseCombo = unoValidation.combo;
          unoValidatedExtracted = unoValidation.mode === "uno_pure" && unoValidation.extracted;
          unoCancelsReverse = unoValidation.mode === "ddz" && Boolean(unoValidation.cancelsReverse);
          unoPassesPenaltyBomb = unoValidation.mode === "ddz" && Boolean(unoValidation.passesPenaltyBomb);
          unoPlayValidated = true;
        }
      }

      if (!baseCombo) {
        baseCombo = analyzeCombo(effectivePlayedCards, ruleCtx);
      }
      if (!baseCombo) {
        return failOrFogMiss("INVALID_COMBO", "不是合法牌型");
      }
      if (wildDisguisedCard && (baseCombo.kind === "bomb" || baseCombo.kind === "rocket")) {
        return fail(currentState, "WILD_CANNOT_FORM_BOMB", "百变小丑不可用来凑炸弹或王炸");
      }

      // Apply Hector burn rank boost (+2 per burned card in active order, capped at 2 / 3 under Revolution; never alters Jokers)
      let combo =
        burnedCards.length > 0 && baseCombo.mainRank < 16
          ? {
              ...baseCombo,
              mainRank: boostRankInOrder(baseCombo.mainRank, burnedCards.length * 2, effectiveRev),
            }
          : baseCombo;

      // Charles decree `heavy_combo_double` owner bonus: Charles leading straight / double_straight / airplane gets +1 rank in active order
      if (
        isLead &&
        seatState.characterId === "h_k_charles" &&
        state.activeDecrees.includes("heavy_combo_double") &&
        (combo.kind === "straight" ||
          combo.kind === "double_straight" ||
          combo.kind === "airplane" ||
          combo.kind === "airplane_single" ||
          combo.kind === "airplane_pair") &&
        combo.mainRank < 16
      ) {
        combo = { ...combo, mainRank: boostRankInOrder(combo.mainRank, 1, effectiveRev) };
      }

      if (!isLead) {
        if (!unoPlayValidated && !canBeat(combo, beatTarget, ruleCtx)) {
          return failOrFogMiss("CANNOT_BEAT", "无法压过目标牌型");
        }
        const ruleCheck = checkTableRuleConstraints(playedCards, combo, false, ruleCtx);
        if (!ruleCheck.ok) {
          return failOrFogMiss(ruleCheck.code, ruleCheck.message);
        }
      } else {
        // Lead soft-constraints with automatic anti-deadlock check
        if (
          seatState.skillState.kind === "alexandre" &&
          seatState.skillState.noSingleNextLead &&
          combo.kind === "single"
        ) {
          const allLeads = generateLegalMoves(getSeatPlayableHand(seatState), null, {
            ruleCtx: { ...ruleCtx, forbidSingleLead: false },
            maxMoves: 60,
          });
          if (allLeads.some((m) => m.length > 1)) {
            return failOrFogMiss(
              "ALEXANDRE_NO_SINGLE_LEAD",
              "亚历山大圣数斩墩后的紧接先手禁止出单张",
            );
          }
        }
      }

      const remainingHand = seatState.hand.filter(
        (card) => !playedIdSet.has(card.id) && !burnIdSet.has(card.id),
      );
      const remainingPlayableHand = remainingHand.filter((card) => !dyingIdSet.has(card.id));

      const incomingTrap = !isLead && !unoPassesPenaltyBomb ? state.activeTableTrap : null;
      const trapTriggered =
        incomingTrap !== null &&
        incomingTrap.ownerSeat !== command.seat &&
        remainingHand.length > 0;
      const willAlexandreClear =
        !trapTriggered &&
        !unoPassesPenaltyBomb &&
        seatState.skillState.kind === "alexandre" &&
        seatState.skillState.triggersLeft > 0 &&
        checkAlexandreSacredCut(playedCards) !== null;

      if (
        isDoubleReceiveFirst &&
        state.doubleReceive !== null &&
        combo.bombTier === 0 &&
        remainingHand.length > 0 &&
        !willAlexandreClear
      ) {
        const hasFollowup =
          state.unoState !== null
            ? hasAnyUnoLegalMove(remainingPlayableHand, {
                tableCards: state.tableCards,
                tableCombo: state.tableCombo,
                beatTarget: state.doubleReceive.baseCombo,
                unoState: state.unoState,
                ruleCtx,
              })
            : hasAnyBeatingMove(remainingPlayableHand, state.doubleReceive.baseCombo, ruleCtx);
        if (!hasFollowup) {
          return failOrFogMiss(
            "DOUBLE_RECEIVE_NO_FOLLOWUP",
            "双接第 1 手后无合法第 2 手可压制拉海尔，请重选、出炸弹或过牌",
          );
        }
      }

      // Preserve previous table cards snapshot before moving them to discardPile (for Judith's give_prev)
      const prevTableCards = state.tableCards.slice();
      const prevTableCombo = state.tableCombo;
      const prevLastPlaySeat = state.lastPlaySeat;

      const sortedPlayed = sortCardsDesc(effectivePlayedCards);
      // On La Hire double-receive 2nd play, compare 1st & 2nd plays and keep the larger one on table for next seat
      const keepFirstOnTable =
        isDoubleReceiveSecond &&
        !trapTriggered &&
        state.doubleReceive !== null &&
        state.doubleReceive.firstPlayCombo !== null &&
        state.doubleReceive.firstPlayCards !== null &&
        canBeat(state.doubleReceive.firstPlayCombo, combo, ruleCtx);

      if (keepFirstOnTable) {
        pushCardsToDiscard(state, sortedPlayed);
      } else if (state.tableCards.length > 0) {
        pushCardsToDiscard(state, state.tableCards);
      }
      if (burnedCards.length > 0) {
        pushCardsToDiscard(state, burnedCards);
      }
      state.lastBeatenCards = prevTableCards;
      state.tableBluff = null;

      const effectivePlaySeat: SeatIndex = trapTriggered ? incomingTrap.ownerSeat : command.seat;

      // UNO Reverse cancellation when immediate next seat responds with a Bomb/Rocket
      if (unoCancelsReverse) {
        state.turnDirection = state.turnDirection === 1 ? -1 : 1;
        events.push({
          type: "UNO_ACTION_COUNTERED",
          seat: command.seat,
          action: "reverse",
          direction: state.turnDirection,
        });
        events.push({
          type: "DIRECTION_REVERSED",
          seat: command.seat,
          direction: state.turnDirection,
          combo,
        });
      }

      if (state.unoState !== null) {
        state.unoState.reverseCancellable = false;
        if (unoPassesPenaltyBomb) {
          // Preserve tableActionCard ("draw2"|"draw4") and tableActionColor so whoever eats +N
          // must follow the color/suit of the preceding +2 or +4.
          state.unoState.pendingDrawKind = "bomb";
          state.unoState.extractedComboActive = false;
          state.unoState.anchorColors = state.unoState.tableActionColor
            ? [state.unoState.tableActionColor]
            : [];
        } else {
          state.unoState.tableActionCard = null;
          state.unoState.tableActionColor = null;
          state.unoState.pendingDraw = 0;
          state.unoState.pendingDrawKind = null;
          state.unoState.extractedComboActive = !keepFirstOnTable && unoValidatedExtracted;
          state.unoState.anchorColors =
            combo.bombTier >= 1
              ? []
              : getHighestCardsAnchorColors(
                  keepFirstOnTable && state.doubleReceive?.firstPlayCards
                    ? state.doubleReceive.firstPlayCards
                    : sortedPlayed,
                  effectiveRev,
                );
        }
        syncUnoCounts(state);
      }

      seatState.hand = remainingHand;
      seatState.playedHandsCount += 1;
      if (isLead) {
        seatState.lastLeadKind = combo.kind;
      }
      if (seatState.skillState.kind === "alexandre") {
        seatState.skillState.noSingleNextLead = false;
      }
      if (seatState.skillState.kind === "rachel") {
        seatState.skillState.mandatoryCardIds = [];
      }

      // Consume active skill charges & apply active table modifiers
      if (wantsRevolution && seatState.skillState.kind === "ogier") {
        seatState.skillState.charges -= 1;
        state.tableRuleState.revolutionActive = !state.tableRuleState.revolutionActive;
        events.push({
          type: "OGIER_REVOLUTION_TRIGGERED",
          seat: command.seat,
          active: state.tableRuleState.revolutionActive,
          chargesLeft: seatState.skillState.charges,
        });
      }

      if (wildOriginalCard && wildDisguisedCard && wildSpec && seatState.skillState.kind === "joker_red") {
        seatState.skillState.charges -= 1;
        seatState.skillState.usedCount += 1;
        events.push({
          type: "JOKER_RED_WILD_PLAYED",
          seat: command.seat,
          originalCard: wildOriginalCard,
          disguisedCard: wildDisguisedCard,
          asRank: wildSpec.asRank,
          chargesLeft: seatState.skillState.charges,
        });
      }

      if (burnedCards.length > 0 && seatState.skillState.kind === "hector") {
        seatState.skillState.charges -= 1;
        events.push({
          type: "HECTOR_BURNED",
          seat: command.seat,
          burnedCards: sortCardsDesc(burnedCards),
          originalRank: baseCombo.mainRank,
          boostedRank: combo.mainRank,
          chargesLeft: seatState.skillState.charges,
        });
      }

      // Charles decree: king_decree_skip — playing any non-rocket combo containing K locks out immediate next seat for this trick
      if (
        state.activeDecrees.includes("king_decree_skip") &&
        combo.bombTier < 2 &&
        remainingHand.length > 0 &&
        sortedPlayed.some((c) => c.rank === "K")
      ) {
        const skippedSeat = stepSeat(effectivePlaySeat, state.turnDirection);
        if (!state.tableRuleState.lockedOutSeats.includes(skippedSeat)) {
          state.tableRuleState.lockedOutSeats.push(skippedSeat);
          events.push({
            type: "CHARLES_KING_SKIPPED",
            seat: effectivePlaySeat,
            skippedSeat,
          });
        }
      }

      if (keepFirstOnTable && state.doubleReceive?.firstPlayCards && state.doubleReceive.firstPlayCombo) {
        state.tableCards = state.doubleReceive.firstPlayCards.slice();
        state.tableCombo = { ...state.doubleReceive.firstPlayCombo };
      } else {
        state.tableCards = sortedPlayed;
        state.tableCombo = combo;
      }
      state.lastPlaySeat = effectivePlaySeat;
      state.passCount = 0;
      if (combo.bombTier >= 1) {
        // Bombs shatter any active Lancelot color lock for the current trick
        state.tableRuleState.lockedColorPattern = null;
      }

      // Update Pallas trap state
      if (trapTriggered && incomingTrap) {
        state.activeTableTrap = null;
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
        const preserveFirstPlayTrap =
          keepFirstOnTable &&
          state.activeTableTrap !== null &&
          state.activeTableTrap.ownerSeat === command.seat;
        if (!preserveFirstPlayTrap) {
          state.activeTableTrap = null;
        }
        if (seatState.skillState.kind === "pallas" && seatState.skillState.trappedCardIds.length > 0) {
          const playedTraps = seatState.skillState.trappedCardIds.filter((id) => playedIdSet.has(id));
          if (playedTraps.length > 0) {
            seatState.skillState.trappedCardIds = seatState.skillState.trappedCardIds.filter(
              (id) => !playedIdSet.has(id),
            );
            if (remainingHand.length > 0 && !keepFirstOnTable) {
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
          state.longComboSurgeCount,
          computeGlobalDoubleProduct(state.doubleChoices),
        ).multiplier;
        events.push({
          type: "BOMB_TRIGGERED",
          seat: effectivePlaySeat,
          kind: combo.kind,
          multiplier: state.multiplier,
          bombCount: state.bombCount,
          rocketCount: state.rocketCount,
        });
        if (unoPassesPenaltyBomb && state.unoState && state.unoState.pendingDraw > 0) {
          events.push({
            type: "UNO_PENALTY_PASSED_BY_BOMB",
            fromSeat: effectivePlaySeat,
            targetSeat: stepSeat(effectivePlaySeat, state.turnDirection),
            pendingDraw: state.unoState.pendingDraw,
            bombKind: combo.kind,
          });
        }
      } else if (state.activeDecrees.includes("heavy_combo_double") && sortedPlayed.length >= 5) {
        state.longComboSurgeCount += 1;
        state.multiplier = computeMultiplier(
          Math.max(1, state.highestBid),
          state.bombCount,
          state.rocketCount,
          1,
          state.config.maxMultiplier,
          state.longComboSurgeCount,
          computeGlobalDoubleProduct(state.doubleChoices),
        ).multiplier;
        events.push({
          type: "LONG_COMBO_SURGED",
          seat: effectivePlaySeat,
          multiplier: state.multiplier,
          surgeCount: state.longComboSurgeCount,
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
          dr.firstPlayCards = sortedPlayed.slice();
          dr.firstPlayCombo = { ...combo };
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

      // Run global onAnyPlay hooks (La Hire progress/doubleReceive, Argine mission/letter, Lancelot color lock)
      triggerSkillHook(state, "onAnyPlay", effectivePlaySeat, events, { cards: sortedPlayed, combo });
      if (keepFirstOnTable && state.tableRuleState.lockedColorPattern !== null && state.tableCards.length > 0) {
        state.tableRuleState.lockedColorPattern = classifyColorPattern(state.tableCards);
      }

      // Endgame check (zero-deadlock & anti-resurrection protection)
      if (remainingHand.length === 0) {
        settleRound(state, command.seat, events);
        return { ok: true, state, events };
      }

      // Fog of War: reveal adjacent left & right hand cards and lock Hint after 1st successful play
      applyFogPlaySuccess(seatState, orderedHandBefore, playedIdSet, events);
      syncSeatStatusEffectsWithHand(seatState);
      const continuingDoubleReceiveSameTurn =
        state.doubleReceive !== null &&
        state.doubleReceive.targetSeat === command.seat &&
        state.doubleReceive.completed === 1;
      if (!continuingDoubleReceiveSameTurn) {
        tickSeatStatusEffectsAfterTurn(state, command.seat, events);
      }

      // Alexandre 【圣数斩墩】 passive: immediately clears trick and grants Alexandre another free lead
      if (
        !trapTriggered &&
        seatState.skillState.kind === "alexandre" &&
        seatState.skillState.triggersLeft > 0
      ) {
        const sacredReason = checkAlexandreSacredCut(sortedPlayed);
        if (sacredReason !== null) {
          seatState.skillState.triggersLeft -= 1;
          seatState.skillState.noSingleNextLead = true;
          clearTrickState(state);
          state.doubleReceive = null;
          state.currentSeat = command.seat;
          state.phase = "turn_play";

          events.push({
            type: "ALEXANDRE_TRICK_CLEARED",
            seat: command.seat,
            reason: sacredReason,
            triggersLeft: seatState.skillState.triggersLeft,
          });

          triggerSkillHook(state, "onTurn", command.seat, events);
          return { ok: true, state, events };
        }
      }

      // Judith 【带刺蔷薇】 passive response window when table play is crushed by bomb or >=4 rank jump
      if (
        !isLead &&
        !trapTriggered &&
        !unoPassesPenaltyBomb &&
        prevLastPlaySeat !== null &&
        prevLastPlaySeat !== command.seat &&
        prevTableCombo !== null
      ) {
        const prevOwner = state.seats[prevLastPlaySeat];
        const canThorn =
          prevOwner.hand.length > 0 &&
          prevOwner.skillState.kind === "judith" &&
          prevOwner.skillState.chargesLeft > 0;
        if (canThorn) {
          const rankJump =
            effectiveCompareRank(combo.mainRank, effectiveRev) -
            effectiveCompareRank(prevTableCombo.mainRank, effectiveRev);
          const crushed = combo.bombTier >= 1 || rankJump >= 4;
          if (crushed && openJudithThornWindow(state, prevLastPlaySeat, effectivePlaySeat, nowMs, events)) {
            return { ok: true, state, events };
          }
        }
      }

      // Check silent-gated Caesar response window
      openCaesarOrAdvance(state, effectivePlaySeat, nowMs, events);
      return { ok: true, state, events };
    }

    case "pass": {
      if (state.phase !== "turn_play") {
        return fail(currentState, "INVALID_PHASE", "当前不在出牌阶段");
      }
      if (command.seat !== state.currentSeat) {
        return fail(currentState, "NOT_YOUR_TURN", "尚未轮到你操作");
      }
      const seatState = state.seats[command.seat];
      const playableHand = getSeatPlayableHand(seatState);

      if (isUnoTableEmpty(state.tableCards, state.tableCombo, state.unoState)) {
        if (playableHand.length > 0) {
          return fail(currentState, "CANNOT_PASS_ON_LEAD", "先手回合必须出牌");
        }
        // All remaining hand cards are in near-death (濒死) state from Dayun Truck -> allow skipping lead turn
        if (state.unoState !== null) {
          drawUnoCardsForSeat(state, command.seat, 1, "pass", events);
        }
        const upcomingSeat = stepSeat(command.seat, state.turnDirection);
        events.push({
          type: "PASSED",
          seat: command.seat,
          trickCleared: false,
        });
        tickSeatStatusEffectsAfterTurn(state, command.seat, events);
        state.phase = "turn_advance";
        state.currentSeat = upcomingSeat;
        state.phase = "turn_play";
        triggerSkillHook(state, "onTurn", upcomingSeat, events);
        return { ok: true, state, events };
      }

      // Zhang Xuefeng 【张雪峰】: must beat if able; passing with a legal beating play kills immediately!
      if (seatState.statusEffects.zhangXuefeng !== null && hasAnyLegalTurnPlay(state, command.seat)) {
        eliminateSeatForZhangXuefeng(state, command.seat, "passed_with_legal_move", events);
        return { ok: true, state, events };
      }

      // UNO Mode: accepting an accumulated +2/+4 or bomb-passed penalty
      if (state.unoState !== null && state.unoState.pendingDraw > 0) {
        resolveUnoPenaltyAcceptance(state, command.seat, events, true);
        return { ok: true, state, events };
      }

      let upcomingSeat = stepSeat(command.seat, state.turnDirection);
      let guard = 0;
      while (
        state.lastPlaySeat !== null &&
        upcomingSeat !== state.lastPlaySeat &&
        state.tableRuleState.lockedOutSeats.includes(upcomingSeat) &&
        guard < 3
      ) {
        upcomingSeat = stepSeat(upcomingSeat, state.turnDirection);
        guard += 1;
      }

      if (state.doubleReceive !== null && state.doubleReceive.targetSeat === command.seat) {
        if (state.doubleReceive.completed === 1) {
          const ctx = buildComboRuleContext(state, command.seat, false);
          const hasCont =
            state.unoState !== null
              ? hasAnyUnoLegalMove(playableHand, {
                  tableCards: state.tableCards,
                  tableCombo: state.tableCombo,
                  beatTarget: state.doubleReceive.baseCombo,
                  unoState: state.unoState,
                  ruleCtx: ctx,
                })
              : hasAnyBeatingMove(playableHand, state.doubleReceive.baseCombo, ctx);
          if (hasCont) {
            return fail(
              currentState,
              "DOUBLE_RECEIVE_MUST_CONTINUE",
              "双接第 2 手必须继续打出能压制拉海尔的牌",
            );
          }
        }
        const dr = state.doubleReceive;
        if (
          dr.completed === 0 &&
          upcomingSeat !== dr.sourceSeat &&
          upcomingSeat !== state.lastPlaySeat
        ) {
          // Next seat passed La Hire's awakened play -> transfer double-receive requirement to the seat after!
          state.doubleReceive = {
            sourceSeat: dr.sourceSeat,
            targetSeat: upcomingSeat,
            required: 2,
            completed: 0,
            disruptedByCaesar: false,
            baseCombo: { ...dr.baseCombo },
            firstPlayCards: null,
            firstPlayCombo: null,
          };
          events.push({
            type: "DOUBLE_RECEIVE_UPDATED",
            status: "transferred",
            sourceSeat: dr.sourceSeat,
            targetSeat: upcomingSeat,
            completed: 0,
            required: 2,
          });
        } else {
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
      }

      // UNO Mode core rule: every normal Pass draws 1 UNO card!
      if (state.unoState !== null) {
        drawUnoCardsForSeat(state, command.seat, 1, "pass", events);
      }

      state.passCount += 1;
      triggerSkillHook(state, "onPass", command.seat, events);

      const trickCleared = state.lastPlaySeat !== null && upcomingSeat === state.lastPlaySeat;
      if (trickCleared) {
        clearTrickState(state);
      }

      events.push({
        type: "PASSED",
        seat: command.seat,
        trickCleared,
      });

      tickSeatStatusEffectsAfterTurn(state, command.seat, events);
      state.phase = "turn_advance";
      state.currentSeat = upcomingSeat;
      state.phase = "turn_play";
      triggerSkillHook(state, "onTurn", upcomingSeat, events);

      return { ok: true, state, events };
    }

    case "challenge_bluff": {
      if (
        state.phase !== "pending_resolve" ||
        state.pendingResolve === null ||
        state.pendingResolve.kind !== "bluff_challenge" ||
        state.tableBluff === null
      ) {
        return fail(currentState, "NO_BLUFF_WINDOW", "当前不在暗牌质疑窗口内");
      }
      const pending = state.pendingResolve;
      if (command.seat !== pending.responderSeat) {
        return fail(currentState, "NOT_RESPONDER", "当前质疑权不属于该席位");
      }

      const responder = state.seats[command.seat];
      responder.turnResponseCount += 1;
      const bluff = state.tableBluff;

      events.push({
        type: "RESPONSE_WINDOW_CLOSED",
        responderSeat: command.seat,
        reason: command.timedOut ? "timeout" : command.challenge ? "challenge" : "pass",
      });

      if (!command.challenge) {
        const nextQueue = pending.queue.slice();
        const nextChallenger = nextQueue.shift();
        if (nextChallenger !== undefined) {
          openBluffChallengeForSeat(state, nextChallenger, pending.sourceSeat, nextQueue, nowMs, events);
          return { ok: true, state, events };
        }

        // Unchallenged: claimed combo stands as reality — Caesar may now cut the standing disguised play!
        const effectiveOwnerSeat = resolveStandingBluff(state, events);
        openCaesarOrAdvance(state, effectiveOwnerSeat, nowMs, events);
        return { ok: true, state, events };
      }

      // Challenged! Reveal the real cards immediately.
      bluff.revealed = true;
      const ownerSeat = bluff.ownerSeat;
      const owner = state.seats[ownerSeat];

      if (!bluff.isTruth) {
        // Caught lying! Black Joker picks back own realCards + previous table cards from discardPile; challenger gets free lead!
        const penaltyCards: Card[] = [];
        if (bluff.previousTableCardIds.length > 0) {
          const prevSet = new Set(bluff.previousTableCardIds);
          const remainingDiscard: Card[] = [];
          for (const c of state.discardPile) {
            if (prevSet.has(c.id)) {
              penaltyCards.push(restoreRealCard(c));
              prevSet.delete(c.id);
            } else {
              remainingDiscard.push(c);
            }
          }
          state.discardPile = remainingDiscard;
          if (prevSet.size > 0 && state.unoDiscardPile.length > 0) {
            const remainingUnoDiscard: Card[] = [];
            for (const c of state.unoDiscardPile) {
              if (prevSet.has(c.id)) {
                penaltyCards.push(restoreRealCard(c));
                prevSet.delete(c.id);
              } else {
                remainingUnoDiscard.push(c);
              }
            }
            state.unoDiscardPile = remainingUnoDiscard;
            syncUnoCounts(state);
          }
        }

        const returned = [...state.tableCards.map(restoreRealCard), ...penaltyCards];
        owner.hand = sortCardsDesc([...owner.hand, ...returned]);
        state.tableCards = [];
        state.tableCombo = null;
        state.passCount = 0;
        state.activeTableTrap = null;
        state.tableBluff = null;
        state.lastBeatenCards = [];
        if (state.doubleReceive !== null) {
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
        state.tableRuleState = createEmptyTableRuleState(state.tableRuleState.revolutionActive);
        state.pendingResolve = null;
        state.lastPlaySeat = command.seat;
        state.currentSeat = command.seat;
        state.phase = "turn_play";

        events.push({
          type: "BLUFF_CHALLENGE_RESULT",
          ownerSeat,
          challengerSeat: command.seat,
          caughtLying: true,
          realCards: bluff.realCards.slice(),
          claimedCombo: bluff.claimedCombo,
          penaltyCardCount: returned.length,
          revealedChallengerCard: null,
        });

        triggerSkillHook(state, "onTurn", command.seat, events);
        return { ok: true, state, events };
      }

      // Told the truth! Challenger is locked out for this trick & reveals highest card; Black Joker's play stands!
      if (!state.tableRuleState.lockedOutSeats.includes(command.seat)) {
        state.tableRuleState.lockedOutSeats.push(command.seat);
      }
      const revealedChallengerCard = sortCardsDesc(responder.hand)[0] ?? null;

      events.push({
        type: "BLUFF_CHALLENGE_RESULT",
        ownerSeat,
        challengerSeat: command.seat,
        caughtLying: false,
        realCards: bluff.realCards.slice(),
        claimedCombo: bluff.claimedCombo,
        penaltyCardCount: 0,
        revealedChallengerCard,
      });

      const effectiveOwnerSeat = resolveStandingBluff(state, events);

      // Now that the cards are revealed truth, Caesar may respond if eligible; otherwise advanceTurn (which skips locked-out challenger!)
      openCaesarOrAdvance(state, effectiveOwnerSeat, nowMs, events);
      return { ok: true, state, events };
    }

    case "judith_thorn": {
      if (
        state.phase !== "pending_resolve" ||
        state.pendingResolve === null ||
        state.pendingResolve.kind !== "judith_thorn"
      ) {
        return fail(currentState, "NO_THORN_WINDOW", "当前不在朱迪斯带刺蔷薇响应窗口内");
      }
      const pending = state.pendingResolve;
      if (command.seat !== pending.responderSeat) {
        return fail(currentState, "NOT_RESPONDER", "当前响应权不属于该席位");
      }

      const judith = state.seats[command.seat];
      const beater = state.seats[pending.sourceSeat];
      judith.turnResponseCount += 1;

      let affectedCard: Card | null = null;
      let effectiveChoice = command.choice;

      if (judith.skillState.kind === "judith" && judith.skillState.chargesLeft > 0) {
        if (command.choice === "take_min") {
          if (beater.hand.length > 0) {
            const [nextRng, roll] = nextRandom(state.rngState);
            state.rngState = nextRng;
            const pickIdx = Math.floor(roll * beater.hand.length);
            const [stolen] = beater.hand.splice(pickIdx, 1);
            if (stolen) {
              if (beater.skillState.kind === "pallas" && beater.skillState.trappedCardIds.length > 0) {
                beater.skillState.trappedCardIds = beater.skillState.trappedCardIds.filter(
                  (id) => id !== stolen.id,
                );
              }
              judith.hand = sortCardsDesc([...judith.hand, stolen]);
              judith.skillState.chargesLeft = Math.max(0, judith.skillState.chargesLeft - 1);
              judith.skillState.triggersCount += 1;
              affectedCard = stolen;
            } else {
              effectiveChoice = "skip";
            }
          } else {
            effectiveChoice = "skip";
          }
        } else if (command.choice === "give_prev") {
          if (judith.hand.length > 0) {
            const targetIdx = command.cardId
              ? judith.hand.findIndex((c) => c.id === command.cardId)
              : -1;
            let giveIdx = targetIdx;
            if (giveIdx < 0) {
              const lowest = sortCardsAsc(judith.hand)[0];
              giveIdx = lowest ? judith.hand.findIndex((c) => c.id === lowest.id) : 0;
            }
            const [given] = judith.hand.splice(Math.max(0, giveIdx), 1);
            if (given) {
              beater.hand = sortCardsDesc([...beater.hand, given]);
              judith.skillState.chargesLeft = Math.max(0, judith.skillState.chargesLeft - 1);
              judith.skillState.triggersCount += 1;
              affectedCard = given;
            } else {
              effectiveChoice = "skip";
            }
          } else {
            effectiveChoice = "skip";
          }
        }
      } else {
        effectiveChoice = "skip";
      }

      events.push({
        type: "JUDITH_THORN_TRIGGERED",
        seat: command.seat,
        targetSeat: pending.sourceSeat,
        choice: effectiveChoice,
        card: affectedCard,
      });

      events.push({
        type: "RESPONSE_WINDOW_CLOSED",
        responderSeat: command.seat,
        reason: command.timedOut ? "timeout" : effectiveChoice === "skip" ? "pass" : "thorn",
      });

      // Zero-deadlock protection if Red Joker's hand-transfer emptied either hand
      if (judith.hand.length === 0) {
        settleRound(state, command.seat, events);
        return { ok: true, state, events };
      }
      if (beater.hand.length === 0) {
        settleRound(state, pending.sourceSeat, events);
        return { ok: true, state, events };
      }

      openCaesarOrAdvance(state, pending.sourceSeat, nowMs, events);
      return { ok: true, state, events };
    }

    case "caesar_cut": {
      if (
        state.phase !== "pending_resolve" ||
        state.pendingResolve === null ||
        state.pendingResolve.kind !== "caesar_cut"
      ) {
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

      const isUnrevealedBluffCut = state.tableBluff !== null && !state.tableBluff.revealed;
      const cuttableCards = isUnrevealedBluffCut ? state.tableBluff!.disguisedCards : state.tableCards;

      const preview = previewCaesarCut(
        cuttableCards,
        command.removeCardIds,
        Math.min(3, responder.skillState.quota, cuttableCards.length - 1),
        buildCaesarRuleContext(state.activeDecrees),
      );
      if (!preview.legal || !preview.remainingCombo) {
        return fail(
          currentState,
          preview.reason ?? "INVALID_CAESAR_CUT",
          preview.message ?? "削牌后剩余牌型不合法",
        );
      }

      const removeSet = new Set<string>(command.removeCardIds);
      const removedCards = cuttableCards.filter((card) => removeSet.has(card.id));

      if (isUnrevealedBluffCut && state.tableBluff) {
        // Cut the public disguised cards while keeping realCards sealed in tableCards for strict conservation & anti-cheat
        state.tableBluff.disguisedCards = preview.remainingCards.slice();
        state.tableBluff.claimedCombo = { ...preview.remainingCombo };
        state.tableCombo = preview.remainingCombo;
        if (state.tableRuleState.lockedColorPattern !== null && preview.remainingCards.length > 0) {
          state.tableRuleState.lockedColorPattern = classifyColorPattern(preview.remainingCards);
        }
      } else {
        pushCardsToDiscard(state, removedCards);
        state.tableCards = preview.remainingCards.slice();
        state.tableCombo = preview.remainingCombo;
        state.tableBluff = null;
        if (state.unoState) {
          state.unoState.extractedComboActive = false;
          state.unoState.anchorColors =
            preview.remainingCombo.bombTier >= 1
              ? []
              : getHighestCardsAnchorColors(
                  state.tableCards,
                  state.tableRuleState.revolutionActive,
                );
          syncUnoCounts(state);
        }

        // Recalculate Lancelot color lock from remaining table cards (e.g. cutting ♥3♠3 -> ♥3 updates mixed -> all_red!)
        if (state.tableRuleState.lockedColorPattern !== null && state.tableCards.length > 0) {
          state.tableRuleState.lockedColorPattern = classifyColorPattern(state.tableCards);
        }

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
      }

      responder.skillState.charges -= 1;
      responder.skillState.quota -= removedCards.length;
      responder.turnResponseCount += 1;

      if (state.doubleReceive !== null) {
        if (state.doubleReceive.completed === 0) {
          state.doubleReceive.baseCombo = { ...preview.remainingCombo };
        } else {
          if (!isUnrevealedBluffCut) {
            state.doubleReceive.firstPlayCards = preview.remainingCards.slice();
          }
          state.doubleReceive.firstPlayCombo = { ...preview.remainingCombo };
          state.doubleReceive.disruptedByCaesar = true;
        }
      }

      events.push({
        type: "CAESAR_CUT",
        seat: command.seat,
        removedCards,
        remainingCards: preview.remainingCards.slice(),
        remainingCombo: preview.remainingCombo,
        chargesLeft: responder.skillState.charges,
        quotaLeft: responder.skillState.quota,
      });

      events.push({
        type: "RESPONSE_WINDOW_CLOSED",
        responderSeat: command.seat,
        reason: "cut",
      });

      closeCaesarQueueOrAdvance(state, pending.sourceSeat, pending.queue, nowMs, events);
      return { ok: true, state, events };
    }

    case "uno_skip_bomb": {
      if (
        state.phase !== "pending_resolve" ||
        state.pendingResolve === null ||
        state.pendingResolve.kind !== "uno_skip_counter"
      ) {
        return fail(currentState, "NO_SKIP_COUNTER_WINDOW", "当前不在 UNO 跳过炸弹反制窗口内");
      }
      const pending = state.pendingResolve;
      if (command.seat !== pending.responderSeat) {
        return fail(currentState, "NOT_RESPONDER", "当前反制权不属于该席位");
      }
      const seatState = state.seats[command.seat];
      const dyingIdSet = new Set(seatState.statusEffects.dayunTruck?.dyingCardIds ?? []);
      const handMap = new Map<string, Card>(seatState.hand.map((c) => [c.id, c]));
      const bombCards: Card[] = [];
      const playedIdSet = new Set<string>();
      for (const id of command.cardIds) {
        if (playedIdSet.has(id)) {
          return fail(currentState, "DUPLICATE_CARD", "出牌包含重复卡牌");
        }
        const owned = handMap.get(id);
        if (!owned) {
          return fail(currentState, "CARD_NOT_IN_HAND", "手牌中不包含所选牌");
        }
        if (dyingIdSet.has(id)) {
          return fail(currentState, "CARD_DYING", "濒死手牌无法打出");
        }
        playedIdSet.add(id);
        bombCards.push(owned);
      }

      const ruleCtx = buildComboRuleContext(state, command.seat, false);
      const bombCombo = analyzeCombo(bombCards, ruleCtx);
      if (!bombCombo || bombCombo.bombTier < 1) {
        return fail(currentState, "SKIP_COUNTER_REQUIRES_BOMB", "只能用炸弹或王炸反制 UNO 跳过");
      }

      const orderedHandBefore = getSeatOrderedHand(seatState);
      if (state.tableCards.length > 0) {
        pushCardsToDiscard(state, state.tableCards);
      }
      const remainingHand = seatState.hand.filter((c) => !playedIdSet.has(c.id));
      seatState.hand = remainingHand;
      seatState.playedHandsCount += 1;
      seatState.turnResponseCount += 1;

      const sortedPlayed = sortCardsDesc(bombCards);
      state.tableCards = sortedPlayed;
      state.tableCombo = bombCombo;
      state.lastPlaySeat = command.seat;
      state.passCount = 0;
      state.pendingResolve = null;
      state.tableRuleState.lockedColorPattern = null;
      if (state.unoState) {
        state.unoState.tableActionCard = null;
        state.unoState.tableActionColor = null;
        state.unoState.reverseCancellable = false;
        state.unoState.extractedComboActive = false;
        state.unoState.anchorColors = [];
        syncUnoCounts(state);
      }

      if (bombCombo.kind === "bomb") state.bombCount += 1;
      else state.rocketCount += 1;
      state.multiplier = computeMultiplier(
        Math.max(1, state.highestBid),
        state.bombCount,
        state.rocketCount,
        1,
        state.config.maxMultiplier,
        state.longComboSurgeCount,
        computeGlobalDoubleProduct(state.doubleChoices),
      ).multiplier;

      events.push({
        type: "RESPONSE_WINDOW_CLOSED",
        responderSeat: command.seat,
        reason: "uno_bomb",
      });
      events.push({
        type: "UNO_ACTION_COUNTERED",
        seat: command.seat,
        action: "skip",
        direction: state.turnDirection,
      });
      events.push({
        type: "CARDS_PLAYED",
        seat: command.seat,
        cards: sortedPlayed,
        combo: bombCombo,
        remainingCount: remainingHand.length,
      });
      events.push({
        type: "BOMB_TRIGGERED",
        seat: command.seat,
        kind: bombCombo.kind === "rocket" ? "rocket" : "bomb",
        multiplier: state.multiplier,
        bombCount: state.bombCount,
        rocketCount: state.rocketCount,
      });

      if (remainingHand.length === 0) {
        settleRound(state, command.seat, events);
        return { ok: true, state, events };
      }

      applyFogPlaySuccess(seatState, orderedHandBefore, playedIdSet, events);
      syncSeatStatusEffectsWithHand(seatState);
      tickSeatStatusEffectsAfterTurn(state, command.seat, events);
      openCaesarOrAdvance(state, command.seat, nowMs, events);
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

      if (pending.kind === "bluff_challenge") {
        return dispatch(
          currentState,
          { type: "challenge_bluff", seat: command.seat, challenge: false, timedOut: command.timedOut },
          options,
        );
      }
      if (pending.kind === "judith_thorn") {
        return dispatch(
          currentState,
          { type: "judith_thorn", seat: command.seat, choice: "skip", timedOut: command.timedOut },
          options,
        );
      }
      if (pending.kind === "uno_skip_counter") {
        const responder = state.seats[command.seat];
        responder.turnResponseCount += 1;
        state.pendingResolve = null;
        events.push({
          type: "RESPONSE_WINDOW_CLOSED",
          responderSeat: command.seat,
          reason: command.timedOut ? "timeout" : "pass",
        });
        events.push({
          type: "UNO_SEAT_SKIPPED",
          sourceSeat: pending.sourceSeat,
          skippedSeat: command.seat,
          card: pending.skipCard,
        });
        const nextAfterSkipped = stepSeat(command.seat, state.turnDirection);
        state.phase = "turn_advance";
        state.currentSeat = nextAfterSkipped;
        state.phase = "turn_play";
        triggerSkillHook(state, "onTurn", nextAfterSkipped, events);
        return { ok: true, state, events };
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

      closeCaesarQueueOrAdvance(state, pending.sourceSeat, pending.queue, nowMs, events);
      return { ok: true, state, events };
    }

    case "throw_prop": {
      if (state.phase === "character_select") {
        return fail(currentState, "INVALID_PHASE", "请先进入牌桌再使用互动道具");
      }
      if (command.targetSeat === command.seat) {
        return fail(currentState, "INVALID_TARGET", "不能对自己使用互动道具");
      }
      const sender = state.seats[command.seat];
      const baseCost = TABLE_PROP_COSTS[command.prop];
      let chargedCost = 0;
      let fromInventory = false;
      if ((sender.itemInventory[command.prop] ?? 0) > 0) {
        sender.itemInventory[command.prop] -= 1;
        fromInventory = true;
      } else {
        if (baseCost > 0 && sender.score < baseCost) {
          return fail(currentState, "INSUFFICIENT_SCORE", `筹码不足，需 ${baseCost} 筹码`);
        }
        if (baseCost > 0) {
          sender.score -= baseCost;
          chargedCost = baseCost;
        }
      }
      events.push({
        type: "PROP_THROWN",
        fromSeat: command.seat,
        targetSeat: command.targetSeat,
        prop: command.prop,
        cost: chargedCost,
        ...(fromInventory ? { fromInventory: true } : {}),
      });
      return { ok: true, state, events };
    }

    case "use_tactical_item": {
      if (state.phase !== "turn_play" && state.phase !== "pending_resolve") {
        return fail(currentState, "INVALID_PHASE", "出牌阶段开始后才能使用战术道具");
      }
      if (command.targetSeat === command.seat) {
        return fail(currentState, "INVALID_TARGET", "不能对自己使用战术道具");
      }
      const sender = state.seats[command.seat];
      const target = state.seats[command.targetSeat];
      const itemId: TacticalItemId = command.item;
      const def = TACTICAL_ITEM_DEFINITIONS[itemId];
      if (target.hand.length === 0) {
        return fail(currentState, "TARGET_NO_CARDS", "目标已无手牌");
      }

      let chargedCost = 0;
      let purchased = false;
      if ((sender.itemInventory[itemId] ?? 0) > 0) {
        sender.itemInventory[itemId] -= 1;
      } else if (command.buyIfEmpty) {
        if (sender.score < def.price) {
          return fail(
            currentState,
            "INSUFFICIENT_CHIPS",
            `筹码不足，直购 ${def.nameZh} 需 ${def.price} 筹码`,
          );
        }
        sender.score -= def.price;
        chargedCost = def.price;
        purchased = true;
      } else {
        return fail(currentState, "ITEM_OUT_OF_STOCK", `仓库中没有 ${def.nameZh}，请先购买或直购`);
      }

      let affectedCardIds: CardId[] | null = null;
      let affectedCount: number | undefined;

      if (itemId === "fog_of_war") {
        target.statusEffects.fogOfWar = {
          turnsLeft: def.durationTurns,
          revealedCardIds: [],
          hintLocked: false,
          sourceSeat: command.seat,
        };
        affectedCount = target.hand.length;
      } else if (itemId === "dayun_truck") {
        const pool = target.hand.map((c) => c.id);
        let rng = state.rngState;
        for (let i = pool.length - 1; i > 0; i -= 1) {
          const [nextRng, randVal] = nextRandom(rng);
          rng = nextRng;
          const j = Math.floor(randVal * (i + 1));
          const tmp = pool[i]!;
          pool[i] = pool[j]!;
          pool[j] = tmp;
        }
        state.rngState = rng;
        const strikeCount = Math.max(1, Math.floor(pool.length * 0.5));
        const dyingIds = pool.slice(0, strikeCount);
        target.statusEffects.dayunTruck = {
          turnsLeft: def.durationTurns,
          dyingCardIds: dyingIds,
          sourceSeat: command.seat,
        };
        affectedCardIds = dyingIds.slice();
        affectedCount = dyingIds.length;
      } else if (itemId === "zhang_xuefeng") {
        target.statusEffects.zhangXuefeng = {
          turnsLeft: def.durationTurns,
          turnDurationMs: 10000,
          sourceSeat: command.seat,
        };
      } else if (itemId === "troublemaker") {
        const baseOrder = sortCardsDesc(target.hand).map((c) => c.id);
        const shuffled = baseOrder.slice();
        let rng = state.rngState;
        for (let i = shuffled.length - 1; i > 0; i -= 1) {
          const [nextRng, randVal] = nextRandom(rng);
          rng = nextRng;
          const j = Math.floor(randVal * (i + 1));
          const tmp = shuffled[i]!;
          shuffled[i] = shuffled[j]!;
          shuffled[j] = tmp;
        }
        state.rngState = rng;
        if (shuffled.length >= 2 && shuffled.every((id, idx) => id === baseOrder[idx])) {
          const first = shuffled[0]!;
          shuffled[0] = shuffled[shuffled.length - 1]!;
          shuffled[shuffled.length - 1] = first;
        }
        target.statusEffects.troublemaker = {
          turnsLeft: def.durationTurns,
          shuffledOrder: shuffled,
          sourceSeat: command.seat,
        };
        affectedCount = shuffled.length;
      }

      events.push({
        type: "TACTICAL_ITEM_USED",
        fromSeat: command.seat,
        targetSeat: command.targetSeat,
        item: itemId,
        durationTurns: def.durationTurns,
        cost: chargedCost,
        purchased,
        affectedCardIds,
        affectedCount,
      });
      return { ok: true, state, events };
    }

    case "turn_timeout": {
      if (state.phase !== "turn_play") {
        return fail(currentState, "INVALID_PHASE", "当前不在出牌阶段");
      }
      if (command.seat !== state.currentSeat) {
        return fail(currentState, "NOT_YOUR_TURN", "当前不由该席位行动");
      }
      const seatState = state.seats[command.seat];
      if (seatState.statusEffects.zhangXuefeng !== null && hasAnyLegalTurnPlay(state, command.seat)) {
        eliminateSeatForZhangXuefeng(state, command.seat, "timeout_with_legal_move", events);
        return { ok: true, state, events };
      }
      if (state.unoState !== null && state.unoState.pendingDraw > 0) {
        resolveUnoPenaltyAcceptance(state, command.seat, events, false);
        return { ok: true, state, events };
      }
      // If no legal play (or cannot beat), safely pass/skip turn
      const tableOccupied = !isUnoTableEmpty(state.tableCards, state.tableCombo, state.unoState);
      if (state.unoState !== null) {
        drawUnoCardsForSeat(state, command.seat, 1, "pass", events);
      }
      const upcomingSeat = stepSeat(command.seat, state.turnDirection);
      let trickCleared = false;
      if (tableOccupied) {
        state.passCount += 1;
        triggerSkillHook(state, "onPass", command.seat, events);
        trickCleared = state.lastPlaySeat !== null && upcomingSeat === state.lastPlaySeat;
        if (trickCleared) {
          clearTrickState(state);
        }
      }
      events.push({
        type: "PASSED",
        seat: command.seat,
        trickCleared,
      });
      tickSeatStatusEffectsAfterTurn(state, command.seat, events);
      state.phase = "turn_advance";
      state.currentSeat = upcomingSeat;
      state.phase = "turn_play";
      triggerSkillHook(state, "onTurn", upcomingSeat, events);
      return { ok: true, state, events };
    }
  }
}

export function setSeatMatchResponseMuted(state: GameState, seat: SeatIndex, muted: boolean): GameState {
  const next = cloneState(state);
  next.seats[seat].matchResponseMuted = muted;
  return next;
}
