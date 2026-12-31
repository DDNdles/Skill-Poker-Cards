import {
  FACE_POINT_MAP,
  createGeneratedLetterCard,
  isLetterCard,
  nextRandom,
  sortCardsDesc,
  stepSeat,
} from "./cards.js";
import { CHARLES_DECREES } from "./characters.js";
import { classifyColorPattern } from "./combos.js";
import {
  areHeroSkillsEnabledForMode,
  type ArgineMission,
  type ArgineMissionKind,
  type Card,
  type CharacterId,
  type CharlesDecreeId,
  type Combo,
  type GameEvent,
  type GameState,
  type SeatIndex,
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

/**
 * Checks whether Alexandre's played combo triggers 【圣数斩墩】:
 * 1) Face-value sum is a multiple of 3 (A=1, 2=2, 3..10=face, J=11, Q=12, K=13; no Jokers), OR
 * 2) Legal combo containing at least one "8".
 */
export function checkAlexandreSacredCut(cards: readonly Card[]): "sum_mult3" | "contains8" | null {
  if (cards.length === 0) return null;
  if (cards.some((c) => c.unoAction !== undefined)) return null;
  let hasJoker = false;
  let sum = 0;
  let hasEight = false;
  for (const c of cards) {
    if (c.rank === "8") hasEight = true;
    const pts = FACE_POINT_MAP[c.rank];
    if (pts === undefined) {
      hasJoker = true;
    } else {
      sum += pts;
    }
  }
  if (!hasJoker && sum > 0 && sum % 3 === 0) return "sum_mult3";
  if (hasEight) return "contains8";
  return null;
}

/**
 * Assigns 3 distinct random decrees from CHARLES_DECREES for Charles to choose from at opening.
 */
/**
 * Finds a strictly monotonic sequence number for generated cards so Rachel's unpicked draftPool IDs
 * can NEVER collide with subsequent Argine or Judith generated card IDs.
 */
export function nextAvailableGenSeq(state: GameState): number {
  let maxSeq = state.generatedCardsCount;
  const check = (cards: readonly Card[]): void => {
    for (const c of cards) {
      if (!c.isGenerated) continue;
      const parts = c.id.split("-");
      const seq = Number(parts[2]);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  };
  for (const s of state.seats) {
    check(s.hand);
    if (s.skillState.kind === "rachel") check(s.skillState.draftPool);
  }
  check(state.tableCards);
  check(state.discardPile);
  check(state.lastBeatenCards);
  if (state.doubleReceive?.firstPlayCards) check(state.doubleReceive.firstPlayCards);
  return maxSeq + 1;
}

export function assignCharlesOfferedDecrees(state: GameState, seatIndex: SeatIndex): void {
  const seat = state.seats[seatIndex];
  if (seat.skillState.kind !== "charles") return;

  const pool: CharlesDecreeId[] = CHARLES_DECREES.map((d) => d.id);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const [nextRng, roll] = nextRandom(state.rngState);
    state.rngState = nextRng;
    const j = Math.floor(roll * (i + 1));
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }

  seat.skillState.offeredDecrees = pool.slice(0, 3);
  seat.skillState.setupDone = false;
  seat.skillState.chosenDecree = null;
  seat.skillState.switchesLeft = seat.skillState.maxSwitches;
}

const laHireHooks: CharacterSkillHooks = {
  onGameStart({ state, ownerSeat }) {
    const seat = state.seats[ownerSeat];
    if (seat.skillState.kind !== "lahire") return;
    seat.skillState.progress = 0;
    seat.skillState.threshold = state.landlordSeat === ownerSeat ? 10 : 13;
    seat.skillState.awakened = false;
  },

  onAnyPlay({ state, ownerSeat, actorSeat, cards, combo, events }) {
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

    // Trigger double-receive on first non-locked-out seat (respecting turnDirection!) whenever awakened La Hire plays
    // Guard against overwriting an in-progress double-receive when another awakened La Hire is mid-double-receive (1/2)!
    const midDoubleReceive =
      state.doubleReceive !== null &&
      state.doubleReceive.targetSeat === ownerSeat &&
      state.doubleReceive.completed === 1;
    if (
      actorSeat === ownerSeat &&
      owner.skillState.awakened &&
      combo &&
      !midDoubleReceive &&
      state.seats[actorSeat].hand.length > 0
    ) {
      let targetSeat = stepSeat(ownerSeat, state.turnDirection);
      if (state.tableRuleState.lockedOutSeats.includes(targetSeat)) {
        const nextAfter = stepSeat(targetSeat, state.turnDirection);
        if (nextAfter !== ownerSeat && !state.tableRuleState.lockedOutSeats.includes(nextAfter)) {
          targetSeat = nextAfter;
        }
      }
      if (!state.tableRuleState.lockedOutSeats.includes(targetSeat) && targetSeat !== ownerSeat) {
        const effectiveBaseCombo = state.tableCombo ?? combo;
        state.doubleReceive = {
          sourceSeat: ownerSeat,
          targetSeat,
          required: 2,
          completed: 0,
          disruptedByCaesar: false,
          baseCombo: { ...effectiveBaseCombo },
          firstPlayCards: null,
          firstPlayCombo: null,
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

export function matchesArgineMission(
  mission: ArgineMission,
  cards: readonly Card[],
  combo: Combo,
): boolean {
  switch (mission.kind) {
    case "specific_single":
      return combo.kind === "single" && cards.length === 1 && cards[0]?.rank === mission.targetRank;
    case "pair":
      return combo.kind === "pair";
    case "straight":
      return combo.kind === "straight";
    case "triple_group":
      return combo.kind === "triple" || combo.kind === "triple_one" || combo.kind === "triple_pair";
    case "double_straight":
      return combo.kind === "double_straight";
  }
}

function detectArgineHandMissionKinds(hand: readonly Card[]): ArgineMissionKind[] {
  const rankCounts = new Map<number, number>();
  for (const c of hand) {
    rankCounts.set(c.rankValue, (rankCounts.get(c.rankValue) ?? 0) + 1);
  }

  const eligible: ArgineMissionKind[] = [];

  // Check straight (5+ consecutive ranks in 3..A)
  let run = 0;
  let hasStraight = false;
  for (let r = 3; r <= 14; r += 1) {
    if ((rankCounts.get(r) ?? 0) >= 1) {
      run += 1;
      if (run >= 5) {
        hasStraight = true;
        break;
      }
    } else {
      run = 0;
    }
  }
  if (hasStraight) eligible.push("straight");

  // Check double_straight (3+ consecutive pairs in 3..A)
  let pairRun = 0;
  let hasDoubleStraight = false;
  for (let r = 3; r <= 14; r += 1) {
    if ((rankCounts.get(r) ?? 0) >= 2) {
      pairRun += 1;
      if (pairRun >= 3) {
        hasDoubleStraight = true;
        break;
      }
    } else {
      pairRun = 0;
    }
  }
  if (hasDoubleStraight) eligible.push("double_straight");

  // Check triple (any rank 3..2 with count >= 3)
  let hasTriple = false;
  let hasPair = false;
  for (let r = 3; r <= 15; r += 1) {
    const cnt = rankCounts.get(r) ?? 0;
    if (cnt >= 3) hasTriple = true;
    if (cnt >= 2) hasPair = true;
  }
  if (hasTriple) eligible.push("triple_group");
  if (hasPair) eligible.push("pair");

  // Always allow a specific single card actually held in hand
  if (hand.length > 0) {
    eligible.push("specific_single");
  }

  return eligible;
}

export function assignArgineMission(
  state: GameState,
  seatIndex: SeatIndex,
  events: GameEvent[],
): void {
  const seat = state.seats[seatIndex];
  if (seat.skillState.kind !== "argine") return;

  const eligibleKinds = detectArgineHandMissionKinds(seat.hand);
  const [nextRng1, roll1] = nextRandom(state.rngState);
  state.rngState = nextRng1;
  const kind = eligibleKinds[Math.floor(roll1 * eligibleKinds.length)] ?? "specific_single";

  let mission: ArgineMission;
  if (kind === "specific_single") {
    const normalCards = seat.hand.filter((c) => c.suit !== "JOKER");
    const pool = normalCards.length > 0 ? normalCards : seat.hand;
    const counts = new Map<Card["rank"], number>();
    for (const c of pool) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
    const soloRanks = [...counts.entries()].filter(([, cnt]) => cnt === 1).map(([rank]) => rank);
    const uniqueRanks = soloRanks.length > 0 ? soloRanks : [...counts.keys()];
    const [nextRng2, roll2] = nextRandom(state.rngState);
    state.rngState = nextRng2;
    const targetRank = uniqueRanks[Math.floor(roll2 * uniqueRanks.length)] ?? pool[0]?.rank ?? "8";
    mission = {
      kind: "specific_single",
      targetRank,
      label: `打出单张 ${targetRank}`,
    };
  } else if (kind === "pair") {
    mission = { kind: "pair", label: "打出任意对子" };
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

    const seq = nextAvailableGenSeq(state);
    state.generatedCardsCount += 1;
    const generatedCard = createGeneratedLetterCard(picked, state.roundNumber, seq);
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

const charlesHooks: CharacterSkillHooks = {
  onGameStart({ state, ownerSeat }) {
    assignCharlesOfferedDecrees(state, ownerSeat);
  },
};

const lancelotHooks: CharacterSkillHooks = {
  onGameStart({ state, ownerSeat }) {
    const seat = state.seats[ownerSeat];
    if (seat.skillState.kind !== "lancelot") return;
    seat.skillState.seenRed = false;
    seat.skillState.seenBlack = false;
    seat.skillState.seenMixed = false;
    seat.skillState.awakened = false;
  },

  onAnyPlay({ state, ownerSeat, actorSeat, cards, combo, events }) {
    if (actorSeat !== ownerSeat || !cards || cards.length === 0 || !combo) return;
    const owner = state.seats[ownerSeat];
    if (owner.skillState.kind !== "lancelot") return;

    const pattern = classifyColorPattern(cards);
    if (!owner.skillState.awakened) {
      for (const c of cards) {
        if (c.isRed) owner.skillState.seenRed = true;
        else owner.skillState.seenBlack = true;
      }
      if (pattern === "mixed") owner.skillState.seenMixed = true;

      if (owner.skillState.seenRed && owner.skillState.seenBlack) {
        owner.skillState.awakened = true;
        events.push({
          type: "LANCELOT_AWAKENED",
          seat: ownerSeat,
        });
      }
    }

    const midDoubleReceive =
      state.doubleReceive !== null &&
      state.doubleReceive.targetSeat === ownerSeat &&
      state.doubleReceive.completed === 1;
    if (
      owner.skillState.awakened &&
      owner.hand.length > 0 &&
      combo.bombTier === 0 &&
      !midDoubleReceive
    ) {
      const effectiveCards = state.tableCards.length > 0 ? state.tableCards : cards;
      const lockPattern = classifyColorPattern(effectiveCards);
      state.tableRuleState.lockedColorPattern = lockPattern;
      events.push({
        type: "LANCELOT_COLOR_LOCKED",
        seat: ownerSeat,
        pattern: lockPattern,
      });
    }
  },
};

const EMPTY_HOOKS: CharacterSkillHooks = {};

const SKILL_HOOK_REGISTRY: Partial<Record<CharacterId, CharacterSkillHooks>> = {
  lahire: laHireHooks,
  caesar: caesarHooks,
  c_q_argine: argineHooks,
  s_q_pallas: pallasHooks,
  c_j_lancelot: lancelotHooks,
  h_k_charles: charlesHooks,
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
  if (!areHeroSkillsEnabledForMode(state.config.ruleMode)) return;
  const order: SeatIndex[] = [0, 1, 2];
  for (const ownerSeat of order) {
    const seat = state.seats[ownerSeat];
    const hooks = getSkillHooks(seat.characterId);
    const fn = hooks[hook];
    if (!fn) continue;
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
