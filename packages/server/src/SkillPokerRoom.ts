import { Room, type Client } from "@colyseus/core";
import {
  ClientMessageSchemas,
  PLAYABLE_CHARACTER_IDS,
  createGameState,
  decideAIItemAction,
  decideBid,
  decideBluffChallenge,
  decideCaesarReaction,
  decideCharlesDecree,
  decideDouble,
  decideDraftHero,
  decideJudithThorn,
  decideOgierInstantRevolution,
  decidePallasTraps,
  decideRachelPick,
  decideTurnAction,
  decideUnoSkipBomb,
  dispatch,
  getCharacterDefinition,
  isPlayableCharacterId,
  normalizeGameRuleMode,
  normalizeItemInventory,
  projectStateForSeat,
  sanitizeEventsForSeat,
  setSeatMatchResponseMuted,
  standardRoundLimit,
  type CharacterId,
  type ClientMessageType,
  type GameEvent,
  type GameRuleMode,
  type GameState,
  type PlayableCharacterId,
  type RoundLimit,
  type SeatIndex,
  type TacticalItemInventory,
} from "@skill-poker/game-core";
import { defaultRoomRegistry, type RoomCodeRegistry } from "./roomRegistry.js";

export interface SkillPokerRoomConfig {
  readonly heroDraftTimeoutMs: number;
  readonly turnTimeoutMs: number;
  readonly bidTimeoutMs: number;
  readonly landlordRevealMs: number;
  readonly doubleTimeoutMs: number;
  readonly decreeSetupTimeoutMs: number;
  readonly trapSetupTimeoutMs: number;
  readonly caesarResponseTimeoutMs: number;
  readonly responseScheduleMs: readonly [number, number, number];
  readonly animationBufferMs: number;
  readonly turnResponseBudgetMs: number;
  readonly matchResponseBudgetMs: number;
  readonly reconnectionSeconds: number;
  readonly aiThinkDelayMs: number;
  readonly registry: RoomCodeRegistry;
}

export const DEFAULT_ROOM_CONFIG: SkillPokerRoomConfig = {
  heroDraftTimeoutMs: 30_000,
  turnTimeoutMs: 30_000,
  bidTimeoutMs: 30_000,
  landlordRevealMs: 3_000,
  doubleTimeoutMs: 30_000,
  decreeSetupTimeoutMs: 30_000,
  trapSetupTimeoutMs: 30_000,
  caesarResponseTimeoutMs: 10_000,
  responseScheduleMs: [6_000, 4_000, 3_000],
  animationBufferMs: 350,
  turnResponseBudgetMs: 30_000,
  matchResponseBudgetMs: 90_000,
  reconnectionSeconds: 30,
  aiThinkDelayMs: 1350,
  registry: defaultRoomRegistry,
};

export interface SkillPokerJoinOptions {
  readonly roundLimit?: RoundLimit;
  readonly ruleMode?: GameRuleMode;
  readonly startingChips?: number;
  readonly startingInventory?: Readonly<Partial<TacticalItemInventory>>;
  readonly mode?: "create" | "quick";
  readonly roomCode?: string;
  readonly playerName?: string;
  readonly characterId?: PlayableCharacterId;
  readonly seed?: number;
}

interface SeatRuntime {
  sessionId: string | null;
  isHuman: boolean;
  autoPlay: boolean;
  turnBudgetUsedMs: number;
  matchBudgetUsedMs: number;
}

export interface ActiveTimerInfo {
  readonly kind: "hero_draft" | "bid" | "turn" | "landlord_reveal" | "doubling" | "decree_setup" | "trap_setup" | "pending_resolve";
  readonly seat: SeatIndex;
  readonly startedAt: number;
  readonly durationMs: number;
  readonly bufferMs: number;
}

export class SkillPokerRoom extends Room {
  override maxClients = 3;

  private roomConfig: SkillPokerRoomConfig = DEFAULT_ROOM_CONFIG;
  private roomCode = "";
  private hostSeat: SeatIndex = 0;
  private gameState!: GameState;
  private seatMeta!: [SeatRuntime, SeatRuntime, SeatRuntime];
  private activeTimer: ReturnType<typeof setTimeout> | null = null;
  private activeTimerInfo: ActiveTimerInfo | null = null;
  private heroDraftStartedAt: number | null = null;
  private pendingWindowMeta: {
    readonly seat: SeatIndex;
    readonly openedAt: number;
    readonly effectiveMs: number;
  } | null = null;
  private isDisposed = false;
  private lastPropThrownAt: [number, number, number] = [0, 0, 0];
  private aiTacticalUsedRound: [number, number, number] = [0, 0, 0];
  private aiTacticalUsedMatch: [number, number, number] = [0, 0, 0];
  private aiTableTacticalUsedRound = 0;
  private aiPropsUsedRound: [number, number, number] = [0, 0, 0];
  private aiTablePropsUsedRound = 0;
  private aiLastItemAt: [number, number, number] = [0, 0, 0];
  private aiLastTableItemAt = 0;

