import { nextSeat } from "./cards.js";
import type { Card, CharacterId, Combo, GameEvent, GameState, SeatIndex } from "./types.js";

export type SkillHookName =
  | "onGameStart"
  | "onTurn"
  | "onLead"
  | "onBeat"
  | "onBeaten"
  | "onPass"
  | "onAnyPlay";

export interface SkillHookContext {
  readonly state: GameState;
  readonly ownerSeat: SeatIndex;
  readonly actorSeat: SeatIndex;
  readonly cards?: readonly Card[];
  readonly combo?: Combo;
  readonly events: GameEvent[];
}

export interface CharacterSkillHooks {
  onGameStart?(ctx: SkillHookContext): void;
  onTurn?(ctx: SkillHookContext): void;
  onLead?(ctx: SkillHookContext): void;
  onBeat?(ctx: SkillHookContext): void;
  onBeaten?(ctx: SkillHookContext): void;
  onPass?(ctx: SkillHookContext): void;
  onAnyPlay?(ctx: SkillHookContext): void;
}

const laHireHooks: CharacterSkillHooks = {
  onGameStart({ state, ownerSeat }) {
    const seat = state.seats[ownerSeat];
    if (seat.skillState.kind !== "lahire") return;
    seat.skillState.progress = 0;
    seat.skillState.threshold = state.landlordSeat === ownerSeat ? 10 : 13;
    seat.skillState.awakened = false;
  },

  onAnyPlay({ state, ownerSeat, actorSeat, cards, events }) {
    const owner = state.seats[ownerSeat];
    if (owner.skillState.kind !== "lahire" || !cards || cards.length === 0) return;

    const ownerIsLandlord = state.landlordSeat === ownerSeat;
    const actorIsLandlord = state.landlordSeat === actorSeat;
    const countsForOwner = ownerIsLandlord ? actorSeat === ownerSeat : !actorIsLandlord;

    if (countsForOwner) {
      owner.skillState.progress += cards.length;
      if (!owner.skillState.awakened && owner.skillState.progress >= owner.skillState.threshold) {
        owner.skillState.awakened = true;
        events.push({
          type: "LA_HIRE_AWAKENED",
          seat: ownerSeat,
          progress: owner.skillState.progress,
          threshold: owner.skillState.threshold,
        });
      }
    }

    // Trigger double-receive on immediate next seat whenever awakened La Hire plays (unless round ends immediately)
    if (
      actorSeat === ownerSeat &&
      owner.skillState.awakened &&
      state.seats[actorSeat].hand.length > 0
    ) {
      const targetSeat = nextSeat(ownerSeat);
      state.doubleReceive = {
        sourceSeat: ownerSeat,
        targetSeat,
        required: 2,
        completed: 0,
        disruptedByCaesar: false,
      };
      events.push({
        type: "DOUBLE_RECEIVE_UPDATED",
        status: "activated",
        sourceSeat: ownerSeat,
        targetSeat,
        completed: 0,
        required: 2,
      });
    }
  },
};

const caesarHooks: CharacterSkillHooks = {
  onGameStart({ state, ownerSeat }) {
    const seat = state.seats[ownerSeat];
    if (seat.skillState.kind !== "caesar") return;
    seat.skillState.charges = seat.skillState.maxCharges;
    seat.skillState.quota = seat.skillState.maxQuota;
  },
};

const EMPTY_HOOKS: CharacterSkillHooks = {};

const SKILL_HOOK_REGISTRY: Partial<Record<CharacterId, CharacterSkillHooks>> = {
  lahire: laHireHooks,
  caesar: caesarHooks,
};

export function getSkillHooks(characterId: CharacterId): CharacterSkillHooks {
  return SKILL_HOOK_REGISTRY[characterId] ?? EMPTY_HOOKS;
}

export function triggerSkillHook(
  state: GameState,
  hook: SkillHookName,
  actorSeat: SeatIndex,
  events: GameEvent[],
  extra?: { readonly cards?: readonly Card[]; readonly combo?: Combo },
): void {
  const order: SeatIndex[] = [0, 1, 2];
  for (const ownerSeat of order) {
    const seat = state.seats[ownerSeat];
    const hooks = getSkillHooks(seat.characterId);
    const fn = hooks[hook];
    if (!fn) continue;
    // Seat-local hooks (`onTurn`, `onLead`, `onBeat`, `onPass`) run only for actorSeat,
    // `onBeaten` runs for the beaten player (`lastPlaySeat`),
    // while `onGameStart` and `onAnyPlay` run for all 3 seats.
    if (
      (hook === "onTurn" || hook === "onLead" || hook === "onBeat" || hook === "onPass") &&
      ownerSeat !== actorSeat
    ) {
      continue;
    }
    if (hook === "onBeaten" && ownerSeat !== actorSeat) {
      continue;
    }
    fn({
      state,
      ownerSeat,
      actorSeat,
      cards: extra?.cards,
      combo: extra?.combo,
      events,
    });
  }
}
