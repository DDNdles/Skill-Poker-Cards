import { describe, expect, it } from "vitest";
import {
  analyzeCombo,
  createGameState,
  dispatch,
  getCardById,
  previewCaesarCut,
  projectStateForSeat,
  sanitizeEventsForSeat,
  verifyDeckConservation,
} from "../src/index.js";
import type { Card, GameState, SeatIndex } from "../src/index.js";

function cards(...ids: string[]): Card[] {
  return ids.map((id) => {
    const c = getCardById(id);
    if (!c) throw new Error(`Unknown card id: ${id}`);
    return c;
  });
}

/**
 * Helper to create a clean turn_play state with controlled hands while keeping all 54 cards conserved.
 */
function setupControlledPlayState(opts: {
  landlordSeat: SeatIndex;
  characters: [GameState["seats"][0]["characterId"], GameState["seats"][1]["characterId"], GameState["seats"][2]["characterId"]];
  hands: [string[], string[], string[]];
  currentSeat?: SeatIndex;
  bid?: 1 | 2 | 3;
}): GameState {
  const base = createGameState({
    seed: 42,
    seats: [
      { characterId: opts.characters[0], isAI: false },
      { characterId: opts.characters[1], isAI: true },
      { characterId: opts.characters[2], isAI: true },
    ],
  });
  let r = dispatch(base, { type: "start_round", seed: 42, startingBidder: opts.landlordSeat, skipDraft: true });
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
  while (r.state.phase === "trap_setup") {
    r = dispatch(r.state, { type: "confirm_traps", seat: r.state.currentSeat, cardIds: [] });
    expect(r.ok).toBe(true);
  }

  const state = r.state;
  const used = new Set<string>([...opts.hands[0], ...opts.hands[1], ...opts.hands[2]]);
  const allCards = [...state.seats[0].hand, ...state.seats[1].hand, ...state.seats[2].hand];
  const rest = allCards.filter((c) => !used.has(c.id));

  state.seats[0].hand = cards(...opts.hands[0]);
  state.seats[1].hand = cards(...opts.hands[1]);
  state.seats[2].hand = cards(...opts.hands[2]);
  state.bottomCards = [];
  state.tableCards = [];
  state.tableCombo = null;
  state.discardPile = rest;
  state.currentSeat = opts.currentSeat ?? opts.landlordSeat;
  state.highestBid = opts.bid ?? 3;
  state.multiplier = opts.bid ?? 3;

  expect(verifyDeckConservation(state)).toEqual({ ok: true });
  return state;
}

describe("Per-round 3-hero random draft (hero_draft) & duplicate heroes", () => {
  it("gives each seat 3 distinct random heroes per round, seals options/picks against cheating, allows duplicate heroes, and re-drafts on rematch", () => {
    let state = createGameState({ seed: 202612 });
    const startRes = dispatch(state, { type: "start_round", seed: 202612, startingBidder: 0 });
    expect(startRes.ok).toBe(true);
    state = startRes.state;
    expect(state.phase).toBe("hero_draft");
    expect(state.roundNumber).toBe(1);
    expect(verifyDeckConservation(state)).toEqual({ ok: true });

    // Every seat has 3 distinct random options
    for (const s of [0, 1, 2] as const) {
      expect(state.draftOptions[s]).toHaveLength(3);
      expect(new Set(state.draftOptions[s]).size).toBe(3);
      expect(state.draftPicks[s]).toBeNull();
    }

    // Anti-cheat projection: each viewer sees only their own 3 options
    const view0 = projectStateForSeat(state, 0);
    expect(view0.myDraftOptions).toEqual(state.draftOptions[0]);
    expect(view0.draftPicked).toEqual([false, false, false]);
    expect(view0.myDraftPick).toBeNull();
    expect(view0.myHand).toEqual([]);

    // Reject choosing a hero outside seat 0's 3 options
    const invalidHero = (["lahire", "caesar", "s_k_david", "h_k_charles"] as const).find(
      (id) => !state.draftOptions[0].includes(id),
    )!;
    expect(dispatch(state, { type: "pick_draft_hero", seat: 0, characterId: invalidHero }).ok).toBe(false);

    // Force an overlapping hero across all 3 seats to explicitly verify duplicate-hero support
    state.draftOptions = [
      ["caesar", "lahire", "joker_red"],
      ["caesar", "s_q_pallas", "h_k_charles"],
      ["caesar", "c_j_lancelot", "joker_black"],
    ];

    const pick0 = dispatch(state, { type: "pick_draft_hero", seat: 0, characterId: "caesar" });
    expect(pick0.ok).toBe(true);
    state = pick0.state;
    expect(state.phase).toBe("hero_draft");
    // Anti-cheat: seat 1 cannot see what seat 0 picked before draft finishes
    const sanitizedForSeat1 = sanitizeEventsForSeat(pick0.events, 1);
    const pickEv = sanitizedForSeat1.find((e) => e.type === "HERO_DRAFT_PICKED");
    expect(pickEv && pickEv.type === "HERO_DRAFT_PICKED" ? pickEv.characterId : "LEAK").toBeNull();
    expect(projectStateForSeat(state, 1).draftPicked).toEqual([true, false, false]);
    expect(projectStateForSeat(state, 0).myDraftPick).toBe("caesar");

    // Seat 0 cannot pick twice
    expect(dispatch(state, { type: "pick_draft_hero", seat: 0, characterId: "lahire" }).ok).toBe(false);

    // Seat 1 and Seat 2 also pick Caesar (3 duplicate Caesars!)
    state = dispatch(state, { type: "pick_draft_hero", seat: 1, characterId: "caesar" }).state;
    expect(state.phase).toBe("hero_draft");
    const pick2 = dispatch(state, { type: "pick_draft_hero", seat: 2, characterId: "caesar" });
    expect(pick2.ok).toBe(true);
    state = pick2.state;

    // All 3 picked -> deals cards and enters hero_intro with roundNumber still 1
    expect(state.phase).toBe("hero_intro");
    expect(state.roundNumber).toBe(1);
    expect(state.seats.map((s) => s.characterId)).toEqual(["caesar", "caesar", "caesar"]);
    expect(state.seats.map((s) => s.hand.length)).toEqual([17, 17, 17]);
    expect(verifyDeckConservation(state)).toEqual({ ok: true });

    // Confirm intro -> bidding -> surrender -> round_end -> rematch enters fresh round 2 hero_draft!
    for (const s of [0, 1, 2] as const) state = dispatch(state, { type: "confirm_intro", seat: s }).state;
    expect(state.phase).toBe("bidding");
    state = dispatch(state, { type: "place_bid", seat: 0, bid: 3 }).state;
    state = dispatch(state, { type: "place_bid", seat: 1, bid: 0 }).state;
    state = dispatch(state, { type: "place_bid", seat: 2, bid: 0 }).state;
    state = dispatch(state, { type: "confirm_landlord" }).state;
    state = dispatch(state, { type: "surrender", seat: 0 }).state;
    expect(state.phase).toBe("round_end");

    const rematchRes = dispatch(state, { type: "rematch", seed: 99999 });
    expect(rematchRes.ok).toBe(true);
    expect(rematchRes.state.phase).toBe("hero_draft");
    expect(rematchRes.state.roundNumber).toBe(2);
    for (const s of [0, 1, 2] as const) {
      expect(rematchRes.state.draftOptions[s]).toHaveLength(3);
      expect(new Set(rematchRes.state.draftOptions[s]).size).toBe(3);
    }
  });
});