  override onCreate(options: Partial<SkillPokerJoinOptions> & { config?: Partial<SkillPokerRoomConfig> }): void {
    this.roomConfig = {
      ...DEFAULT_ROOM_CONFIG,
      ...(options.config ?? {}),
      registry: options.config?.registry ?? DEFAULT_ROOM_CONFIG.registry,
    };

    this.roomCode = this.roomConfig.registry.allocateCode(this.roomId, options.roomCode);

    const initialSeed = options.seed ?? ((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
    const ruleMode = normalizeGameRuleMode(options.ruleMode);
    this.gameState = createGameState({
      seed: initialSeed,
      config: {
        roundLimit: standardRoundLimit(options.roundLimit),
        ruleMode,
        defaultResponseDurationMs: this.roomConfig.responseScheduleMs[0],
        caesarResponseDurationMs: this.roomConfig.caesarResponseTimeoutMs,
      },
      seats: [
        { name: "等待入座", characterId: "lahire", isAI: false, connected: false, ready: false },
        { name: "等待入座", characterId: "caesar", isAI: false, connected: false, ready: false },
        { name: "等待入座", characterId: "h_q_judith", isAI: false, connected: false, ready: false },
      ],
    });

    this.seatMeta = [
      { sessionId: null, isHuman: false, autoPlay: false, turnBudgetUsedMs: 0, matchBudgetUsedMs: 0 },
      { sessionId: null, isHuman: false, autoPlay: false, turnBudgetUsedMs: 0, matchBudgetUsedMs: 0 },
      { sessionId: null, isHuman: false, autoPlay: false, turnBudgetUsedMs: 0, matchBudgetUsedMs: 0 },
    ];

    void this.setMetadata({
      roomCode: this.roomCode,
      mode: options.mode ?? "create",
      ruleMode,
      phase: this.gameState.phase,
    });

    this.registerMessageHandlers();
  }

  private registerMessageHandlers(): void {
    const bind = <T extends ClientMessageType>(
      type: T,
      handler: (client: Client, seat: SeatIndex, payload: ReturnType<(typeof ClientMessageSchemas)[T]["parse"]>) => void,
    ): void => {
      this.onMessage(type, (client, rawPayload) => {
        const seat = this.findSeatBySessionId(client.sessionId);
        if (seat === null) {
          this.sendError(client, "SEAT_NOT_FOUND", "当前连接未绑定有效席位");
          return;
        }
        const parsed = ClientMessageSchemas[type].safeParse(rawPayload ?? {});
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          this.sendError(
            client,
            "INVALID_PAYLOAD",
            issue ? `${issue.path.join(".")}: ${issue.message}` : "消息参数校验失败",
          );
          return;
        }
        if (type !== "throw_prop" && this.gameState.phase === "round_end" && this.gameState.roundNumber === this.gameState.config.roundLimit) {
          this.sendError(client, "MATCH_FINISHED", "本场已结束");
          return;
        }
        handler(client, seat, parsed.data as ReturnType<(typeof ClientMessageSchemas)[T]["parse"]>);
      });
    };

    bind("select_character", (client, seat, payload) => {
      const res = dispatch(this.gameState, {
        type: "select_character",
        seat,
        characterId: payload.characterId,
      });
      if (!res.ok) {
        this.sendError(client, res.error?.code ?? "SELECT_FAILED", res.error?.message ?? "选角失败");
        return;
      }
      this.gameState = res.state;
      if (this.gameState.phase === "round_end") {
        this.gameState.seats[seat].ready = false;
      }
      this.broadcastState(res.events);
    });

    bind("set_ready", (_client, seat, payload) => {
      if (this.gameState.phase !== "character_select" && this.gameState.phase !== "round_end") {
        return;
      }
      this.gameState.seats[seat].ready = payload.ready;
      this.broadcastState([]);

      const allHumansReady = this.seatMeta.every((meta, idx) => meta.isHuman && this.gameState.seats[idx as SeatIndex].ready);
      if (allHumansReady) {
        this.startMatchRound();
      }
    });

    bind("fill_ai_and_start", (client, seat) => {
      if (seat !== this.hostSeat) {
        this.sendError(client, "HOST_ONLY", "仅房主可执行 AI 补齐开局");
        return;
      }
      if (this.gameState.phase !== "character_select" && this.gameState.phase !== "round_end") {
        this.sendError(client, "INVALID_PHASE", "对局已在进行中");
        return;
      }
      this.fillVacantSeatsWithAI();
      this.startMatchRound();
    });

    bind("pick_draft_hero", (client, seat, payload) => {
      this.applyGameCommand(client, {
        type: "pick_draft_hero",
        seat,
        characterId: payload.characterId,
      });
    });

    bind("confirm_intro", (client, seat) => {
      this.applyGameCommand(client, { type: "confirm_intro", seat });
    });

    bind("place_bid", (client, seat, payload) => {
      this.applyGameCommand(client, { type: "place_bid", seat, bid: payload.bid });
    });

    bind("confirm_landlord", (client, seat) => {
      this.applyGameCommand(client, { type: "confirm_landlord", seat });
    });

    bind("choose_double", (client, seat, payload) => {
      this.applyGameCommand(client, { type: "choose_double", seat, factor: payload.factor });
    });

    bind("choose_decree", (client, seat, payload) => {
      this.applyGameCommand(client, { type: "choose_decree", seat, decreeId: payload.decreeId });
    });

    bind("switch_decree", (client, seat, payload) => {
      this.applyGameCommand(client, { type: "switch_decree", seat, decreeId: payload.decreeId });
    });

    bind("ogier_revolution", (client, seat) => {
      this.applyGameCommand(client, { type: "ogier_revolution", seat });
    });

    bind("confirm_traps", (client, seat, payload) => {
      this.applyGameCommand(client, { type: "confirm_traps", seat, cardIds: payload.cardIds });
    });

    bind("rachel_draw", (client, seat) => {
      this.applyGameCommand(client, { type: "rachel_draw", seat });
    });

    bind("rachel_pick", (client, seat, payload) => {
      this.applyGameCommand(client, { type: "rachel_pick", seat, cardIds: payload.cardIds });
    });

    bind("play_cards", (client, seat, payload) => {
      this.applyGameCommand(client, {
        type: "play_cards",
        seat,
        cardIds: payload.cardIds,
        options: payload.options,
      });
    });

    bind("pass", (client, seat) => {
      this.applyGameCommand(client, { type: "pass", seat });
    });

    bind("surrender", (client, seat) => {
      this.applyGameCommand(client, { type: "surrender", seat });
    });

    bind("caesar_cut", (client, seat, payload) => {
      this.recordHumanResponseBudget(seat);
      this.applyGameCommand(client, {
        type: "caesar_cut",
        seat,
        removeCardIds: payload.removeCardIds,
      });
    });

    bind("uno_skip_bomb", (client, seat, payload) => {
      this.recordHumanResponseBudget(seat);
      this.applyGameCommand(client, {
        type: "uno_skip_bomb",
        seat,
        cardIds: payload.cardIds,
      });
    });

    bind("challenge_bluff", (client, seat, payload) => {
      this.recordHumanResponseBudget(seat);
      this.applyGameCommand(client, {
        type: "challenge_bluff",
        seat,
        challenge: payload.challenge,
        timedOut: false,
      });
    });

    bind("judith_thorn", (client, seat, payload) => {
      this.recordHumanResponseBudget(seat);
      this.applyGameCommand(client, {
        type: "judith_thorn",
        seat,
        choice: payload.choice,
        cardId: payload.cardId,
        timedOut: false,
      });
    });

    bind("reaction_pass", (client, seat) => {
      this.recordHumanResponseBudget(seat);
      this.applyGameCommand(client, {
        type: "reaction_pass",
        seat,
        hesitated: false,
        timedOut: false,
      });
    });

    bind("set_reaction_mode", (client, seat, payload) => {
      this.applyGameCommand(client, {
        type: "set_reaction_mode",
        seat,
        mode: payload.mode,
      });
    });

    bind("throw_prop", (client, seat, payload) => {
      const now = Date.now();
      if (now - this.lastPropThrownAt[seat] < 650) {
        return;
      }
      const res = dispatch(this.gameState, {
        type: "throw_prop",
        seat,
        targetSeat: payload.targetSeat,
        prop: payload.prop,
      });
      if (!res.ok) {
        this.sendError(client, res.error?.code ?? "PROP_FAILED", res.error?.message ?? "道具使用失败");
        return;
      }
      this.lastPropThrownAt[seat] = now;
      this.gameState = res.state;
      this.broadcastState(res.events);
    });

    bind("use_tactical_item", (client, seat, payload) => {
      const now = Date.now();
      if (now - this.lastPropThrownAt[seat] < 650) {
        return;
      }
      const res = dispatch(this.gameState, {
        type: "use_tactical_item",
        seat,
        targetSeat: payload.targetSeat,
        item: payload.item,
        buyIfEmpty: payload.buyIfEmpty,
      });
      if (!res.ok) {
        this.sendError(client, res.error?.code ?? "ITEM_FAILED", res.error?.message ?? "战术道具使用失败");
        return;
      }
      this.lastPropThrownAt[seat] = now;
      this.gameState = res.state;
      if (
        payload.item === "zhang_xuefeng" &&
        this.gameState.phase === "turn_play" &&
        this.gameState.currentSeat === payload.targetSeat &&
        !this.isSeatAutomated(payload.targetSeat)
      ) {
        this.scheduleNextAction(res.events);
        return;
      }
      this.broadcastState(res.events);
    });

    bind("rematch", (client, seat) => {
      if (this.gameState.phase !== "round_end") {
        this.sendError(client, "INVALID_PHASE", "当前不在结算阶段");
        return;
      }
      this.gameState.seats[seat].ready = true;
      this.checkRematchReady();
    });

    this.onMessage("*", (client, type) => {
      this.sendError(client, "UNKNOWN_MESSAGE", `未知消息类型: ${String(type)}`);
    });
  }

  override onJoin(client: Client, options?: SkillPokerJoinOptions): void {
    const seat = this.allocateOpenSeat();
    if (seat === null) {
      throw new Error("ROOM_FULL");
    }

    const meta = this.seatMeta[seat];
    meta.sessionId = client.sessionId;
    meta.isHuman = true;
    meta.autoPlay = false;

    const seatState = this.gameState.seats[seat];
    seatState.isAI = false;
    seatState.connected = true;
    seatState.ready = false;
    // Display only. All round deltas come from the engine, regardless of the opening balance.
    const chips = options?.startingChips;
    seatState.score = typeof chips === "number" && Number.isSafeInteger(chips)
      ? chips : this.gameState.config.startingScore;
    seatState.itemInventory = normalizeItemInventory(options?.startingInventory);
    const cleanName = (options?.playerName ?? "")
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    seatState.name = cleanName ? Array.from(cleanName).slice(0, 12).join("") : `玩家 ${seat + 1}`;

    if (options?.characterId && isPlayableCharacterId(options.characterId)) {
      const selectRes = dispatch(this.gameState, {
        type: "select_character",
        seat,
        characterId: options.characterId,
      });
      if (selectRes.ok) this.gameState = selectRes.state;
    }

    if (this.clients.length === 1) {
      this.hostSeat = seat;
    }

    this.broadcastState([]);
  }

  override async onLeave(client: Client, consented?: boolean): Promise<void> {
    const seat = this.findSeatBySessionId(client.sessionId);
    if (seat === null) return;

    const meta = this.seatMeta[seat];
    const seatState = this.gameState.seats[seat];

    if (this.gameState.phase === "character_select") {
      meta.sessionId = null;
      meta.isHuman = false;
      meta.autoPlay = false;
      seatState.connected = false;
      seatState.ready = false;
      seatState.score = this.gameState.config.startingScore;
      seatState.name = "等待入座";
      this.reassignHostIfNeeded();
      this.broadcastState([]);
      return;
    }

    seatState.connected = false;
    meta.autoPlay = true;
    if (this.gameState.phase === "round_end") {
      meta.sessionId = null;
      this.checkRematchReady();
      return;
    }
    this.broadcastState([]);
    this.scheduleNextAction();

    if (consented || this.isDisposed) {
      meta.sessionId = null;
      return;
    }

    try {
      const reconnected = await this.allowReconnection(client, this.roomConfig.reconnectionSeconds);
      if (this.isDisposed) return;
      meta.sessionId = reconnected.sessionId;
      meta.autoPlay = false;
      this.gameState.seats[seat].connected = true;
      this.sendSnapshotToClient(reconnected, seat, []);
      this.broadcastState([]);
      this.scheduleNextAction();
    } catch {
      if (this.isDisposed) return;
      meta.sessionId = null;
      meta.autoPlay = true;
      this.broadcastState([]);
    }
  }

  override onDispose(): void {
    this.isDisposed = true;
    this.clearActiveTimer();
    this.roomConfig.registry.releaseByRoomId(this.roomId);
  }

  private allocateOpenSeat(): SeatIndex | null {
    for (const s of [0, 1, 2] as const) {
      if (!this.seatMeta[s].isHuman && this.seatMeta[s].sessionId === null) {
        return s;
      }
    }
    return null;
  }

  private findSeatBySessionId(sessionId: string): SeatIndex | null {
    for (const s of [0, 1, 2] as const) {
      if (this.seatMeta[s].sessionId === sessionId) return s;
    }
    return null;
  }

  private reassignHostIfNeeded(): void {
    if (this.seatMeta[this.hostSeat].isHuman && this.seatMeta[this.hostSeat].sessionId !== null) {
      return;
    }
    for (const s of [0, 1, 2] as const) {
      if (this.seatMeta[s].isHuman && this.seatMeta[s].sessionId !== null) {
        this.hostSeat = s;
        return;
      }
    }
  }

  private fillVacantSeatsWithAI(): void {
    const usedChars = new Set<CharacterId>();
    for (const s of [0, 1, 2] as const) {
      if (this.seatMeta[s].isHuman) {
        usedChars.add(this.gameState.seats[s].characterId);
      }
    }

    const pool: CharacterId[] = PLAYABLE_CHARACTER_IDS.filter((id) => !usedChars.has(id));
    // Shuffle candidate pool for lively variety across all 14 Paris heroes
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = tmp;
    }

    let pickIdx = 0;
    for (const s of [0, 1, 2] as const) {
      if (this.seatMeta[s].isHuman) continue;
      const charId = pool[pickIdx++] ?? "caesar";
      const def = getCharacterDefinition(charId);
      const res = dispatch(this.gameState, { type: "select_character", seat: s, characterId: charId });
      if (res.ok) this.gameState = res.state;
      this.gameState.seats[s].isAI = true;
      this.gameState.seats[s].connected = true;
      this.gameState.seats[s].ready = true;
      this.gameState.seats[s].score = 4000;
      this.gameState.seats[s].name = `AI · ${def.nameZh}`;
      this.seatMeta[s].autoPlay = false;
    }
  }

