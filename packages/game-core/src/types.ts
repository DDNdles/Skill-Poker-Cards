export type Suit = "S" | "H" | "D" | "C" | "JOKER";

export type UnoColor = "red" | "yellow" | "blue" | "green" | "wild";

export type UnoActionKind = "skip" | "reverse" | "draw2" | "draw4";

export type UnoCardRank = "UNO_REVERSE" | "UNO_SKIP" | "UNO_DRAW2" | "UNO_DRAW4";

export type GameRuleMode = "skill" | "uno" | "skill_uno";

export function normalizeGameRuleMode(value: unknown): GameRuleMode {
  return value === "uno" || value === "skill_uno" ? value : "skill";
}

export function isUnoRuleMode(mode: GameRuleMode | undefined): boolean {
  return mode === "uno" || mode === "skill_uno";
}

export function areHeroSkillsEnabledForMode(mode: GameRuleMode | undefined): boolean {
  return mode !== "uno";
}

export type CardRank =
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8"
  | "9"
  | "10"
  | "J"
  | "Q"
  | "K"
  | "A"
  | "2"
  | "BJ"
  | "RJ"
  | UnoCardRank;

export type NormalCardRank = Exclude<CardRank, "BJ" | "RJ" | UnoCardRank>;

export type CardId = string;

export interface Card {
  readonly id: CardId;
  readonly suit: Suit;
  readonly rank: CardRank;
  /** Numeric comparison rank: 3..10, J=11, Q=12, K=13, A=14, 2=15, BJ=16, RJ=17; UNO actions 21..24 */
  readonly rankValue: number;
  readonly isRed: boolean;
  readonly label: string;
  readonly isGenerated?: boolean;
  /** Set on cards drawn from the 100-card UNO deck */
  readonly isUno?: boolean;
  /** UNO visual color (red=H, yellow=D, blue=S, green=C, wild=+4) */
  readonly unoColor?: UnoColor;
  /** Printed UNO number 1..9 (1 maps to A, 2 maps to 2, 3..9 map to 3..9) */
  readonly unoNumber?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  /** Set on UNO action cards (skip / reverse / draw2 / draw4) */
  readonly unoAction?: UnoActionKind;
  /** Set on table cards disguised by Red Joker 【百变小丑】 */
  readonly wildFromRank?: CardRank;
  /** Set on projected face-up disguised table cards from Black Joker 【薛定谔的暗牌】 */
  readonly isBluffDisguise?: boolean;
}

export type SeatIndex = 0 | 1 | 2;

export type TacticalItemId =
  | "fog_of_war"
  | "dayun_truck"
  | "zhang_xuefeng"
  | "troublemaker";

export type TablePropKind = "egg" | "cappuccino";

export type ShopItemId = TacticalItemId | TablePropKind;

export const TACTICAL_ITEM_IDS: readonly TacticalItemId[] = [
  "fog_of_war",
  "dayun_truck",
  "zhang_xuefeng",
  "troublemaker",
] as const;

export const SHOP_ITEM_IDS: readonly ShopItemId[] = [
  "fog_of_war",
  "dayun_truck",
  "zhang_xuefeng",
  "troublemaker",
  "egg",
  "cappuccino",
] as const;

export const TABLE_PROP_COSTS: Readonly<Record<TablePropKind, number>> = {
  egg: 0,
  cappuccino: 10,
};

export interface TacticalItemDefinition {
  readonly id: TacticalItemId;
  readonly nameZh: string;
  readonly shortNameZh: string;
  readonly price: number;
  readonly dailyLimit: number;
  readonly maxHold: number;
  readonly durationTurns: number;
  readonly tagline: string;
  readonly summary: string;
}

export interface ShopItemDefinition {
  readonly id: ShopItemId;
  readonly category: "tactical" | "prop";
  readonly nameZh: string;
  readonly shortNameZh: string;
  readonly price: number;
  /** Daily purchase cap (`null` = no daily purchase limit, capped only by `maxHold`) */
  readonly dailyLimit: number | null;
  /** Maximum quantity a player can hold in warehouse */
  readonly maxHold: number;
  /** Turn duration for tactical items (`null` for instant props) */
  readonly durationTurns: number | null;
  readonly tagline: string;
  readonly summary: string;
}

export const TACTICAL_ITEM_DEFINITIONS: Readonly<Record<TacticalItemId, TacticalItemDefinition>> = Object.freeze({
  fog_of_war: {
    id: "fog_of_war",
    nameZh: "战争迷雾",
    shortNameZh: "迷雾",
    price: 2000,
    dailyLimit: 3,
    maxHold: 99,
    durationTurns: 3,
    tagline: "遮蔽手牌 · 盲出揭邻",
    summary: "遮蔽手牌，错出浪费回合，首出后扣提示，出牌揭邻。",
  },
  dayun_truck: {
    id: "dayun_truck",
    nameZh: "大运",
    shortNameZh: "大运",
    price: 1500,
    dailyLimit: 3,
    maxHold: 99,
    durationTurns: 2,
    tagline: "50% 手牌濒死禁出",
    summary: "随机撞倒 50% 手牌濒死，期间禁出。",
  },
  zhang_xuefeng: {
    id: "zhang_xuefeng",
    nameZh: "张雪峰",
    shortNameZh: "张雪峰",
    price: 2000,
    dailyLimit: 3,
    maxHold: 99,
    durationTurns: 3,
    tagline: "10 秒必接 · 漏出淘汰",
    summary: "扣提示、限时 10 秒、有牌必接，漏出即淘汰。",
  },
  troublemaker: {
    id: "troublemaker",
    nameZh: "捣蛋鬼",
    shortNameZh: "捣蛋鬼",
    price: 2000,
    dailyLimit: 3,
    maxHold: 99,
    durationTurns: 4,
    tagline: "打乱手牌 · 扣提示",
    summary: "随机打乱手牌并扣提示。",
  },
});

