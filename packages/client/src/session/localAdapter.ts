import {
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
  dispatch as engineDispatch,
  getCharacterDefinition,
  isPlayableCharacterId,
  normalizeGameRuleMode,
  projectStateForSeat,
  sanitizeEventsForSeat,
  standardRoundLimit,
  type ClientAction,
  type GameEvent,
  type GameRuleMode,
  type GameState,
  type PlayableCharacterId,
  type SeatIndex,
} from "@skill-poker/game-core";
import type {
  GameSessionAdapter,
  SessionConnectOptions,
  SessionDispatchOutcome,
  SessionListener,
  SessionRoomInfo,
  SessionTimerInfo,
} from "./types.js";

const LOCAL_ACTION_TIMEOUT_MS = 30_000;
const LOCAL_AI_STARTING_CHIPS = 4_000;
const LOCAL_AI_ITEM_COOLDOWN_MS = 22_000;
const LOCAL_AI_TABLE_ITEM_COOLDOWN_MS = 15_000;

function pickDistinctOpponents(hero: PlayableCharacterId): readonly [PlayableCharacterId, PlayableCharacterId] {
  const pool = PLAYABLE_CHARACTER_IDS.filter((id) => id !== hero);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }
  return [pool[0] ?? "caesar", pool[1] ?? "h_q_judith"] as const;
}

/**
 * Out-of-the-box local singleplayer adapter running `@skill-poker/game-core` directly in browser
 * with non-cheating heuristic AI opponents across all 14 Paris-pattern heroes.
 */
export class LocalSessionAdapter implements GameSessionAdapter {
  readonly mode = "local" as const;

  private state: GameState | null = null;
  private listeners = new Set<SessionListener>();
  private aiTimer: ReturnType<typeof setTimeout> | null = null;
  private humanTimer: ReturnType<typeof setTimeout> | null = null;
  private activeTimer: SessionTimerInfo | null = null;
  private heroDraftStartedAt: number | null = null;
  private aiTacticalUsedRound: [number, number, number] = [0, 0, 0];
  private aiTacticalUsedMatch: [number, number, number] = [0, 0, 0];
  private aiTableTacticalUsedRound = 0;
  private aiPropsUsedRound: [number, number, number] = [0, 0, 0];
  private aiTablePropsUsedRound = 0;
  private aiLastItemAt: [number, number, number] = [0, 0, 0];
  private aiLastTableItemAt = 0;
  private disposed = false;