describe("Bidding, hero_intro gate, simultaneous comparison & tie runoffs", () => {
  it("requires all 3 seats to confirm hero_intro before entering bidding, and redeals up to 2 times when all 3 pass", () => {
    let state = createGameState({ seed: 100 });
    let res = dispatch(state, { type: "start_round", seed: 100, startingBidder: 0, skipDraft: true });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.phase).toBe("hero_intro");

    // Cannot bid before all 3 confirm intro
    expect(dispatch(state, { type: "place_bid", seat: 0, bid: 3 }).ok).toBe(false);
    state = dispatch(state, { type: "confirm_intro", seat: 0 }).state;
    expect(state.phase).toBe("hero_intro");
    state = dispatch(state, { type: "confirm_intro", seat: 1 }).state;
    expect(state.phase).toBe("hero_intro");
    state = dispatch(state, { type: "confirm_intro", seat: 2 }).state;
    expect(state.phase).toBe("bidding");

    // Deal 0: all 3 pass -> redealCount becomes 1 (redeal skips hero_intro directly to bidding)
    for (const s of [0, 1, 2] as const) {
      res = dispatch(state, { type: "place_bid", seat: s, bid: 0 });
      expect(res.ok).toBe(true);
      state = res.state;
    }
    expect(state.phase).toBe("bidding");
    expect(state.redealCount).toBe(1);

    // Deal 1: all 3 pass -> redealCount becomes 2
    for (const s of [0, 1, 2] as const) {
      res = dispatch(state, { type: "place_bid", seat: s, bid: 0 });
      expect(res.ok).toBe(true);
      state = res.state;
    }
    expect(state.phase).toBe("bidding");
    expect(state.redealCount).toBe(2);

    // Deal 2 (3rd deal): all 3 pass -> startingBidder (0) forced as landlord with bid 1
    for (const s of [0, 1, 2] as const) {
      res = dispatch(state, { type: "place_bid", seat: s, bid: 0 });
      expect(res.ok).toBe(true);
      state = res.state;
    }
    expect(state.phase).toBe("landlord_reveal");
    expect(state.landlordSeat).toBe(0);
    expect(state.highestBid).toBe(1);
    expect(res.events.some((e) => e.type === "LANDLORD_DECIDED" && e.forced)).toBe(true);
    expect(verifyDeckConservation(state)).toEqual({ ok: true });
  });

  it("compares simultaneous bids after all 3 click and allows up to 2 tie runoff rounds before random tiebreak", () => {
    let state = createGameState({ seed: 202 });
    state = dispatch(state, { type: "start_round", seed: 202, skipDraft: true }).state;
    for (const s of [0, 1, 2] as const) state = dispatch(state, { type: "confirm_intro", seat: s }).state;

    // Seat 2 clicks 6 first, then Seat 0 clicks 6 -> STILL waits for Seat 1!
    let r = dispatch(state, { type: "place_bid", seat: 2, bid: 6 });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("bidding");
    r = dispatch(r.state, { type: "place_bid", seat: 0, bid: 6 });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("bidding");
    r = dispatch(r.state, { type: "place_bid", seat: 1, bid: 3 });
    expect(r.ok).toBe(true);
    // Seats 0 and 2 tied at 6 -> enters runoff 1/2!
    expect(r.state.phase).toBe("bidding");
    expect(r.state.bidTieRound).toBe(1);
    expect(r.state.bidEligibleSeats).toEqual([0, 2]);
    expect(r.events.some((e) => e.type === "BID_TIE_RUNOFF" && e.tieRound === 1)).toBe(true);
    // Seat 1 cannot bid in runoff
    expect(dispatch(r.state, { type: "place_bid", seat: 1, bid: 6 }).ok).toBe(false);

    // Runoff 1/2: still tied at 6 -> enters runoff 2/2 with multiplied accumulated bid 6 * 6 = 36!
    r = dispatch(r.state, { type: "place_bid", seat: 0, bid: 6 });
    r = dispatch(r.state, { type: "place_bid", seat: 2, bid: 6 });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("bidding");
    expect(r.state.bidTieRound).toBe(2);
    expect(r.state.bidTieFloor).toBe(36);
    expect(r.state.multiplier).toBe(36);

    // Runoff 2/2: still tied at 6 -> deterministic random tiebreak with 6 * 6 * 6 = 216!
    r = dispatch(r.state, { type: "place_bid", seat: 2, bid: 6 });
    r = dispatch(r.state, { type: "place_bid", seat: 0, bid: 6 });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("landlord_reveal");
    expect([0, 2]).toContain(r.state.landlordSeat);
    expect(r.state.highestBid).toBe(216);
    expect(r.state.multiplier).toBe(216);
  });

  it("multiplies consecutive bidding runoff multipliers when tie is broken in round 2", () => {
    let state = createGameState({ seed: 203 });
    state = dispatch(state, { type: "start_round", seed: 203, skipDraft: true }).state;
    for (const s of [0, 1, 2] as const) state = dispatch(state, { type: "confirm_intro", seat: s }).state;

    // Round 1: seats 0 and 1 tie at 3×
    let r = dispatch(state, { type: "place_bid", seat: 0, bid: 3 });
    r = dispatch(r.state, { type: "place_bid", seat: 1, bid: 3 });
    r = dispatch(r.state, { type: "place_bid", seat: 2, bid: 1 });
    expect(r.ok).toBe(true);
    expect(r.state.bidTieRound).toBe(1);
    expect(r.state.bidTieFloor).toBe(3);

    // Round 2: seat 0 bids 4×, seat 1 bids 2× -> seat 0 wins with 3 * 4 = 12×!
    r = dispatch(r.state, { type: "place_bid", seat: 0, bid: 4 });
    r = dispatch(r.state, { type: "place_bid", seat: 1, bid: 2 });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("landlord_reveal");
    expect(r.state.landlordSeat).toBe(0);
    expect(r.state.highestBid).toBe(12);
    expect(r.state.multiplier).toBe(12);
  });
});