export const SHOP_ITEM_DEFINITIONS: Readonly<Record<ShopItemId, ShopItemDefinition>> = Object.freeze({
  fog_of_war: { ...TACTICAL_ITEM_DEFINITIONS.fog_of_war, category: "tactical" },
  dayun_truck: { ...TACTICAL_ITEM_DEFINITIONS.dayun_truck, category: "tactical" },
  zhang_xuefeng: { ...TACTICAL_ITEM_DEFINITIONS.zhang_xuefeng, category: "tactical" },
  troublemaker: { ...TACTICAL_ITEM_DEFINITIONS.troublemaker, category: "tactical" },
  egg: {
    id: "egg",
    category: "prop",
    nameZh: "鸡蛋",
    shortNameZh: "鸡蛋",
    price: TABLE_PROP_COSTS.egg,
    dailyLimit: null,
    maxHold: 99,
    durationTurns: null,
    tagline: "免费整活互动",
    summary: "免费向对手丢鸡蛋。",
  },
  cappuccino: {
    id: "cappuccino",
    category: "prop",
    nameZh: "卡布奇诺",
    shortNameZh: "卡布奇诺",
    price: TABLE_PROP_COSTS.cappuccino,
    dailyLimit: null,
    maxHold: 99,
    durationTurns: null,
    tagline: "10 筹码互动",
    summary: "请对手喝一杯卡布奇诺。",
  },
});

export type ItemInventory = Record<ShopItemId, number>;
export type TacticalItemInventory = ItemInventory;

export function createEmptyItemInventory(): TacticalItemInventory {
  return {
    fog_of_war: 0,
    dayun_truck: 0,
    zhang_xuefeng: 0,
    troublemaker: 0,
    egg: 0,
    cappuccino: 0,
  };
}

export function normalizeItemInventory(
  input?: Readonly<Partial<Record<ShopItemId, number>>> | null,
): TacticalItemInventory {
  const out = createEmptyItemInventory();
  if (!input) return out;
  for (const id of SHOP_ITEM_IDS) {
    const raw = input[id];
    const cap = SHOP_ITEM_DEFINITIONS[id].maxHold;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      out[id] = Math.min(cap, Math.floor(raw));
    }
  }
  return out;
}

export interface FogOfWarEffectState {
  turnsLeft: number;
  /** Hand card IDs cleared of fog (left & right neighbors of played cards) */
  revealedCardIds: CardId[];
  /** True after the victim succeeds in playing at least 1 hand under this fog */
  hintLocked: boolean;
  readonly sourceSeat: SeatIndex;
}

export interface DayunTruckEffectState {
  turnsLeft: number;
  /** Card IDs knocked into near-death (濒死) state and unplayable while active */
  dyingCardIds: CardId[];
  readonly sourceSeat: SeatIndex;
}

export interface ZhangXuefengEffectState {
  turnsLeft: number;
  readonly turnDurationMs: 10000;
  readonly sourceSeat: SeatIndex;
}

export interface TroublemakerEffectState {
  turnsLeft: number;
  /** Randomized hand display order */
  shuffledOrder: CardId[];
  readonly sourceSeat: SeatIndex;
}

export interface SeatStatusEffects {
  fogOfWar: FogOfWarEffectState | null;
  dayunTruck: DayunTruckEffectState | null;
  zhangXuefeng: ZhangXuefengEffectState | null;
  troublemaker: TroublemakerEffectState | null;
}

export function createEmptySeatStatusEffects(): SeatStatusEffects {
  return {
    fogOfWar: null,
    dayunTruck: null,
    zhangXuefeng: null,
    troublemaker: null,
  };
}

export interface PublicSeatStatusEffectsView {
  readonly fogOfWar: {
    readonly turnsLeft: number;
    readonly hintLocked: boolean;
    /** Owner-only list of revealed card IDs; always empty for opponents */
    readonly revealedCardIds: readonly CardId[];
  } | null;
  readonly dayunTruck: {
    readonly turnsLeft: number;
    readonly dyingCount: number;
    /** Owner-only list of near-death card IDs; always empty for opponents */
    readonly dyingCardIds: readonly CardId[];
  } | null;
  readonly zhangXuefeng: {
    readonly turnsLeft: number;
    readonly turnDurationMs: 10000;
  } | null;
  readonly troublemaker: {
    readonly turnsLeft: number;
  } | null;
}

export type CharacterId =
  | "lahire"
  | "caesar"
  | "s_k_david"
  | "h_k_charles"
  | "c_k_alexandre"
  | "s_q_pallas"
  | "h_q_judith"
  | "d_q_rachel"
  | "c_q_argine"
  | "s_j_ogier"
  | "d_j_hector"
  | "c_j_lancelot"
  | "joker_red"
  | "joker_black";

/** All 14 Paris-pattern court figures and Jokers are playable! */
export type PlayableCharacterId = CharacterId;

export type ComboKind =
  | "single"
  | "pair"
  | "triple"
  | "triple_one"
  | "triple_pair"
  | "straight"
  | "double_straight"
  | "airplane"
  | "airplane_single"
  | "airplane_pair"
  | "four_two_singles"
  | "four_two_pairs"
  | "bomb"
  | "rocket";

export interface Combo {
  readonly kind: ComboKind;
  readonly mainRank: number;
  readonly length: number;
  readonly chainLength: number;
  readonly bombTier: 0 | 1 | 2;
}

export type BidValue = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type DoubleFactor = 1 | 2 | 4;

export type ColorPattern = "all_red" | "all_black" | "mixed";

export type GamePhase =
  | "character_select"
  | "hero_draft"
  | "dealing"
  | "hero_intro"
  | "bidding"
  | "landlord_reveal"
  | "doubling"
  | "decree_setup"
  | "trap_setup"
  | "turn_play"
  | "pending_resolve"
  | "turn_advance"
  | "round_end";

