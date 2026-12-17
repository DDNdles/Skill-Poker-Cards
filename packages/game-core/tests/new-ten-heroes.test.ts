import { describe, expect, it } from "vitest";
import {
  analyzeCombo,
  ClientMessageSchemas,
  createGameState,
  decideOgierInstantRevolution,
  decideRachelPick,
  decideTurnAction,
  dispatch,
  GameCommandSchema,
  getCardById,
  getCharacterAIPolicy,
  PLAYABLE_CHARACTER_IDS,
  projectStateForSeat,
  sanitizeEventsForSeat,
  verifyDeckConservation,
} from "../src/index.js";
import type { Card, CharacterId, GameState, SeatIndex } from "../src/index.js";

function cards(...ids: string[]): Card[] {
  return ids.map((id) => {
    const c = getCardById(id);
    if (!c) throw new Error(`Unknown card id: ${id}`);
    return c;
  });
}

function setupPlay(opts: {
  landlordSeat: SeatIndex;
  characters: [CharacterId, CharacterId, CharacterId];
  hands: [string[], string[], string[]];
  currentSeat?: SeatIndex;
  seed?: number;
}): GameState {
  const seed = opts.seed ?? 42;
  const base = createGameState({
    seed,
    seats: [
      { characterId: opts.characters[0], isAI: false },
      { characterId: opts.characters[1], isAI: true },
      { characterId: opts.characters[2], isAI: true },
    ],
  });
  let r = dispatch(base, { type: "start_round", seed, startingBidder: opts.landlordSeat, skipDraft: true });
  expect(r.ok).toBe(true);
  for (const s of [0, 1, 2] as const) {
    r = dispatch(r.state, { type: "confirm_intro", seat: s });
    expect(r.ok).toBe(true);
  }
  for (const s of [0, 1, 2] as const) {
    r = dispatch(r.state, { type: "place_bid", seat: s, bid: s === opts.landlordSeat ? 6 : 0 });
    expect(r.ok).toBe(true);
  }
  r = dispatch(r.state, { type: "confirm_landlord" });
  expect(r.ok).toBe(true);
  while (r.state.phase === "doubling") {
    r = dispatch(r.state, { type: "choose_double", seat: r.state.currentSeat, factor: 1 });
    expect(r.ok).toBe(true);
  }
  while (r.state.phase === "decree_setup") {
    const s = r.state.seats[r.state.currentSeat];
    const dec = s.skillState.kind === "charles" ? s.skillState.offeredDecrees[0]! : "short_straight";
    r = dispatch(r.state, { type: "choose_decree", seat: r.state.currentSeat, decreeId: dec });
    expect(r.ok).toBe(true);
  }
  while (r.state.phase === "trap_setup") {
    r = dispatch(r.state, { type: "confirm_traps", seat: r.state.currentSeat, cardIds: [] });
    expect(r.ok).toBe(true);
  }

  const state = r.state;
  const used = new Set<string>([...opts.hands[0], ...opts.hands[1], ...opts.hands[2]]);
  const allCards = [...state.seats[0].hand, ...state.seats[1].hand, ...state.seats[2].hand];
  state.seats[0].hand = cards(...opts.hands[0]);
  state.seats[1].hand = cards(...opts.hands[1]);
  state.seats[2].hand = cards(...opts.hands[2]);
  state.bottomCards = [];
  state.tableCards = [];
  state.tableCombo = null;
  state.discardPile = allCards.filter((c) => !used.has(c.id));
  state.currentSeat = opts.currentSeat ?? opts.landlordSeat;
  expect(verifyDeckConservation(state)).toEqual({ ok: true });
  return state;
}