describe("La Hire (♥J) double-receive skill rules", () => {
  it("awakens at 10 cards as landlord and enforces progressive 2-step double-receive & anti-deadlock check", () => {
    const state0 = setupControlledPlayState({
      landlordSeat: 0,
      characters: ["lahire", "h_q_judith", "c_j_lancelot"],
      hands: [
        // Landlord La Hire: 10-card straight (3..Q) + single 5 + single A
        ["S-3", "S-4", "S-5", "S-6", "S-7", "S-8", "S-9", "S-10", "S-J", "S-Q", "H-5", "H-A"],
        // Next seat (seat 1): holds 6, 8, K (can do 6 -> 8, cannot do K -> nothing!)
        ["D-6", "D-8", "D-K"],
        // Seat 2
        ["C-A", "C-2"],
      ],
    });
    expect(state0.seats[0].skillState).toEqual({
      kind: "lahire",
      progress: 0,
      threshold: 10,
      awakened: false,
    });

    // Play 10-card straight -> awakens immediately (10/10) and activates doubleReceive on seat 1!
    let r = dispatch(state0, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "S-4", "S-5", "S-6", "S-7", "S-8", "S-9", "S-10", "S-J", "S-Q"],
    });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "LA_HIRE_AWAKENED")).toBe(true);
    expect(r.state.doubleReceive).toMatchObject({ sourceSeat: 0, targetSeat: 1, completed: 0 });

    // Seat 1 passes -> transfers doubleReceive to Seat 2 (下下家)!
    r = dispatch(r.state, { type: "pass", seat: 1 });
    expect(r.ok).toBe(true);
    expect(r.state.doubleReceive).toMatchObject({ sourceSeat: 0, targetSeat: 2, completed: 0 });
    expect(r.events.some((e) => e.type === "DOUBLE_RECEIVE_UPDATED" && e.status === "transferred")).toBe(true);
    // Seat 2 passes -> trick clears, doubleReceive clears, back to seat 0
    r = dispatch(r.state, { type: "pass", seat: 2 });
    expect(r.ok).toBe(true);
    expect(r.state.doubleReceive).toBeNull();
    expect(r.state.currentSeat).toBe(0);

    // Verify Seat 2 MUST also double-receive if Seat 1 passes and Seat 2 beats La Hire!
    const transferState = setupControlledPlayState({
      landlordSeat: 0,
      characters: ["lahire", "h_q_judith", "c_j_lancelot"],
      hands: [
        ["H-5", "H-A"],
        ["D-3", "D-4"],
        ["C-7", "C-9", "C-2"],
      ],
    });
    if (transferState.seats[0].skillState.kind === "lahire") {
      transferState.seats[0].skillState.progress = 10;
      transferState.seats[0].skillState.awakened = true;
    }
    let tr = dispatch(transferState, { type: "play_cards", seat: 0, cardIds: ["H-5"] });
    expect(tr.state.doubleReceive).toMatchObject({ sourceSeat: 0, targetSeat: 1, completed: 0 });
    tr = dispatch(tr.state, { type: "pass", seat: 1 });
    expect(tr.state.doubleReceive).toMatchObject({ sourceSeat: 0, targetSeat: 2, completed: 0 });
    // Seat 2 CAN play C-2 as 1st hand and C-7 as 2nd hand (both beat H-5), and larger C-2 stays on table!
    const highThenLow = dispatch(tr.state, { type: "play_cards", seat: 2, cardIds: ["C-2"] });
    expect(highThenLow.ok).toBe(true);
    expect(highThenLow.state.currentSeat).toBe(2);
    expect(highThenLow.state.doubleReceive).toMatchObject({ targetSeat: 2, completed: 1 });
    const lowFollow = dispatch(highThenLow.state, { type: "play_cards", seat: 2, cardIds: ["C-7"] });
    expect(lowFollow.ok).toBe(true);
    expect(lowFollow.state.doubleReceive).toBeNull();
    expect(lowFollow.state.currentSeat).toBe(0);
    // Next seat must beat the LARGER of the two plays (C-2, rank 15)!
    expect(lowFollow.state.tableCards.map((c) => c.id)).toEqual(["C-2"]);
    expect(lowFollow.state.tableCombo?.mainRank).toBe(15);
    expect(verifyDeckConservation(lowFollow.state)).toEqual({ ok: true });

    // Seat 2 also works when playing smaller then larger (C-7 then C-9 -> C-9 stays on table!)
    tr = dispatch(tr.state, { type: "play_cards", seat: 2, cardIds: ["C-7"] });
    expect(tr.ok).toBe(true);
    expect(tr.state.currentSeat).toBe(2);
    expect(tr.state.doubleReceive).toMatchObject({ targetSeat: 2, completed: 1 });
    tr = dispatch(tr.state, { type: "play_cards", seat: 2, cardIds: ["C-9"] });
    expect(tr.ok).toBe(true);
    expect(tr.state.doubleReceive).toBeNull();
    expect(tr.state.currentSeat).toBe(0);
    expect(tr.state.tableCards.map((c) => c.id)).toEqual(["C-9"]);
    expect(verifyDeckConservation(tr.state)).toEqual({ ok: true });

    // Anti-deadlock check: if a seat only holds ONE card beating H-5 (plus a 3 that cannot beat H-5),
    // playing that single beating card is rejected with DOUBLE_RECEIVE_NO_FOLLOWUP!
    const deadState = setupControlledPlayState({
      landlordSeat: 0,
      characters: ["lahire", "h_q_judith", "c_j_lancelot"],
      hands: [
        ["H-5", "H-A"],
        ["D-K", "D-3"],
        ["C-7", "C-9"],
      ],
    });
    if (deadState.seats[0].skillState.kind === "lahire") {
      deadState.seats[0].skillState.progress = 10;
      deadState.seats[0].skillState.awakened = true;
    }
    const deadLead = dispatch(deadState, { type: "play_cards", seat: 0, cardIds: ["H-5"] });
    const badFirst = dispatch(deadLead.state, { type: "play_cards", seat: 1, cardIds: ["D-K"] });
    expect(badFirst.ok).toBe(false);
    expect(badFirst.error?.code).toBe("DOUBLE_RECEIVE_NO_FOLLOWUP");

    // Awakened La Hire leads single H-5 -> seat 1 gets doubleReceive!
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["H-5"] });
    expect(r.ok).toBe(true);
    expect(r.state.doubleReceive).toMatchObject({ sourceSeat: 0, targetSeat: 1, completed: 0 });

    // Seat 1 plays D-6 (1st hand) -> accepted, still seat 1's turn for 2nd hand!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["D-6"] });
    expect(r.ok).toBe(true);
    expect(r.state.currentSeat).toBe(1);
    expect(r.state.doubleReceive).toMatchObject({ targetSeat: 1, completed: 1 });

    // Seat 1 cannot pass on 2nd hand when follow-up beating H-5 exists
    const illegalPass = dispatch(r.state, { type: "pass", seat: 1 });
    expect(illegalPass.ok).toBe(false);
    expect(illegalPass.error?.code).toBe("DOUBLE_RECEIVE_MUST_CONTINUE");

    // Seat 1 plays D-8 -> completes doubleReceive and advances turn to seat 2
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["D-8"] });
    expect(r.ok).toBe(true);
    expect(r.state.doubleReceive).toBeNull();
    expect(r.state.currentSeat).toBe(2);
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });
  });

  it("counts teammate farmer plays toward 13-card threshold, allows bomb break and 1st-hand win", () => {
    // Farmer La Hire at seat 1, teammate farmer at seat 2, landlord at seat 0
    const state = setupControlledPlayState({
      landlordSeat: 0,
      characters: ["h_q_judith", "lahire", "c_j_lancelot"],
      hands: [
        ["S-3", "S-4", "S-5", "S-6", "S-7", "S-8", "S-9", "S-2"],
        ["H-4", "H-5", "H-6", "H-7", "H-8", "H-9", "H-10", "D-3"],
        ["C-5", "C-6", "C-7", "C-8", "C-9", "C-10", "C-J", "S-K", "H-K", "D-K", "C-K"],
      ],
    });
    expect(state.seats[1].skillState).toMatchObject({ threshold: 13, progress: 0, awakened: false });

    // Landlord plays 7-card straight 3..9
    let r = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "S-4", "S-5", "S-6", "S-7", "S-8", "S-9"],
    });
    // Seat 1 (La Hire) beats with 7-card straight 4..10 -> progress = 7/13
    r = dispatch(r.state, {
      type: "play_cards",
      seat: 1,
      cardIds: ["H-4", "H-5", "H-6", "H-7", "H-8", "H-9", "H-10"],
    });
    expect(r.ok).toBe(true);
    expect(r.state.seats[1].skillState).toMatchObject({ progress: 7, awakened: false });

    // Seat 2 (teammate farmer) beats with 7-card straight 5..J -> farmer total = 7+7 = 14 >= 13 -> La Hire awakens!
    r = dispatch(r.state, {
      type: "play_cards",
      seat: 2,
      cardIds: ["C-5", "C-6", "C-7", "C-8", "C-9", "C-10", "C-J"],
    });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "LA_HIRE_AWAKENED" && e.seat === 1)).toBe(true);
    expect(r.state.seats[1].skillState).toMatchObject({ progress: 14, awakened: true });
    // Teammate's play does NOT trigger doubleReceive (only La Hire's own plays do)
    expect(r.state.doubleReceive).toBeNull();

    // Test Bomb breaking double-receive in 1 hand
    const bombState = setupControlledPlayState({
      landlordSeat: 0,
      characters: ["lahire", "h_q_judith", "c_j_lancelot"],
      hands: [
        ["S-3", "H-3"],
        ["S-8", "H-8", "D-8", "C-8", "S-4"],
        ["S-2", "H-2"],
      ],
    });
    if (bombState.seats[0].skillState.kind === "lahire") {
      bombState.seats[0].skillState.progress = 10;
      bombState.seats[0].skillState.awakened = true;
    }
    r = dispatch(bombState, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    expect(r.state.doubleReceive).toMatchObject({ targetSeat: 1, completed: 0 });
    // Seat 1 drops bomb 8888 -> breaks doubleReceive immediately and advances to seat 2!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["S-8", "H-8", "D-8", "C-8"] });
    expect(r.ok).toBe(true);
    expect(r.state.doubleReceive).toBeNull();
    expect(r.state.currentSeat).toBe(2);
    expect(r.events.some((e) => e.type === "DOUBLE_RECEIVE_UPDATED" && e.status === "broken_by_bomb")).toBe(true);

    // Test 1st-hand endgame win protection (seat 1 has only 1 card left and beats La Hire -> immediate win!)
    const winState = setupControlledPlayState({
      landlordSeat: 0,
      characters: ["lahire", "h_q_judith", "c_j_lancelot"],
      hands: [
        ["S-3", "H-3"],
        ["S-A"],
        ["S-2", "H-2"],
      ],
    });
    if (winState.seats[0].skillState.kind === "lahire") {
      winState.seats[0].skillState.progress = 10;
      winState.seats[0].skillState.awakened = true;
    }
    r = dispatch(winState, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["S-A"] });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("round_end");
    expect(r.state.settlement?.winnerSeat).toBe(1);
  });
});