  private checkRematchReady(): void {
    const players = this.gameState.seats.filter(s => !s.isAI && s.connected);
    if (players.length && players.every(s => s.ready) && this.gameState.roundNumber !== this.gameState.config.roundLimit) {
      this.startMatchRound(true);
    } else {
      this.broadcastState([]);
    }
  }

  private startMatchRound(isRematch = false): void {
    this.clearActiveTimer();
    this.heroDraftStartedAt = null;
    this.resetRoundBudgets();
    const res = dispatch(
      this.gameState,
      isRematch ? { type: "rematch" } : { type: "start_round" },
    );
    if (!res.ok) return;
    this.gameState = res.state;
    this.syncAISeatNames();
    void this.setMetadata({
      roomCode: this.roomCode,
      phase: this.gameState.phase,
    });
    void this.lock();
    this.scheduleNextAction(res.events);
  }

  private syncAISeatNames(): void {
    for (const s of [0, 1, 2] as const) {
      if (this.gameState.seats[s].isAI) {
        if (this.gameState.config.ruleMode === "uno") {
          this.gameState.seats[s].name = `UNO AI ${s + 1}`;
        } else {
          const def = getCharacterDefinition(this.gameState.seats[s].characterId);
          this.gameState.seats[s].name = `AI · ${def.nameZh}`;
        }
      }
    }
  }

