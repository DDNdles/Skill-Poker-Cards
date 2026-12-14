import { describe, expect, it } from "vitest";
import {
  analyzeCombo,
  createGameState,
  dispatch,
  getCardById,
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
  let r = dispatch(base, { type: "start_round", seed, startingBidder: opts.landlordSeat });
  expect(r.ok).toBe(true);
  r = dispatch(r.state, { type: "place_bid", seat: opts.landlordSeat, bid: 3 });
  expect(r.ok).toBe(true);
  r = dispatch(r.state, { type: "confirm_landlord" });
  expect(r.ok).toBe(true);
  while (r.state.phase === "decree_setup") {
    const s = r.state.seats[r.state.currentSeat];
    const dec = s.skillState.kind === "charles" ? s.skillState.offeredDecrees[0]! : "wild_five_bridge";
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
  it("#1 Ogier (♠J): reverses 3..2 ranking for the trick while keeping Jokers on top", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["lahire", "s_j_ogier", "s_k_david"],
      hands: [
        ["S-2", "H-4", "H-A"],
        ["S-3", "H-5", "JOKER-BLACK"],
        ["D-3", "D-K", "JOKER-RED"],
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
    expect(r.events.some((e) => e.type === "OGIER_REVOLUTION_TRIGGERED")).toBe(true);

    // Under revolution, D-K CANNOT beat H-5!
    const badK = dispatch(r.state, { type: "play_cards", seat: 2, cardIds: ["D-K"] });
    expect(badK.ok).toBe(false);

    // D-3 beats H-5 under revolution!
    r = dispatch(r.state, { type: "play_cards", seat: 2, cardIds: ["D-3"] });
    expect(r.ok).toBe(true);

    // Seat 0 passes, Seat 1 beats D-3 with JOKER-BLACK (Jokers stay on top!)
    r = dispatch(r.state, { type: "pass", seat: 0 });
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["JOKER-BLACK"] });
    expect(r.ok).toBe(true);

    // Seat 2 beats BJ with RJ
    r = dispatch(r.state, { type: "play_cards", seat: 2, cardIds: ["JOKER-RED"] });
    expect(r.ok).toBe(true);
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });
  });

  it("#4 Lancelot (♣J): locks red/black color on lead single/pair, blocking opposite-color follows unless bomb", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["c_j_lancelot", "lahire", "s_k_david"],
      hands: [
        ["H-7", "S-K", "H-2"],
        ["S-A", "D-A", "S-4", "H-4", "D-4", "C-4"],
        ["C-2", "C-3"],
      ],
    });

    // Lancelot leads red H-7 with lock -> locks red
    let r = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["H-7"],
      options: { lancelotLockSuit: true },
    });
    expect(r.ok).toBe(true);
    expect(r.state.tableRuleState.lockedColor).toBe("red");

    // Seat 1 tries black S-A -> rejected!
    const badBlack = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["S-A"] });
    expect(badBlack.ok).toBe(false);
    expect(badBlack.error?.code).toBe("LOCKED_COLOR_VIOLATION");

    // Seat 1 plays red D-A -> allowed!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["D-A"] });
    expect(r.ok).toBe(true);

    // Seat 2 tries black C-2 -> rejected!
    const badC2 = dispatch(r.state, { type: "play_cards", seat: 2, cardIds: ["C-2"] });
    expect(badC2.ok).toBe(false);
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });
  });

  it("#5 Alexandre (♣K): triggers sacred trick clear on sum=21 or non-single containing 8, and forbids single on immediate follow-up lead", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["c_k_alexandre", "lahire", "s_k_david"],
      hands: [
        // 7+7+7 = 21 (sum21), pair 88 (contains8), pair 99, single 3
        ["S-7", "H-7", "D-7", "S-8", "H-8", "S-9", "H-9", "S-3"],
        ["S-A", "H-A"],
        ["D-A", "C-A"],
      ],
    });

    // Play 777 (sum=21) -> immediately clears trick & keeps turn at seat 0!
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-7", "H-7", "D-7"] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "ALEXANDRE_TRICK_CLEARED" && e.reason === "sum21")).toBe(true);
    expect(r.state.currentSeat).toBe(0);
    expect(r.state.tableCombo).toBeNull();

    // Double-edged constraint: cannot lead single S-3 while pair 88 / 99 exists!
    const badSingle = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    expect(badSingle.ok).toBe(false);
    expect(badSingle.error?.code).toBe("ALEXANDRE_NO_SINGLE_LEAD");

    // Lead pair 88 (contains8) -> triggers second sacred clear!
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-8", "H-8"] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "ALEXANDRE_TRICK_CLEARED" && e.reason === "contains8")).toBe(true);
    expect(r.state.currentSeat).toBe(0);
    expect(r.state.seats[0].skillState).toMatchObject({ kind: "alexandre", triggersLeft: 1 });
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

  it("#8 David (♠K): allows step-2 harp straights (3-5-7-9-J) and forbids standard consecutive straights", () => {
    const harp5 = cards("S-3", "H-5", "D-7", "C-9", "S-J");
    const std5 = cards("S-3", "H-4", "D-5", "C-6", "S-7");

    expect(analyzeCombo(harp5)).toBeNull();
    expect(analyzeCombo(harp5, { stepStraightOnly: true })).toEqual({
      kind: "straight",
      mainRank: 11,
      length: 5,
      chainLength: 5,
      bombTier: 0,
    });
    expect(analyzeCombo(std5, { stepStraightOnly: true })).toBeNull();

    const state = setupPlay({
      landlordSeat: 0,
      characters: ["s_k_david", "lahire", "s_j_ogier"],
      hands: [
        ["S-3", "H-4", "D-5", "C-6", "S-7", "H-9", "D-J", "S-A"],
        ["C-7", "C-8", "C-9", "C-10", "C-J", "C-2"],
        ["D-2", "H-2"],
      ],
    });

    // Standard 3-4-5-6-7 rejected for David
    const badStd = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "H-4", "D-5", "C-6", "S-7"],
    });
    expect(badStd.ok).toBe(false);

    // Step-2 harp straight 3-5-7-9-J accepted!
    const okHarp = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "D-5", "S-7", "H-9", "D-J"],
    });
    expect(okHarp.ok).toBe(true);
    expect(okHarp.state.tableCombo).toMatchObject({ kind: "straight", mainRank: 11, length: 5 });
    expect(verifyDeckConservation(okHarp.state)).toEqual({ ok: true });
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

  it("#12 Red Joker (大王): reverses turnDirection on non-single/non-pair combos only", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["joker_red", "lahire", "s_k_david"],
      hands: [
        ["S-3", "H-3", "S-5", "H-5", "D-5", "S-A"],
        ["S-K", "H-K"],
        ["D-K", "C-K"],
      ],
    });

    // Pair does NOT reverse direction (clockwise -> seat 1)
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-3", "H-3"] });
    expect(r.ok).toBe(true);
    expect(r.state.turnDirection).toBe(1);
    expect(r.state.currentSeat).toBe(1);

    // Clear trick back to seat 0
    r = dispatch(r.state, { type: "pass", seat: 1 });
    r = dispatch(r.state, { type: "pass", seat: 2 });
    expect(r.state.currentSeat).toBe(0);

    // Triple 555 REVERSES direction to -1 -> next seat is seat 2 instead of seat 1!
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-5", "H-5", "D-5"] });
    expect(r.ok).toBe(true);
    expect(r.state.turnDirection).toBe(-1);
    expect(r.state.currentSeat).toBe(2);
    expect(r.events.some((e) => e.type === "DIRECTION_REVERSED" && e.direction === -1)).toBe(true);
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });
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

    // Anti-cheat check: Seat 2 cannot see real card D-4 on table!
    const view2 = projectStateForSeat(r.state, 2);
    expect(JSON.stringify(view2.tableCards)).not.toContain("D-4");
    expect(view2.tableCards[0]?.id).toBe("BLUFF-MASK-0");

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
  });

  it("#24 Judith (♥Q): opens thorn response when crushed by >=4 rank jump or bomb, supporting take_min copy and give_prev shove", () => {
    const state = setupPlay({
      landlordSeat: 0,
      characters: ["h_q_judith", "lahire", "s_k_david"],
      hands: [
        ["S-5", "H-6", "D-9"],
        ["S-A", "H-3"],
        ["C-2", "C-4"],
      ],
    });

    // Judith plays S-5 (rank 5)
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-5"] });
    // Seat 1 crushes with S-A (rank 14, jump = +9 >= 4!) -> opens judith_thorn!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["S-A"] });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("pending_resolve");
    expect(r.state.pendingResolve?.kind).toBe("judith_thorn");

    // Choice 1: take_min copies S-A into Judith's hand!
    const takeRes = dispatch(r.state, { type: "judith_thorn", seat: 0, choice: "take_min" });
    expect(takeRes.ok).toBe(true);
    expect(takeRes.state.generatedCardsCount).toBe(1);
    expect(takeRes.state.seats[0].hand.some((c) => c.isGenerated && c.rank === "A")).toBe(true);
    expect(verifyDeckConservation(takeRes.state)).toEqual({ ok: true });

    // Choice 2: give_prev shoves Judith's S-5 into Seat 1's hand!
    const giveRes = dispatch(r.state, { type: "judith_thorn", seat: 0, choice: "give_prev" });
    expect(giveRes.ok).toBe(true);
    expect(giveRes.state.seats[1].hand.some((c) => c.id === "S-5")).toBe(true);
    expect(verifyDeckConservation(giveRes.state)).toEqual({ ok: true });
  });

  it("#28 Charles (♥K): enters decree_setup at opening, carves 1 of 3 decrees, and enforces wild_five_bridge / king_blocks_two / long_combo_surge", () => {
    const base = createGameState({
      seed: 99,
      seats: [
        { characterId: "h_k_charles", isAI: false },
        { characterId: "lahire", isAI: true },
        { characterId: "s_k_david", isAI: true },
      ],
    });
    let r = dispatch(base, { type: "start_round", seed: 99, startingBidder: 0 });
    r = dispatch(r.state, { type: "place_bid", seat: 0, bid: 3 });
    r = dispatch(r.state, { type: "confirm_landlord" });
    expect(r.ok).toBe(true);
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

    // Verify wild_five_bridge straight analysis: 3,4,5,5,7 -> straight 3..7!
    const bridged = cards("S-3", "H-4", "D-5", "C-5", "S-7");
    expect(analyzeCombo(bridged)).toBeNull();
    expect(analyzeCombo(bridged, { allowWild5Straight: true })).toEqual({
      kind: "straight",
      mainRank: 7,
      length: 5,
      chainLength: 5,
      bombTier: 0,
    });

    // Verify king_blocks_two & long_combo_surge in controlled play
    const kState = setupPlay({
      landlordSeat: 0,
      characters: ["h_k_charles", "lahire", "s_j_ogier"],
      hands: [
        ["S-K", "S-3", "H-4", "D-5", "C-6", "S-7", "H-9"],
        ["H-2", "H-A", "JOKER-BLACK"],
        ["D-2", "D-3"],
      ],
    });
    kState.activeDecrees = ["king_blocks_two", "long_combo_surge"];

    // Seat 0 plays K -> activates kingBlocksTwoActive
    let kr = dispatch(kState, { type: "play_cards", seat: 0, cardIds: ["S-K"] });
    expect(kr.ok).toBe(true);
    expect(kr.state.tableRuleState.kingBlocksTwoActive).toBe(true);

    // Seat 1 cannot beat with H-2 under king_blocks_two!
    const bad2 = dispatch(kr.state, { type: "play_cards", seat: 1, cardIds: ["H-2"] });
    expect(bad2.ok).toBe(false);
    expect(bad2.error?.code).toBe("KING_BLOCKS_TWO");

    // Seat 1 CAN beat with H-A!
    kr = dispatch(kr.state, { type: "play_cards", seat: 1, cardIds: ["H-A"] });
    expect(kr.ok).toBe(true);

    // Pass back to seat 0 and play 5-card straight -> triggers long_combo_surge (multiplier doubles!)
    kr = dispatch(kr.state, { type: "pass", seat: 2 });
    kr = dispatch(kr.state, { type: "pass", seat: 0 });
    kr = dispatch(kr.state, { type: "pass", seat: 1 });
    // Now seat 1 leads? Wait: seat 1 played H-A, seat 2 passed, seat 0 passed -> trick cleared to seat 1!
    // Let's test long_combo_surge directly on fresh state where seat 0 leads 5-card straight
    const surgeState = setupPlay({
      landlordSeat: 0,
      characters: ["h_k_charles", "lahire", "s_j_ogier"],
      hands: [
        ["S-3", "H-4", "D-5", "C-6", "S-7", "H-9"],
        ["H-2", "H-A"],
        ["D-2", "D-3"],
      ],
    });
    surgeState.activeDecrees = ["long_combo_surge"];
    const multBefore = surgeState.multiplier;
    const sr = dispatch(surgeState, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "H-4", "D-5", "C-6", "S-7"],
    });
    expect(sr.ok).toBe(true);
    expect(sr.state.longComboSurgeCount).toBe(1);
    expect(sr.state.multiplier).toBe(multBefore * 2);
    expect(sr.events.some((e) => e.type === "LONG_COMBO_SURGED")).toBe(true);
  });
});