describe("Caesar (♦K) Divide & Conquer response window rules", () => {
  it("validates previewCaesarCut accurately and blocks illegal remaining combos", () => {
    const bombA = cards("S-A", "H-A", "D-A", "C-A");
    const cut3 = previewCaesarCut(bombA, ["S-A", "H-A", "D-A"], 3);
    expect(cut3.legal).toBe(true);
    expect(cut3.remainingCombo).toEqual(analyzeCombo(cards("C-A")));

    // Leaving 0 cards is forbidden
    const cutAll = previewCaesarCut(bombA, ["S-A", "H-A", "D-A", "C-A"], 4);
    expect(cutAll.legal).toBe(false);

    // Cutting middle card from 6-card straight 345678 leaves 34578 -> illegal combo!
    const straight6 = cards("S-3", "S-4", "S-5", "S-6", "S-7", "S-8");
    const badCut = previewCaesarCut(straight6, ["S-6"], 3);
    expect(badCut.legal).toBe(false);
    expect(badCut.reason).toBe("INVALID_REMAINING_COMBO");

    // Cutting edge card S-8 from 6-card straight leaves valid 5-card straight 34567!
    const goodCut = previewCaesarCut(straight6, ["S-8"], 3);
    expect(goodCut.legal).toBe(true);
    expect(goodCut.remainingCombo?.kind).toBe("straight");
    expect(goodCut.remainingCombo?.length).toBe(5);
  });

  it("applies 4-condition silent gating, cuts bomb, deducts 2 charges / 4 quota, and handles timeout", () => {
    const state = setupControlledPlayState({
      landlordSeat: 0,
      characters: ["h_q_judith", "caesar", "c_j_lancelot"],
      hands: [
        ["S-3", "S-4", "S-5", "S-6", "S-7", "S-K", "H-K", "D-K", "C-K", "S-9", "H-9", "D-2"],
        ["H-3", "H-4", "H-5", "H-6", "H-A"],
        ["C-3", "C-4", "C-5", "C-2"],
      ],
    });

    // Condition 2: single card -> 100% silent bypass
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("turn_play");
    expect(r.state.pendingResolve).toBeNull();

    // Seat 1 & 2 pass back to seat 0
    r = dispatch(r.state, { type: "pass", seat: 1 });
    r = dispatch(r.state, { type: "pass", seat: 2 });

    // Condition 2b: 5-card straight has NO legal 1..3 card cut -> 100% silent bypass!
    // (Rebuild straight with S-4..S-8? Use S-4,S-5,S-6,S-7 + already played S-3 -> use fresh state for 5-straight)
    const straightState = setupControlledPlayState({
      landlordSeat: 0,
      characters: ["h_q_judith", "caesar", "c_j_lancelot"],
      hands: [
        ["S-3", "S-4", "S-5", "S-6", "S-7", "D-2"],
        ["H-3", "H-4", "H-A"],
        ["C-3", "C-4", "C-2"],
      ],
    });
    const straightRes = dispatch(straightState, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-3", "S-4", "S-5", "S-6", "S-7"],
    });
    expect(straightRes.ok).toBe(true);
    expect(straightRes.state.phase).toBe("turn_play");
    expect(straightRes.state.pendingResolve).toBeNull();

    // Condition 3: OFF mode -> 100% silent bypass even on bomb!
    let offState = dispatch(r.state, { type: "set_reaction_mode", seat: 1, mode: "OFF" }).state;
    const offBomb = dispatch(offState, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-K", "H-K", "D-K", "C-K"],
    });
    expect(offBomb.ok).toBe(true);
    expect(offBomb.state.phase).toBe("turn_play");
    expect(offBomb.state.pendingResolve).toBeNull();

    // Normal AUTO mode: bomb K opens pending_resolve for Caesar (seat 1) with 10s timer
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-K", "H-K", "D-K", "C-K"] });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("pending_resolve");
    expect(r.state.pendingResolve?.responderSeat).toBe(1);
    expect(r.state.pendingResolve?.maxRemovable).toBe(3);
    expect(r.state.pendingResolve?.durationMs).toBe(10_000);

    // Timeout defaults 100% to reaction_pass without spending resources
    const timedOut = dispatch(r.state, { type: "reaction_pass", seat: 1, timedOut: true });
    expect(timedOut.ok).toBe(true);
    expect(timedOut.state.phase).toBe("turn_play");
    expect(timedOut.state.seats[1].skillState).toMatchObject({ charges: 2, quota: 4 });
    expect(timedOut.events.some((e) => e.type === "RESPONSE_WINDOW_CLOSED" && e.reason === "timeout")).toBe(true);

    // Cut 3 Ks from bomb -> remaining table combo becomes single K, resources become 1 charge / 1 quota
    r = dispatch(r.state, { type: "caesar_cut", seat: 1, removeCardIds: ["S-K", "H-K", "D-K"] });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("turn_play");
    expect(r.state.tableCards.map((c) => c.id)).toEqual(["C-K"]);
    expect(r.state.tableCombo?.kind).toBe("single");
    expect(r.state.tableCombo?.mainRank).toBe(13);
    expect(r.state.seats[1].skillState).toMatchObject({ charges: 1, quota: 1 });
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });

    // Seat 1 can now beat the single K with single H-A!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["H-A"] });
    expect(r.ok).toBe(true);

    // Condition 4: Endgame anti-resurrection protection (playing last pair wins immediately, NO response window!)
    const endState = setupControlledPlayState({
      landlordSeat: 0,
      characters: ["h_q_judith", "caesar", "c_j_lancelot"],
      hands: [
        ["S-9", "H-9"],
        ["H-A", "H-2"],
        ["C-3", "C-4"],
      ],
    });
    const endRes = dispatch(endState, { type: "play_cards", seat: 0, cardIds: ["S-9", "H-9"] });
    expect(endRes.ok).toBe(true);
    expect(endRes.state.phase).toBe("round_end");
    expect(endRes.state.pendingResolve).toBeNull();
    expect(endRes.events.some((e) => e.type === "RESPONSE_WINDOW_OPENED")).toBe(false);
    expect(verifyDeckConservation(endRes.state)).toEqual({ ok: true });
  });
});