  private resetRoundBudgets(): void {
    this.aiTacticalUsedRound = [0, 0, 0];
    this.aiTableTacticalUsedRound = 0;
    this.aiPropsUsedRound = [0, 0, 0];
    this.aiTablePropsUsedRound = 0;
    if (this.gameState && this.gameState.roundNumber <= 1) {
      this.aiTacticalUsedMatch = [0, 0, 0];
    }
    for (const meta of this.seatMeta) {
      meta.turnBudgetUsedMs = 0;
      meta.matchBudgetUsedMs = 0;
    }
  }

  private resetTurnBudgets(): void {
    for (const meta of this.seatMeta) {
      meta.turnBudgetUsedMs = 0;
    }
  }

  private recordHumanResponseBudget(seat: SeatIndex): void {
    if (!this.pendingWindowMeta || this.pendingWindowMeta.seat !== seat) return;
    const elapsedTotal = Date.now() - this.pendingWindowMeta.openedAt;
    const deducted = Math.max(0, elapsedTotal - this.roomConfig.animationBufferMs);
    this.pendingWindowMeta = null;

    const meta = this.seatMeta[seat];
    meta.turnBudgetUsedMs += deducted;
    meta.matchBudgetUsedMs += deducted;

    if (meta.matchBudgetUsedMs >= this.roomConfig.matchResponseBudgetMs) {
      this.gameState = setSeatMatchResponseMuted(this.gameState, seat, true);
    }
  }

  private applyGameCommand(client: Client | null, command: Parameters<typeof dispatch>[1]): void {
    const res = dispatch(this.gameState, command, { nowMs: Date.now() });
    if (!res.ok) {
      if (client) {
        this.sendError(client, res.error?.code ?? "REJECTED", res.error?.message ?? "操作不合法");
      }
      return;
    }

    this.gameState = res.state;
    for (const ev of res.events) {
      if (ev.type === "PASSED" && ev.trickCleared) {
        this.resetTurnBudgets();
      }
      if (ev.type === "DEALT" && ev.redealCount === 0) {
        this.syncAISeatNames();
        this.resetRoundBudgets();
      }
    }

    if (this.gameState.phase === "round_end") {
      this.clearActiveTimer();
      for (const s of [0, 1, 2] as const) {
        if (this.seatMeta[s].isHuman) this.gameState.seats[s].ready = false;
      }
    }

    this.scheduleNextAction(res.events);
  }