describe("10 new Paris-pattern character skills", () => {
  it("#1 Ogier (♠J): toggles global revolution across tricks while keeping Jokers on top", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["lahire", "s_j_ogier", "s_k_david"],
      hands: [
        ["S-2", "H-4", "H-A"],
        ["S-3", "H-5", "JOKER-BLACK"],
        ["D-3", "D-K", "JOKER-RED", "C-9"],
      ],
    });
    // Seat 0 leads single S-2
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-2"] });
    expect(r.ok).toBe(true);

    // Seat 1 (Ogier) plays H-5 WITH ogierRevolution -> 5 beats 2 under reversed ranking!
    r = dispatch(r.state, {
      type: "play_cards",
      seat: 1,
      cardIds: ["H-5"],
      options: { ogierRevolution: true },
    });
    expect(r.ok).toBe(true);
    expect(r.state.tableRuleState.revolutionActive).toBe(true);
    expect(r.events.some((e) => e.type === "OGIER_REVOLUTION_TRIGGERED" && e.active)).toBe(true);

    // Under revolution, D-K CANNOT beat H-5!
    const badK = dispatch(r.state, { type: "play_cards", seat: 2, cardIds: ["D-K"] });
    expect(badK.ok).toBe(false);

    // D-3 beats H-5 under revolution!
    r = dispatch(r.state, { type: "play_cards", seat: 2, cardIds: ["D-3"] });
    expect(r.ok).toBe(true);

    // Seat 0 passes, Seat 1 passes -> trick clears to Seat 2, AND global revolution PERSISTS!
    r = dispatch(r.state, { type: "pass", seat: 0 });
    r = dispatch(r.state, { type: "pass", seat: 1 });
    expect(r.state.tableCombo).toBeNull();
    expect(r.state.tableRuleState.revolutionActive).toBe(true);

    // Next trick: Seat 2 leads D-K, Seat 0 beats with H-4 (4 > K under global revolution)!
    r = dispatch(r.state, { type: "play_cards", seat: 2, cardIds: ["D-K"] });
    expect(r.ok).toBe(true);
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["H-4"] });
    expect(r.ok).toBe(true);

    // Seat 1 (Ogier) beats with JOKER-BLACK (Jokers stay on top!)
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["JOKER-BLACK"] });
    expect(r.ok).toBe(true);
    // Seat 2 beats BJ with RJ
    r = dispatch(r.state, { type: "play_cards", seat: 2, cardIds: ["JOKER-RED"] });
    expect(r.ok).toBe(true);
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });
  });

  it("#4 Lancelot (♣J): passive unlimited awakening after playing both red and black cards, then enforces matching color pattern", () => {
    // Subcase A: single mixed pair (♥3 + ♠3) awakens immediately!
    const instantState = setupPlay({
      landlordSeat: 0,
      characters: ["c_j_lancelot", "lahire", "s_k_david"],
      hands: [
        ["H-3", "S-3", "C-2"],
        ["H-9", "D-9", "S-8", "H-8"],
        ["C-K", "D-K", "S-A"],
      ],
    });
    const instRes = dispatch(instantState, { type: "play_cards", seat: 0, cardIds: ["H-3", "S-3"] });
    expect(instRes.ok).toBe(true);
    expect(instRes.events.some((e) => e.type === "LANCELOT_AWAKENED" && e.seat === 0)).toBe(true);
    expect(instRes.state.seats[0].skillState).toMatchObject({ seenBlack: true, seenRed: true, awakened: true });
    expect(instRes.state.tableRuleState.lockedColorPattern).toBe("mixed");

    // Subcase B: separate black single then red single awakens on the 2nd hand!
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["c_j_lancelot", "lahire", "s_k_david"],
      hands: [
        // black single S-3, red single H-4, mixed pair S-5+H-5, red pair H-7+D-7, single C-2
        ["S-3", "H-4", "S-5", "H-5", "H-7", "D-7", "C-2"],
        // Seat 1 has mixed pair S-8+H-8, all-red pair H-9+D-9, all-black pair S-9+C-9, bomb 4444
        ["S-8", "H-8", "H-9", "D-9", "S-9", "C-9", "S-4", "H-4", "D-4", "C-4"].filter((x) => x !== "H-4"),
        ["C-K", "D-K", "S-A"],
      ],
    });

    // Not awakened initially
    expect(state.seats[0].skillState).toMatchObject({
      kind: "lancelot",
      seenBlack: false,
      seenRed: false,
      awakened: false,
    });

    // 1. Play black single S-3 -> seenBlack = true, NOT awakened yet
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    expect(r.ok).toBe(true);
    expect(r.state.seats[0].skillState).toMatchObject({ seenBlack: true, seenRed: false, awakened: false });
    expect(r.state.tableRuleState.lockedColorPattern).toBeNull();
    r = dispatch(r.state, { type: "pass", seat: 1 });
    r = dispatch(r.state, { type: "pass", seat: 2 });

    // 2. Play red single H-4 -> seenRed = true -> AWAKENS immediately & locks "all_red"!
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["H-4"] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "LANCELOT_AWAKENED" && e.seat === 0)).toBe(true);
    expect(r.state.seats[0].skillState).toMatchObject({ seenBlack: true, seenRed: true, awakened: true });
    expect(r.state.tableRuleState.lockedColorPattern).toBe("all_red");
    r = dispatch(r.state, { type: "pass", seat: 1 });
    r = dispatch(r.state, { type: "pass", seat: 2 });

    // 3. Play mixed pair S-5 + H-5 -> locks pattern = "mixed"!
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-5", "H-5"] });
    expect(r.ok).toBe(true);
    expect(r.state.tableRuleState.lockedColorPattern).toBe("mixed");

    // Seat 1 tries all-red pair H-9+D-9 against mixed lock -> REJECTED!
    const badRedPair = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["H-9", "D-9"] });
    expect(badRedPair.ok).toBe(false);
    expect(badRedPair.error?.code).toBe("LOCKED_COLOR_VIOLATION");

    // Seat 1 plays mixed pair S-8+H-8 -> ACCEPTED!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["S-8", "H-8"] });
    expect(r.ok).toBe(true);

    // Clear trick back to Seat 0 and test all_black single lock!
    r = dispatch(r.state, { type: "pass", seat: 2 });
    r = dispatch(r.state, { type: "pass", seat: 0 });
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["S-4"] });
    r = dispatch(r.state, { type: "pass", seat: 2 });
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["C-2"] });
    expect(r.ok).toBe(true);
    expect(r.state.tableRuleState.lockedColorPattern).toBe("all_black");
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });
  });

  it("#5 Alexandre (♣K): triggers sacred trick clear on face-sum multiple of 3 or any combo containing 8, and forbids single on immediate follow-up lead", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["c_k_alexandre", "lahire", "s_k_david"],
      hands: [
        // single 6 (sum=6 % 3 === 0!), pair 88 (contains8), pair 99, single 4
        ["S-6", "S-8", "H-8", "S-9", "H-9", "S-4"],
        ["S-A", "H-A"],
        ["D-A", "C-A"],
      ],
    });

    // Play S-6 (sum=6, multiple of 3!) -> immediately clears trick & keeps turn at seat 0!
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-6"] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "ALEXANDRE_TRICK_CLEARED" && e.reason === "sum_mult3")).toBe(true);
    expect(r.state.currentSeat).toBe(0);
    expect(r.state.tableCombo).toBeNull();

    // Double-edged constraint: cannot lead single S-4 while pair 88 / 99 exists!
    const badSingle = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-4"] });
    expect(badSingle.ok).toBe(false);
    expect(badSingle.error?.code).toBe("ALEXANDRE_NO_SINGLE_LEAD");

    // Lead pair 88 (contains8) -> triggers second (final) sacred clear!
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-8", "H-8"] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "ALEXANDRE_TRICK_CLEARED" && e.reason === "contains8")).toBe(true);
    expect(r.state.currentSeat).toBe(0);
    expect(r.state.seats[0].skillState).toMatchObject({ kind: "alexandre", triggersLeft: 0, maxTriggers: 2 });

    // Third qualifying play (pair 99, sum=18 % 3 === 0) must NOT clear trick because maxTriggers is 2!
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-9", "H-9"] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "ALEXANDRE_TRICK_CLEARED")).toBe(false);
    expect(r.state.currentSeat).toBe(1);
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });
  });

  it("#7 Rachel (♦Q): lead-only draw of 3 generated cards, picks 1-3 cards (anti-cheat hidden from others), and forces playing all picked cards that turn", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["d_q_rachel", "lahire", "s_k_david"],
      hands: [
        ["S-3", "H-4", "D-5", "C-6", "S-9", "H-K"],
        ["S-A", "H-A"],
        ["D-A", "C-A"],
      ],
    });

    // Lead draw generates 3 preview cards
    let r = dispatch(state, { type: "rachel_draw", seat: 0 });
    expect(r.ok).toBe(true);
    expect(r.state.seats[0].skillState.kind).toBe("rachel");
    const pool = r.state.seats[0].skillState.kind === "rachel" ? r.state.seats[0].skillState.draftPool : [];
    expect(pool).toHaveLength(3);

    // Anti-cheat: seat 1 cannot see Rachel's draftPool
    const view1 = projectStateForSeat(r.state, 1);
    expect(view1.seats[0].skillState.kind === "rachel" && view1.seats[0].skillState.draftPool).toEqual([]);
    expect(sanitizeEventsForSeat(r.events, 1).find((e) => e.type === "RACHEL_DRAWN")).toMatchObject({
      cards: null,
    });

    // Cannot play cards before picking
    const playBeforePick = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    expect(playBeforePick.ok).toBe(false);
    expect(playBeforePick.error?.code).toBe("RACHEL_MUST_PICK");

    // Pick 1 card (always guaranteed playable as lead)
    const pickedId = pool[0]!.id;
    r = dispatch(r.state, { type: "rachel_pick", seat: 0, cardIds: [pickedId] });
    expect(r.ok).toBe(true);
    expect(r.state.generatedCardsCount).toBe(1);
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });

    // Trying to lead S-3 WITHOUT the picked card -> rejected!
    const missingPicked = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    expect(missingPicked.ok).toBe(false);
    expect(missingPicked.error?.code).toBe("RACHEL_MUST_PLAY_PICKED");

    // Playing the picked card clears mandatoryCardIds and succeeds!
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: [pickedId] });
    expect(r.ok).toBe(true);
    expect(r.state.seats[0].skillState).toMatchObject({ kind: "rachel", mandatoryCardIds: [], charges: 1 });
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });
  });

  it("#7b Rachel (♦Q): can pick 0 cards (decline all 3 conjured cards) and play normally from hand", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["d_q_rachel", "lahire", "s_k_david"],
      hands: [
        ["S-3", "H-3", "D-3", "C-3", "S-K", "H-K"],
        ["S-A", "H-A"],
        ["D-A", "C-A"],
      ],
    });

    // Schemas must accept empty cardIds array for rachel_pick
    expect(GameCommandSchema.safeParse({ type: "rachel_pick", seat: 0, cardIds: [] }).success).toBe(true);
    expect(ClientMessageSchemas.rachel_pick.safeParse({ cardIds: [] }).success).toBe(true);

    let r = dispatch(state, { type: "rachel_draw", seat: 0 });
    expect(r.ok).toBe(true);
    expect(r.state.seats[0].skillState.kind === "rachel" && r.state.seats[0].skillState.draftPool).toHaveLength(3);

    // Pick 0 cards (decline all)
    const handCountBefore = r.state.seats[0].hand.length;
    r = dispatch(r.state, { type: "rachel_pick", seat: 0, cardIds: [] });
    expect(r.ok).toBe(true);
    expect(r.state.seats[0].hand).toHaveLength(handCountBefore);
    expect(r.state.generatedCardsCount).toBe(0);
    expect(r.state.seats[0].skillState).toMatchObject({
      kind: "rachel",
      charges: 1,
      draftPool: [],
      mandatoryCardIds: [],
    });
    expect(r.events.find((e) => e.type === "RACHEL_PICKED")).toMatchObject({
      type: "RACHEL_PICKED",
      seat: 0,
      pickedCount: 0,
      cards: [],
    });
    expect(sanitizeEventsForSeat(r.events, 1).find((e) => e.type === "RACHEL_PICKED")).toMatchObject({
      pickedCount: 0,
      cards: null,
    });
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });

    // Rachel can now freely lead any normal hand combo without mandatory cards
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-K", "H-K"] });
    expect(r.ok).toBe(true);
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });

    // AI decideRachelPick declines all when holding a clean bomb and conjured cards do not help
    const aiState = setupPlay({
      landlordSeat: 0,
      characters: ["d_q_rachel", "lahire", "s_k_david"],
      hands: [
        ["S-3", "H-3", "D-3", "C-3"],
        ["S-A", "H-A"],
        ["D-A", "C-A"],
      ],
    });
    const drawn = dispatch(aiState, { type: "rachel_draw", seat: 0 });
    expect(drawn.ok).toBe(true);
    if (drawn.state.seats[0].skillState.kind === "rachel") {
      // Force unhelpful 3 disconnected ranks (7, 9, J) against a 4-of-a-kind 3s bomb
      drawn.state.seats[0].skillState.draftPool = cards("S-7", "H-9", "D-J").map((c, idx) => ({
        ...c,
        id: `GEN-1-90${idx}-${c.suit}-${c.rank}`,
      }));
    }
    const aiView = projectStateForSeat(drawn.state, 0);
    expect(decideRachelPick(aiView)).toEqual([]);

    // Verify all 14 characters have trained per-character AI policies loaded
    const uniqueWeightSigs = new Set(
      PLAYABLE_CHARACTER_IDS.map((id) => getCharacterAIPolicy(id).weights.join(",")),
    );
    expect(uniqueWeightSigs.size).toBe(14);
  });

  it("#8 David (♠K): allows step-2 chains (straight 3-5-7-9-J, double_straight 33-55-77, airplane 333-555) AND keeps all standard legal combos", () => {
    const harp5 = cards("S-3", "H-5", "D-7", "C-9", "S-J");
    const std5 = cards("S-3", "H-4", "D-5", "C-6", "S-7");
    const stepPairs = cards("S-3", "H-3", "S-5", "H-5", "S-7", "H-7");
    const stepPlane = cards("S-3", "H-3", "D-3", "S-5", "H-5", "D-5");

    expect(analyzeCombo(harp5)).toBeNull();
    expect(analyzeCombo(stepPairs)).toBeNull();
    expect(analyzeCombo(stepPlane)).toBeNull();

    expect(analyzeCombo(harp5, { allowStep2Chains: true })).toEqual({
      kind: "straight",
      mainRank: 11,
      length: 5,
      chainLength: 5,
      bombTier: 0,
    });
    // Standard straight STILL legal for David!
    expect(analyzeCombo(std5, { allowStep2Chains: true })).toEqual({
      kind: "straight",
      mainRank: 7,
      length: 5,
      chainLength: 5,
      bombTier: 0,
    });
    // Step-2 double straight 33-55-77 legal for David!
    expect(analyzeCombo(stepPairs, { allowStep2Chains: true })).toEqual({
      kind: "double_straight",
      mainRank: 7,
      length: 6,
      chainLength: 3,
      bombTier: 0,
    });
    // Step-2 airplane 333-555 legal for David!
    expect(analyzeCombo(stepPlane, { allowStep2Chains: true })).toEqual({
      kind: "airplane",
      mainRank: 5,
      length: 6,
      chainLength: 2,
      bombTier: 0,
    });

    const state = setupPlay({
      landlordSeat: 0,
      characters: ["s_k_david", "lahire", "s_j_ogier"],
      hands: [
        ["S-3", "H-3", "D-5", "C-5", "S-7", "H-7", "S-4", "D-6", "C-8", "S-A"],
        ["C-7", "C-8", "C-9", "C-10", "C-J", "C-2"].filter((x) => x !== "C-8"),
        ["D-2", "H-2"],
      ],
    });

    // Step-2 double straight 33-55-77 accepted!
    const okStepPairs = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "H-3", "D-5", "C-5", "S-7", "H-7"],
    });
    expect(okStepPairs.ok).toBe(true);
    expect(okStepPairs.state.tableCombo).toMatchObject({ kind: "double_straight", mainRank: 7, chainLength: 3 });

    // Standard consecutive straight 3-4-5-6-7 ALSO accepted for David!
    const okStd = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "S-4", "D-5", "D-6", "S-7"],
    });
    expect(okStd.ok).toBe(true);
    expect(okStd.state.tableCombo).toMatchObject({ kind: "straight", mainRank: 7, length: 5 });
    expect(verifyDeckConservation(okStd.state)).toEqual({ ok: true });
  });

  it("#10 Hector (♦J): burns 1-2 waste cards to boost mainRank by +2 each (max 2), up to 2 charges", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["lahire", "d_j_hector", "s_k_david"],
      hands: [
        ["S-A", "H-3"],
        ["S-Q", "D-3", "C-4", "H-9"],
        ["D-A", "D-2"],
      ],
    });
    // Seat 0 leads S-A (rank 14)
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-A"] });
    expect(r.ok).toBe(true);

    // Hector plays S-Q (rank 12) + burns D-3 & C-4 (+4 -> capped at 15 = "2") -> beats S-A!
    r = dispatch(r.state, {
      type: "play_cards",
      seat: 1,
      cardIds: ["S-Q"],
      options: { hectorBurnCardIds: ["D-3", "C-4"] },
    });
    expect(r.ok).toBe(true);
    expect(r.state.tableCombo?.mainRank).toBe(15);
    expect(r.state.seats[1].skillState).toMatchObject({ kind: "hector", charges: 1 });
    expect(r.events.some((e) => e.type === "HECTOR_BURNED" && e.boostedRank === 15)).toBe(true);
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });
  });

  it("Hector AI burns isolated low cards on lead when it reduces the remaining hand to fewer turns", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["d_j_hector", "lahire", "s_k_david"],
      hands: [
        ["S-10", "H-10", "D-10", "S-3", "H-4", "D-5", "C-6"],
        ["S-A", "H-A"],
        ["C-2", "D-2"],
      ],
      currentSeat: 0,
    });
    const decision = decideTurnAction(projectStateForSeat(state, 0), { rng: () => 0.1 });
    expect(decision.type).toBe("play_cards");
    if (decision.type === "play_cards") {
      expect(decision.options?.hectorBurnCardIds).toHaveLength(2);
      const applied = dispatch(state, {
        type: "play_cards",
        seat: 0,
        cardIds: decision.cardIds,
        options: decision.options,
      });
      expect(applied.ok, applied.error?.message).toBe(true);
      expect(applied.events.some((event) => event.type === "HECTOR_BURNED")).toBe(true);
    }
  });

  it("#12 Red Joker (大王): Shapeshifter active (2 charges) disguises 1 normal card as 3~2 to form non-bomb combos and forbids bombs/jokers", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["joker_red", "lahire", "s_k_david"],
      hands: [
        // Missing a 6 to complete straight 3-4-5-6-7, has spare S-K; also has three 9s + spare H-4 + JOKER-RED
        ["S-3", "H-4", "D-5", "C-7", "S-K", "S-9", "H-9", "D-9", "JOKER-RED"],
        ["S-A", "H-A"],
        ["C-2", "D-2"],
      ],
    });
    expect(state.seats[0].skillState).toMatchObject({ kind: "joker_red", charges: 2, maxCharges: 2 });

    // Forbid forming a bomb using wild disguise!
    const badBomb = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-9", "H-9", "D-9", "H-4"],
      options: { jokerRedWild: { cardId: "H-4", asRank: "9" } },
    });
    expect(badBomb.ok).toBe(false);
    expect(badBomb.error?.code).toBe("WILD_CANNOT_FORM_BOMB");

    // Forbid disguising a Joker!
    const badJoker = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "H-4", "D-5", "C-7", "JOKER-RED"],
      options: { jokerRedWild: { cardId: "JOKER-RED", asRank: "6" } },
    });
    expect(badJoker.ok).toBe(false);
    expect(badJoker.error?.code).toBe("WILD_CANNOT_BE_JOKER");

    // Legal straight: disguise S-K as 6 to complete 3-4-5-6-7!
    const okRes = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "H-4", "D-5", "C-7", "S-K"],
      options: { jokerRedWild: { cardId: "S-K", asRank: "6" } },
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.state.tableCombo).toEqual({
      kind: "straight",
      mainRank: 7,
      length: 5,
      chainLength: 5,
      bombTier: 0,
    });
    expect(okRes.state.seats[0].skillState).toMatchObject({ kind: "joker_red", charges: 1, usedCount: 1 });
    expect(okRes.state.tableCards.some((c) => c.id === "S-K" && c.rank === "6" && c.wildFromRank === "K")).toBe(true);
    expect(okRes.events.some((e) => e.type === "JOKER_RED_WILD_PLAYED" && e.asRank === "6")).toBe(true);
    expect(verifyDeckConservation(okRes.state)).toEqual({ ok: true });
  });

  it("Red Joker AI spends its wild skill to complete a triple when no natural response exists", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["lahire", "joker_red", "s_k_david"],
      hands: [
        ["S-8", "H-8", "D-8", "C-5"],
        ["S-9", "H-9", "D-3", "C-4"],
        ["C-2", "D-2"],
      ],
      currentSeat: 0,
    });
    const opponentPlay = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-8", "H-8", "D-8"],
    });
    expect(opponentPlay.ok).toBe(true);

    const decision = decideTurnAction(projectStateForSeat(opponentPlay.state, 1), { rng: () => 0.1 });
    expect(decision.type).toBe("play_cards");
    if (decision.type === "play_cards") {
      expect(decision.cardIds).toHaveLength(3);
      expect(decision.options?.jokerRedWild).toEqual({ cardId: "D-3", asRank: "9" });
      const applied = dispatch(opponentPlay.state, {
        type: "play_cards",
        seat: 1,
        cardIds: decision.cardIds,
        options: decision.options,
      });
      expect(applied.ok, applied.error?.message).toBe(true);
      expect(applied.events.some((event) => event.type === "JOKER_RED_WILD_PLAYED")).toBe(true);
    }
  });

  it("#16 Black Joker (小王): supports face-down bluff with anti-cheat masking, lie penalty pickup, and truth lockout", () => {
    // Case A: Caught lying -> picks back own cards + previous table cards, challenger gets lead
    const lieState = setupPlay({
      landlordSeat: 0,
      characters: ["lahire", "joker_black", "s_k_david"],
      hands: [
        ["S-K", "H-3"],
        ["D-4", "D-5", "C-6"],
        ["H-A", "H-2"],
      ],
    });
    let r = dispatch(lieState, { type: "play_cards", seat: 0, cardIds: ["S-K"] });
    expect(r.ok).toBe(true);

    // Seat 1 plays D-4 face-down claiming single 2 (LIE!)
    r = dispatch(r.state, {
      type: "play_cards",
      seat: 1,
      cardIds: ["D-4"],
      options: { bluffClaim: { kind: "single", mainRank: 15, length: 1, chainLength: 1 } },
    });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("pending_resolve");
    expect(r.state.pendingResolve?.kind).toBe("bluff_challenge");

    // Anti-cheat & face-up disguise check: Seat 2 sees a face-up single 2 (BLUFF-MASK-0), never real card D-4!
    const view2 = projectStateForSeat(r.state, 2);
    expect(JSON.stringify(view2.tableCards)).not.toContain("D-4");
    expect(view2.tableCards[0]?.id).toBe("BLUFF-MASK-0");
    expect(view2.tableCards[0]?.rank).toBe("2");
    expect(view2.tableCards[0]?.isBluffDisguise).toBe(true);

    // Seat 2 challenges -> catches lie! Black Joker picks back D-4 AND S-K; Seat 2 gets free lead!
    r = dispatch(r.state, { type: "challenge_bluff", seat: 2, challenge: true });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "BLUFF_CHALLENGE_RESULT" && e.caughtLying)).toBe(true);
    expect(r.state.currentSeat).toBe(2);
    expect(r.state.tableCombo).toBeNull();
    expect(r.state.seats[1].hand.map((c) => c.id)).toContain("D-4");
    expect(r.state.seats[1].hand.map((c) => c.id)).toContain("S-K");
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });

    // Case B: Told truth -> challenger is locked out for the trick and reveals highest card
    const truthState = setupPlay({
      landlordSeat: 0,
      characters: ["joker_black", "lahire", "s_k_david"],
      hands: [
        ["S-A", "H-3"],
        ["D-2", "D-4"],
        ["C-2", "C-5"],
      ],
    });
    let tr = dispatch(truthState, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-A"],
      options: { bluffClaim: { kind: "single", mainRank: 14, length: 1, chainLength: 1 } },
    });
    expect(tr.ok).toBe(true);
    tr = dispatch(tr.state, { type: "challenge_bluff", seat: 1, challenge: true });
    expect(tr.ok).toBe(true);
    expect(
      tr.events.some(
        (e) =>
          e.type === "BLUFF_CHALLENGE_RESULT" &&
          !e.caughtLying &&
          e.revealedChallengerCard?.id === "D-2",
      ),
    ).toBe(true);
    // Seat 1 is locked out -> turn automatically skips Seat 1 to Seat 2!
    expect(tr.state.tableRuleState.lockedOutSeats).toContain(1);
    expect(tr.state.currentSeat).toBe(2);
    expect(verifyDeckConservation(tr.state)).toEqual({ ok: true });

    // Case C: Black Joker CAN use bluff while under awakened La Hire's doubleReceive!
    const drState = setupPlay({
      landlordSeat: 0,
      characters: ["lahire", "joker_black", "s_k_david"],
      hands: [
        ["S-7", "H-3"],
        ["D-4", "D-K", "C-A"],
        ["H-A", "H-2"],
      ],
    });
    if (drState.seats[0].skillState.kind === "lahire") {
      drState.seats[0].skillState.awakened = true;
      drState.seats[0].skillState.progress = 10;
    }
    let dr = dispatch(drState, { type: "play_cards", seat: 0, cardIds: ["S-7"] });
    expect(dr.ok).toBe(true);
    expect(dr.state.doubleReceive).toMatchObject({ sourceSeat: 0, targetSeat: 1, completed: 0 });

    // Seat 1 (Black Joker) bluffs D-4 claiming single 9 during doubleReceive!
    dr = dispatch(dr.state, {
      type: "play_cards",
      seat: 1,
      cardIds: ["D-4"],
      options: { bluffClaim: { kind: "single", mainRank: 9, length: 1, chainLength: 1 } },
    });
    expect(dr.ok).toBe(true);
    expect(dr.state.pendingResolve?.kind).toBe("bluff_challenge");

    // Both opponents pass challenge -> doubleReceive progresses to 1/2 and stays on Black Joker for 2nd hand!
    dr = dispatch(dr.state, { type: "challenge_bluff", seat: 2, challenge: false });
    dr = dispatch(dr.state, { type: "challenge_bluff", seat: 0, challenge: false });
    expect(dr.ok).toBe(true);
    expect(dr.state.doubleReceive).toMatchObject({ targetSeat: 1, completed: 1 });
    expect(dr.state.currentSeat).toBe(1);
    expect(verifyDeckConservation(dr.state)).toEqual({ ok: true });
  });

  it("#24 Judith (♥Q): Thorn Rose passive (3 charges) supports random steal from opponent hand and discarding chosen own hand card to opponent", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["h_q_judith", "lahire", "s_k_david"],
      hands: [
        ["S-5", "H-6", "D-9"],
        ["S-A", "H-3", "C-7"],
        ["C-2", "C-4"],
      ],
    });
    expect(state.seats[0].skillState).toMatchObject({ kind: "judith", chargesLeft: 3, maxCharges: 3 });

    // Judith plays S-5 (rank 5)
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-5"] });
    // Seat 1 crushes with S-A (rank 14, jump = +9 >= 4!) -> opens judith_thorn!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["S-A"] });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("pending_resolve");
    expect(r.state.pendingResolve?.kind).toBe("judith_thorn");

    // Choice 1: take_min randomly steals 1 card from Seat 1's hand!
    const takeRes = dispatch(r.state, { type: "judith_thorn", seat: 0, choice: "take_min" });
    expect(takeRes.ok).toBe(true);
    expect(takeRes.state.seats[0].skillState).toMatchObject({ kind: "judith", chargesLeft: 2, triggersCount: 1 });
    expect(takeRes.state.seats[0].hand.length).toBe(3);
    expect(takeRes.state.seats[1].hand.length).toBe(1);
    expect(verifyDeckConservation(takeRes.state)).toEqual({ ok: true });

    // Choice 2: give_prev discards chosen card D-9 from Judith's hand into Seat 1's hand!
    const giveRes = dispatch(r.state, { type: "judith_thorn", seat: 0, choice: "give_prev", cardId: "D-9" });
    expect(giveRes.ok).toBe(true);
    expect(giveRes.state.seats[0].skillState).toMatchObject({ kind: "judith", chargesLeft: 2, triggersCount: 1 });
    expect(giveRes.state.seats[0].hand.map((c) => c.id)).toEqual(["H-6"]);
    expect(giveRes.state.seats[1].hand.map((c) => c.id)).toContain("D-9");
    expect(verifyDeckConservation(giveRes.state)).toEqual({ ok: true });

    // Choice 3: skip does NOT spend a charge!
    const skipRes = dispatch(r.state, { type: "judith_thorn", seat: 0, choice: "skip" });
    expect(skipRes.ok).toBe(true);
    expect(skipRes.state.seats[0].skillState).toMatchObject({ kind: "judith", chargesLeft: 3, triggersCount: 0 });
  });

  it("#28 Charles (♥K): enters decree_setup after doubling, carves 1 of 3 decrees, and enforces short_straight / two_pair_chain / king_decree_skip / heavy_combo_double", () => {
    const base = createGameState({
      seed: 99,
      seats: [
        { characterId: "h_k_charles", isAI: false },
        { characterId: "lahire", isAI: true },
        { characterId: "s_k_david", isAI: true },
      ],
    });
    let r = dispatch(base, { type: "start_round", seed: 99, startingBidder: 0, skipDraft: true });
    for (const s of [0, 1, 2] as const) r = dispatch(r.state, { type: "confirm_intro", seat: s });
    r = dispatch(r.state, { type: "place_bid", seat: 0, bid: 6 });
    r = dispatch(r.state, { type: "place_bid", seat: 1, bid: 0 });
    r = dispatch(r.state, { type: "place_bid", seat: 2, bid: 0 });
    r = dispatch(r.state, { type: "confirm_landlord" });
    expect(r.ok).toBe(true);
    while (r.state.phase === "doubling") {
      r = dispatch(r.state, { type: "choose_double", seat: r.state.currentSeat, factor: 1 });
      expect(r.ok).toBe(true);
    }
    expect(r.state.phase).toBe("decree_setup");
    expect(r.state.currentSeat).toBe(0);
    expect(r.state.seats[0].skillState.kind).toBe("charles");
    if (r.state.seats[0].skillState.kind !== "charles") throw new Error("expected charles");
    expect(r.state.seats[0].skillState.offeredDecrees).toHaveLength(3);

    // Choose first offered decree
    const picked = r.state.seats[0].skillState.offeredDecrees[0]!;
    r = dispatch(r.state, { type: "choose_decree", seat: 0, decreeId: picked });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("turn_play");
    expect(r.state.activeDecrees).toContain(picked);

    // Charles can switch decrees up to 3 times on his OWN turn_play (and NOT when it isn't his turn)
    const altDecree = picked === "two_pair_chain" ? "short_straight" : "two_pair_chain";
    r = dispatch(r.state, { type: "switch_decree", seat: 0, decreeId: altDecree });
    expect(r.ok).toBe(true);
    expect(r.state.activeDecrees).toEqual([altDecree]);
    expect(r.state.seats[0].skillState).toMatchObject({ kind: "charles", switchesLeft: 2, chosenDecree: altDecree });
    expect(r.events.some((e) => e.type === "CHARLES_DECREE_CHOSEN" && e.isSwitch && e.switchesLeft === 2)).toBe(true);
    // Reject switching when it's not Charles's turn
    const notMyTurnState = { ...r.state, currentSeat: 1 as const };
    expect(dispatch(notMyTurnState, { type: "switch_decree", seat: 0, decreeId: picked }).ok).toBe(false);

    // Verify short_straight (4-card straight & straight with 2 at top)
    const str4 = cards("S-5", "H-6", "D-7", "C-8");
    const str2 = cards("S-J", "H-Q", "D-K", "C-A", "S-2");
    expect(analyzeCombo(str4)).toBeNull();
    expect(analyzeCombo(str2)).toBeNull();
    expect(analyzeCombo(str4, { allowShortStraight: true })).toEqual({
      kind: "straight",
      mainRank: 8,
      length: 4,
      chainLength: 4,
      bombTier: 0,
    });
    expect(analyzeCombo(str2, { allowShortStraight: true })).toEqual({
      kind: "straight",
      mainRank: 15,
      length: 5,
      chainLength: 5,
      bombTier: 0,
    });

    // Verify two_pair_chain (2 consecutive pairs)
    const twoPairs = cards("S-6", "H-6", "S-7", "H-7");
    expect(analyzeCombo(twoPairs)).toBeNull();
    expect(analyzeCombo(twoPairs, { allowTwoPairChain: true })).toEqual({
      kind: "double_straight",
      mainRank: 7,
      length: 4,
      chainLength: 2,
      bombTier: 0,
    });

    // Verify king_decree_skip: playing K locks out immediate next seat (Seat 1) and jumps to Seat 2!
    const kState = setupPlay({
      landlordSeat: 0,
      characters: ["h_k_charles", "lahire", "s_j_ogier"],
      hands: [
        ["S-K", "S-3", "H-4", "D-5", "C-6", "S-7", "H-9"],
        ["H-2", "H-A", "JOKER-BLACK"],
        ["D-2", "D-3"],
      ],
    });
    kState.activeDecrees = ["king_decree_skip"];
    const kr = dispatch(kState, { type: "play_cards", seat: 0, cardIds: ["S-K"] });
    expect(kr.ok).toBe(true);
    expect(kr.state.tableRuleState.lockedOutSeats).toContain(1);
    expect(kr.state.currentSeat).toBe(2);
    expect(kr.events.some((e) => e.type === "CHARLES_KING_SKIPPED" && e.skippedSeat === 1)).toBe(true);

    // Verify heavy_combo_double: >=5 cards doubles multiplier & Charles leading straight gets +1 rank!
    const surgeState = setupPlay({
      landlordSeat: 0,
      characters: ["h_k_charles", "lahire", "s_j_ogier"],
      hands: [
        ["S-3", "H-4", "D-5", "C-6", "S-7", "H-9"],
        ["H-2", "H-A"],
        ["D-2", "D-3"],
      ],
    });
    surgeState.activeDecrees = ["heavy_combo_double"];
    const multBefore = surgeState.multiplier;
    const sr = dispatch(surgeState, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "H-4", "D-5", "C-6", "S-7"],
    });
    expect(sr.ok).toBe(true);
    expect(sr.state.longComboSurgeCount).toBe(1);
    expect(sr.state.multiplier).toBe(multBefore * 2);
    // Charles lead straight 3..7 (rank 7) boosted +1 to rank 8!
    expect(sr.state.tableCombo?.mainRank).toBe(8);
    expect(sr.events.some((e) => e.type === "LONG_COMBO_SURGED")).toBe(true);
  });

  it("Ogier anytime ogier_revolution command works off-turn & on-turn, and AI actively plays Ogier + Black Joker", () => {
    // 1. Off-turn anytime Ogier revolution
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["lahire", "s_j_ogier", "s_k_david"],
      hands: [
        ["S-2", "H-A", "D-K"],
        ["S-3", "H-3", "D-4", "C-4", "S-5", "H-5"],
        ["D-2", "C-9", "C-10"],
      ],
    });
    // Seat 0's turn -> Seat 1 (Ogier) fires ogier_revolution OFF-TURN!
    let r = dispatch(state, { type: "ogier_revolution", seat: 1 });
    expect(r.ok).toBe(true);
    expect(r.state.tableRuleState.revolutionActive).toBe(true);
    expect(r.state.currentSeat).toBe(0); // Turn stays on Seat 0!
    expect(r.state.seats[1].skillState).toMatchObject({ kind: "ogier", charges: 1 });

    // Seat 1 fires ogier_revolution a second time off-turn -> restores normal order!
    r = dispatch(r.state, { type: "ogier_revolution", seat: 1 });
    expect(r.ok).toBe(true);
    expect(r.state.tableRuleState.revolutionActive).toBe(false);
    expect(r.state.seats[1].skillState).toMatchObject({ kind: "ogier", charges: 0 });
    // 3rd attempt rejected
    expect(dispatch(r.state, { type: "ogier_revolution", seat: 1 }).ok).toBe(false);

    // 2. Ogier AI proactive revolution on strong low-card hand + off-turn interrupt
    const aiOgierLead = setupPlay({
      landlordSeat: 1,
      characters: ["lahire", "s_j_ogier", "s_k_david"],
      hands: [
        ["S-2", "H-A", "D-K"],
        ["S-3", "H-3", "D-3", "C-4", "S-4", "H-5", "D-5"],
        ["D-2", "C-9", "C-10"],
      ],
      currentSeat: 1,
    });
    const leadDec = decideTurnAction(projectStateForSeat(aiOgierLead, 1));
    expect(leadDec.type).toBe("ogier_revolution");

    // Off-turn interrupt when opponent slams S-2 while Ogier holds 3s/4s/5s
    const offTurnState = setupPlay({
      landlordSeat: 0,
      characters: ["lahire", "s_k_david", "s_j_ogier"],
      hands: [
        ["S-2", "H-A", "D-K"],
        ["D-2", "C-9", "C-10"],
        ["S-3", "H-3", "D-4", "C-4", "S-5", "H-5"],
      ],
      currentSeat: 0,
    });
    const played2 = dispatch(offTurnState, { type: "play_cards", seat: 0, cardIds: ["S-2"] });
    expect(played2.ok).toBe(true);
    const instant = decideOgierInstantRevolution(projectStateForSeat(played2.state, 2), { rng: () => 0.1 });
    expect(instant.trigger).toBe(true);

    // 3. Black Joker AI actively bluffs when stuck against an opponent play
    const aiBluffState = setupPlay({
      landlordSeat: 0,
      characters: ["lahire", "joker_black", "s_k_david"],
      hands: [
        ["S-K", "H-K", "D-3"],
        ["S-4", "H-5", "D-7", "C-9", "S-10"],
        ["D-2", "C-2", "S-A"],
      ],
      currentSeat: 0,
    });
    const playedPairK = dispatch(aiBluffState, { type: "play_cards", seat: 0, cardIds: ["S-K", "H-K"] });
    expect(playedPairK.ok).toBe(true);
    const bluffDec = decideTurnAction(projectStateForSeat(playedPairK.state, 1), { rng: () => 0.1 });
    expect(bluffDec.type).toBe("play_cards");
    if (bluffDec.type === "play_cards") {
      expect(bluffDec.options?.bluffClaim).toBeDefined();
      const applied = dispatch(playedPairK.state, {
        type: "play_cards",
        seat: 1,
        cardIds: bluffDec.cardIds,
        options: bluffDec.options,
      });
      expect(applied.ok).toBe(true);
      expect(applied.events.some((e) => e.type === "BLUFF_PLAYED")).toBe(true);
    }
  });

  it("Black Joker displays face-up disguised bomb cards and Caesar can cut a passed bluff without leaking real cards", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["joker_black", "caesar", "s_k_david"],
      hands: [
        ["S-3", "H-5", "D-7", "C-9", "S-A"],
        ["S-9", "H-9", "D-K"],
        ["S-10", "H-10", "C-2"],
      ],
      currentSeat: 0,
    });

    // Seat 0 (Black Joker) disguises 4 junk cards as a Bomb of 8s
    let r = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "H-5", "D-7", "C-9"],
      options: { bluffClaim: { kind: "bomb", mainRank: 8, length: 4, chainLength: 1 } },
    });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("pending_resolve");
    expect(r.state.pendingResolve?.kind).toBe("bluff_challenge");

    // Opponents see 4 face-up 8s (♠8 ♥8 ♦8 ♣8), never real cards S-3/H-5/D-7/C-9!
    const view1 = projectStateForSeat(r.state, 1);
    expect(view1.tableCards.map((c) => c.rank)).toEqual(["8", "8", "8", "8"]);
    expect(view1.tableCards.every((c) => c.isBluffDisguise)).toBe(true);
    expect(JSON.stringify(view1.tableCards)).not.toContain("S-3");
    expect(JSON.stringify(view1.tableCards)).not.toContain("H-5");

    // Both opponents PASS challenge (放行) -> Caesar's cut window MUST open on the standing disguised Bomb 8!
    r = dispatch(r.state, { type: "challenge_bluff", seat: 1, challenge: false });
    expect(r.ok).toBe(true);
    r = dispatch(r.state, { type: "challenge_bluff", seat: 2, challenge: false });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("pending_resolve");
    expect(r.state.pendingResolve?.kind).toBe("caesar_cut");
    expect(r.state.pendingResolve?.responderSeat).toBe(1);

    // Caesar cuts 2 of the disguised 8s -> standing table combo becomes pair 8!
    r = dispatch(r.state, {
      type: "caesar_cut",
      seat: 1,
      removeCardIds: ["BLUFF-MASK-0", "BLUFF-MASK-1"],
    });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("turn_play");
    expect(r.state.currentSeat).toBe(1);
    expect(r.state.tableCombo?.kind).toBe("pair");
    expect(r.state.tableCombo?.mainRank).toBe(8);

    // Still zero real-card leak to seat 1 & strict 54-card deck conservation!
    const view1AfterCut = projectStateForSeat(r.state, 1);
    expect(view1AfterCut.tableCards.map((c) => c.rank)).toEqual(["8", "8"]);
    expect(JSON.stringify(view1AfterCut)).not.toContain('"S-3"');
    expect(JSON.stringify(view1AfterCut)).not.toContain('"H-5"');
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });

    // Caesar can now beat the reduced pair 8 with pair 9!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["S-9", "H-9"] });
    expect(r.ok).toBe(true);
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });
  });
});