export type ReactionMode = "AUTO" | "ON" | "OFF";

export type TeamSide = "landlord" | "farmers";

export type CharlesDecreeId =
  | "short_straight"
  | "two_pair_chain"
  | "king_decree_skip"
  | "heavy_combo_double";

export interface CharlesDecreeInfo {
  readonly id: CharlesDecreeId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
}

export interface LaHireSkillState {
  readonly kind: "lahire";
  progress: number;
  threshold: number;
  awakened: boolean;
}

export interface CaesarSkillState {
  readonly kind: "caesar";
  charges: number;
  readonly maxCharges: number;
  quota: number;
  readonly maxQuota: number;
}

export type ArgineMissionKind =
  | "specific_single"
  | "pair"
  | "straight"
  | "triple_group"
  | "double_straight";

export interface ArgineMission {
  readonly kind: ArgineMissionKind;
  readonly targetRank?: CardRank;
  readonly label: string;
}

export interface ArgineSkillState {
  readonly kind: "argine";
  mission: ArgineMission | null;
  awakened: boolean;
  chargesLeft: number;
  readonly maxCharges: number;
  generatedCount: number;
}

export interface PallasSkillState {
  readonly kind: "pallas";
  setupDone: boolean;
  readonly maxTraps: number;
  /** Private to Pallas owner; sanitized to [] for other viewers in projectStateForSeat */
  trappedCardIds: CardId[];
  placedCount: number;
  triggeredCount: number;
}

export interface OgierSkillState {
  readonly kind: "ogier";
  charges: number;
  readonly maxCharges: number;
}

export interface LancelotSkillState {
  readonly kind: "lancelot";
  seenRed: boolean;
  seenBlack: boolean;
  seenMixed: boolean;
  awakened: boolean;
}

export interface AlexandreSkillState {
  readonly kind: "alexandre";
  triggersLeft: number;
  readonly maxTriggers: number;
  noSingleNextLead: boolean;
}

export interface RachelSkillState {
  readonly kind: "rachel";
  charges: number;
  readonly maxCharges: number;
  /** Private 3-card preview pool while choosing; sanitized to [] for other viewers */
  draftPool: Card[];
  /** Picked cards that MUST all be played in this lead hand; sanitized to [] for other viewers */
  mandatoryCardIds: CardId[];
}

export interface DavidSkillState {
  readonly kind: "david";
  readonly allowStep2Chains: true;
}

export interface HectorSkillState {
  readonly kind: "hector";
  charges: number;
  readonly maxCharges: number;
}

export interface JokerRedSkillState {
  readonly kind: "joker_red";
  charges: number;
  readonly maxCharges: number;
  usedCount: number;
}

export interface JokerBlackSkillState {
  readonly kind: "joker_black";
  charges: number;
  readonly maxCharges: number;
}

export interface JudithSkillState {
  readonly kind: "judith";
  chargesLeft: number;
  readonly maxCharges: number;
  triggersCount: number;
}

export interface CharlesSkillState {
  readonly kind: "charles";
  setupDone: boolean;
  /** Private to Charles during decree_setup; sanitized to [] for other viewers */
  offeredDecrees: CharlesDecreeId[];
  chosenDecree: CharlesDecreeId | null;
  switchesLeft: number;
  readonly maxSwitches: number;
}

export interface PassivePlaceholderSkillState {
  readonly kind: "none";
}

export type CharacterSkillState =
  | LaHireSkillState
  | CaesarSkillState
  | ArgineSkillState
  | PallasSkillState
  | OgierSkillState
  | LancelotSkillState
  | AlexandreSkillState
  | RachelSkillState
  | DavidSkillState
  | HectorSkillState
  | JokerRedSkillState
  | JokerBlackSkillState
  | JudithSkillState
  | CharlesSkillState
  | PassivePlaceholderSkillState;

export interface ActiveTableTrapState {
  readonly ownerSeat: SeatIndex;
  readonly trapCardIds: readonly CardId[];
}

export interface TableRuleState {
  /** Ogier global revolution persists across tricks for the round (toggled by Ogier) */
  revolutionActive: boolean;
  /** Lancelot passive color-pattern lock active for the current trick */
  lockedColorPattern: ColorPattern | null;
  lockedOutSeats: SeatIndex[];
}

export interface TableBluffState {
  readonly ownerSeat: SeatIndex;
  readonly realCards: Card[];
  /** Synthesized face-up disguised cards displayed on the table (and cuttable by Caesar if passed) */
  disguisedCards: Card[];
  claimedCombo: Combo;
  readonly isTruth: boolean;
  revealed: boolean;
  /** Card IDs of the immediately previous table play sitting in discardPile (penalty pickup if caught lying) */
  readonly previousTableCardIds: CardId[];
  readonly hadPreviousTable: boolean;
  /** Pallas trap that was active on the table before this bluff was laid down */
  readonly previousTrap: ActiveTableTrapState | null;
}

export interface PublicTableBluffView {
  readonly ownerSeat: SeatIndex;
  readonly count: number;
  readonly claimedCombo: Combo;
  readonly revealed: boolean;
  /** Populated ONLY for the bluff owner in projectStateForSeat; strictly omitted for opponents */
  readonly ownerRealCards?: readonly Card[];
}

export interface DoubleReceiveState {
  readonly sourceSeat: SeatIndex;
  readonly targetSeat: SeatIndex;
  readonly required: 2;
  completed: 0 | 1;
  disruptedByCaesar: boolean;
  /** La Hire's combo (updated if Caesar cuts it before 1st response) that BOTH responses must beat */
  baseCombo: Combo;
  /** 1st response cards & combo, retained so after 2nd response the larger of the two stays on table */
  firstPlayCards: Card[] | null;
  firstPlayCombo: Combo | null;
}