  private isSeatAutomated(seat: SeatIndex): boolean {
    return this.gameState.seats[seat].isAI || this.seatMeta[seat].autoPlay;
  }

  private clearActiveTimer(): void {
    if (this.activeTimer !== null) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    this.activeTimerInfo = null;
    this.pendingWindowMeta = null;
  }

  private scheduleNextAction(pendingEvents: readonly GameEvent[] = []): void {
    if (this.isDisposed) return;
    this.clearActiveTimer();

    const phase = this.gameState.phase;
    if (phase !== "hero_draft") {
      this.heroDraftStartedAt = null;
    }
    if (phase === "character_select" || phase === "round_end") {
      if (pendingEvents.length > 0) this.broadcastState(pendingEvents);
      return;
    }

    if (phase === "hero_draft") {
      if (this.heroDraftStartedAt === null) {
        this.heroDraftStartedAt = Date.now();
      }
      const startedAt = this.heroDraftStartedAt;
      const totalDurationMs = this.roomConfig.heroDraftTimeoutMs;
      const deadline = startedAt + totalDurationMs;

      const pendingHumanSeat = ([0, 1, 2] as const).find(
        (s) => this.gameState.draftPicks[s] === null && !this.isSeatAutomated(s),
      );
      const pendingAiSeat = ([0, 1, 2] as const).find(
        (s) => this.gameState.draftPicks[s] === null && this.isSeatAutomated(s),
      );

      if (pendingHumanSeat !== undefined) {
        this.activeTimerInfo = {
          kind: "hero_draft",
          seat: pendingHumanSeat,
          startedAt,
          durationMs: totalDurationMs,
          bufferMs: 0,
        };
      }

      if (pendingAiSeat !== undefined) {
        const isAutoPlay = this.seatMeta[pendingAiSeat].autoPlay;
        const aiDelayMs = Math.min(520, Math.max(15, this.roomConfig.aiThinkDelayMs));
        if (pendingHumanSeat === undefined) {
          this.activeTimerInfo = {
            kind: "hero_draft",
            seat: pendingAiSeat,
            startedAt: Date.now(),
            durationMs: aiDelayMs,
            bufferMs: 0,
          };
        }
        this.broadcastState(pendingEvents);
        this.activeTimer = setTimeout(() => {
          if (
            this.isDisposed ||
            this.gameState.phase !== "hero_draft" ||
            this.gameState.draftPicks[pendingAiSeat] !== null
          ) {
            return;
          }
          const choice = decideDraftHero(projectStateForSeat(this.gameState, pendingAiSeat), {
            conservative: isAutoPlay,
          });
          this.applyGameCommand(null, {
            type: "pick_draft_hero",
            seat: pendingAiSeat,
            characterId: choice,
          });
        }, aiDelayMs);
        return;
      }

      if (pendingHumanSeat !== undefined) {
        const remainingMs = Math.max(50, deadline - Date.now());
        this.broadcastState(pendingEvents);
        this.activeTimer = setTimeout(() => {
          if (this.isDisposed || this.gameState.phase !== "hero_draft") return;
          for (const s of [0, 1, 2] as const) {
            if (this.gameState.phase !== "hero_draft") break;
            if (this.gameState.draftPicks[s] === null) {
              const fallback = this.gameState.draftOptions[s]?.[0] ?? "lahire";
              this.applyGameCommand(null, {
                type: "pick_draft_hero",
                seat: s,
                characterId: fallback,
                timedOut: true,
              });
            }
          }
        }, remainingMs);
        return;
      }

      this.broadcastState(pendingEvents);
      return;
    }

    if (phase === "landlord_reveal") {
      const landlordSeat = this.gameState.landlordSeat ?? 0;
      const durationMs = this.roomConfig.landlordRevealMs;
      this.activeTimerInfo = {
        kind: "landlord_reveal",
        seat: landlordSeat,
        startedAt: Date.now(),
        durationMs,
        bufferMs: 0,
      };
      this.broadcastState(pendingEvents);
      this.activeTimer = setTimeout(() => {
        if (this.isDisposed || this.gameState.phase !== "landlord_reveal") return;
        this.applyGameCommand(null, { type: "confirm_landlord" });
      }, durationMs);
      return;
    }

    if (phase === "doubling") {
      const seat = this.gameState.currentSeat;
      const automated = this.isSeatAutomated(seat);
      const isAutoPlay = this.seatMeta[seat].autoPlay;
      const durationMs = automated ? this.roomConfig.aiThinkDelayMs : this.roomConfig.doubleTimeoutMs;
      this.activeTimerInfo = {
        kind: "doubling",
        seat,
        startedAt: Date.now(),
        durationMs,
        bufferMs: 0,
      };
      this.broadcastState(pendingEvents);
      this.activeTimer = setTimeout(() => {
        if (this.isDisposed || this.gameState.phase !== "doubling" || this.gameState.currentSeat !== seat) return;
        const factor =
          automated && !isAutoPlay
            ? decideDouble(projectStateForSeat(this.gameState, seat), { samplePolicy: true })
            : 1;
        this.applyGameCommand(null, { type: "choose_double", seat, factor });
      }, durationMs);
      return;
    }

    if (phase === "decree_setup") {
      const seat = this.gameState.currentSeat;
      const automated = this.isSeatAutomated(seat);
      const durationMs = automated ? this.roomConfig.aiThinkDelayMs : this.roomConfig.decreeSetupTimeoutMs;
      this.activeTimerInfo = {
        kind: "decree_setup",
        seat,
        startedAt: Date.now(),
        durationMs,
        bufferMs: 0,
      };
      this.broadcastState(pendingEvents);
      this.activeTimer = setTimeout(() => {
        if (this.isDisposed || this.gameState.phase !== "decree_setup" || this.gameState.currentSeat !== seat) return;
        const view = projectStateForSeat(this.gameState, seat);
        const decreeId = decideCharlesDecree(view);
        this.applyGameCommand(null, { type: "choose_decree", seat, decreeId });
      }, durationMs);
      return;
    }

    if (phase === "trap_setup") {
      const seat = this.gameState.currentSeat;
      const automated = this.isSeatAutomated(seat);
      const conservative = this.seatMeta[seat].autoPlay;
      const durationMs = automated ? this.roomConfig.aiThinkDelayMs : this.roomConfig.trapSetupTimeoutMs;
      this.activeTimerInfo = {
        kind: "trap_setup",
        seat,
        startedAt: Date.now(),
        durationMs,
        bufferMs: 0,
      };
      this.broadcastState(pendingEvents);
      this.activeTimer = setTimeout(() => {
        if (this.isDisposed || this.gameState.phase !== "trap_setup" || this.gameState.currentSeat !== seat) return;
        const cardIds =
          automated && !conservative
            ? decidePallasTraps(projectStateForSeat(this.gameState, seat))
            : [];
        this.applyGameCommand(null, { type: "confirm_traps", seat, cardIds });
      }, durationMs);
      return;
    }

    if (phase === "hero_intro") {
      const pendingAiSeat = ([0, 1, 2] as const).find(
        (s) => !this.gameState.introConfirmed[s] && this.isSeatAutomated(s),
      );
      this.broadcastState(pendingEvents);
      if (pendingAiSeat !== undefined) {
        const delayMs = Math.min(250, Math.max(10, this.roomConfig.aiThinkDelayMs));
        this.activeTimer = setTimeout(() => {
          if (this.isDisposed || this.gameState.phase !== "hero_intro") return;
          this.applyGameCommand(null, { type: "confirm_intro", seat: pendingAiSeat });
        }, delayMs);
      }
      return;
    }

    if (phase === "bidding") {
      const pendingAiSeat = this.gameState.bidEligibleSeats.find(
        (s) => this.gameState.bids[s] === null && this.isSeatAutomated(s),
      );
      if (pendingAiSeat !== undefined) {
        const isAutoPlay = this.seatMeta[pendingAiSeat].autoPlay;
        const durationMs = Math.min(800, this.roomConfig.aiThinkDelayMs);
        this.activeTimerInfo = {
          kind: "bid",
          seat: pendingAiSeat,
          startedAt: Date.now(),
          durationMs,
          bufferMs: 0,
        };
        this.broadcastState(pendingEvents);
        this.activeTimer = setTimeout(() => {
          if (
            this.isDisposed ||
            this.gameState.phase !== "bidding" ||
            this.gameState.bids[pendingAiSeat] !== null
          ) {
            return;
          }
          const bid = !isAutoPlay
            ? decideBid(projectStateForSeat(this.gameState, pendingAiSeat), { samplePolicy: true })
            : 0;
          this.applyGameCommand(null, { type: "place_bid", seat: pendingAiSeat, bid });
        }, durationMs);
        return;
      }

      const pendingHumanSeat = this.gameState.bidEligibleSeats.find(
        (s) => this.gameState.bids[s] === null,
      );
      if (pendingHumanSeat !== undefined) {
        const durationMs = this.roomConfig.bidTimeoutMs;
        this.activeTimerInfo = {
          kind: "bid",
          seat: pendingHumanSeat,
          startedAt: Date.now(),
          durationMs,
          bufferMs: 0,
        };
        this.broadcastState(pendingEvents);
        this.activeTimer = setTimeout(() => {
          if (this.isDisposed || this.gameState.phase !== "bidding") return;
          const remaining = this.gameState.bidEligibleSeats.filter(
            (s) => this.gameState.bids[s] === null,
          );
          for (const s of remaining) {
            if (this.gameState.phase !== "bidding") break;
            this.applyGameCommand(null, { type: "place_bid", seat: s, bid: 0 });
          }
        }, durationMs);
        return;
      }
      this.broadcastState(pendingEvents);
      return;
    }

    if (phase === "turn_play") {
      // Check if an automated off-turn Ogier seat wants to fire anytime 【逆转革命】
      for (const ogierSeat of [0, 1, 2] as const) {
        if (ogierSeat === this.gameState.currentSeat || !this.isSeatAutomated(ogierSeat)) continue;
        const ogierView = projectStateForSeat(this.gameState, ogierSeat);
        const instant = decideOgierInstantRevolution(ogierView, {
          conservative: this.seatMeta[ogierSeat].autoPlay,
          samplePolicy: !this.seatMeta[ogierSeat].autoPlay,
        });
        if (instant.trigger) {
          const delayMs = Math.min(instant.delayMs, Math.max(20, this.roomConfig.aiThinkDelayMs * 0.7));
          this.broadcastState(pendingEvents);
          this.activeTimer = setTimeout(() => {
            if (this.isDisposed || this.gameState.phase !== "turn_play") return;
            this.applyGameCommand(null, { type: "ogier_revolution", seat: ogierSeat });
          }, delayMs);
          return;
        }
      }

      const seat = this.gameState.currentSeat;
      const automated = this.isSeatAutomated(seat);
      const conservative = this.seatMeta[seat].autoPlay;
      const zxf = this.gameState.seats[seat].statusEffects.zhangXuefeng;
      const durationMs = automated
        ? this.roomConfig.aiThinkDelayMs
        : zxf
          ? zxf.turnDurationMs
          : this.roomConfig.turnTimeoutMs;
      this.activeTimerInfo = {
        kind: "turn",
        seat,
        startedAt: Date.now(),
        durationMs,
        bufferMs: 0,
      };
      this.broadcastState(pendingEvents);
      const executeTurnPlay = (): void => {
        if (this.isDisposed || this.gameState.phase !== "turn_play" || this.gameState.currentSeat !== seat) return;
        if (!automated && this.gameState.seats[seat].statusEffects.zhangXuefeng !== null) {
          this.applyGameCommand(null, { type: "turn_timeout", seat });
          return;
        }
        const view = projectStateForSeat(this.gameState, seat);
        const mySkill = view.seats[seat].skillState;
        if (mySkill.kind === "rachel" && mySkill.draftPool.length > 0) {
          this.applyGameCommand(null, { type: "rachel_pick", seat, cardIds: decideRachelPick(view) });
          return;
        }
        const decision = decideTurnAction(view, {
          conservative: !automated || conservative,
          samplePolicy: automated && !conservative,
        });
        if (decision.type === "rachel_draw") {
          this.applyGameCommand(null, { type: "rachel_draw", seat });
        } else if (decision.type === "rachel_pick") {
          this.applyGameCommand(null, { type: "rachel_pick", seat, cardIds: decision.cardIds });
        } else if (decision.type === "switch_decree") {
          this.applyGameCommand(null, { type: "switch_decree", seat, decreeId: decision.decreeId });
        } else if (decision.type === "ogier_revolution") {
          this.applyGameCommand(null, { type: "ogier_revolution", seat });
        } else if (decision.type === "play_cards") {
          this.applyGameCommand(null, {
            type: "play_cards",
            seat,
            cardIds: decision.cardIds,
            options: decision.options,
          });
        } else {
          this.applyGameCommand(null, { type: "pass", seat });
        }
      };

      this.activeTimer = setTimeout(() => {
        if (this.isDisposed || this.gameState.phase !== "turn_play" || this.gameState.currentSeat !== seat) return;
        // Real AI bots (never disconnected human auto-play) may spend chips to throw tactical items or props
        if (automated && !conservative && this.gameState.seats[seat].isAI) {
          const now = Date.now();
          const seatCooldownMs = Math.min(22_000, this.roomConfig.aiThinkDelayMs * 16);
          const tableCooldownMs = Math.min(15_000, this.roomConfig.aiThinkDelayMs * 11);
          if (
            now - this.aiLastItemAt[seat] >= seatCooldownMs &&
            now - this.aiLastTableItemAt >= tableCooldownMs
          ) {
            const preView = projectStateForSeat(this.gameState, seat);
            const itemAction = decideAIItemAction(preView, {
              conservative: false,
              tacticalUsedThisRound: this.aiTacticalUsedRound[seat],
              tacticalUsedThisMatch: this.aiTacticalUsedMatch[seat],
              tableTacticalUsedThisRound: this.aiTableTacticalUsedRound,
              propsUsedThisRound: this.aiPropsUsedRound[seat],
              tablePropsUsedThisRound: this.aiTablePropsUsedRound,
            });
            if (itemAction !== null) {
              const itemRes =
                itemAction.type === "use_tactical_item"
                  ? dispatch(this.gameState, {
                      type: "use_tactical_item",
                      seat,
                      targetSeat: itemAction.targetSeat,
                      item: itemAction.item,
                      buyIfEmpty: true,
                    })
                  : dispatch(this.gameState, {
                      type: "throw_prop",
                      seat,
                      targetSeat: itemAction.targetSeat,
                      prop: itemAction.prop,
                    });
              if (itemRes.ok) {
                this.gameState = itemRes.state;
                this.aiLastItemAt[seat] = now;
                this.aiLastTableItemAt = now;
                if (itemAction.type === "use_tactical_item") {
                  this.aiTacticalUsedRound[seat] += 1;
                  this.aiTacticalUsedMatch[seat] += 1;
                  this.aiTableTacticalUsedRound += 1;
                } else {
                  this.aiPropsUsedRound[seat] += 1;
                  this.aiTablePropsUsedRound += 1;
                }
                this.broadcastState(itemRes.events);
                const followDelay = Math.min(
                  itemAction.type === "use_tactical_item" ? 850 : 600,
                  Math.max(15, this.roomConfig.aiThinkDelayMs),
                );
                this.activeTimer = setTimeout(executeTurnPlay, followDelay);
                return;
              }
            }
          }
        }
        executeTurnPlay();
      }, durationMs);
      return;
    }

    if (phase === "pending_resolve" && this.gameState.pendingResolve) {
      const pending = this.gameState.pendingResolve;
      const seat = pending.responderSeat;
      const meta = this.seatMeta[seat];
      const automated = this.isSeatAutomated(seat);
      const conservative = meta.autoPlay;

      const turnRemaining = Math.max(0, this.roomConfig.turnResponseBudgetMs - meta.turnBudgetUsedMs);
      const matchRemaining = Math.max(0, this.roomConfig.matchResponseBudgetMs - meta.matchBudgetUsedMs);

      if (!automated && matchRemaining <= 0) {
        if (pendingEvents.length > 0) this.broadcastState(pendingEvents);
        this.gameState = setSeatMatchResponseMuted(this.gameState, seat, true);
        this.applyGameCommand(null, { type: "reaction_pass", seat, timedOut: true });
        return;
      }
      if (!automated && turnRemaining <= 0) {
        if (pendingEvents.length > 0) this.broadcastState(pendingEvents);
        this.applyGameCommand(null, { type: "reaction_pass", seat, timedOut: true });
        return;
      }

      if (automated) {
        const view = projectStateForSeat(this.gameState, seat);
        if (pending.kind === "bluff_challenge") {
          const decision = decideBluffChallenge(view, {
            conservative,
            samplePolicy: !conservative,
          });
          const delayMs = Math.min(decision.delayMs, Math.max(20, this.roomConfig.aiThinkDelayMs * 1.4));
          this.activeTimerInfo = {
            kind: "pending_resolve",
            seat,
            startedAt: Date.now(),
            durationMs: delayMs,
            bufferMs: 0,
          };
          this.broadcastState(pendingEvents);
          this.activeTimer = setTimeout(() => {
            if (this.isDisposed || this.gameState.phase !== "pending_resolve") return;
            this.applyGameCommand(null, {
              type: "challenge_bluff",
              seat,
              challenge: decision.challenge,
              timedOut: false,
            });
          }, delayMs);
          return;
        }

        if (pending.kind === "judith_thorn") {
          const decision = decideJudithThorn(view, {
            conservative,
            samplePolicy: !conservative,
          });
          const delayMs = Math.min(decision.delayMs, Math.max(20, this.roomConfig.aiThinkDelayMs * 1.4));
          this.activeTimerInfo = {
            kind: "pending_resolve",
            seat,
            startedAt: Date.now(),
            durationMs: delayMs,
            bufferMs: 0,
          };
          this.broadcastState(pendingEvents);
          this.activeTimer = setTimeout(() => {
            if (this.isDisposed || this.gameState.phase !== "pending_resolve") return;
            this.applyGameCommand(null, {
              type: "judith_thorn",
              seat,
              choice: decision.choice,
              cardId: decision.cardId,
              timedOut: false,
            });
          }, delayMs);
          return;
        }

        if (pending.kind === "uno_skip_counter") {
          const decision = decideUnoSkipBomb(view, {
            conservative,
            samplePolicy: !conservative,
          });
          const delayMs = Math.min(decision.delayMs, Math.max(20, this.roomConfig.aiThinkDelayMs * 1.1));
          this.activeTimerInfo = {
            kind: "pending_resolve",
            seat,
            startedAt: Date.now(),
            durationMs: delayMs,
            bufferMs: 0,
          };
          this.broadcastState(pendingEvents);
          this.activeTimer = setTimeout(() => {
            if (this.isDisposed || this.gameState.phase !== "pending_resolve") return;
            if (decision.action === "bomb") {
              this.applyGameCommand(null, {
                type: "uno_skip_bomb",
                seat,
                cardIds: decision.cardIds,
              });
            } else {
              this.applyGameCommand(null, {
                type: "reaction_pass",
                seat,
                hesitated: false,
                timedOut: false,
              });
            }
          }, delayMs);
          return;
        }

        const decision = decideCaesarReaction(view, {
          conservative,
          samplePolicy: !conservative,
        });
        const delayMs = Math.min(decision.delayMs, Math.max(20, this.roomConfig.aiThinkDelayMs * 1.6));
        this.activeTimerInfo = {
          kind: "pending_resolve",
          seat,
          startedAt: Date.now(),
          durationMs: delayMs,
          bufferMs: 0,
        };
        this.broadcastState(pendingEvents);
        this.activeTimer = setTimeout(() => {
          if (this.isDisposed || this.gameState.phase !== "pending_resolve") return;
          if (decision.action === "cut") {
            this.applyGameCommand(null, {
              type: "caesar_cut",
              seat,
              removeCardIds: decision.removeCardIds,
            });
          } else {
            this.applyGameCommand(null, {
              type: "reaction_pass",
              seat,
              hesitated: decision.hesitated,
              timedOut: false,
            });
          }
        }, delayMs);
        return;
      }

      const scheduleIdx = Math.min(pending.windowIndexInTurn, 2);
      const baseMs =
        pending.kind === "caesar_cut"
          ? this.roomConfig.caesarResponseTimeoutMs
          : (this.roomConfig.responseScheduleMs[scheduleIdx] ?? 3000);
      const effectiveMs = Math.max(400, Math.min(baseMs, turnRemaining, matchRemaining));
      const bufferMs = this.roomConfig.animationBufferMs;
      const startedAt = Date.now();

      this.pendingWindowMeta = { seat, openedAt: startedAt, effectiveMs };
      this.activeTimerInfo = {
        kind: "pending_resolve",
        seat,
        startedAt,
        durationMs: effectiveMs,
        bufferMs,
      };
      this.broadcastState(pendingEvents);

      this.activeTimer = setTimeout(() => {
        if (this.isDisposed || this.gameState.phase !== "pending_resolve") return;
        meta.turnBudgetUsedMs += effectiveMs;
        meta.matchBudgetUsedMs += effectiveMs;
        if (meta.matchBudgetUsedMs >= this.roomConfig.matchResponseBudgetMs) {
          this.gameState = setSeatMatchResponseMuted(this.gameState, seat, true);
        }
        this.pendingWindowMeta = null;
        this.applyGameCommand(null, { type: "reaction_pass", seat, timedOut: true });
      }, bufferMs + effectiveMs);
    }
  }

