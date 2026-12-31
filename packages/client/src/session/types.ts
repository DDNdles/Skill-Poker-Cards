import type {
  Card,
  CharacterId,
  ClientAction,
  GameEvent,
  GameRuleMode,
  PlayableCharacterId,
  PlayerViewState,
  RoundLimit,
  SeatIndex,
  TacticalItemInventory,
} from "@skill-poker/game-core";

export interface SessionTimerInfo {
  readonly kind: "hero_draft" | "bid" | "turn" | "landlord_reveal" | "doubling" | "decree_setup" | "trap_setup" | "pending_resolve";
  readonly seat: SeatIndex;
  readonly startedAt: number;
  readonly durationMs: number;
  readonly bufferMs: number;
}

export interface SessionReactionBudget {
  readonly turnRemainingMs: number;
  readonly matchRemainingMs: number;
  readonly matchMuted: boolean;
}

export interface TutorialGuideState {
  readonly stepIndex: number;
  readonly totalSteps: number;
  readonly title: string;
  readonly instruction: string;
  readonly statusNote?: string;
  readonly waitingForAI: boolean;
  readonly completed: boolean;
  readonly expectedAction: "pass" | "play" | "none";
  readonly targetCardIds: readonly string[];
}

export interface SessionRoomInfo {
  readonly mode: "local" | "online";
  readonly roomCode?: string;
  readonly roomId?: string;
  readonly hostSeat: SeatIndex;
  readonly mySeat: SeatIndex;
  readonly connected: boolean;
  readonly waitingForPlayers: boolean;
  readonly humanCount: number;
  readonly timer: SessionTimerInfo | null;
  readonly reactionBudget?: SessionReactionBudget;
  readonly tutorialGuide?: TutorialGuideState;
  readonly spectate?: boolean;
  readonly openHands?: Readonly<Record<SeatIndex, readonly Card[]>>;
  readonly openTrappedCardIds?: readonly string[];
  readonly openMandatoryCardIds?: readonly string[];
  readonly spectateDraft?: {
    readonly options: readonly [readonly CharacterId[], readonly CharacterId[], readonly CharacterId[]];
    readonly picks: readonly [CharacterId | null, CharacterId | null, CharacterId | null];
  };
}

export interface SessionConnectOptions {
  readonly roundLimit?: RoundLimit;
  readonly ruleMode?: GameRuleMode;
  readonly startingChips?: number;
  readonly startingInventory?: Readonly<Partial<TacticalItemInventory>>;
  readonly action?: "create" | "join" | "quick" | "reconnect";
  readonly roomCode?: string;
  readonly characterId?: PlayableCharacterId;
  readonly playerName?: string;
  readonly seed?: number;
}

export interface SessionDispatchOutcome {
  readonly ok: boolean;
  readonly code?: string;
  readonly error?: string;
}

export interface SessionListener {
  onSnapshot(snapshot: PlayerViewState, roomInfo: SessionRoomInfo): void;
  onEvents(events: readonly GameEvent[]): void;
  onError?(code: string, message: string): void;
  onDisconnected?(reason?: string): void;
}

export interface GameSessionAdapter {
  readonly mode: "local" | "online";
  connect(options?: SessionConnectOptions): Promise<void>;
  dispatch(action: ClientAction): Promise<SessionDispatchOutcome>;
  subscribe(listener: SessionListener): () => void;
  disconnect(): Promise<void>;
}