export interface CaesarPendingResolveState {
  readonly kind: "caesar_cut";
  readonly responderSeat: SeatIndex;
  readonly sourceSeat: SeatIndex;
  readonly windowIndexInTurn: number;
  readonly maxRemovable: number;
  readonly openedAt: number;
  readonly durationMs: number;
  readonly queue: SeatIndex[];
}

export interface BluffChallengePendingResolveState {
  readonly kind: "bluff_challenge";
  readonly responderSeat: SeatIndex;
  readonly sourceSeat: SeatIndex;
  readonly windowIndexInTurn: number;
  readonly openedAt: number;
  readonly durationMs: number;
  readonly queue: SeatIndex[];
  readonly claimedCombo: Combo;
  readonly cardCount: number;
}

export interface JudithThornPendingResolveState {
  readonly kind: "judith_thorn";
  readonly responderSeat: SeatIndex;
  readonly sourceSeat: SeatIndex;
  readonly windowIndexInTurn: number;
  readonly openedAt: number;
  readonly durationMs: number;
  readonly queue: SeatIndex[];
  readonly beaterMinCard: Card;
  readonly judithPrevCard: Card | null;
}

export interface UnoSkipCounterPendingResolveState {
  readonly kind: "uno_skip_counter";
  readonly responderSeat: SeatIndex;
  readonly sourceSeat: SeatIndex;
  readonly windowIndexInTurn: number;
  readonly openedAt: number;
  readonly durationMs: number;
  readonly queue: SeatIndex[];
  readonly skipCard: Card;
}

export type PendingResolveState =
  | CaesarPendingResolveState
  | BluffChallengePendingResolveState
  | JudithThornPendingResolveState
  | UnoSkipCounterPendingResolveState;

export interface UnoTableState {
  /** Number of UNO cards currently remaining in the draw pile */
  drawPileCount: number;
  /** Number of UNO cards currently in the UNO discard pile */
  discardPileCount: number;
  /** Accumulated +2/+4 draw penalty (0 when inactive) */
  pendingDraw: number;
  /** Driver of the active draw penalty chain */
  pendingDrawKind: "draw2" | "draw4" | "bomb" | null;
  /** Standing UNO action card on the table ("skip", "reverse", or post-penalty "draw4") */
  tableActionCard: UnoActionKind | null;
  /** Color of the standing table action card or declared Black +4 color (for color/suit follow) */
  tableActionColor: Exclude<UnoColor, "wild"> | null;
  /** True right after a Reverse card is played so an immediate Bomb flips direction back */
  reverseCancellable: boolean;
  /** True when tableCards is a non-standard pure-UNO combo whose tableCombo was auto-extracted */
  extractedComboActive: boolean;
  /** Valid UNO anchor colors derived from the highest-rank card(s) currently on table */
  anchorColors: Exclude<UnoColor, "wild">[];
}

export function createEmptyUnoTableState(drawPileCount = 0, discardPileCount = 0): UnoTableState {
  return {
    drawPileCount,
    discardPileCount,
    pendingDraw: 0,
    pendingDrawKind: null,
    tableActionCard: null,
    tableActionColor: null,
    reverseCancellable: false,
    extractedComboActive: false,
    anchorColors: [],
  };
}

export interface SeatState {
  readonly seat: SeatIndex;
  name: string;
  characterId: CharacterId;
  isAI: boolean;
  connected: boolean;
  ready: boolean;
  hand: Card[];
  score: number;
  skillState: CharacterSkillState;
  itemInventory: TacticalItemInventory;
  statusEffects: SeatStatusEffects;
  reactionMode: ReactionMode;
  playedHandsCount: number;
  turnResponseCount: number;
  matchResponseMuted: boolean;
  lastLeadKind: ComboKind | null;
}

export type RoundLimit = 5 | 10 | 20;

export function standardRoundLimit(value: unknown): RoundLimit {
  return value === 10 || value === 20 ? value : 5;
}

export interface MatchConfig {
  /** Omitted for free-running simulations and the replay studio. */
  readonly roundLimit?: RoundLimit;
  /** Rule mode: "skill" (default), "uno" (no hero skills + UNO deck), "skill_uno" (both) */
  readonly ruleMode?: GameRuleMode;
  readonly baseScore: number;
  readonly maxMultiplier: number | null;
  readonly startingScore: number;
  readonly defaultResponseDurationMs: number;
  readonly caesarResponseDurationMs?: number;
}

export interface RoundSettlement {
  readonly winnerSide: TeamSide;
  readonly winnerSeat: SeatIndex;
  readonly surrenderedBy?: SeatIndex | null;
  readonly eliminatedBy?: SeatIndex | null;
  readonly eliminationReason?: "zhang_xuefeng" | null;
  readonly baseScore: number;
  readonly bid: number;
  readonly bombCount: number;
  readonly rocketCount: number;
  readonly longComboSurgeCount: number;
  readonly spring: boolean;
  readonly antiSpring: boolean;
  readonly springFactor: 1 | 2;
  readonly doubleFactors: readonly [DoubleFactor, DoubleFactor, DoubleFactor];
  readonly remainingCards: readonly [number, number, number];
  readonly seatMultipliers: readonly [number, number, number];
  readonly rawMultiplier: number;
  readonly multiplier: number;
  readonly maxMultiplier: number | null;
  readonly capped: boolean;
  readonly deltas: readonly [number, number, number];
  readonly newScores: readonly [number, number, number];
}

