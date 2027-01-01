import { describe, expect, it } from "vitest";
import {
  PLAYABLE_CHARACTER_IDS,
  STANDARD_UNO_DECK,
  UNO_AI_POLICIES,
  UNO_FEATURE_COUNT,
  UNO_TRAINING_SUMMARY,
  analyzeCombo,
  canMatchPureUnoCards,
  chooseUnoBlackDraw4Color,
  createEmptyUnoTableState,
  createGameState,
  decideBid,
  decideBluffChallenge,
  decideCaesarReaction,
  decideCharlesDecree,
  decideDouble,
  decideDraftHero,
  decideJudithThorn,
  decidePallasTraps,
  decideRachelPick,
  decideTurnAction,
  decideUnoSkipBomb,
  dispatch,
  extractHighestWeightCombo,
  getCardById,
  getUnoAIPolicy,
  hasAnyUnoLegalMove,
  projectStateForSeat,
  sanitizeEventsForSeat,
  verifyDeckConservation,
  type Card,
  type GameState,
  type SeatIndex,
} from "../src/index.js";

function c(id: string): Card {
  const found = getCardById(id);
  if (!found) throw new Error(`Missing card ${id}`);
  return found;
}

function setupUnoTurnPlay(
  options?: {
    readonly seed?: number;
  },
): GameState {
  const ruleMode = "uno" as const;
  let state = createGameState({
    seed: options?.seed ?? 20261231,
    config: { ruleMode },
  });
  let res = dispatch(state, { type: "start_round", skipDraft: true, seed: options?.seed ?? 20261231 });
  expect(res.ok).toBe(true);
  state = res.state;

  if (state.phase === "hero_intro") {
    for (const s of [0, 1, 2] as const) {
      res = dispatch(state, { type: "confirm_intro", seat: s });
      expect(res.ok).toBe(true);
      state = res.state;
    }
  }

  expect(state.phase).toBe("bidding");
  res = dispatch(state, { type: "place_bid", seat: 0, bid: 3 });
  expect(res.ok).toBe(true);
  state = res.state;
  res = dispatch(state, { type: "place_bid", seat: 1, bid: 0 });
  expect(res.ok).toBe(true);
  state = res.state;
  res = dispatch(state, { type: "place_bid", seat: 2, bid: 0 });
  expect(res.ok).toBe(true);
  state = res.state;

  expect(state.phase).toBe("landlord_reveal");
  expect(state.landlordSeat).toBe(0);
  // Landlord bottom cards = 3 poker + 1 UNO action card
  expect(state.bottomCards.length).toBe(4);
  expect(state.bottomCards.filter((x) => x.unoAction !== undefined).length).toBe(1);

  res = dispatch(state, { type: "confirm_landlord" });
  expect(res.ok).toBe(true);
  state = res.state;

  expect(state.phase).toBe("doubling");
  for (let i = 0; i < 3; i += 1) {
    res = dispatch(state, { type: "choose_double", seat: state.currentSeat, factor: 1 });
    expect(res.ok).toBe(true);
    state = res.state;
  }

  expect(state.phase).toBe("turn_play");
  expect(state.currentSeat).toBe(0);
  expect(verifyDeckConservation(state)).toEqual({ ok: true });
  return state;
}

/** Moves specific card IDs from wherever they live in state into target seat's hand, keeping conservation valid. */
function giveCardsToSeat(state: GameState, seat: SeatIndex, cardIds: readonly string[]): void {
  const wanted = new Set(cardIds);
  const collected: Card[] = [];
  const pullFrom = (pile: Card[]): Card[] =>
    pile.filter((card) => {
      if (wanted.has(card.id)) {
        wanted.delete(card.id);
        collected.push(card);
        return false;
      }
      return true;
    });

  for (const s of [0, 1, 2] as const) {
    state.seats[s].hand = pullFrom(state.seats[s].hand);
  }
  state.bottomCards = pullFrom(state.bottomCards);
  state.tableCards = pullFrom(state.tableCards);
  state.discardPile = pullFrom(state.discardPile);
  state.unoDrawPile = pullFrom(state.unoDrawPile);
  state.unoDiscardPile = pullFrom(state.unoDiscardPile);

  if (wanted.size > 0) {
    throw new Error(`Could not locate cards: ${[...wanted].join(", ")}`);
  }
  state.seats[seat].hand.push(...collected);
  if (state.unoState) {
    state.unoState.drawPileCount = state.unoDrawPile.length;
    state.unoState.discardPileCount = state.unoDiscardPile.length;
  }
}

describe("UNO deck & mode setup", () => {
  it("constructs exact 100-card UNO deck with color/suit and 1->A, 2->2 mapping", () => {
    expect(STANDARD_UNO_DECK.length).toBe(100);
    expect(STANDARD_UNO_DECK.filter((x) => x.unoAction === undefined).length).toBe(72);
    expect(STANDARD_UNO_DECK.filter((x) => x.unoAction === "skip").length).toBe(8);
    expect(STANDARD_UNO_DECK.filter((x) => x.unoAction === "reverse").length).toBe(8);
    expect(STANDARD_UNO_DECK.filter((x) => x.unoAction === "draw2").length).toBe(8);
    expect(STANDARD_UNO_DECK.filter((x) => x.unoAction === "draw4").length).toBe(4);

    // Color <-> suit mapping & number mapping
    const red1 = c("UNO-R-1-1");
    expect(red1.suit).toBe("H");
    expect(red1.rank).toBe("A");
    expect(red1.rankValue).toBe(14);
    expect(red1.isRed).toBe(true);

    const yellow2 = c("UNO-Y-2-1");
    expect(yellow2.suit).toBe("D");
    expect(yellow2.rank).toBe("2");
    expect(yellow2.rankValue).toBe(15);

    const blue7 = c("UNO-B-7-1");
    expect(blue7.suit).toBe("S");
    expect(blue7.rank).toBe("7");
    expect(blue7.isRed).toBe(false);

    const green9 = c("UNO-G-9-2");
    expect(green9.suit).toBe("C");
    expect(green9.rank).toBe("9");
  });

  it("pure UNO mode skips hero draft & intro, disables hero skills, and gives landlord 1 UNO action card", () => {
    const state = createGameState({ seed: 99, config: { ruleMode: "uno" } });
    const startRes = dispatch(state, { type: "start_round", seed: 99 });
    expect(startRes.ok).toBe(true);
    expect(startRes.state.phase).toBe("bidding");
    for (const s of [0, 1, 2] as const) {
      expect(startRes.state.seats[s].skillState.kind).toBe("none");
    }
    expect(startRes.state.bottomCards.length).toBe(4);
    expect(startRes.state.bottomCards.filter((x) => x.unoAction !== undefined).length).toBe(1);
    expect(startRes.state.unoDrawPile.length).toBe(99);
    expect(verifyDeckConservation(startRes.state)).toEqual({ ok: true });
  });
});

