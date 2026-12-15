import {
  PLAYABLE_CHARACTER_IDS,
  createGameState,
  decideBid,
  decideBluffChallenge,
  decideCaesarReaction,
  decideCharlesDecree,
  decideDouble,
  decideJudithThorn,
  decidePallasTraps,
  decideTurnAction,
  dispatch as engineDispatch,
  getCharacterDefinition,
  isPlayableCharacterId,
  projectStateForSeat,
  sanitizeEventsForSeat,
  type ClientAction,
  type GameEvent,
  type GameState,
  type PlayableCharacterId,
} from "@skill-poker/game-core";
import type {
  GameSessionAdapter,
  SessionConnectOptions,
  SessionDispatchOutcome,
  SessionListener,
  SessionRoomInfo,
} from "./types.js";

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
  private disposed = false;

  async connect(options?: SessionConnectOptions): Promise<void> {
    this.disposed = false;
    this.clearAiTimer();
    const hero: PlayableCharacterId = options?.characterId ?? "lahire";
    const [rightHero, leftHero] = pickDistinctOpponents(hero);

    const rightDef = getCharacterDefinition(rightHero);
    const leftDef = getCharacterDefinition(leftHero);

    const seed = options?.seed ?? ((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
    this.state = createGameState({
      seed,
      seats: [
        { name: options?.playerName ?? "我方", characterId: hero, isAI: false, connected: true, ready: true },
        { name: `${rightDef.cardCode} ${rightDef.nameZh}`, characterId: rightHero, isAI: true, connected: true, ready: true },
        { name: `${leftDef.cardCode} ${leftDef.nameZh}`, characterId: leftHero, isAI: true, connected: true, ready: true },
      ],
    });

    const startRes = engineDispatch(this.state, { type: "start_round", seed, startingBidder: 0 });
    if (startRes.ok) {
      this.state = startRes.state;
      this.emit(startRes.events);
      this.scheduleAI();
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
      case "rematch": {
        const myHero = isPlayableCharacterId(this.state.seats[0].characterId)
          ? this.state.seats[0].characterId
          : "lahire";
        const [rightHero, leftHero] = pickDistinctOpponents(myHero);
        const rightDef = getCharacterDefinition(rightHero);
        const leftDef = getCharacterDefinition(leftHero);
        const r1 = engineDispatch(this.state, { type: "select_character", seat: 1, characterId: rightHero });
        const r2 = r1.ok
          ? engineDispatch(r1.state, { type: "select_character", seat: 2, characterId: leftHero })
          : r1;
        const base = r2.ok ? r2.state : this.state;
        base.seats[1].name = `${rightDef.cardCode} ${rightDef.nameZh}`;
        base.seats[2].name = `${leftDef.cardCode} ${leftDef.nameZh}`;
        result = engineDispatch(base, {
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
    this.emit(result.events);
    this.scheduleAI();
    return { ok: true };
  }

  sandboxRestartRound(): void {
    if (!this.state) return;
    this.clearAiTimer();
    const currentId = this.state.seats[0].characterId;
    const hero: PlayableCharacterId = isPlayableCharacterId(currentId) ? currentId : "lahire";
    void this.connect({ characterId: hero });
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
      this.emit(res.events);
      this.scheduleAI();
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
  }

  private scheduleAI(): void {
    this.clearAiTimer();
    if (this.disposed || !this.state) return;

    const st = this.state;
    if (st.phase === "hero_intro") {
      const pendingAiSeat = ([1, 2] as const).find((s) => !st.introConfirmed[s]);
      if (pendingAiSeat !== undefined) {
        this.aiTimer = setTimeout(() => {
          if (this.disposed || !this.state || this.state.phase !== "hero_intro") return;
          const res = engineDispatch(this.state, { type: "confirm_intro", seat: pendingAiSeat });
          if (res.ok) {
            this.state = res.state;
            this.emit(res.events);
            this.scheduleAI();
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
          const bid = decideBid(view);
          const res = engineDispatch(this.state, { type: "place_bid", seat: pendingAiSeat, bid });
          if (res.ok) {
            this.state = res.state;
            this.emit(res.events);
            this.scheduleAI();
          }
        }, 680);
      }
      return;
    }

    if (st.phase === "doubling" && st.currentSeat !== 0) {
      const seat = st.currentSeat;
      this.aiTimer = setTimeout(() => {
        if (this.disposed || !this.state || this.state.phase !== "doubling" || this.state.currentSeat !== seat) {
          return;
        }
        const view = projectStateForSeat(this.state, seat);
        const factor = decideDouble(view);
        const res = engineDispatch(this.state, { type: "choose_double", seat, factor });
        if (res.ok) {
          this.state = res.state;
          this.emit(res.events);
          this.scheduleAI();
        }
      }, 1050);
      return;
    }

    if (st.phase === "decree_setup" && st.currentSeat !== 0) {
      const seat = st.currentSeat;
      this.aiTimer = setTimeout(() => {
        if (this.disposed || !this.state || this.state.phase !== "decree_setup" || this.state.currentSeat !== seat) {
          return;
        }
        const view = projectStateForSeat(this.state, seat);
        const decreeId = decideCharlesDecree(view);
        const res = engineDispatch(this.state, { type: "choose_decree", seat, decreeId });
        if (res.ok) {
          this.state = res.state;
          this.emit(res.events);
          this.scheduleAI();
        }
      }, 1150);
      return;
    }

    if (st.phase === "trap_setup" && st.currentSeat !== 0) {
      const seat = st.currentSeat;
      this.aiTimer = setTimeout(() => {
        if (this.disposed || !this.state || this.state.phase !== "trap_setup" || this.state.currentSeat !== seat) {
          return;
        }
        const view = projectStateForSeat(this.state, seat);
        const cardIds = decidePallasTraps(view);
        const res = engineDispatch(this.state, { type: "confirm_traps", seat, cardIds });
        if (res.ok) {
          this.state = res.state;
          this.emit(res.events);
          this.scheduleAI();
        }
      }, 1150);
      return;
    }

    if (st.phase === "turn_play" && st.currentSeat !== 0) {
      const seat = st.currentSeat;
      const delay = 1400 + Math.round(Math.random() * 600);
      this.aiTimer = setTimeout(() => {
        if (this.disposed || !this.state || this.state.phase !== "turn_play" || this.state.currentSeat !== seat) {
          return;
        }
        const view = projectStateForSeat(this.state, seat);
        const decision = decideTurnAction(view);
        let res: ReturnType<typeof engineDispatch>;
        if (decision.type === "rachel_draw") {
          res = engineDispatch(this.state, { type: "rachel_draw", seat });
        } else if (decision.type === "rachel_pick") {
          res = engineDispatch(this.state, { type: "rachel_pick", seat, cardIds: decision.cardIds });
        } else if (decision.type === "switch_decree") {
          res = engineDispatch(this.state, { type: "switch_decree", seat, decreeId: decision.decreeId });
        } else if (decision.type === "play_cards") {
          res = engineDispatch(this.state, {
            type: "play_cards",
            seat,
            cardIds: decision.cardIds,
            options: decision.options,
          });
        } else {
          res = engineDispatch(this.state, { type: "pass", seat });
        }
        if (res.ok) {
          this.state = res.state;
          this.emit(res.events);
          this.scheduleAI();
        }
      }, delay);
      return;
    }

    if (st.phase === "pending_resolve" && st.pendingResolve && st.pendingResolve.responderSeat !== 0) {
      const pending = st.pendingResolve;
      const responder = pending.responderSeat;
      const view = projectStateForSeat(st, responder);

      if (pending.kind === "bluff_challenge") {
        const decision = decideBluffChallenge(view);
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
            this.emit(res.events);
            this.scheduleAI();
          }
        }, decision.delayMs);
        return;
      }

      if (pending.kind === "judith_thorn") {
        const decision = decideJudithThorn(view);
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
            this.emit(res.events);
            this.scheduleAI();
          }
        }, decision.delayMs);
        return;
      }

      const decision = decideCaesarReaction(view);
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
          this.emit(res.events);
          this.scheduleAI();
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
      timer: null,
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