export interface GameState {
  readonly config: MatchConfig;
  phase: GamePhase;
  roundNumber: number;
  redealCount: number;
  startingBidder: SeatIndex;
  currentSeat: SeatIndex;
  turnDirection: 1 | -1;
  landlordSeat: SeatIndex | null;
  /** Per-seat 3 randomly offered heroes for the current round's hero_draft phase */
  draftOptions: [CharacterId[], CharacterId[], CharacterId[]];
  /** Per-seat picked hero during hero_draft (null until picked) */
  draftPicks: [CharacterId | null, CharacterId | null, CharacterId | null];
  introConfirmed: [boolean, boolean, boolean];
  highestBid: number;
  highestBidder: SeatIndex | null;
  bids: [number | null, number | null, number | null];
  bidEligibleSeats: SeatIndex[];
  bidTieRound: 0 | 1 | 2;
  /** Accumulated bid multiplier from previous tied bidding round(s); 0 before any tie */
  bidTieFloor: number;
  doubleChoices: [DoubleFactor | null, DoubleFactor | null, DoubleFactor | null];
  seats: [SeatState, SeatState, SeatState];
  bottomCards: Card[];
  revealedBottomCards: Card[];
  tableCards: Card[];
  tableCombo: Combo | null;
  lastPlaySeat: SeatIndex | null;
  passCount: number;
  discardPile: Card[];
  /** Hidden UNO draw pile (99 cards after landlord bonus UNO action card in UNO modes; empty in skill mode) */
  unoDrawPile: Card[];
  /** UNO discard pile reshuffled into unoDrawPile when empty */
  unoDiscardPile: Card[];
  /** Publicly mirrored UNO table state (null outside UNO modes) */
  unoState: UnoTableState | null;
  doubleReceive: DoubleReceiveState | null;
  pendingResolve: PendingResolveState | null;
  activeTableTrap: ActiveTableTrapState | null;
  activeDecrees: CharlesDecreeId[];
  tableRuleState: TableRuleState;
  tableBluff: TableBluffState | null;
  /** Transient reference to the immediately beaten play (for Judith thorn / Black Joker lie penalty) */
  lastBeatenCards: Card[];
  generatedCardsCount: number;
  bombCount: number;
  rocketCount: number;
  longComboSurgeCount: number;
  multiplier: number;
  settlement: RoundSettlement | null;
  rngState: number;
}

export interface BluffClaimInput {
  readonly kind: ComboKind;
  readonly mainRank: number;
  readonly length: number;
  readonly chainLength: number;
}

export interface JokerRedWildInput {
  readonly cardId: CardId;
  readonly asRank: NormalCardRank;
}

export interface PlayCardsOptions {
  readonly ogierRevolution?: boolean;
  readonly lancelotLockSuit?: boolean;
  readonly hectorBurnCardIds?: readonly CardId[];
  readonly bluffClaim?: BluffClaimInput;
  readonly jokerRedWild?: JokerRedWildInput;
  /** Chosen UNO color / suit declared when playing a Black +4 card */
  readonly unoChosenColor?: Exclude<UnoColor, "wild">;
}