describe("Multiplier, Doubling, Surrender & Per-Card settlement formula", () => {
  it("computes per-remaining-card zero-sum scores with 0-6x bids, doubling, bombs, and spring", () => {
    const state = setupControlledPlayState({
      landlordSeat: 0,
      bid: 3,
      characters: ["h_q_judith", "c_j_lancelot", "s_q_pallas"],
      hands: [
        // Landlord plays bomb then rocket without farmers ever playing -> Spring!
        ["S-8", "H-8", "D-8", "C-8", "JOKER-BLACK", "JOKER-RED"],
        ["S-3", "H-3"], // 2 remaining cards
        ["S-4", "H-4", "D-4"], // 3 remaining cards
      ],
    });
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-8", "H-8", "D-8", "C-8"] });
    expect(r.ok).toBe(true);
    r = dispatch(r.state, { type: "pass", seat: 1 });
    r = dispatch(r.state, { type: "pass", seat: 2 });
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["JOKER-BLACK", "JOKER-RED"] });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("round_end");
    // bid(3) * 2^(1 bomb + 1 rocket) * spring(2) = 24 per card!
    // Seat 1 has 2 cards -> -48, Seat 2 has 3 cards -> -72, Landlord gets +120!
    expect(r.state.settlement).toMatchObject({
      winnerSide: "landlord",
      bid: 3,
      bombCount: 1,
      rocketCount: 1,
      spring: true,
      antiSpring: false,
      springFactor: 2,
      multiplier: 24,
      remainingCards: [0, 2, 3],
      deltas: [120, -48, -72],
    });
  });

  it("supports 0-6x bids, doubling phase, and surrender settlement", () => {
    const base = createGameState({
      seed: 123,
      seats: [
        { characterId: "lahire", isAI: false },
        { characterId: "caesar", isAI: true },
        { characterId: "h_q_judith", isAI: true },
      ],
    });
    let r = dispatch(base, { type: "start_round", seed: 123, startingBidder: 0, skipDraft: true });
    for (const s of [0, 1, 2] as const) r = dispatch(r.state, { type: "confirm_intro", seat: s });
    r = dispatch(r.state, { type: "place_bid", seat: 0, bid: 4 });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("bidding");
    r = dispatch(r.state, { type: "place_bid", seat: 1, bid: 6 });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("bidding");
    r = dispatch(r.state, { type: "place_bid", seat: 2, bid: 2 });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("landlord_reveal");
    expect(r.state.landlordSeat).toBe(1);
    expect(r.state.highestBid).toBe(6);

    r = dispatch(r.state, { type: "confirm_landlord" });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("doubling");
    expect(r.state.currentSeat).toBe(2);

    // Seat 2 doubles (x2), Seat 0 does not (x1), Landlord Seat 1 doubles (x2)
    // Unified global multiplier = 6 * (1 * 2 * 2) = 24x!
    r = dispatch(r.state, { type: "choose_double", seat: 2, factor: 2 });
    expect(r.ok).toBe(true);
    expect(r.state.multiplier).toBe(12);
    r = dispatch(r.state, { type: "choose_double", seat: 0, factor: 1 });
    expect(r.ok).toBe(true);
    expect(r.state.multiplier).toBe(12);
    r = dispatch(r.state, { type: "choose_double", seat: 1, factor: 2 });
    expect(r.ok).toBe(true);
    expect(r.state.multiplier).toBe(24);
    expect(r.state.phase).toBe("turn_play");

    // Landlord surrenders with 20 cards left -> farmers win!
    // Unified global mult = 24 -> each farmer wins 20 * 24 = +480, landlord pays 20 * 2 * 24 = -960
    r = dispatch(r.state, { type: "surrender", seat: 1 });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("round_end");
    expect(r.state.settlement).toMatchObject({
      winnerSide: "farmers",
      surrenderedBy: 1,
      multiplier: 24,
      seatMultipliers: [24, 24, 24],
      remainingCards: [17, 20, 17],
      deltas: [480, -960, 480],
    });
  });

  it("multiplies all three doubling choices into one global multiplier (e.g. 4x * 2x * 1x = 8x) for both landlord win and loss", () => {
    // A(seat 0)=4x, B(seat 1)=2x, C(seat 2, landlord)=1x, bid=1 => global mult = 8x
    const stateWin = setupControlledPlayState({
      landlordSeat: 2,
      characters: ["lahire", "caesar", "h_q_judith"],
      hands: [
        ["S-3", "H-3", "D-3"], // A: 3 remaining cards
        ["S-4", "H-4", "D-4", "C-4"], // B: 4 remaining cards
        ["S-A"], // C (landlord): plays S-A and wins
      ],
    });
    stateWin.highestBid = 1;
    stateWin.doubleChoices = [4, 2, 1];
    stateWin.multiplier = 8;
    stateWin.currentSeat = 2;
    stateWin.seats[0].playedHandsCount = 1; // avoid spring x2

    const rWin = dispatch(stateWin, { type: "play_cards", seat: 2, cardIds: ["S-A"] });
    expect(rWin.ok).toBe(true);
    expect(rWin.state.settlement).toMatchObject({
      winnerSide: "landlord",
      multiplier: 8,
      seatMultipliers: [8, 8, 8],
      remainingCards: [3, 4, 0],
      deltas: [-24, -32, 56], // A -3*8, B -4*8, C +(3+4)*8
    });

    const stateLose = setupControlledPlayState({
      landlordSeat: 2,
      characters: ["lahire", "caesar", "h_q_judith"],
      hands: [
        ["S-A"], // A: plays S-A and wins
        ["S-4", "H-4"], // B
        ["S-5", "H-5", "D-5"], // C (landlord): 3 remaining cards
      ],
    });
    stateLose.highestBid = 1;
    stateLose.doubleChoices = [4, 2, 1];
    stateLose.multiplier = 8;
    stateLose.currentSeat = 0;
    stateLose.seats[2].playedHandsCount = 2; // avoid anti-spring

    const rLose = dispatch(stateLose, { type: "play_cards", seat: 0, cardIds: ["S-A"] });
    expect(rLose.ok).toBe(true);
    expect(rLose.state.settlement).toMatchObject({
      winnerSide: "farmers",
      multiplier: 8,
      seatMultipliers: [8, 8, 8],
      remainingCards: [0, 2, 3],
      deltas: [24, 24, -48], // A +3*8, B +3*8, C -3*16
    });
  });
});

