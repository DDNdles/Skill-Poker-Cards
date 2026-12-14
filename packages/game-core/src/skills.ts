import {
  createGeneratedLetterCard,
  isLetterCard,
  nextRandom,
  nextSeat,
  sortCardsDesc,
} from "./cards.js";
import type {
  ArgineMission,
  ArgineMissionKind,
  Card,
  CharacterId,
  Combo,
  GameEvent,
  GameState,
  SeatIndex,
} from "./types.js";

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

const ARGINE_MISSION_KINDS: readonly ArgineMissionKind[] = [
  "specific_single",
  "straight",
  "triple_group",
  "double_straight",
] as const;

export function matchesArgineMission(
  mission: ArgineMission,
  cards: readonly Card[],
  combo: Combo,
): boolean {
  switch (mission.kind) {
    case "specific_single":
      return combo.kind === "single" && cards.length === 1 && cards[0]?.rank === mission.targetRank;
    case "straight":
      return combo.kind === "straight";
    case "triple_group":
      return combo.kind === "triple" || combo.kind === "triple_one" || combo.kind === "triple_pair";
    case "double_straight":
      return combo.kind === "double_straight";
  }
}

export function assignArgineMission(
  state: GameState,
  seatIndex: SeatIndex,
  events: GameEvent[],
): void {
  const seat = state.seats[seatIndex];
  if (seat.skillState.kind !== "argine") return;

  const [nextRng1, roll1] = nextRandom(state.rngState);
  state.rngState = nextRng1;
  const kind = ARGINE_MISSION_KINDS[Math.floor(roll1 * ARGINE_MISSION_KINDS.length)] ?? "triple_group";

  let mission: ArgineMission;
  if (kind === "specific_single") {
    // Pick a rank guaranteed to exist in Argine's opening hand (preferring non-Joker cards)
    const normalCards = seat.hand.filter((c) => c.suit !== "JOKER");
    const uniqueRanks = [...new Set((normalCards.length > 0 ? normalCards : seat.hand).map((c) => c.rank))];
    const [nextRng2, roll2] = nextRandom(state.rngState);
    state.rngState = nextRng2;
    const targetRank = uniqueRanks[Math.floor(roll2 * uniqueRanks.length)] ?? "8";
    mission = {
      kind: "specific_single",
      targetRank,
      label: `打出单张 ${targetRank}`,
    };
  } else if (kind === "straight") {
    mission = { kind: "straight", label: "打出任意顺子" };
  } else if (kind === "double_straight") {
    mission = { kind: "double_straight", label: "打出任意连对" };
  } else {
    mission = { kind: "triple_group", label: "打出三张 / 三带" };
  }

  seat.skillState.mission = mission;
  seat.skillState.awakened = false;
  seat.skillState.chargesLeft = 0;
  seat.skillState.generatedCount = 0;

  events.push({
    type: "ARGINE_MISSION_ASSIGNED",
    seat: seatIndex,
    mission,
  });
}

const argineHooks: CharacterSkillHooks = {
  onGameStart({ state, ownerSeat, events }) {
    const seat = state.seats[ownerSeat];
    if (seat.skillState.kind !== "argine") return;
    if (seat.skillState.mission === null) {
      assignArgineMission(state, ownerSeat, events);
    }
  },

  onAnyPlay({ state, ownerSeat, actorSeat, cards, combo, events }) {
    if (actorSeat !== ownerSeat || !cards || !combo) return;
    const owner = state.seats[ownerSeat];
    if (owner.skillState.kind !== "argine") return;

    if (!owner.skillState.awakened) {
      if (owner.skillState.mission && matchesArgineMission(owner.skillState.mission, cards, combo)) {
        owner.skillState.awakened = true;
        owner.skillState.chargesLeft = owner.skillState.maxCharges;
        events.push({
          type: "ARGINE_AWAKENED",
          seat: ownerSeat,
          mission: owner.skillState.mission,
          chargesLeft: owner.skillState.chargesLeft,
        });
      }
      return;
    }

    if (owner.skillState.chargesLeft <= 0 || owner.hand.length === 0) return;

    const existingLetters = owner.hand.filter(isLetterCard);
    if (existingLetters.length === 0) return;

    const [nextRng, roll] = nextRandom(state.rngState);
    state.rngState = nextRng;
    const picked = existingLetters[Math.floor(roll * existingLetters.length)] ?? existingLetters[0]!;

    state.generatedCardsCount += 1;
    const generatedCard = createGeneratedLetterCard(picked, state.roundNumber, state.generatedCardsCount);
    owner.hand = sortCardsDesc([...owner.hand, generatedCard]);
    owner.skillState.chargesLeft -= 1;
    owner.skillState.generatedCount += 1;

    events.push({
      type: "ARGINE_LETTER_ADDED",
      seat: ownerSeat,
      card: generatedCard,
      chargesLeft: owner.skillState.chargesLeft,
    });
  },
};

const pallasHooks: CharacterSkillHooks = {
  onGameStart({ state, ownerSeat }) {
    const seat = state.seats[ownerSeat];
    if (seat.skillState.kind !== "pallas") return;
    seat.skillState.setupDone = false;
    seat.skillState.trappedCardIds = [];
    seat.skillState.placedCount = 0;
    seat.skillState.triggeredCount = 0;
  },
};

const EMPTY_HOOKS: CharacterSkillHooks = {};

const SKILL_HOOK_REGISTRY: Partial<Record<CharacterId, CharacterSkillHooks>> = {
  lahire: laHireHooks,
  caesar: caesarHooks,
  c_q_argine: argineHooks,
  s_q_pallas: pallasHooks,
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