  private buildRoomInfoForSeat(seat: SeatIndex) {
    const meta = this.seatMeta[seat];
    const humanCount = this.seatMeta.filter((m) => m.isHuman).length;
    return {
      mode: "online" as const,
      roomCode: this.roomCode,
      roomId: this.roomId,
      hostSeat: this.hostSeat,
      mySeat: seat,
      connected: true,
      waitingForPlayers: this.gameState.phase === "character_select",
      humanCount,
      timer: this.activeTimerInfo,
      reactionBudget: {
        turnRemainingMs: Math.max(0, this.roomConfig.turnResponseBudgetMs - meta.turnBudgetUsedMs),
        matchRemainingMs: Math.max(0, this.roomConfig.matchResponseBudgetMs - meta.matchBudgetUsedMs),
        matchMuted: this.gameState.seats[seat].matchResponseMuted,
      },
    };
  }

  private sendSnapshotToClient(client: Client, seat: SeatIndex, events: readonly GameEvent[]): void {
    const snapshot = projectStateForSeat(this.gameState, seat);
    if (events.length > 0) {
      client.send("game_events", {
        events: sanitizeEventsForSeat(events, seat),
      });
    }
    client.send("state_snapshot", {
      snapshot,
      roomInfo: this.buildRoomInfoForSeat(seat),
    });
  }

  private broadcastState(events: readonly GameEvent[]): void {
    for (const client of this.clients) {
      const seat = this.findSeatBySessionId(client.sessionId);
      if (seat === null) continue;
      this.sendSnapshotToClient(client, seat, events);
    }
  }

  private sendError(client: Client, code: string, message: string): void {
    client.send("error", { code, message });
  }
}