export type GameEvent =
  | {
      readonly type: "HERO_DRAFT_STARTED";
      readonly roundNumber: number;
      /** Per-seat 3 random hero options; sanitized to null for clients in sanitizeEventsForSeat */
      readonly optionsBySeat: readonly [readonly CharacterId[], readonly CharacterId[], readonly CharacterId[]] | null;
    }
  | {
      readonly type: "HERO_DRAFT_PICKED";
      readonly seat: SeatIndex;
      /** Chosen characterId visible to owner; sanitized to null for other seats during draft */
      readonly characterId: CharacterId | null;
      readonly pickedCount: number;
      readonly timedOut?: boolean;
    }
  | { readonly type: "DEALT"; readonly roundNumber: number; readonly redealCount: number; readonly firstBidder: SeatIndex }
  | { readonly type: "INTRO_CONFIRMED"; readonly seat: SeatIndex; readonly confirmedCount: number }
  | { readonly type: "BIDDING_STARTED"; readonly roundNumber: number }
  | { readonly type: "BID_PLACED"; readonly seat: SeatIndex; readonly bid: BidValue; readonly highestBid: number; readonly sealed?: boolean }
  | {
      readonly type: "BID_ROUND_RESOLVED";
      readonly bids: readonly [number | null, number | null, number | null];
      readonly maxBid: BidValue;
      readonly topSeats: readonly SeatIndex[];
      readonly tieRound: 0 | 1 | 2;
    }
  | {
      readonly type: "BID_TIE_RUNOFF";
      readonly tiedSeats: readonly SeatIndex[];
      readonly tiedBid: BidValue;
      readonly accumulatedBid: number;
      readonly tieRound: 1 | 2;
      readonly maxTieRounds: 2;
    }
  | {
      readonly type: "LANDLORD_DECIDED";
      readonly landlordSeat: SeatIndex;
      readonly bid: number;
      readonly bottomCards: readonly Card[];
      readonly forced: boolean;
    }
  | {
      readonly type: "DOUBLE_CHOSEN";
      readonly seat: SeatIndex;
      readonly factor: DoubleFactor;
    }
  | {
      readonly type: "PLAYER_SURRENDERED";
      readonly seat: SeatIndex;
    }
  | {
      readonly type: "CARDS_PLAYED";
      readonly seat: SeatIndex;
      readonly cards: readonly Card[];
      readonly combo: Combo;
      readonly remainingCount: number;
      readonly faceDown?: boolean;
    }
  | {
      readonly type: "RESPONSE_WINDOW_OPENED";
      readonly kind: "caesar_cut" | "bluff_challenge" | "judith_thorn" | "uno_skip_counter";
      readonly responderSeat: SeatIndex;
      readonly sourceSeat: SeatIndex;
      readonly maxRemovable: number;
      readonly durationMs: number;
      readonly windowIndexInTurn: number;
    }
  | {
      readonly type: "CAESAR_CUT";
      readonly seat: SeatIndex;
      readonly removedCards: readonly Card[];
      readonly remainingCards: readonly Card[];
      readonly remainingCombo: Combo;
      readonly chargesLeft: number;
      readonly quotaLeft: number;
    }
  | {
      readonly type: "REACTION_HESITATED";
      readonly seat: SeatIndex;
    }
  | {
      readonly type: "RESPONSE_WINDOW_CLOSED";
      readonly responderSeat: SeatIndex;
      readonly reason: "cut" | "pass" | "timeout" | "challenge" | "thorn" | "uno_bomb";
    }
  | {
      readonly type: "LA_HIRE_AWAKENED";
      readonly seat: SeatIndex;
      readonly progress: number;
      readonly threshold: number;
    }
  | {
      readonly type: "DOUBLE_RECEIVE_UPDATED";
      readonly status:
        | "activated"
        | "transferred"
        | "progressed"
        | "completed"
        | "broken_by_bomb"
        | "cleared_by_pass"
        | "cleared_by_end"
        | "cleared_by_trap";
      readonly sourceSeat: SeatIndex;
      readonly targetSeat: SeatIndex;
      readonly completed: number;
      readonly required: 2;
    }
  | {
      readonly type: "ARGINE_MISSION_ASSIGNED";
      readonly seat: SeatIndex;
      readonly mission: ArgineMission;
    }
  | {
      readonly type: "ARGINE_AWAKENED";
      readonly seat: SeatIndex;
      readonly mission: ArgineMission;
      readonly chargesLeft: number;
    }
  | {
      readonly type: "ARGINE_LETTER_ADDED";
      readonly seat: SeatIndex;
      /** Exact generated card for Argine owner; sanitized to null for other seats */
      readonly card: Card | null;
      readonly chargesLeft: number;
    }
  | {
      readonly type: "PALLAS_TRAPS_PLACED";
      readonly seat: SeatIndex;
      readonly placedCount: number;
    }
  | {
      readonly type: "PALLAS_TRAP_TRIGGERED";
      readonly ownerSeat: SeatIndex;
      readonly victimSeat: SeatIndex;
      readonly cards: readonly Card[];
      readonly combo: Combo;
    }
  | {
      readonly type: "PALLAS_TRAP_DISARMED";
      readonly ownerSeat: SeatIndex;
      readonly disarmedBySeat: SeatIndex;
    }
  | {
      readonly type: "OGIER_REVOLUTION_TRIGGERED";
      readonly seat: SeatIndex;
      readonly active: boolean;
      readonly chargesLeft: number;
    }
  | {
      readonly type: "LANCELOT_AWAKENED";
      readonly seat: SeatIndex;
    }
  | {
      readonly type: "LANCELOT_COLOR_LOCKED";
      readonly seat: SeatIndex;
      readonly pattern: ColorPattern;
    }
  | {
      readonly type: "ALEXANDRE_TRICK_CLEARED";
      readonly seat: SeatIndex;
      readonly reason: "sum_mult3" | "contains8";
      readonly triggersLeft: number;
    }
  | {
      readonly type: "CHARLES_KING_SKIPPED";
      readonly seat: SeatIndex;
      readonly skippedSeat: SeatIndex;
    }
  | {
      readonly type: "RACHEL_DRAWN";
      readonly seat: SeatIndex;
      /** Exact preview pool for Rachel; sanitized to null for other seats */
      readonly cards: readonly Card[] | null;
      readonly chargesLeft: number;
    }
  | {
      readonly type: "RACHEL_PICKED";
      readonly seat: SeatIndex;
      readonly pickedCount: number;
      /** Exact picked cards for Rachel; sanitized to null for other seats */
      readonly cards: readonly Card[] | null;
    }
  | {
      readonly type: "HECTOR_BURNED";
      readonly seat: SeatIndex;
      readonly burnedCards: readonly Card[];
      readonly originalRank: number;
      readonly boostedRank: number;
      readonly chargesLeft: number;
    }
  | {
      readonly type: "DIRECTION_REVERSED";
      readonly seat: SeatIndex;
      readonly direction: 1 | -1;
      readonly combo: Combo;
    }
  | {
      readonly type: "BLUFF_PLAYED";
      readonly seat: SeatIndex;
      readonly count: number;
      readonly claimedCombo: Combo;
      readonly chargesLeft: number;
    }
  | {
      readonly type: "BLUFF_CHALLENGE_RESULT";
      readonly ownerSeat: SeatIndex;
      readonly challengerSeat: SeatIndex;
      readonly caughtLying: boolean;
      readonly realCards: readonly Card[];
      readonly claimedCombo: Combo;
      readonly penaltyCardCount: number;
      readonly revealedChallengerCard: Card | null;
    }
  | {
      readonly type: "JUDITH_THORN_TRIGGERED";
      readonly seat: SeatIndex;
      readonly targetSeat: SeatIndex;
      readonly choice: "take_min" | "give_prev" | "skip";
      readonly card: Card | null;
    }
  | {
      readonly type: "CHARLES_DECREE_CHOSEN";
      readonly seat: SeatIndex;
      readonly decreeId: CharlesDecreeId;
      readonly label: string;
      readonly description: string;
      readonly isSwitch?: boolean;
      readonly switchesLeft?: number;
    }
  | {
      readonly type: "JOKER_RED_WILD_PLAYED";
      readonly seat: SeatIndex;
      readonly originalCard: Card;
      readonly disguisedCard: Card;
      readonly asRank: NormalCardRank;
      readonly chargesLeft: number;
    }
  | {
      readonly type: "LONG_COMBO_SURGED";
      readonly seat: SeatIndex;
      readonly multiplier: number;
      readonly surgeCount: number;
    }
  | {
      readonly type: "PASSED";
      readonly seat: SeatIndex;
      readonly trickCleared: boolean;
    }
  | {
      readonly type: "BOMB_TRIGGERED";
      readonly seat: SeatIndex;
      readonly kind: "bomb" | "rocket";
      readonly multiplier: number;
      readonly bombCount: number;
      readonly rocketCount: number;
    }
  | {
      readonly type: "PROP_THROWN";
      readonly fromSeat: SeatIndex;
      readonly targetSeat: SeatIndex;
      readonly prop: TablePropKind;
      readonly cost: number;
      /** True when consumed from warehouse inventory instead of direct chip spend */
      readonly fromInventory?: boolean;
    }
  | {
      readonly type: "TACTICAL_ITEM_USED";
      readonly fromSeat: SeatIndex;
      readonly targetSeat: SeatIndex;
      readonly item: TacticalItemId;
      readonly durationTurns: number;
      /** Chips spent when purchased directly in-match (0 when consumed from warehouse) */
      readonly cost?: number;
      /** True when bought directly in-match with chips instead of consumed from warehouse */
      readonly purchased?: boolean;
      /** Exact struck card IDs (for targetSeat only; sanitized to null for other seats) */
      readonly affectedCardIds?: readonly CardId[] | null;
      readonly affectedCount?: number;
    }
  | {
      readonly type: "FOG_PLAY_FAILED";
      readonly seat: SeatIndex;
      readonly reason: string;
      readonly attemptedCount: number;
      readonly wasLead: boolean;
      readonly trickCleared: boolean;
    }
  | {
      readonly type: "FOG_NEIGHBORS_REVEALED";
      readonly seat: SeatIndex;
      /** Owner-only newly revealed card IDs; sanitized to null for other seats */
      readonly revealedCardIds: readonly CardId[] | null;
      readonly revealedCount: number;
      readonly hintLockedNow: boolean;
    }
  | {
      readonly type: "SEAT_ELIMINATED";
      readonly seat: SeatIndex;
      readonly sourceSeat: SeatIndex;
      readonly reason: "zhang_xuefeng";
      readonly cause: "passed_with_legal_move" | "timeout_with_legal_move" | "fog_miss_with_legal_move";
    }
  | {
      readonly type: "TACTICAL_EFFECT_EXPIRED";
      readonly seat: SeatIndex;
      readonly item: TacticalItemId;
    }
  | {
      readonly type: "UNO_CARDS_DRAWN";
      readonly seat: SeatIndex;
      readonly count: number;
      readonly reason: "pass" | "penalty" | "bomb_penalty" | "fog_miss";
      /** Owner-only drawn UNO cards; sanitized to null for other seats */
      readonly cards: readonly Card[] | null;
      readonly reshuffled?: boolean;
    }
  | {
      readonly type: "UNO_ACTION_PLAYED";
      readonly seat: SeatIndex;
      readonly card: Card;
      readonly action: UnoActionKind;
      readonly pendingDraw: number;
      readonly direction: 1 | -1;
      readonly chosenColor?: Exclude<UnoColor, "wild">;
    }
  | {
      readonly type: "UNO_SEAT_SKIPPED";
      readonly sourceSeat: SeatIndex;
      readonly skippedSeat: SeatIndex;
      readonly card: Card;
    }
  | {
      readonly type: "UNO_ACTION_COUNTERED";
      readonly seat: SeatIndex;
      readonly action: "skip" | "reverse";
      readonly direction: 1 | -1;
    }
  | {
      readonly type: "UNO_PENALTY_PASSED_BY_BOMB";
      readonly fromSeat: SeatIndex;
      readonly targetSeat: SeatIndex;
      readonly pendingDraw: number;
      readonly bombKind: "bomb" | "rocket";
    }
  | {
      readonly type: "ROUND_SETTLED";
      readonly settlement: RoundSettlement;
    };