describe("Argine (♣Q) Anagram Letter Recast skill rules", () => {
  it("assigns a random mission on deal, awakens on matching combo, duplicates existing J/Q/K/A up to 6 times, and skips without spending when no letter cards remain", () => {
    const state = setupControlledPlayState({
      landlordSeat: 0,
      characters: ["c_q_argine", "h_q_judith", "c_j_lancelot"],
      hands: [
        // Argine: 333+4 (triple_one) + 5 + 6 + 7 + K (letter card) + 8 + 9 + 10
        ["S-3", "H-3", "D-3", "S-4", "S-5", "S-6", "S-7", "S-8", "S-9", "S-10", "S-K"],
        ["H-A", "H-2"],
        ["C-A", "C-2"],
      ],
    });

    expect(state.seats[0].skillState.kind).toBe("argine");
    if (state.seats[0].skillState.kind !== "argine") throw new Error("expected argine");
    expect(state.seats[0].skillState.mission).not.toBeNull();

    // Force mission to triple_group for deterministic awakening verification
    state.seats[0].skillState.mission = { kind: "triple_group", label: "打出三张 / 三带" };

    // Play non-matching single S-5 -> does NOT awaken
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-5"] });
    expect(r.ok).toBe(true);
    expect(r.state.seats[0].skillState).toMatchObject({ kind: "argine", awakened: false, chargesLeft: 0 });
    r = dispatch(r.state, { type: "pass", seat: 1 });
    r = dispatch(r.state, { type: "pass", seat: 2 });

    // Play matching triple_one (333+4) -> awakens with 6 charges (does NOT consume a charge on awakening play)
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-3", "H-3", "D-3", "S-4"] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "ARGINE_AWAKENED" && e.chargesLeft === 6)).toBe(true);
    expect(r.state.seats[0].skillState).toMatchObject({
      kind: "argine",
      awakened: true,
      chargesLeft: 6,
      generatedCount: 0,
    });
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });

    r = dispatch(r.state, { type: "pass", seat: 1 });
    r = dispatch(r.state, { type: "pass", seat: 2 });

    // Next play S-6 while holding letter card S-K -> duplicates K into hand, chargesLeft = 5, total cards = 55!
    const handBefore = r.state.seats[0].hand.length;
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-6"] });
    expect(r.ok).toBe(true);
    const addedEvent = r.events.find((e) => e.type === "ARGINE_LETTER_ADDED");
    expect(addedEvent).toBeDefined();
    expect(addedEvent?.type === "ARGINE_LETTER_ADDED" && addedEvent.card?.rank).toBe("K");
    expect(addedEvent?.type === "ARGINE_LETTER_ADDED" && addedEvent.card?.isGenerated).toBe(true);
    expect(r.state.seats[0].hand.length).toBe(handBefore); // -1 played + 1 duplicated
    expect(r.state.seats[0].skillState).toMatchObject({ chargesLeft: 5, generatedCount: 1 });
    expect(r.state.generatedCardsCount).toBe(1);
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });

    // Generated card itself is legally playable!
    r = dispatch(r.state, { type: "pass", seat: 1 });
    r = dispatch(r.state, { type: "pass", seat: 2 });
    const genCard = r.state.seats[0].hand.find((c) => c.isGenerated);
    expect(genCard).toBeDefined();
    // Play BOTH Ks (S-K + generated K) as a legal pair! No letter cards left in hand -> does NOT generate & does NOT spend charge!
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-K", genCard!.id] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "ARGINE_LETTER_ADDED")).toBe(false);
    expect(r.state.seats[0].skillState).toMatchObject({ chargesLeft: 5, generatedCount: 1 });
    expect(verifyDeckConservation(r.state)).toEqual({ ok: true });
  });

  it("guarantees Argine awakening mission always matches a combo or single card actually present in her dealt hand", () => {
    for (let seed = 1000; seed < 1120; seed += 1) {
      const base = createGameState({
        seed,
        seats: [
          { characterId: "c_q_argine", isAI: false },
          { characterId: "caesar", isAI: true },
          { characterId: "lahire", isAI: true },
        ],
      });
      const r = dispatch(base, { type: "start_round", seed, skipDraft: true });
      expect(r.ok).toBe(true);
      const seat = r.state.seats[0];
      if (seat.skillState.kind !== "argine" || !seat.skillState.mission) {
        throw new Error("Expected Argine mission");
      }
      const mission = seat.skillState.mission;
      const counts = new Map<number, number>();
      for (const c of seat.hand) counts.set(c.rankValue, (counts.get(c.rankValue) ?? 0) + 1);

      if (mission.kind === "specific_single") {
        expect(seat.hand.some((c) => c.rank === mission.targetRank)).toBe(true);
      } else if (mission.kind === "pair") {
        expect([...counts.values()].some((cnt) => cnt >= 2)).toBe(true);
      } else if (mission.kind === "triple_group") {
        expect([...counts.values()].some((cnt) => cnt >= 3)).toBe(true);
      } else if (mission.kind === "straight") {
        let run = 0;
        let ok = false;
        for (let rv = 3; rv <= 14; rv += 1) {
          run = (counts.get(rv) ?? 0) >= 1 ? run + 1 : 0;
          if (run >= 5) ok = true;
        }
        expect(ok).toBe(true);
      } else if (mission.kind === "double_straight") {
        let run = 0;
        let ok = false;
        for (let rv = 3; rv <= 14; rv += 1) {
          run = (counts.get(rv) ?? 0) >= 2 ? run + 1 : 0;
          if (run >= 3) ok = true;
        }
        expect(ok).toBe(true);
      }
    }
  });
});