describe("UNO dual-track rules & highest-weight pattern extraction", () => {
  it("extracts highest-weight DDZ pattern: bomb > airplane > double_straight > straight > triple > pair > single", () => {
    // User's exact example: 2, 6, 6, 8, 9 -> extracts pair 6 (NOT single 2!)
    const ex = extractHighestWeightCombo([
      c("UNO-R-2-1"),
      c("UNO-B-6-1"),
      c("UNO-R-6-1"),
      c("UNO-Y-8-1"),
      c("UNO-G-9-1"),
    ]);
    expect(ex?.kind).toBe("pair");
    expect(ex?.mainRank).toBe(6);

    // Pair tie picks higher rank (99 > 33)
    const pairs = extractHighestWeightCombo([
      c("UNO-R-3-1"),
      c("UNO-B-3-1"),
      c("UNO-R-9-1"),
      c("UNO-G-9-1"),
      c("UNO-Y-2-1"),
    ]);
    expect(pairs?.kind).toBe("pair");
    expect(pairs?.mainRank).toBe(9);

    // Straight beats triple/pair/single
    const str = extractHighestWeightCombo([
      c("UNO-R-3-1"),
      c("UNO-B-4-1"),
      c("UNO-G-5-1"),
      c("UNO-Y-6-1"),
      c("UNO-R-7-1"),
      c("UNO-B-7-1"),
    ]);
    expect(str?.kind).toBe("straight");
    expect(str?.mainRank).toBe(7);

    // Non-DDZ 5-card hand with 4-of-a-kind extracts bomb
    const bomb = extractHighestWeightCombo([
      c("UNO-R-5-1"),
      c("UNO-B-5-1"),
      c("UNO-G-5-1"),
      c("UNO-Y-5-1"),
      c("UNO-R-3-1"),
    ]);
    expect(bomb?.kind).toBe("bomb");
    expect(bomb?.mainRank).toBe(5);

    // Exact 6-card DDZ four_two_singles stays four_two_singles
    const fourTwo = extractHighestWeightCombo([
      c("UNO-R-5-1"),
      c("UNO-B-5-1"),
      c("UNO-G-5-1"),
      c("UNO-Y-5-1"),
      c("UNO-R-3-1"),
      c("UNO-B-4-1"),
    ]);
    expect(fourTwo?.kind).toBe("four_two_singles");
    expect(fourTwo?.mainRank).toBe(5);
  });

  it("enforces single-card dual track: pure UNO follows color/number; DDZ rank beat requires poker card", () => {
    let state = setupUnoTurnPlay();
    giveCardsToSeat(state, 0, ["S-2", "H-3"]);
    giveCardsToSeat(state, 1, ["UNO-B-3-1", "UNO-G-4-1", "H-K"]);
    giveCardsToSeat(state, 2, ["UNO-G-4-2", "D-4", "UNO-B-5-1"]);

    // Seat 0 plays S-2 (Blue 2)
    let res = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-2"] });
    expect(res.ok).toBe(true);
    state = res.state;

    // Seat 1 cannot play pure UNO Green 4 on S-2 (wrong color & wrong number)
    let bad = dispatch(state, { type: "play_cards", seat: 1, cardIds: ["UNO-G-4-1"] });
    expect(bad.ok).toBe(false);

    // Seat 1 CAN play pure UNO Blue 3 on S-2 (Blue matches Spade!)
    res = dispatch(state, { type: "play_cards", seat: 1, cardIds: ["UNO-B-3-1"] });
    expect(res.ok).toBe(true);
    state = res.state;

    // Seat 2 CANNOT play pure UNO Green 4 on Blue 3 (pure UNO must follow UNO track!)
    bad = dispatch(state, { type: "play_cards", seat: 2, cardIds: ["UNO-G-4-2"] });
    expect(bad.ok).toBe(false);

    // Seat 2 CAN play poker D-4 on Blue 3 (DDZ track: poker 4 > 3!)
    res = dispatch(state, { type: "play_cards", seat: 2, cardIds: ["D-4"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(verifyDeckConservation(state)).toEqual({ ok: true });
  });

  it("enforces multi-card Example 1 (34567 -> 1-to-1 color-matched 26689 -> DDZ beats extracted pair 6)", () => {
    let state = setupUnoTurnPlay();
    // Seat 0 leads H-3, S-4, H-5, D-6, C-7 (2R, 1B, 1Y, 1G)
    giveCardsToSeat(state, 0, ["H-3", "S-4", "H-5", "D-6", "C-7", "H-K"]);
    // Seat 1 holds 5 non-consecutive pure UNO cards matching 2R, 1B, 1Y, 1G -> 2, 6, 6, 8, 9
    giveCardsToSeat(state, 1, ["UNO-R-2-1", "UNO-B-6-1", "UNO-R-6-1", "UNO-Y-8-1", "UNO-G-9-1", "UNO-R-4-1", "S-A"]);
    // Seat 2 holds poker pair 55 (loses to 66) and pair 77 (beats 66)
    giveCardsToSeat(state, 2, ["D-5", "C-5", "H-7", "S-7", "D-K"]);

    let res = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["H-3", "S-4", "H-5", "D-6", "C-7"],
    });
    expect(res.ok).toBe(true);
    state = res.state;

    // Seat 1 plays 2,6,6,8,9 with exact 1-to-1 color match
    expect(
      canMatchPureUnoCards(
        [c("UNO-R-2-1"), c("UNO-B-6-1"), c("UNO-R-6-1"), c("UNO-Y-8-1"), c("UNO-G-9-1")],
        [c("H-3"), c("S-4"), c("H-5"), c("D-6"), c("C-7")],
      ),
    ).toBe(true);

    res = dispatch(state, {
      type: "play_cards",
      seat: 1,
      cardIds: ["UNO-R-2-1", "UNO-B-6-1", "UNO-R-6-1", "UNO-Y-8-1", "UNO-G-9-1"],
    });
    expect(res.ok).toBe(true);
    state = res.state;
    // System extracted pair 6!
    expect(state.tableCombo?.kind).toBe("pair");
    expect(state.tableCombo?.mainRank).toBe(6);
    expect(state.unoState?.extractedComboActive).toBe(true);

    // Seat 2 cannot beat extracted pair 6 with pair 5
    const badPair = dispatch(state, { type: "play_cards", seat: 2, cardIds: ["D-5", "C-5"] });
    expect(badPair.ok).toBe(false);

    // Seat 2 CAN beat extracted pair 6 with poker pair 7!
    res = dispatch(state, { type: "play_cards", seat: 2, cardIds: ["H-7", "S-7"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.unoState?.extractedComboActive).toBe(false);
    expect(verifyDeckConservation(state)).toEqual({ ok: true });
  });

  it("forbids non-combo multi-card pure UNO on free lead (Rule 2.A) and caps bombs at 4 cards", () => {
    const state = setupUnoTurnPlay();
    giveCardsToSeat(state, 0, ["UNO-R-3-1", "UNO-R-5-1", "UNO-R-8-1", "S-7", "H-7", "D-7", "C-7", "UNO-R-7-1"]);

    // Non-combo 3 red UNO cards rejected on lead
    const badLead = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["UNO-R-3-1", "UNO-R-5-1", "UNO-R-8-1"],
    });
    expect(badLead.ok).toBe(false);

    // 5-of-a-kind bomb rejected (bomb cap remains 4!)
    const bad5Bomb = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-7", "H-7", "D-7", "C-7", "UNO-R-7-1"],
    });
    expect(bad5Bomb.ok).toBe(false);
  });
});