export type GameCommand =
  | { readonly type: "select_character"; readonly seat: SeatIndex; readonly characterId: CharacterId }
  | { readonly type: "start_round"; readonly seed?: number; readonly startingBidder?: SeatIndex; readonly skipDraft?: boolean }
  | { readonly type: "pick_draft_hero"; readonly seat: SeatIndex; readonly characterId: CharacterId; readonly timedOut?: boolean }
  | { readonly type: "confirm_intro"; readonly seat: SeatIndex }
  | { readonly type: "place_bid"; readonly seat: SeatIndex; readonly bid: BidValue }
  | { readonly type: "confirm_landlord"; readonly seat?: SeatIndex }
  | { readonly type: "choose_double"; readonly seat: SeatIndex; readonly factor: DoubleFactor }
  | { readonly type: "choose_decree"; readonly seat: SeatIndex; readonly decreeId: CharlesDecreeId }
  | { readonly type: "switch_decree"; readonly seat: SeatIndex; readonly decreeId: CharlesDecreeId }
  | { readonly type: "ogier_revolution"; readonly seat: SeatIndex }
  | { readonly type: "confirm_traps"; readonly seat: SeatIndex; readonly cardIds: readonly CardId[] }
  | { readonly type: "rachel_draw"; readonly seat: SeatIndex }
  | { readonly type: "rachel_pick"; readonly seat: SeatIndex; readonly cardIds: readonly CardId[] }
  | {
      readonly type: "play_cards";
      readonly seat: SeatIndex;
      readonly cardIds: readonly CardId[];
      readonly options?: PlayCardsOptions;
    }
  | { readonly type: "pass"; readonly seat: SeatIndex }
  | { readonly type: "surrender"; readonly seat: SeatIndex }
  | { readonly type: "caesar_cut"; readonly seat: SeatIndex; readonly removeCardIds: readonly CardId[] }
  | { readonly type: "uno_skip_bomb"; readonly seat: SeatIndex; readonly cardIds: readonly CardId[] }
  | { readonly type: "challenge_bluff"; readonly seat: SeatIndex; readonly challenge: boolean; readonly timedOut?: boolean }
  | {
      readonly type: "judith_thorn";
      readonly seat: SeatIndex;
      readonly choice: "take_min" | "give_prev" | "skip";
      readonly cardId?: CardId;
      readonly timedOut?: boolean;
    }
  | { readonly type: "reaction_pass"; readonly seat: SeatIndex; readonly hesitated?: boolean; readonly timedOut?: boolean }
  | { readonly type: "set_reaction_mode"; readonly seat: SeatIndex; readonly mode: ReactionMode }
  | { readonly type: "throw_prop"; readonly seat: SeatIndex; readonly targetSeat: SeatIndex; readonly prop: TablePropKind }
  | {
      readonly type: "use_tactical_item";
      readonly seat: SeatIndex;
      readonly targetSeat: SeatIndex;
      readonly item: TacticalItemId;
      /** When true and warehouse stock is 0, buy directly with seat chips and cast immediately */
      readonly buyIfEmpty?: boolean;
    }
  | { readonly type: "turn_timeout"; readonly seat: SeatIndex }
  | { readonly type: "rematch"; readonly seed?: number; readonly skipDraft?: boolean };

