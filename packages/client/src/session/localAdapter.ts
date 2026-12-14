import {
  CHARACTER_REGISTRY,
  createGameState,
  decideBid,
  decideCaesarReaction,
  decideTurnAction,
  dispatch as engineDispatch,
  getCharacterDefinition,
  projectStateForSeat,
  type CharacterId,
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

const COURT_SUPPORT_POOL: readonly CharacterId[] = CHARACTER_REGISTRY.filter((c) => !c.playable).map(
  (c) => c.id,
);

/**
 * Out-of-the-box local singleplayer adapter running `@skill-poker/game-core` directly in browser
 * with non-cheating heuristic AI opponents (strictly fed `projectStateForSeat`).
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
    const counterpart: PlayableCharacterId = hero === "lahire" ? "caesar" : "lahire";
    const supportChar =
      COURT_SUPPORT_POOL[Math.floor(Math.random() * COURT_SUPPORT_POOL.length)] ?? "h_q_judith";

    const rightDef = getCharacterDefinition(counterpart);
    const leftDef = getCharacterDefinition(supportChar);

    const seed = options?.seed ?? ((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
    this.state = createGameState({
      seed,
      seats: [
        { name: options?.playerName ?? "我方", characterId: hero, isAI: false, connected: true, ready: true },
        { name: `${rightDef.cardCode} ${rightDef.nameZh}`, characterId: counterpart, isAI: true, connected: true, ready: true },
        { name: `${leftDef.cardCode} ${leftDef.nameZh}`, characterId: supportChar, isAI: true, connected: true, ready: true },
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
        // Keep counterpart hero on right opponent seat so both skills are always showcased
        const counterpart: PlayableCharacterId = action.characterId === "lahire" ? "caesar" : "lahire";
        const rightDef = getCharacterDefinition(counterpart);
        const res2 = engineDispatch(res1.state, {
          type: "select_character",
          seat: 1,
          characterId: counterpart,
        });
        result = res2;
        if (result.ok) {
          result.state.seats[1].name = `${rightDef.cardCode} ${rightDef.nameZh}`;
        }
        break;
      }
      case "place_bid":
        result = engineDispatch(this.state, { type: "place_bid", seat: 0, bid: action.bid });
        break;
      case "confirm_landlord":
        result = engineDispatch(this.state, { type: "confirm_landlord", seat: 0 });
        break;
      case "play_cards":
        result = engineDispatch(this.state, {
          type: "play_cards",
          seat: 0,
          cardIds: action.cardIds,
        });
        break;
      case "pass":
        result = engineDispatch(this.state, { type: "pass", seat: 0 });
        break;
      case "caesar_cut":
        result = engineDispatch(this.state, {
          type: "caesar_cut",
          seat: 0,
          removeCardIds: action.removeCardIds,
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
        // Rotate support AI court character on rematch
        const nextSupport =
          COURT_SUPPORT_POOL[Math.floor(Math.random() * COURT_SUPPORT_POOL.length)] ?? "c_j_lancelot";
        const leftDef = getCharacterDefinition(nextSupport);
        const withNewLeft = engineDispatch(this.state, {
          type: "select_character",
          seat: 2,
          characterId: nextSupport,
        });
        const base = withNewLeft.ok ? withNewLeft.state : this.state;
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

  /**
   * Sandbox-only (?sandbox=1) helper to restart a round immediately without touching official gameplay paths.
   */
  sandboxRestartRound(): void {
    if (!this.state) return;
    this.clearAiTimer();
    const hero: PlayableCharacterId =
      this.state.seats[0].characterId === "caesar" ? "caesar" : "lahire";
    void this.connect({ characterId: hero });
  }

  /**
   * Sandbox-only (?sandbox=1) helper to stage an opponent bomb so Caesar cutting can be inspected instantly.
   */
  sandboxTriggerDemoBomb(): void {
    if (!this.state || this.state.phase !== "turn_play") return;
    const bombIds = ["S-K", "H-K", "D-K", "C-K"];
    // Put 4 Kings into seat 1's hand by swapping with whatever cards they hold, conserving all 54 cards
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
    if (st.phase === "bidding" && st.currentSeat !== 0) {
      const seat = st.currentSeat;
      this.aiTimer = setTimeout(() => {
        if (this.disposed || !this.state || this.state.phase !== "bidding") return;
        const view = projectStateForSeat(this.state, seat);
        const bid = decideBid(view);
        const res = engineDispatch(this.state, { type: "place_bid", seat, bid });
        if (res.ok) {
          this.state = res.state;
          this.emit(res.events);
          this.scheduleAI();
        }
      }, 580);
      return;
    }

    if (st.phase === "turn_play" && st.currentSeat !== 0) {
      const seat = st.currentSeat;
      const delay = 650 + Math.round(Math.random() * 320);
      this.aiTimer = setTimeout(() => {
        if (this.disposed || !this.state || this.state.phase !== "turn_play" || this.state.currentSeat !== seat) {
          return;
        }
        const view = projectStateForSeat(this.state, seat);
        const decision = decideTurnAction(view);
        const res =
          decision.type === "play_cards"
            ? engineDispatch(this.state, { type: "play_cards", seat, cardIds: decision.cardIds })
            : engineDispatch(this.state, { type: "pass", seat });
        if (res.ok) {
          this.state = res.state;
          this.emit(res.events);
          this.scheduleAI();
        }
      }, delay);
      return;
    }

    if (st.phase === "pending_resolve" && st.pendingResolve && st.pendingResolve.responderSeat !== 0) {
      const responder = st.pendingResolve.responderSeat;
      const view = projectStateForSeat(st, responder);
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
      // Singleplayer relaxes human countdown pressure per specification
      timer: null,
    };
  }

  private emit(events: readonly GameEvent[]): void {
    if (!this.state) return;
    const snapshot = projectStateForSeat(this.state, 0);
    const roomInfo = this.buildRoomInfo();
    for (const listener of this.listeners) {
      if (events.length > 0) {
        listener.onEvents(events);
      }
      listener.onSnapshot(snapshot, roomInfo);
    }
  }
}