describe("Pallas (♠Q) Tactical Ambush trap skill rules", () => {
  it("allows opening-only hidden marking of up to 2 cards, hijacks counter-play ownership (including teammate), respects endgame win, and can be disarmed by Caesar", () => {
    const base = createGameState({
      seed: 77,
      seats: [
        { characterId: "s_q_pallas", isAI: false },
        { characterId: "caesar", isAI: true },
        { characterId: "h_q_judith", isAI: true },
      ],
    });
    let r = dispatch(base, { type: "start_round", seed: 77, startingBidder: 0, skipDraft: true });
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
    // Must enter opening trap_setup phase for Pallas
    expect(r.state.phase).toBe("trap_setup");
    expect(r.state.currentSeat).toBe(0);

    // Reject marking > 2 cards
    const tooMany = dispatch(r.state, {
      type: "confirm_traps",
      seat: 0,
      cardIds: [r.state.seats[0].hand[0]!.id, r.state.seats[0].hand[1]!.id, r.state.seats[0].hand[2]!.id],
    });
    expect(tooMany.ok).toBe(false);

    // Set controlled hands right before trap confirmation while conserving all 54 cards
    const state = r.state;
    const desiredHands: [string[], string[], string[]] = [
      ["S-7", "S-8", "H-8", "S-3", "S-4"],
      ["H-K", "H-A", "H-2"],
      ["C-9", "C-A", "C-2"],
    ];
    const used = new Set<string>([...desiredHands[0], ...desiredHands[1], ...desiredHands[2]]);
    const allCards = [...state.seats[0].hand, ...state.seats[1].hand, ...state.seats[2].hand];
    state.seats[0].hand = cards(...desiredHands[0]);
    state.seats[1].hand = cards(...desiredHands[1]);
    state.seats[2].hand = cards(...desiredHands[2]);
    state.discardPile = allCards.filter((c) => !used.has(c.id));
    expect(verifyDeckConservation(state)).toEqual({ ok: true });

    // Confirm 2 traps: S-7 and S-8
    r = dispatch(state, { type: "confirm_traps", seat: 0, cardIds: ["S-7", "S-8"] });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("turn_play");
    expect(r.state.currentSeat).toBe(0);
    expect(r.state.seats[0].skillState).toMatchObject({
      kind: "pallas",
      setupDone: true,
      placedCount: 2,
      trappedCardIds: ["S-7", "S-8"],
    });

    // Cannot call confirm_traps again once match started
    const lateTrap = dispatch(r.state, { type: "confirm_traps", seat: 0, cardIds: ["S-3"] });
    expect(lateTrap.ok).toBe(false);

    // Pallas plays trapped S-7 -> seat 1 (Caesar) beats with H-K -> TRAP TRIGGERS!
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-7"] });
    expect(r.ok).toBe(true);
    expect(r.state.activeTableTrap).toEqual({ ownerSeat: 0, trapCardIds: ["S-7"] });

    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["H-K"] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "PALLAS_TRAP_TRIGGERED" && e.ownerSeat === 0 && e.victimSeat === 1)).toBe(
      true,
    );
    // H-K now legally counts as Pallas (seat 0)'s play! Next seat is nextSeat(0) = seat 1!
    expect(r.state.lastPlaySeat).toBe(0);
    expect(r.state.currentSeat).toBe(1);
    expect(r.state.seats[0].skillState).toMatchObject({ triggeredCount: 1 });

    // Both seat 1 and seat 2 pass -> trick clears and Pallas (seat 0) gets free lead!
    r = dispatch(r.state, { type: "pass", seat: 1 });
    expect(r.ok).toBe(true);
    r = dispatch(r.state, { type: "pass", seat: 2 });
    expect(r.ok).toBe(true);
    expect(r.state.tableCombo).toBeNull();
    expect(r.state.currentSeat).toBe(0);

    // Caesar disarm interaction: Pallas plays pair [S-8 (trapped), H-8]; Caesar cuts S-8 -> trap disarmed!
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: ["S-8", "H-8"] });
    expect(r.ok).toBe(true);
    expect(r.state.phase).toBe("pending_resolve");
    expect(r.state.activeTableTrap).toEqual({ ownerSeat: 0, trapCardIds: ["S-8"] });

    r = dispatch(r.state, { type: "caesar_cut", seat: 1, removeCardIds: ["S-8"] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "PALLAS_TRAP_DISARMED" && e.ownerSeat === 0)).toBe(true);
    expect(r.state.activeTableTrap).toBeNull();

    // Endgame rule: if counter-player empties hand on a trapped play, they still win normally
    const endState = setupControlledPlayState({
      landlordSeat: 0,
      characters: ["s_q_pallas", "h_q_judith", "c_j_lancelot"],
      hands: [
        ["S-7", "S-3"],
        ["H-A"],
        ["C-2", "D-2"],
      ],
    });
    if (endState.seats[0].skillState.kind === "pallas") {
      endState.seats[0].skillState.trappedCardIds = ["S-7"];
      endState.seats[0].skillState.placedCount = 1;
    }
    let er = dispatch(endState, { type: "play_cards", seat: 0, cardIds: ["S-7"] });
    er = dispatch(er.state, { type: "play_cards", seat: 1, cardIds: ["H-A"] });
    expect(er.ok).toBe(true);
    expect(er.state.phase).toBe("round_end");
    expect(er.state.settlement?.winnerSeat).toBe(1);
    expect(er.events.some((e) => e.type === "PALLAS_TRAP_TRIGGERED")).toBe(false);
  });
});

