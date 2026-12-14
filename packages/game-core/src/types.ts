export type Suit = "S" | "H" | "D" | "C" | "JOKER";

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
  | "RJ";

export type CardId = string;

export interface Card {
  readonly id: CardId;
  readonly suit: Suit;
  readonly rank: CardRank;
  /** Numeric comparison rank: 3..10, J=11, Q=12, K=13, A=14, 2=15, BJ=16, RJ=17 */
  readonly rankValue: number;
  readonly isRed: boolean;
  readonly label: string;
  readonly isGenerated?: boolean;
}

export type SeatIndex = 0 | 1 | 2;

export type PlayableCharacterId = "lahire" | "caesar" | "c_q_argine" | "s_q_pallas";

export type CharacterId =
  | PlayableCharacterId
  | "s_k_david"
  | "h_k_charles"
  | "c_k_alexandre"
  | "h_q_judith"
  | "d_q_rachel"
  | "s_j_ogier"
  | "d_j_hector"
  | "c_j_lancelot"
  | "joker_red"
  | "joker_black";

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

export type GamePhase =
  | "character_select"
  | "dealing"
  | "bidding"
  | "landlord_reveal"
  | "trap_setup"
  | "turn_play"
  | "pending_resolve"
  | "turn_advance"
  | "round_end";

export type ReactionMode = "AUTO" | "ON" | "OFF";

export type TeamSide = "landlord" | "farmers";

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

export interface ActiveTableTrapState {
  readonly ownerSeat: SeatIndex;
  readonly trapCardIds: readonly CardId[];
}

export interface PassivePlaceholderSkillState {
  readonly kind: "none";
}

export type CharacterSkillState =
  | LaHireSkillState
  | CaesarSkillState
  | ArgineSkillState
  | PallasSkillState
  | PassivePlaceholderSkillState;

export interface DoubleReceiveState {
  readonly sourceSeat: SeatIndex;
  readonly targetSeat: SeatIndex;
  readonly required: 2;
  completed: 0 | 1;
  disruptedByCaesar: boolean;
}

export interface PendingResolveState {
  readonly kind: "caesar_cut";
  readonly responderSeat: SeatIndex;
  readonly sourceSeat: SeatIndex;
  readonly windowIndexInTurn: number;
  readonly maxRemovable: number;
  readonly openedAt: number;
  readonly durationMs: number;
  readonly queue: SeatIndex[];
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
  reactionMode: ReactionMode;
  playedHandsCount: number;
  turnResponseCount: number;
  matchResponseMuted: boolean;
}

export interface MatchConfig {
  readonly baseScore: number;
  readonly maxMultiplier: number | null;
  readonly startingScore: number;
  readonly defaultResponseDurationMs: number;
}

export interface RoundSettlement {
  readonly winnerSide: TeamSide;
  readonly winnerSeat: SeatIndex;
  readonly baseScore: number;
  readonly bid: number;
  readonly bombCount: number;
  readonly rocketCount: number;
  readonly spring: boolean;
  readonly antiSpring: boolean;
  readonly springFactor: 1 | 2;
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
  landlordSeat: SeatIndex | null;
  highestBid: 0 | 1 | 2 | 3;
  highestBidder: SeatIndex | null;
  bids: [number | null, number | null, number | null];
  seats: [SeatState, SeatState, SeatState];
  bottomCards: Card[];
  revealedBottomCards: Card[];
  tableCards: Card[];
  tableCombo: Combo | null;
  lastPlaySeat: SeatIndex | null;
  passCount: number;
  discardPile: Card[];
  doubleReceive: DoubleReceiveState | null;
  pendingResolve: PendingResolveState | null;
  activeTableTrap: ActiveTableTrapState | null;
  generatedCardsCount: number;
  bombCount: number;
  rocketCount: number;
  multiplier: number;
  settlement: RoundSettlement | null;
  rngState: number;
}

export type GameEvent =
  | { readonly type: "DEALT"; readonly roundNumber: number; readonly redealCount: number; readonly firstBidder: SeatIndex }
  | { readonly type: "BID_PLACED"; readonly seat: SeatIndex; readonly bid: 0 | 1 | 2 | 3; readonly highestBid: number }
  | {
      readonly type: "LANDLORD_DECIDED";
      readonly landlordSeat: SeatIndex;
      readonly bid: 1 | 2 | 3;
      readonly bottomCards: readonly Card[];
      readonly forced: boolean;
    }
  | {
      readonly type: "CARDS_PLAYED";
      readonly seat: SeatIndex;
      readonly cards: readonly Card[];
      readonly combo: Combo;
      readonly remainingCount: number;
    }
  | {
      readonly type: "RESPONSE_WINDOW_OPENED";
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
      readonly reason: "cut" | "pass" | "timeout";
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
      readonly type: "ROUND_SETTLED";
      readonly settlement: RoundSettlement;
    };

export type GameCommand =
  | { readonly type: "select_character"; readonly seat: SeatIndex; readonly characterId: CharacterId }
  | { readonly type: "start_round"; readonly seed?: number; readonly startingBidder?: SeatIndex }
  | { readonly type: "place_bid"; readonly seat: SeatIndex; readonly bid: 0 | 1 | 2 | 3 }
  | { readonly type: "confirm_landlord"; readonly seat?: SeatIndex }
  | { readonly type: "confirm_traps"; readonly seat: SeatIndex; readonly cardIds: readonly CardId[] }
  | { readonly type: "play_cards"; readonly seat: SeatIndex; readonly cardIds: readonly CardId[] }
  | { readonly type: "pass"; readonly seat: SeatIndex }
  | { readonly type: "caesar_cut"; readonly seat: SeatIndex; readonly removeCardIds: readonly CardId[] }
  | { readonly type: "reaction_pass"; readonly seat: SeatIndex; readonly hesitated?: boolean; readonly timedOut?: boolean }
  | { readonly type: "set_reaction_mode"; readonly seat: SeatIndex; readonly mode: ReactionMode }
  | { readonly type: "rematch"; readonly seed?: number };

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
}

export interface PublicPendingResolveView {
  readonly kind: "caesar_cut";
  readonly responderSeat: SeatIndex;
  readonly sourceSeat: SeatIndex;
  readonly windowIndexInTurn: number;
  readonly maxRemovable: number;
  readonly openedAt: number;
  readonly durationMs: number;
  readonly canAct: boolean;
}

export interface PlayerViewState {
  readonly viewerSeat: SeatIndex;
  readonly phase: GamePhase;
  readonly roundNumber: number;
  readonly redealCount: number;
  readonly currentSeat: SeatIndex;
  readonly landlordSeat: SeatIndex | null;
  readonly highestBid: 0 | 1 | 2 | 3;
  readonly highestBidder: SeatIndex | null;
  readonly bids: readonly [number | null, number | null, number | null];
  readonly myHand: readonly Card[];
  readonly myReactionMode: ReactionMode;
  readonly myMatchResponseMuted: boolean;
  readonly seats: readonly [PublicSeatView, PublicSeatView, PublicSeatView];
  readonly bottomCount: number;
  readonly revealedBottomCards: readonly Card[];
  readonly tableCards: readonly Card[];
  readonly tableCombo: Combo | null;
  readonly lastPlaySeat: SeatIndex | null;
  readonly passCount: number;
  readonly discardCards: readonly Card[];
  readonly doubleReceive: DoubleReceiveState | null;
  readonly pendingResolve: PublicPendingResolveView | null;
  readonly bombCount: number;
  readonly rocketCount: number;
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