describe("UNO pass draw, reshuffle & action cards", () => {
  it("draws 1 UNO card on every pass, sanitizes event for other seats, and reshuffles discard pile when empty", () => {
    let state = setupUnoTurnPlay();
    giveCardsToSeat(state, 0, ["H-9", "S-K"]);
    giveCardsToSeat(state, 1, ["H-3", "D-4"]);

    // Force draw pile to 1 card and move rest to unoDiscardPile to test automatic reshuffle
    while (state.unoDrawPile.length > 1) {
      state.unoDiscardPile.push(state.unoDrawPile.pop()!);
    }
    state.unoState!.drawPileCount = state.unoDrawPile.length;
    state.unoState!.discardPileCount = state.unoDiscardPile.length;

    let res = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["H-9"] });
    expect(res.ok).toBe(true);
    state = res.state;

    const handBefore1 = state.seats[1].hand.length;
    res = dispatch(state, { type: "pass", seat: 1 });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.seats[1].hand.length).toBe(handBefore1 + 1);
    const drawEv = res.events.find((e) => e.type === "UNO_CARDS_DRAWN");
    expect(drawEv && drawEv.type === "UNO_CARDS_DRAWN" && drawEv.count).toBe(1);
    // Anti-cheat sanitization hides drawn card from other seats
    const sanitized = sanitizeEventsForSeat(res.events, 0).find((e) => e.type === "UNO_CARDS_DRAWN");
    expect(sanitized && sanitized.type === "UNO_CARDS_DRAWN" && sanitized.cards).toBeNull();

    // Seat 2 passes -> triggers reshuffle of unoDiscardPile!
    const handBefore2 = state.seats[2].hand.length;
    res = dispatch(state, { type: "pass", seat: 2 });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.seats[2].hand.length).toBe(handBefore2 + 1);
    const reshuffleEv = res.events.find((e) => e.type === "UNO_CARDS_DRAWN");
    expect(reshuffleEv && reshuffleEv.type === "UNO_CARDS_DRAWN" && reshuffleEv.reshuffled).toBe(true);
    expect(verifyDeckConservation(state)).toEqual({ ok: true });
  });

  it("executes A+2 -> B+2 -> C bomb forward-pass penalty chain (both A-eats and A-counter-bombs -> B-eats)", () => {
    // Scenario 1: A +2, B +2, C Bomb -> A passes -> A eats +4, C leads!
    let state = setupUnoTurnPlay();
    giveCardsToSeat(state, 0, ["UNO-R-D2-1", "H-3"]);
    giveCardsToSeat(state, 1, ["UNO-B-D2-1", "UNO-R-SKIP-1", "UNO-R-REV-1", "S-3"]);
    giveCardsToSeat(state, 2, ["S-7", "H-7", "D-7", "C-7", "C-3"]);
    // Ensure Seat 0 has no bomb
    state.seats[0].hand = [c("UNO-R-D2-1"), c("H-3")];

    // A (seat 0) leads Red +2
    let res = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["UNO-R-D2-1"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.unoState?.pendingDraw).toBe(2);

    // B (seat 1) CANNOT play Skip or Reverse to dodge +2
    expect(dispatch(state, { type: "play_cards", seat: 1, cardIds: ["UNO-R-SKIP-1"] }).ok).toBe(false);
    expect(dispatch(state, { type: "play_cards", seat: 1, cardIds: ["UNO-R-REV-1"] }).ok).toBe(false);

    // B stacks Blue +2 -> pendingDraw = 4
    res = dispatch(state, { type: "play_cards", seat: 1, cardIds: ["UNO-B-D2-1"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.unoState?.pendingDraw).toBe(4);
    expect(state.currentSeat).toBe(2);

    // C (seat 2) plays Bomb 7777 -> skips penalty & passes +4 forward to A (seat 0)!
    res = dispatch(state, { type: "play_cards", seat: 2, cardIds: ["S-7", "H-7", "D-7", "C-7"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.unoState?.pendingDraw).toBe(4);
    expect(state.unoState?.pendingDrawKind).toBe("bomb");
    expect(state.currentSeat).toBe(0);

    // A has no bigger bomb -> passes -> A draws 4 UNO cards (not 5!) and A acts next, locked to preceding Blue +2 (♠)!
    const seat0Before = state.seats[0].hand.length;
    res = dispatch(state, { type: "pass", seat: 0 });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.seats[0].hand.length).toBe(seat0Before + 4);
    expect(state.unoState?.pendingDraw).toBe(0);
    expect(state.currentSeat).toBe(0);
    expect(state.unoState?.tableActionCard).toBe("draw2");
    expect(state.unoState?.tableActionColor).toBe("blue");
    // A cannot freely lead wrong-color H-3 (red); must follow blue (♠)!
    expect(dispatch(state, { type: "play_cards", seat: 0, cardIds: ["H-3"] }).ok).toBe(false);

    // Scenario 2: A +2, B +2, C Bomb 7777, A counter-bombs 9999 -> B passes -> B eats +4 and acts next locked to Blue +2 (♠)!
    let state2 = setupUnoTurnPlay({ seed: 555 });
    giveCardsToSeat(state2, 0, ["UNO-R-D2-1", "S-9", "H-9", "D-9", "C-9", "H-3"]);
    giveCardsToSeat(state2, 1, ["UNO-B-D2-1", "D-3", "S-5"]);
    giveCardsToSeat(state2, 2, ["S-7", "H-7", "D-7", "C-7", "C-3"]);

    state2 = dispatch(state2, { type: "play_cards", seat: 0, cardIds: ["UNO-R-D2-1"] }).state;
    state2 = dispatch(state2, { type: "play_cards", seat: 1, cardIds: ["UNO-B-D2-1"] }).state;
    state2 = dispatch(state2, { type: "play_cards", seat: 2, cardIds: ["S-7", "H-7", "D-7", "C-7"] }).state;

    // A counter-bombs with 9999 -> passes +4 forward to B!
    res = dispatch(state2, { type: "play_cards", seat: 0, cardIds: ["S-9", "H-9", "D-9", "C-9"] });
    expect(res.ok).toBe(true);
    state2 = res.state;
    expect(state2.currentSeat).toBe(1);
    expect(state2.unoState?.pendingDraw).toBe(4);
    expect(state2.unoState?.pendingDrawKind).toBe("bomb");

    const seat1Before = state2.seats[1].hand.length;
    res = dispatch(state2, { type: "pass", seat: 1 });
    expect(res.ok).toBe(true);
    state2 = res.state;
    expect(state2.seats[1].hand.length).toBe(seat1Before + 4);
    expect(state2.unoState?.pendingDraw).toBe(0);
    expect(state2.currentSeat).toBe(1);
    expect(state2.unoState?.tableActionCard).toBe("draw2");
    expect(state2.unoState?.tableActionColor).toBe("blue");
    // B cannot play Diamond (yellow) D-3, CAN play Spade (blue) S-5!
    expect(dispatch(state2, { type: "play_cards", seat: 1, cardIds: ["D-3"] }).ok).toBe(false);
    res = dispatch(state2, { type: "play_cards", seat: 1, cardIds: ["S-5"] });
    expect(res.ok).toBe(true);
    state2 = res.state;
    expect(state2.unoState?.tableActionColor).toBeNull();
    expect(verifyDeckConservation(state2)).toEqual({ ok: true });

    // Scenario 3: Direct +2 penalty (no bomb): Seat 0 plays Red +2 -> Seat 1 eats +2 -> Seat 1 acts next locked to Red (♥)!
    let state3 = setupUnoTurnPlay({ seed: 556 });
    giveCardsToSeat(state3, 0, ["UNO-R-D2-1", "C-3"]);
    giveCardsToSeat(state3, 1, ["S-6", "H-6"]);
    state3 = dispatch(state3, { type: "play_cards", seat: 0, cardIds: ["UNO-R-D2-1"] }).state;
    state3 = dispatch(state3, { type: "pass", seat: 1 }).state;
    expect(state3.currentSeat).toBe(1);
    expect(state3.unoState?.pendingDraw).toBe(0);
    expect(state3.unoState?.tableActionCard).toBe("draw2");
    expect(state3.unoState?.tableActionColor).toBe("red");
    expect(dispatch(state3, { type: "play_cards", seat: 1, cardIds: ["S-6"] }).ok).toBe(false);
    res = dispatch(state3, { type: "play_cards", seat: 1, cardIds: ["H-6"] });
    expect(res.ok).toBe(true);
    expect(verifyDeckConservation(res.state)).toEqual({ ok: true });
  });

  it("allows Black +4 to declare a color/suit while whoever eats + cards acts first, and randomizes pure UNO portraits", () => {
    let state = setupUnoTurnPlay({ seed: 901 });
    // Pure UNO assigns 3 distinct randomized character portraits
    const portraitsA = state.seats.map((s) => s.characterId);
    expect(new Set(portraitsA).size).toBe(3);
    const stateOtherSeed = setupUnoTurnPlay({ seed: 902 });
    const portraitsB = stateOtherSeed.seats.map((s) => s.characterId);
    expect(new Set(portraitsB).size).toBe(3);
    expect(portraitsA).not.toEqual(portraitsB);

    giveCardsToSeat(state, 0, ["UNO-W-D4-1", "H-5"]);
    giveCardsToSeat(state, 1, ["UNO-W-D4-2", "D-6"]);
    giveCardsToSeat(state, 2, ["H-9", "C-5", "UNO-B-4-1"]);

    // Seat 0 leads Black +4 declaring Blue (♠)
    let res = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["UNO-W-D4-1"],
      options: { unoChosenColor: "blue" },
    });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.unoState?.pendingDraw).toBe(4);
    expect(state.unoState?.pendingDrawKind).toBe("draw4");
    expect(state.unoState?.tableActionCard).toBe("draw4");
    expect(state.unoState?.tableActionColor).toBe("blue");
    expect(state.unoState?.anchorColors).toEqual(["blue"]);
    const ev1 = res.events.find((e) => e.type === "UNO_ACTION_PLAYED");
    expect(ev1 && ev1.type === "UNO_ACTION_PLAYED" && ev1.chosenColor).toBe("blue");

    // Seat 1 stacks a second Black +4 declaring Green (♣) -> pendingDraw = 8, declared color updates to green
    res = dispatch(state, {
      type: "play_cards",
      seat: 1,
      cardIds: ["UNO-W-D4-2"],
      options: { unoChosenColor: "green" },
    });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.unoState?.pendingDraw).toBe(8);
    expect(state.unoState?.tableActionColor).toBe("green");
    expect(state.currentSeat).toBe(2);

    // Seat 2 eats the +8 penalty -> draws 8 UNO cards AND acts immediately next (吃到+牌就是先手) under declared Green (♣)!
    const seat2Before = state.seats[2].hand.length;
    res = dispatch(state, { type: "pass", seat: 2 });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.seats[2].hand.length).toBe(seat2Before + 8);
    expect(state.unoState?.pendingDraw).toBe(0);
    expect(state.unoState?.tableActionCard).toBe("draw4");
    expect(state.unoState?.tableActionColor).toBe("green");
    expect(state.currentSeat).toBe(2);
    expect(state.lastPlaySeat).toBe(1);
    expect(verifyDeckConservation(state)).toEqual({ ok: true });

    // Seat 2 CANNOT follow with Heart (red) poker card H-9
    expect(dispatch(state, { type: "play_cards", seat: 2, cardIds: ["H-9"] }).ok).toBe(false);

    // Seat 2 CAN follow with Club (green) poker card C-5!
    res = dispatch(state, { type: "play_cards", seat: 2, cardIds: ["C-5"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.unoState?.tableActionCard).toBeNull();
    expect(state.unoState?.tableActionColor).toBeNull();
    expect(verifyDeckConservation(state)).toEqual({ ok: true });

    // Verify pass-to-clear conservation: Seat 0 leads +4 (yellow), Seat 1 eats +4 -> Seat 1 acts first, passes -> Seat 2 passes -> clears to Seat 0!
    let state2 = setupUnoTurnPlay({ seed: 902 });
    giveCardsToSeat(state2, 0, ["UNO-W-D4-1", "H-3"]);
    giveCardsToSeat(state2, 1, ["S-4"]);
    giveCardsToSeat(state2, 2, ["S-5"]);
    state2 = dispatch(state2, {
      type: "play_cards",
      seat: 0,
      cardIds: ["UNO-W-D4-1"],
      options: { unoChosenColor: "yellow" },
    }).state;
    state2 = dispatch(state2, { type: "pass", seat: 1 }).state;
    expect(state2.currentSeat).toBe(1);
    expect(state2.unoState?.tableActionColor).toBe("yellow");
    state2 = dispatch(state2, { type: "pass", seat: 1 }).state;
    expect(state2.currentSeat).toBe(2);
    expect(state2.unoState?.tableActionColor).toBe("yellow");
    state2 = dispatch(state2, { type: "pass", seat: 2 }).state;
    expect(state2.currentSeat).toBe(0);
    expect(state2.tableCards).toHaveLength(0);
    expect(state2.unoState?.tableActionColor).toBeNull();
    expect(verifyDeckConservation(state2)).toEqual({ ok: true });
  });

  it("handles Reverse (direction flip, bomb cancels reverse, color/suit follow) and Skip (smart bomb counter)", () => {
    let state = setupUnoTurnPlay({ seed: 888 });
    giveCardsToSeat(state, 0, ["H-7", "S-7", "UNO-R-REV-1", "UNO-B-SKIP-1", "H-3"]);
    giveCardsToSeat(state, 1, ["S-8", "H-8", "D-8", "C-8", "D-3"]);
    giveCardsToSeat(state, 2, ["H-9", "S-9", "UNO-R-5-1", "UNO-B-4-1"]);

    // Seat 0 leads Pair 7 (H-7, S-7 -> anchor colors: red & blue!)
    let res = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["H-7", "S-7"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.unoState?.anchorColors.sort()).toEqual(["blue", "red"]);

    // Seat 1 passes -> draws 1 UNO card; turn to Seat 2
    state = dispatch(state, { type: "pass", seat: 1 }).state;
    // Seat 2 passes -> trick clears, turn back to Seat 0
    state = dispatch(state, { type: "pass", seat: 2 }).state;
    expect(state.currentSeat).toBe(0);

    // Seat 0 leads Red Reverse -> direction becomes -1, next seat is Seat 2!
    res = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["UNO-R-REV-1"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.turnDirection).toBe(-1);
    expect(state.currentSeat).toBe(2);

    // Seat 2 cannot play Blue UNO or Spade poker on Red Reverse ("不炸就按照花色来")
    expect(dispatch(state, { type: "play_cards", seat: 2, cardIds: ["UNO-B-4-1"] }).ok).toBe(false);
    expect(dispatch(state, { type: "play_cards", seat: 2, cardIds: ["S-9"] }).ok).toBe(false);

    // Seat 2 CAN play Heart poker H-9 (matching Red!)
    res = dispatch(state, { type: "play_cards", seat: 2, cardIds: ["H-9"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.turnDirection).toBe(-1); // reverse stayed since Seat 2 didn't bomb!

    // Clear trick back to Seat 0 and test Bomb cancelling Reverse!
    state = dispatch(state, { type: "pass", seat: 1 }).state;
    state = dispatch(state, { type: "pass", seat: 0 }).state;
    expect(state.currentSeat).toBe(2);

    // Give Seat 2 a Red Reverse, Seat 1 has bomb 8888 (direction is -1, so next after 2 is 1!)
    giveCardsToSeat(state, 2, ["UNO-R-REV-2"]);
    res = dispatch(state, { type: "play_cards", seat: 2, cardIds: ["UNO-R-REV-2"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.turnDirection).toBe(1); // flipped -1 -> +1, next is Seat 0!

    // Now let Seat 0 play Blue Skip targeting Seat 1 (who holds Bomb 8888!) -> opens uno_skip_counter!
    state = dispatch(state, { type: "pass", seat: 0 }).state;
    state = dispatch(state, { type: "pass", seat: 1 }).state;
    // Now Seat 2 leads freely; pass to Seat 0
    giveCardsToSeat(state, 2, ["S-6"]);
    state = dispatch(state, { type: "play_cards", seat: 2, cardIds: ["S-6"] }).state;
    // Seat 0 plays Blue Skip (matches S-6!) -> Seat 1 has bomb 8888 -> opens uno_skip_counter!
    res = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["UNO-B-SKIP-1"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.phase).toBe("pending_resolve");
    expect(state.pendingResolve?.kind).toBe("uno_skip_counter");
    expect(state.pendingResolve?.responderSeat).toBe(1);
    const view1 = projectStateForSeat(state, 1);
    expect(view1.pendingResolve?.kind).toBe("uno_skip_counter");
    expect(view1.pendingResolve?.canAct).toBe(true);

    // Seat 1 bombs out of the Skip!
    res = dispatch(state, { type: "uno_skip_bomb", seat: 1, cardIds: ["S-8", "H-8", "D-8", "C-8"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.phase).toBe("turn_play");
    expect(state.lastPlaySeat).toBe(1);
    expect(state.currentSeat).toBe(2);
    expect(res.events.some((e) => e.type === "UNO_ACTION_COUNTERED" && e.action === "skip")).toBe(true);
    expect(verifyDeckConservation(state)).toEqual({ ok: true });
  });

  it("cancels UNO Reverse direction flip when the immediate next seat responds with a Bomb", () => {
    let state = setupUnoTurnPlay({ seed: 321 });
    giveCardsToSeat(state, 0, ["UNO-R-REV-1", "H-3"]);
    giveCardsToSeat(state, 2, ["S-10", "H-10", "D-10", "C-10", "D-4"]);

    // Seat 0 leads Red Reverse -> direction becomes -1, next seat is Seat 2
    let res = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["UNO-R-REV-1"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.turnDirection).toBe(-1);
    expect(state.currentSeat).toBe(2);

    // Seat 2 drops Bomb 10101010 -> cancels Reverse and flips direction back to +1!
    res = dispatch(state, { type: "play_cards", seat: 2, cardIds: ["S-10", "H-10", "D-10", "C-10"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.turnDirection).toBe(1);
    expect(res.events.some((e) => e.type === "UNO_ACTION_COUNTERED" && e.action === "reverse")).toBe(true);
    // Direction restored to +1 -> next seat after 2 is Seat 0!
    expect(state.currentSeat).toBe(0);
    expect(verifyDeckConservation(state)).toEqual({ ok: true });
  });

  it("integrates Zhang Xuefeng legal-move detection with UNO plays", () => {
    let state = setupUnoTurnPlay({ seed: 444 });
    giveCardsToSeat(state, 0, ["S-2", "H-3"]);
    // Seat 1 only holds Blue UNO 3 (beats S-2 via UNO color match!) + low red poker card
    state.seats[1].hand = [c("UNO-B-3-1"), c("H-4")];
    // Give Seat 0 zhang_xuefeng in inventory and cast on Seat 1
    state.seats[0].itemInventory.zhang_xuefeng = 1;
    let res = dispatch(state, {
      type: "use_tactical_item",
      seat: 0,
      targetSeat: 1,
      item: "zhang_xuefeng",
    });
    expect(res.ok).toBe(true);
    state = res.state;

    // Seat 0 leads S-2
    res = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-2"] });
    expect(res.ok).toBe(true);
    state = res.state;

    // Seat 1 tries to pass despite holding legal UNO-B-3-1 -> eliminated by Zhang Xuefeng!
    res = dispatch(state, { type: "pass", seat: 1 });
    expect(res.ok).toBe(true);
    expect(res.state.phase).toBe("round_end");
    expect(res.events.some((e) => e.type === "SEAT_ELIMINATED" && e.seat === 1)).toBe(true);
  });

  it("never false-negatives hasAnyUnoLegalMove when lower-rank pure-UNO cards fail UNO-track matching before a higher Poker card or Bomb", () => {
    const unoState = createEmptyUnoTableState(80, 10);
    // Table has Spade 4 (blue). Hand has lower-rank Red UNO 5 (invalid pure-UNO follow) PLUS Poker C-K (valid DDZ single)!
    const handSingle = [c("UNO-R-5-2"), c("C-K")];
    expect(
      hasAnyUnoLegalMove(handSingle, {
        tableCards: [c("S-4")],
        tableCombo: analyzeCombo([c("S-4")]),
        beatTarget: analyzeCombo([c("S-4")]),
        unoState,
      }),
    ).toBe(true);

    // Table has Pair 5 (S-5, UNO-B-5-1). Hand has non-matching UNO pair 7 + valid Poker pair 2!
    const handPair = [c("UNO-R-7-1"), c("UNO-G-7-1"), c("S-2"), c("D-2")];
    expect(
      hasAnyUnoLegalMove(handPair, {
        tableCards: [c("S-5"), c("UNO-B-5-1")],
        tableCombo: analyzeCombo([c("S-5"), c("UNO-B-5-1")]),
        beatTarget: analyzeCombo([c("S-5"), c("UNO-B-5-1")]),
        unoState,
      }),
    ).toBe(true);

    // Table has Straight 3-7; hand has non-matching lower UNO cards + a mixed Bomb 6666!
    const straight = [c("S-3"), c("S-4"), c("S-5"), c("S-6"), c("S-7")];
    const handBomb = [c("UNO-R-3-1"), c("S-6"), c("D-6"), c("C-6"), c("UNO-G-6-1")];
    expect(
      hasAnyUnoLegalMove(handBomb, {
        tableCards: straight,
        tableCombo: analyzeCombo(straight),
        beatTarget: analyzeCombo(straight),
        unoState,
      }),
    ).toBe(true);
  });

  it("keeps penalty eater as next actor with preceding +2/+4 color lock when failing a Fog-of-War blind play", () => {
    let state = setupUnoTurnPlay({ seed: 555 });
    giveCardsToSeat(state, 0, ["UNO-G-D2-1", "H-3"]);
    giveCardsToSeat(state, 1, ["H-4", "D-5", "S-6"]);
    state.seats[0].itemInventory.fog_of_war = 1;

    // Cast Fog of War on Seat 1
    let res = dispatch(state, {
      type: "use_tactical_item",
      seat: 0,
      targetSeat: 1,
      item: "fog_of_war",
    });
    expect(res.ok).toBe(true);
    state = res.state;

    // Seat 0 plays Green +2 -> pendingDraw=2, tableActionColor="green", currentSeat=1
    res = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["UNO-G-D2-1"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(state.currentSeat).toBe(1);
    expect(state.unoState?.pendingDraw).toBe(2);

    // Seat 1 attempts an invalid blind play under Fog of War -> eats +2 AND remains currentSeat with green color lock!
    const beforeHandLen = state.seats[1].hand.length;
    res = dispatch(state, { type: "play_cards", seat: 1, cardIds: ["H-4"] });
    expect(res.ok).toBe(true);
    state = res.state;
    expect(res.events.some((e) => e.type === "FOG_PLAY_FAILED" && e.seat === 1 && !e.trickCleared)).toBe(true);
    expect(state.seats[1].hand.length).toBe(beforeHandLen + 2);
    expect(state.unoState?.pendingDraw).toBe(0);
    expect(state.currentSeat).toBe(1);
    expect(state.unoState?.tableActionCard).toBe("draw2");
    expect(state.unoState?.tableActionColor).toBe("green");
    expect(verifyDeckConservation(state)).toEqual({ ok: true });
  });
});

describe("UNO AI-vs-AI stress simulation", () => {
  const runSimulatedMatch = (seed: number): void => {
    let state = createGameState({
      seed,
      config: { ruleMode: "uno" },
      seats: [
        { isAI: true, name: "AI-0" },
        { isAI: true, name: "AI-1" },
        { isAI: true, name: "AI-2" },
      ],
    });
    let res = dispatch(state, { type: "start_round", seed });
    expect(res.ok).toBe(true);
    state = res.state;

    let steps = 0;
    const MAX_STEPS = 700;
    while (state.phase !== "round_end" && steps < MAX_STEPS) {
      steps += 1;
      expect(verifyDeckConservation(state)).toEqual({ ok: true });

      if (state.phase === "hero_draft") {
        const s = ([0, 1, 2] as const).find((x) => state.draftPicks[x] === null)!;
        const hero = decideDraftHero(projectStateForSeat(state, s));
        res = dispatch(state, { type: "pick_draft_hero", seat: s, characterId: hero });
      } else if (state.phase === "hero_intro") {
        const s = ([0, 1, 2] as const).find((x) => !state.introConfirmed[x])!;
        res = dispatch(state, { type: "confirm_intro", seat: s });
      } else if (state.phase === "bidding") {
        const s = state.bidEligibleSeats.find((x) => state.bids[x] === null)!;
        const bid = decideBid(projectStateForSeat(state, s));
        res = dispatch(state, { type: "place_bid", seat: s, bid });
      } else if (state.phase === "landlord_reveal") {
        res = dispatch(state, { type: "confirm_landlord" });
      } else if (state.phase === "doubling") {
        const s = state.currentSeat;
        res = dispatch(state, { type: "choose_double", seat: s, factor: decideDouble(projectStateForSeat(state, s)) });
      } else if (state.phase === "decree_setup") {
        const s = state.currentSeat;
        res = dispatch(state, { type: "choose_decree", seat: s, decreeId: decideCharlesDecree(projectStateForSeat(state, s)) });
      } else if (state.phase === "trap_setup") {
        const s = state.currentSeat;
        res = dispatch(state, { type: "confirm_traps", seat: s, cardIds: decidePallasTraps(projectStateForSeat(state, s)) });
      } else if (state.phase === "pending_resolve" && state.pendingResolve) {
        const p = state.pendingResolve;
        const view = projectStateForSeat(state, p.responderSeat);
        if (p.kind === "uno_skip_counter") {
          const d = decideUnoSkipBomb(view);
          res =
            d.action === "bomb"
              ? dispatch(state, { type: "uno_skip_bomb", seat: p.responderSeat, cardIds: d.cardIds })
              : dispatch(state, { type: "reaction_pass", seat: p.responderSeat });
        } else if (p.kind === "caesar_cut") {
          const d = decideCaesarReaction(view);
          res =
            d.action === "cut"
              ? dispatch(state, { type: "caesar_cut", seat: p.responderSeat, removeCardIds: d.removeCardIds })
              : dispatch(state, { type: "reaction_pass", seat: p.responderSeat });
        } else if (p.kind === "bluff_challenge") {
          const d = decideBluffChallenge(view);
          res = dispatch(state, { type: "challenge_bluff", seat: p.responderSeat, challenge: d.challenge });
        } else {
          const d = decideJudithThorn(view);
          res = dispatch(state, { type: "judith_thorn", seat: p.responderSeat, choice: d.choice, cardId: d.cardId });
        }
      } else if (state.phase === "turn_play") {
        const s = state.currentSeat;
        const view = projectStateForSeat(state, s);
        const d = decideTurnAction(view);
        if (d.type === "play_cards") {
          res = dispatch(state, { type: "play_cards", seat: s, cardIds: d.cardIds, options: d.options });
        } else if (d.type === "rachel_draw") {
          res = dispatch(state, { type: "rachel_draw", seat: s });
        } else if (d.type === "rachel_pick") {
          res = dispatch(state, { type: "rachel_pick", seat: s, cardIds: d.cardIds });
        } else if (d.type === "switch_decree") {
          res = dispatch(state, { type: "switch_decree", seat: s, decreeId: d.decreeId });
        } else if (d.type === "ogier_revolution") {
          res = dispatch(state, { type: "ogier_revolution", seat: s });
        } else {
          res = dispatch(state, { type: "pass", seat: s });
        }
      } else {
        throw new Error(`Unexpected phase ${state.phase}`);
      }

      expect(res.ok, `mode=uno seed=${seed} step=${steps} phase=${state.phase} err=${res.error?.code}:${res.error?.message}`).toBe(true);
      state = res.state;
    }

    expect(state.phase).toBe("round_end");
    expect(verifyDeckConservation(state)).toEqual({ ok: true });
  };

  it("completes 40 full pure-UNO AI matches with zero deadlocks, zero rejections, and strict 154-card conservation", () => {
    for (let i = 1; i <= 40; i += 1) {
      runSimulatedMatch(10000 + i * 137);
    }
  });
});

describe("14-Style Dedicated UNO AI & 1,000-Match Iterated Policies", () => {
  it("provides 14 distinct iterated UNO AI policies with 1,000-match training summary and non-collapsed style separation", () => {
    expect(PLAYABLE_CHARACTER_IDS).toHaveLength(14);
    expect(UNO_TRAINING_SUMMARY.totalMatches).toBe(1000);
    expect(UNO_TRAINING_SUMMARY.iterations).toBe(10);
    expect(UNO_TRAINING_SUMMARY.styles).toHaveLength(14);
    expect(UNO_TRAINING_SUMMARY.benchmarkVsPriorWinRate).toBeGreaterThan(0.5);

    const seenTags = new Set<string>();
    const seenNames = new Set<string>();
    for (const id of PLAYABLE_CHARACTER_IDS) {
      const pol = getUnoAIPolicy(id);
      expect(pol.styleId).toBe(id);
      expect(pol.version).toBeGreaterThan(1);
      expect(pol.weights).toHaveLength(UNO_FEATURE_COUNT);
      for (const w of pol.weights) expect(Number.isFinite(w)).toBe(true);
      seenTags.add(pol.styleTag);
      seenNames.add(pol.styleNameZh);
    }
    expect(seenTags.size).toBe(14);
    expect(seenNames.size).toBe(14);

    // Ensure all 14 styles remain genuinely distinct after iteration
    let minDist = Infinity;
    for (let i = 0; i < PLAYABLE_CHARACTER_IDS.length; i += 1) {
      for (let j = i + 1; j < PLAYABLE_CHARACTER_IDS.length; j += 1) {
        const a = UNO_AI_POLICIES[PLAYABLE_CHARACTER_IDS[i]!].weights;
        const b = UNO_AI_POLICIES[PLAYABLE_CHARACTER_IDS[j]!].weights;
        let sq = 0;
        for (let k = 0; k < UNO_FEATURE_COUNT; k += 1) {
          const d = a[k]! - b[k]!;
          sq += d * d;
        }
        minDist = Math.min(minDist, Math.sqrt(sq));
      }
    }
    expect(minDist).toBeGreaterThan(0.5);
  });

  it("adapts Black +4 color declaration to style color-starvation weight using public discard info only", () => {
    const state = setupUnoTurnPlay({ seed: 303 });
    // Seat 0 has 1 red card and 1 blue card remaining, while 12 blue cards are already in the public discard pile
    const remaining = [c("UNO-R-5-1"), c("UNO-B-5-1")];
    state.discardPile = [
      c("S-3"),
      c("S-4"),
      c("S-5"),
      c("S-6"),
      c("S-7"),
      c("S-8"),
      c("S-9"),
      c("S-10"),
      c("UNO-B-1-1"),
      c("UNO-B-2-1"),
      c("UNO-B-3-1"),
      c("UNO-B-4-1"),
    ];
    const view = projectStateForSeat(state, 0);
    // Cold counter (joker_black) has high starveColorWeight -> picks depleted blue to starve opponents!
    const blackPick = chooseUnoBlackDraw4Color(remaining, view, UNO_AI_POLICIES.joker_black);
    expect(blackPick).toBe("blue");
  });
});