  async connect(options?: SessionConnectOptions): Promise<void> {
    this.disposed = false;
    this.clearAiTimer();
    this.heroDraftStartedAt = null;
    this.aiTacticalUsedRound = [0, 0, 0];
    this.aiTacticalUsedMatch = [0, 0, 0];
    this.aiTableTacticalUsedRound = 0;
    this.aiPropsUsedRound = [0, 0, 0];
    this.aiTablePropsUsedRound = 0;
    this.aiLastItemAt = [0, 0, 0];
    this.aiLastTableItemAt = 0;
    const hero: PlayableCharacterId = options?.characterId ?? "lahire";
    const [rightHero, leftHero] = pickDistinctOpponents(hero);

    const rightDef = getCharacterDefinition(rightHero);
    const leftDef = getCharacterDefinition(leftHero);

    const seed = options?.seed ?? ((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
    const ruleMode: GameRuleMode = normalizeGameRuleMode(options?.ruleMode);
    this.state = createGameState({
      seed,
      config: { roundLimit: standardRoundLimit(options?.roundLimit), ruleMode },
      seats: [
        {
          name: options?.playerName ?? "我方",
          characterId: hero,
          score: options?.startingChips,
          itemInventory: options?.startingInventory,
          isAI: false,
          connected: true,
          ready: true,
        },
        {
          name: ruleMode === "uno" ? "UNO AI 1" : `${rightDef.cardCode} ${rightDef.nameZh}`,
          characterId: rightHero,
          score: LOCAL_AI_STARTING_CHIPS,
          isAI: true,
          connected: true,
          ready: true,
        },
        {
          name: ruleMode === "uno" ? "UNO AI 2" : `${leftDef.cardCode} ${leftDef.nameZh}`,
          characterId: leftHero,
          score: LOCAL_AI_STARTING_CHIPS,
          isAI: true,
          connected: true,
          ready: true,
        },
      ],
    });

    const startRes = engineDispatch(this.state, { type: "start_round", seed, startingBidder: 0 });
    if (startRes.ok) {
      this.state = startRes.state;
      this.syncAISeatNames();
      this.scheduleAndEmit(startRes.events);
    }
  }

  private syncAISeatNames(): void {
    if (!this.state) return;
    if (this.state.config.ruleMode === "uno") {
      this.state.seats[1].name = "UNO AI 1";
      this.state.seats[2].name = "UNO AI 2";
      return;
    }
    for (const s of [1, 2] as const) {
      const def = getCharacterDefinition(this.state.seats[s].characterId);
      this.state.seats[s].name = `${def.cardCode} ${def.nameZh}`;
    }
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
    if (!this.state) {
      return { ok: false, code: "NOT_CONNECTED", error: "对局尚未开始" };
    }

    let result: ReturnType<typeof engineDispatch>;
    switch (action.type) {
      case "select_character": {
        const res1 = engineDispatch(this.state, {
          type: "select_character",
          seat: 0,
          characterId: action.characterId,
        });
        if (!res1.ok) {
          return { ok: false, code: res1.error?.code, error: res1.error?.message };
        }
        if (this.state.phase === "round_end") {
          result = res1;
          break;
        }
        const [rightHero, leftHero] = pickDistinctOpponents(action.characterId);
        const rightDef = getCharacterDefinition(rightHero);
        const leftDef = getCharacterDefinition(leftHero);
        const res2 = engineDispatch(res1.state, { type: "select_character", seat: 1, characterId: rightHero });
        const res3 = res2.ok
          ? engineDispatch(res2.state, { type: "select_character", seat: 2, characterId: leftHero })
          : res2;
        result = res3;
        if (result.ok) {
          result.state.seats[1].name = `${rightDef.cardCode} ${rightDef.nameZh}`;
          result.state.seats[2].name = `${leftDef.cardCode} ${leftDef.nameZh}`;
        }
        break;
      }
      case "pick_draft_hero":
        result = engineDispatch(this.state, {
          type: "pick_draft_hero",
          seat: 0,
          characterId: action.characterId,
        });
        break;
      case "confirm_intro":
        result = engineDispatch(this.state, { type: "confirm_intro", seat: 0 });
        break;
      case "place_bid":
        result = engineDispatch(this.state, { type: "place_bid", seat: 0, bid: action.bid });
        break;
      case "confirm_landlord":
        result = engineDispatch(this.state, { type: "confirm_landlord", seat: 0 });
        break;
      case "choose_double":
        result = engineDispatch(this.state, { type: "choose_double", seat: 0, factor: action.factor });
        break;
      case "choose_decree":
        result = engineDispatch(this.state, { type: "choose_decree", seat: 0, decreeId: action.decreeId });
        break;
      case "switch_decree":
        result = engineDispatch(this.state, { type: "switch_decree", seat: 0, decreeId: action.decreeId });
        break;
      case "ogier_revolution":
        result = engineDispatch(this.state, { type: "ogier_revolution", seat: 0 });
        break;
      case "confirm_traps":
        result = engineDispatch(this.state, { type: "confirm_traps", seat: 0, cardIds: action.cardIds });
        break;
      case "rachel_draw":
        result = engineDispatch(this.state, { type: "rachel_draw", seat: 0 });
        break;
      case "rachel_pick":
        result = engineDispatch(this.state, { type: "rachel_pick", seat: 0, cardIds: action.cardIds });
        break;
      case "play_cards":
        result = engineDispatch(this.state, {
          type: "play_cards",
          seat: 0,
          cardIds: action.cardIds,
          options: action.options,
        });
        break;
      case "pass":
        result = engineDispatch(this.state, { type: "pass", seat: 0 });
        break;
      case "surrender":
        result = engineDispatch(this.state, { type: "surrender", seat: 0 });
        break;
      case "caesar_cut":
        result = engineDispatch(this.state, {
          type: "caesar_cut",
          seat: 0,
          removeCardIds: action.removeCardIds,
        });
        break;
      case "uno_skip_bomb":
        result = engineDispatch(this.state, {
          type: "uno_skip_bomb",
          seat: 0,
          cardIds: action.cardIds,
        });
        break;
      case "challenge_bluff":
        result = engineDispatch(this.state, {
          type: "challenge_bluff",
          seat: 0,
          challenge: action.challenge,
          timedOut: false,
        });
        break;
      case "judith_thorn":
        result = engineDispatch(this.state, {
          type: "judith_thorn",
          seat: 0,
          choice: action.choice,
          cardId: action.cardId,
          timedOut: false,
        });
        break;
      case "reaction_pass":
        result = engineDispatch(this.state, {
          type: "reaction_pass",
          seat: 0,
          hesitated: false,
          timedOut: false,
        });
        break;
      case "set_reaction_mode":
        result = engineDispatch(this.state, {
          type: "set_reaction_mode",
          seat: 0,
          mode: action.mode,
        });
        break;
      case "throw_prop": {
        const propRes = engineDispatch(this.state, {
          type: "throw_prop",
          seat: 0,
          targetSeat: action.targetSeat,
          prop: action.prop,
        });
        if (!propRes.ok) {
          const code = propRes.error?.code ?? "REJECTED";
          const message = propRes.error?.message ?? "道具使用失败";
          for (const listener of this.listeners) {
            listener.onError?.(code, message);
          }
          return { ok: false, code, error: message };
        }
        this.state = propRes.state;
        const view = projectStateForSeat(this.state, 0);
        const roomInfo = this.buildRoomInfo();
        for (const listener of this.listeners) {
          if (propRes.events.length > 0) {
            listener.onEvents(sanitizeEventsForSeat(propRes.events, 0));
          }
          listener.onSnapshot(view, roomInfo);
        }
        return { ok: true };
      }
      case "use_tactical_item": {
        const itemRes = engineDispatch(this.state, {
          type: "use_tactical_item",
          seat: 0,
          targetSeat: action.targetSeat,
          item: action.item,
          buyIfEmpty: action.buyIfEmpty,
        });
        if (!itemRes.ok) {
          const code = itemRes.error?.code ?? "REJECTED";
          const message = itemRes.error?.message ?? "战术道具使用失败";
          for (const listener of this.listeners) {
            listener.onError?.(code, message);
          }
          return { ok: false, code, error: message };
        }
        this.state = itemRes.state;
        const view = projectStateForSeat(this.state, 0);
        const roomInfo = this.buildRoomInfo();
        for (const listener of this.listeners) {
          if (itemRes.events.length > 0) {
            listener.onEvents(sanitizeEventsForSeat(itemRes.events, 0));
          }
          listener.onSnapshot(view, roomInfo);
        }
        return { ok: true };
      }
      case "rematch": {
        this.heroDraftStartedAt = null;
        this.aiTacticalUsedRound = [0, 0, 0];
        this.aiTableTacticalUsedRound = 0;
        this.aiPropsUsedRound = [0, 0, 0];
        this.aiTablePropsUsedRound = 0;
        result = engineDispatch(this.state, {
          type: "rematch",
          seed: (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0,
        });
        break;
      }
      case "set_ready":
      case "fill_ai_and_start":
        return { ok: true };
    }

    if (!result.ok) {
      const code = result.error?.code ?? "REJECTED";
      const message = result.error?.message ?? "操作不合法";
      for (const listener of this.listeners) {
        listener.onError?.(code, message);
      }
      return { ok: false, code, error: message };
    }

    this.state = result.state;
    if (result.events.some((ev) => ev.type === "DEALT")) {
      this.syncAISeatNames();
      this.aiTacticalUsedRound = [0, 0, 0];
      this.aiTableTacticalUsedRound = 0;
      this.aiPropsUsedRound = [0, 0, 0];
      this.aiTablePropsUsedRound = 0;
      if (this.state.roundNumber <= 1) {
        this.aiTacticalUsedMatch = [0, 0, 0];
      }
    }
    this.scheduleAndEmit(result.events);
    return { ok: true };
  }

  sandboxRestartRound(): void {
    if (!this.state) return;
    this.clearAiTimer();
    const currentId = this.state.seats[0].characterId;
    const hero: PlayableCharacterId = isPlayableCharacterId(currentId) ? currentId : "lahire";
    void this.connect({ characterId: hero, roundLimit: this.state.config.roundLimit, startingChips: this.state.seats[0].score });
  }

  sandboxTriggerDemoBomb(): void {
    if (!this.state || this.state.phase !== "turn_play") return;
    const bombIds = ["S-K", "H-K", "D-K", "C-K"];
    const s = this.state;
    const allPiles = [s.seats[0].hand, s.seats[1].hand, s.seats[2].hand, s.tableCards, s.discardPile];
    const targetCards = [];
    for (const id of bombIds) {
      for (const pile of allPiles) {
        const idx = pile.findIndex((c) => c.id === id);
        if (idx >= 0) {
          targetCards.push(pile.splice(idx, 1)[0]!);
          break;
        }
      }
    }
    if (targetCards.length !== 4) return;
    s.seats[1].hand.push(...targetCards);
    if (s.seats[1].hand.length <= 4 && s.discardPile.length > 0) {
      s.seats[1].hand.push(s.discardPile.pop()!);
    }
    s.currentSeat = 1;
    this.clearAiTimer();
    const res = engineDispatch(s, { type: "play_cards", seat: 1, cardIds: bombIds });
    if (res.ok) {
      this.state = res.state;
      this.scheduleAndEmit(res.events);
    }
  }

  async disconnect(): Promise<void> {
    this.disposed = true;
    this.clearAiTimer();
    this.state = null;
  }

  private clearAiTimer(): void {
    if (this.aiTimer !== null) {
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
    if (this.humanTimer !== null) {
      clearTimeout(this.humanTimer);
      this.humanTimer = null;
    }
    this.activeTimer = null;
  }

  private scheduleAndEmit(events: readonly GameEvent[]): void {
    this.scheduleAI();
    this.emit(events);
  }

  private scheduleAI(): void {
    this.clearAiTimer();
    if (this.disposed || !this.state) return;

    const st = this.state;
    if (st.phase !== "hero_draft") {
      this.heroDraftStartedAt = null;
    }

    if (st.phase === "hero_draft") {
      if (this.heroDraftStartedAt === null) {
        this.heroDraftStartedAt = Date.now();
      }
      const startedAt = this.heroDraftStartedAt;
      const deadline = startedAt + LOCAL_ACTION_TIMEOUT_MS;

      const pendingAiSeat = ([1, 2] as const).find((s) => st.draftPicks[s] === null);
      if (pendingAiSeat !== undefined) {
        this.aiTimer = setTimeout(() => {
          if (
            this.disposed ||
            !this.state ||
            this.state.phase !== "hero_draft" ||
            this.state.draftPicks[pendingAiSeat] !== null
          ) {
            return;
          }
          const choice = decideDraftHero(projectStateForSeat(this.state, pendingAiSeat));
          const res = engineDispatch(this.state, {
            type: "pick_draft_hero",
            seat: pendingAiSeat,
            characterId: choice,
          });
          if (res.ok) {
            this.state = res.state;
            if (res.events.some((ev) => ev.type === "DEALT")) {
              this.syncAISeatNames();
            }
            this.scheduleAndEmit(res.events);
          }
        }, 460);
      }

      if (st.draftPicks[0] === null) {
        const remainingMs = Math.max(50, deadline - Date.now());
        this.activeTimer = {
          kind: "hero_draft",
          seat: 0,
          startedAt,
          durationMs: LOCAL_ACTION_TIMEOUT_MS,
          bufferMs: 0,
        };
        this.humanTimer = setTimeout(() => {
          if (
            this.disposed ||
            !this.state ||
            this.state.phase !== "hero_draft" ||
            this.state.draftPicks[0] !== null
          ) {
            return;
          }
          const fallback = this.state.draftOptions[0]?.[0] ?? "lahire";
          const res = engineDispatch(this.state, {
            type: "pick_draft_hero",
            seat: 0,
            characterId: fallback,
            timedOut: true,
          });
          if (res.ok) {
            this.state = res.state;
            if (res.events.some((ev) => ev.type === "DEALT")) {
              this.syncAISeatNames();
            }
            this.scheduleAndEmit(res.events);
          }
        }, remainingMs);
      }
      return;
    }

    if (st.phase === "hero_intro") {
      const pendingAiSeat = ([1, 2] as const).find((s) => !st.introConfirmed[s]);
      if (pendingAiSeat !== undefined) {
        this.aiTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "hero_intro") return;
          const res = engineDispatch(this.state, { type: "confirm_intro", seat: pendingAiSeat });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, 260);
      }
      return;
    }

    if (st.phase === "bidding") {
      const pendingAiSeat = st.bidEligibleSeats.find((s) => s !== 0 && st.bids[s] === null);
      if (pendingAiSeat !== undefined) {
        this.aiTimer = setTimeout(() => {
          if (
            this.disposed ||
            !this.state ||
            this.state.phase !== "bidding" ||
            this.state.bids[pendingAiSeat] !== null
          ) {
            return;
          }
          const view = projectStateForSeat(this.state, pendingAiSeat);
          const bid = decideBid(view, { samplePolicy: true });
          const res = engineDispatch(this.state, { type: "place_bid", seat: pendingAiSeat, bid });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, 680);
      }
      if (st.bidEligibleSeats.includes(0) && st.bids[0] === null) {
        const startedAt = Date.now();
        this.activeTimer = {
          kind: "bid",
          seat: 0,
          startedAt,
          durationMs: LOCAL_ACTION_TIMEOUT_MS,
          bufferMs: 0,
        };
        this.humanTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "bidding" || this.state.bids[0] !== null) return;
          const res = engineDispatch(this.state, { type: "place_bid", seat: 0, bid: 0 });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, LOCAL_ACTION_TIMEOUT_MS);
      }
      return;
    }

    if (st.phase === "doubling") {
      const seat = st.currentSeat;
      if (seat !== 0) {
        this.aiTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "doubling" || this.state.currentSeat !== seat) {
            return;
          }
          const view = projectStateForSeat(this.state, seat);
          const factor = decideDouble(view, { samplePolicy: true });
          const res = engineDispatch(this.state, { type: "choose_double", seat, factor });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, 1050);
      } else {
        this.activeTimer = {
          kind: "doubling",
          seat: 0,
          startedAt: Date.now(),
          durationMs: LOCAL_ACTION_TIMEOUT_MS,
          bufferMs: 0,
        };
        this.humanTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "doubling" || this.state.currentSeat !== 0) return;
          const res = engineDispatch(this.state, { type: "choose_double", seat: 0, factor: 1 });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, LOCAL_ACTION_TIMEOUT_MS);
      }
      return;
    }

    if (st.phase === "decree_setup") {
      const seat = st.currentSeat;
      if (seat !== 0) {
        this.aiTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "decree_setup" || this.state.currentSeat !== seat) {
            return;
          }
          const view = projectStateForSeat(this.state, seat);
          const decreeId = decideCharlesDecree(view);
          const res = engineDispatch(this.state, { type: "choose_decree", seat, decreeId });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, 1150);
      } else {
        this.activeTimer = {
          kind: "decree_setup",
          seat: 0,
          startedAt: Date.now(),
          durationMs: LOCAL_ACTION_TIMEOUT_MS,
          bufferMs: 0,
        };
        this.humanTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "decree_setup" || this.state.currentSeat !== 0) {
            return;
          }
          const decreeId = decideCharlesDecree(projectStateForSeat(this.state, 0));
          const res = engineDispatch(this.state, { type: "choose_decree", seat: 0, decreeId });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, LOCAL_ACTION_TIMEOUT_MS);
      }
      return;
    }

    if (st.phase === "trap_setup") {
      const seat = st.currentSeat;
      if (seat !== 0) {
        this.aiTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "trap_setup" || this.state.currentSeat !== seat) {
            return;
          }
          const view = projectStateForSeat(this.state, seat);
          const cardIds = decidePallasTraps(view);
          const res = engineDispatch(this.state, { type: "confirm_traps", seat, cardIds });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, 1150);
      } else {
        this.activeTimer = {
          kind: "trap_setup",
          seat: 0,
          startedAt: Date.now(),
          durationMs: LOCAL_ACTION_TIMEOUT_MS,
          bufferMs: 0,
        };
        this.humanTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "trap_setup" || this.state.currentSeat !== 0) return;
          const res = engineDispatch(this.state, { type: "confirm_traps", seat: 0, cardIds: [] });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, LOCAL_ACTION_TIMEOUT_MS);
      }
      return;
    }

    if (st.phase === "turn_play") {
      // Check if an off-turn AI Ogier wants to trigger anytime 【逆转革命】
      for (const ogierSeat of [1, 2] as const) {
        if (ogierSeat === st.currentSeat) continue;
        const ogierView = projectStateForSeat(st, ogierSeat);
        const instant = decideOgierInstantRevolution(ogierView, { samplePolicy: true });
        if (instant.trigger) {
          this.aiTimer = setTimeout(() => {
            if (this.disposed || !this.state || this.state.phase !== "turn_play") return;
            const res = engineDispatch(this.state, { type: "ogier_revolution", seat: ogierSeat });
            if (res.ok) {
              this.state = res.state;
              this.scheduleAndEmit(res.events);
            }
          }, instant.delayMs);
          return;
        }
      }

      const seat = st.currentSeat;
      if (seat !== 0) {
        const executeAiCardTurn = (actingSeat: SeatIndex): void => {
          if (
            this.disposed ||
            !this.state ||
            this.state.phase !== "turn_play" ||
            this.state.currentSeat !== actingSeat
          ) {
            return;
          }
          const view = projectStateForSeat(this.state, actingSeat);
          const decision = decideTurnAction(view, { samplePolicy: true });
          let res: ReturnType<typeof engineDispatch>;
          if (decision.type === "rachel_draw") {
            res = engineDispatch(this.state, { type: "rachel_draw", seat: actingSeat });
          } else if (decision.type === "rachel_pick") {
            res = engineDispatch(this.state, { type: "rachel_pick", seat: actingSeat, cardIds: decision.cardIds });
          } else if (decision.type === "switch_decree") {
            res = engineDispatch(this.state, { type: "switch_decree", seat: actingSeat, decreeId: decision.decreeId });
          } else if (decision.type === "ogier_revolution") {
            res = engineDispatch(this.state, { type: "ogier_revolution", seat: actingSeat });
          } else if (decision.type === "play_cards") {
            res = engineDispatch(this.state, {
              type: "play_cards",
              seat: actingSeat,
              cardIds: decision.cardIds,
              options: decision.options,
            });
          } else {
            res = engineDispatch(this.state, { type: "pass", seat: actingSeat });
          }
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        };

        const delay = 1400 + Math.round(Math.random() * 600);
        this.activeTimer = {
          kind: "turn",
          seat,
          startedAt: Date.now(),
          durationMs: delay,
          bufferMs: 0,
        };
        this.aiTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "turn_play" || this.state.currentSeat !== seat) {
            return;
          }
          const now = Date.now();
          if (
            now - this.aiLastItemAt[seat] >= LOCAL_AI_ITEM_COOLDOWN_MS &&
            now - this.aiLastTableItemAt >= LOCAL_AI_TABLE_ITEM_COOLDOWN_MS
          ) {
            const preView = projectStateForSeat(this.state, seat);
            const itemAction = decideAIItemAction(preView, {
              tacticalUsedThisRound: this.aiTacticalUsedRound[seat],
              tacticalUsedThisMatch: this.aiTacticalUsedMatch[seat],
              tableTacticalUsedThisRound: this.aiTableTacticalUsedRound,
              propsUsedThisRound: this.aiPropsUsedRound[seat],
              tablePropsUsedThisRound: this.aiTablePropsUsedRound,
            });
            if (itemAction !== null) {
              const itemRes =
                itemAction.type === "use_tactical_item"
                  ? engineDispatch(this.state, {
                      type: "use_tactical_item",
                      seat,
                      targetSeat: itemAction.targetSeat,
                      item: itemAction.item,
                      buyIfEmpty: true,
                    })
                  : engineDispatch(this.state, {
                      type: "throw_prop",
                      seat,
                      targetSeat: itemAction.targetSeat,
                      prop: itemAction.prop,
                    });
              if (itemRes.ok) {
                this.state = itemRes.state;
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
                this.emit(itemRes.events);
                const followDelay = itemAction.type === "use_tactical_item" ? 900 : 650;
                this.aiTimer = setTimeout(() => executeAiCardTurn(seat), followDelay);
                return;
              }
            }
          }
          executeAiCardTurn(seat);
        }, delay);
      } else {
        const zxf = st.seats[0].statusEffects.zhangXuefeng;
        const turnMs = zxf ? zxf.turnDurationMs : LOCAL_ACTION_TIMEOUT_MS;
        this.activeTimer = {
          kind: "turn",
          seat: 0,
          startedAt: Date.now(),
          durationMs: turnMs,
          bufferMs: 0,
        };
        this.humanTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "turn_play" || this.state.currentSeat !== 0) return;
          if (this.state.seats[0].statusEffects.zhangXuefeng !== null) {
            const timeoutRes = engineDispatch(this.state, { type: "turn_timeout", seat: 0 });
            if (timeoutRes.ok) {
              this.state = timeoutRes.state;
              this.scheduleAndEmit(timeoutRes.events);
            }
            return;
          }
          const view = projectStateForSeat(this.state, 0);
          const mySkill = view.seats[0].skillState;
          let res: ReturnType<typeof engineDispatch>;
          if (mySkill.kind === "rachel" && mySkill.draftPool.length > 0) {
            res = engineDispatch(this.state, { type: "rachel_pick", seat: 0, cardIds: decideRachelPick(view) });
          } else {
            const decision = decideTurnAction(view, { conservative: true, samplePolicy: false });
            if (decision.type === "play_cards") {
              res = engineDispatch(this.state, {
                type: "play_cards",
                seat: 0,
                cardIds: decision.cardIds,
                options: decision.options,
              });
            } else {
              res = engineDispatch(this.state, { type: "pass", seat: 0 });
            }
          }
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, turnMs);
      }
      return;
    }

    if (st.phase === "pending_resolve" && st.pendingResolve) {
      const pending = st.pendingResolve;
      const responder = pending.responderSeat;
      if (responder === 0) {
        const durationMs = pending.durationMs || (pending.kind === "caesar_cut" ? 10_000 : 6000);
        this.activeTimer = {
          kind: "pending_resolve",
          seat: 0,
          startedAt: Date.now(),
          durationMs,
          bufferMs: 350,
        };
        this.humanTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "pending_resolve") return;
          const cur = this.state.pendingResolve;
          if (!cur || cur.responderSeat !== 0) return;
          const res =
            cur.kind === "bluff_challenge"
              ? engineDispatch(this.state, { type: "challenge_bluff", seat: 0, challenge: false, timedOut: true })
              : cur.kind === "judith_thorn"
                ? engineDispatch(this.state, { type: "judith_thorn", seat: 0, choice: "skip", timedOut: true })
                : engineDispatch(this.state, { type: "reaction_pass", seat: 0, timedOut: true });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, durationMs + 350);
        return;
      }

      const view = projectStateForSeat(st, responder);
      if (pending.kind === "bluff_challenge") {
        const decision = decideBluffChallenge(view, { samplePolicy: true });
        this.aiTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "pending_resolve") return;
          const res = engineDispatch(this.state, {
            type: "challenge_bluff",
            seat: responder,
            challenge: decision.challenge,
            timedOut: false,
          });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, decision.delayMs);
        return;
      }

      if (pending.kind === "judith_thorn") {
        const decision = decideJudithThorn(view, { samplePolicy: true });
        this.aiTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "pending_resolve") return;
          const res = engineDispatch(this.state, {
            type: "judith_thorn",
            seat: responder,
            choice: decision.choice,
            cardId: decision.cardId,
            timedOut: false,
          });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, decision.delayMs);
        return;
      }

      if (pending.kind === "uno_skip_counter") {
        const decision = decideUnoSkipBomb(view, { samplePolicy: true });
        this.aiTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "pending_resolve") return;
          const res =
            decision.action === "bomb"
              ? engineDispatch(this.state, {
                  type: "uno_skip_bomb",
                  seat: responder,
                  cardIds: decision.cardIds,
                })
              : engineDispatch(this.state, {
                  type: "reaction_pass",
                  seat: responder,
                  hesitated: false,
                  timedOut: false,
                });
          if (res.ok) {
            this.state = res.state;
            this.scheduleAndEmit(res.events);
          }
        }, decision.delayMs);
        return;
      }

      const decision = decideCaesarReaction(view, { samplePolicy: true });
      this.aiTimer = setTimeout(() => {
        if (this.disposed || !this.state || this.state.phase !== "pending_resolve") return;
        const res =
          decision.action === "cut"
            ? engineDispatch(this.state, {
                type: "caesar_cut",
                seat: responder,
                removeCardIds: decision.removeCardIds,
              })
            : engineDispatch(this.state, {
                type: "reaction_pass",
                seat: responder,
                hesitated: decision.hesitated,
                timedOut: false,
              });
        if (res.ok) {
          this.state = res.state;
          this.scheduleAndEmit(res.events);
        }
      }, decision.delayMs);
    }
  }

  private buildRoomInfo(): SessionRoomInfo {
    return {
      mode: "local",
      hostSeat: 0,
      mySeat: 0,
      connected: true,
      waitingForPlayers: false,
      humanCount: 1,
      timer: this.activeTimer,
    };
  }

  private emit(events: readonly GameEvent[]): void {
    if (!this.state) return;
    const snapshot = projectStateForSeat(this.state, 0);
    const roomInfo = this.buildRoomInfo();
    const safeEvents = sanitizeEventsForSeat(events, 0);
    for (const listener of this.listeners) {
      if (safeEvents.length > 0) {
        listener.onEvents(safeEvents);
      }
      listener.onSnapshot(snapshot, roomInfo);
    }
  }
}