describe("Interactive table props (egg & cappuccino)", () => {
  it("throws free egg without deducting score, deducts 10 score for cappuccino, and validates target & balance", () => {
    const base = createGameState({
      seed: 99,
      seats: [
        { characterId: "lahire", isAI: false, score: 15 },
        { characterId: "caesar", isAI: true, score: 1000 },
        { characterId: "h_q_judith", isAI: true, score: 1000 },
      ],
    });
    const started = dispatch(base, { type: "start_round", seed: 99, skipDraft: true });
    expect(started.ok).toBe(true);

    // Reject self-target
    const selfRes = dispatch(started.state, { type: "throw_prop", seat: 0, targetSeat: 0, prop: "egg" });
    expect(selfRes.ok).toBe(false);
    expect(selfRes.error?.code).toBe("INVALID_TARGET");

    // Free egg: cost 0, score stays 15
    const eggRes = dispatch(started.state, { type: "throw_prop", seat: 0, targetSeat: 1, prop: "egg" });
    expect(eggRes.ok).toBe(true);
    expect(eggRes.state.seats[0].score).toBe(15);
    expect(eggRes.events).toContainEqual({
      type: "PROP_THROWN",
      fromSeat: 0,
      targetSeat: 1,
      prop: "egg",
      cost: 0,
    });

    // Cappuccino: costs 10 -> score becomes 5
    const capRes = dispatch(eggRes.state, { type: "throw_prop", seat: 0, targetSeat: 2, prop: "cappuccino" });
    expect(capRes.ok).toBe(true);
    expect(capRes.state.seats[0].score).toBe(5);
    expect(capRes.events).toContainEqual({
      type: "PROP_THROWN",
      fromSeat: 0,
      targetSeat: 2,
      prop: "cappuccino",
      cost: 10,
    });

    // Second cappuccino fails with INSUFFICIENT_SCORE (only 5 left)
    const poorRes = dispatch(capRes.state, { type: "throw_prop", seat: 0, targetSeat: 2, prop: "cappuccino" });
    expect(poorRes.ok).toBe(false);
    expect(poorRes.error?.code).toBe("INSUFFICIENT_SCORE");
  });
});