export interface DispatchError {
  readonly code: string;
  readonly message: string;
}

export interface DispatchResult {
  readonly ok: boolean;
  readonly state: GameState;
  readonly events: readonly GameEvent[];
  readonly error?: DispatchError;
}

export interface PublicSeatView {
  readonly seat: SeatIndex;
  readonly name: string;
  readonly characterId: CharacterId;
  readonly isAI: boolean;
  readonly connected: boolean;
  readonly ready: boolean;
  readonly handCount: number;
  readonly score: number;
  readonly role: "landlord" | "farmer" | null;
  readonly skillState: CharacterSkillState;
  readonly statusEffects: PublicSeatStatusEffectsView;
}

export type PublicPendingResolveView =
  | {
      readonly kind: "caesar_cut";
      readonly responderSeat: SeatIndex;
      readonly sourceSeat: SeatIndex;
      readonly windowIndexInTurn: number;
      readonly maxRemovable: number;
      readonly openedAt: number;
      readonly durationMs: number;
      readonly canAct: boolean;
    }
  | {
      readonly kind: "bluff_challenge";
      readonly responderSeat: SeatIndex;
      readonly sourceSeat: SeatIndex;
      readonly windowIndexInTurn: number;
      readonly openedAt: number;
      readonly durationMs: number;
      readonly canAct: boolean;
      readonly claimedCombo: Combo;
      readonly cardCount: number;
    }
  | {
      readonly kind: "judith_thorn";
      readonly responderSeat: SeatIndex;
      readonly sourceSeat: SeatIndex;
      readonly windowIndexInTurn: number;
      readonly openedAt: number;
      readonly durationMs: number;
      readonly canAct: boolean;
      readonly beaterMinCard: Card;
      readonly judithPrevCard: Card | null;
    }
  | {
      readonly kind: "uno_skip_counter";
      readonly responderSeat: SeatIndex;
      readonly sourceSeat: SeatIndex;
      readonly windowIndexInTurn: number;
      readonly openedAt: number;
      readonly durationMs: number;
      readonly canAct: boolean;
      readonly skipCard: Card;
    };

export interface PlayerViewState {
  readonly viewerSeat: SeatIndex;
  readonly ruleMode: GameRuleMode;
  readonly phase: GamePhase;
  readonly roundNumber: number;
  readonly roundLimit?: RoundLimit;
  readonly redealCount: number;
  readonly currentSeat: SeatIndex;
  readonly turnDirection: 1 | -1;
  readonly landlordSeat: SeatIndex | null;
  /** Viewer's own 3 randomly offered heroes during hero_draft (empty outside hero_draft) */
  readonly myDraftOptions: readonly CharacterId[];
  /** Whether each seat has locked in their hero during hero_draft */
  readonly draftPicked: readonly [boolean, boolean, boolean];
  /** Viewer's own locked-in hero during hero_draft (null until picked) */
  readonly myDraftPick: CharacterId | null;
  readonly introConfirmed: readonly [boolean, boolean, boolean];
  readonly highestBid: number;
  readonly highestBidder: SeatIndex | null;
  /** During bidding: viewer sees own exact bid; other seats' submitted bids are masked as -1 until all submit. */
  readonly bids: readonly [number | null, number | null, number | null];
  readonly bidEligibleSeats: readonly SeatIndex[];
  readonly bidTieRound: 0 | 1 | 2;
  readonly bidTieFloor: number;
  readonly doubleChoices: readonly [DoubleFactor | null, DoubleFactor | null, DoubleFactor | null];
  readonly myHand: readonly Card[];
  readonly myItemInventory: TacticalItemInventory;
  readonly myHintLocked: boolean;
  readonly myTurnDurationMs: number | null;
  readonly myReactionMode: ReactionMode;
  readonly myMatchResponseMuted: boolean;
  readonly myLastLeadKind: ComboKind | null;
  readonly seats: readonly [PublicSeatView, PublicSeatView, PublicSeatView];
  readonly bottomCount: number;
  readonly revealedBottomCards: readonly Card[];
  readonly tableCards: readonly Card[];
  readonly tableCombo: Combo | null;
  readonly unoState: UnoTableState | null;
  readonly tableBluff: PublicTableBluffView | null;
  readonly tableRuleState: TableRuleState;
  readonly activeDecrees: readonly CharlesDecreeId[];
  readonly lastPlaySeat: SeatIndex | null;
  readonly passCount: number;
  readonly discardCards: readonly Card[];
  readonly doubleReceive: DoubleReceiveState | null;
  readonly pendingResolve: PublicPendingResolveView | null;
  readonly bombCount: number;
  readonly rocketCount: number;
  readonly longComboSurgeCount: number;
  readonly multiplier: number;
  readonly baseScore: number;
  readonly maxMultiplier: number | null;
  readonly settlement: RoundSettlement | null;
}

export interface CaesarCutPreview {
  readonly legal: boolean;
  readonly remainingCards: readonly Card[];
  readonly remainingCombo: Combo | null;
  readonly reason?: string;
  readonly message?: string;
}
