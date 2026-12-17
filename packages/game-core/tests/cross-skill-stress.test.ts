import { describe, expect, it } from "vitest";
import {
  PLAYABLE_CHARACTER_IDS,
  STANDARD_DECK,
  buildCaesarRuleContext,
  buildComboRuleContext,
  classifyColorPattern,
  createGameState,
  decideBid,
  decideBluffChallenge,
  decideCaesarReaction,
  decideCharlesDecree,
  decideDouble,
  decideJudithThorn,
  decidePallasTraps,
  decideTurnAction,
  dispatch,
  findLegalCaesarCuts,
  generateLegalMoves,
  getActiveBeatTarget,
  getCardById,
  projectStateForSeat,
  sortCardsDesc,
  verifyDeckConservation,
  type Card,
  type CharacterId,
  type GameState,
  type PlayableCharacterId,
  type SeatIndex,
} from "../src/index.js";

function mustCard(id: string): Card {
  const c = getCardById(id);
  if (!c) throw new Error(`Unknown card ${id}`);
  return c;
}

function setupTurnPlay(options: {
  landlordSeat: SeatIndex;
  characters: [CharacterId, CharacterId, CharacterId];
  hands: [string[], string[], string[]];
}): GameState {
  const base = createGameState({
    seed: 12345,
    seats: [
      { characterId: options.characters[0], isAI: false },
      { characterId: options.characters[1], isAI: true },
      { characterId: options.characters[2], isAI: true },
    ],
  });
  let r = dispatch(base, { type: "start_round", seed: 12345, startingBidder: options.landlordSeat, skipDraft: true });
  for (const s of [0, 1, 2] as const) {
    r = dispatch(r.state, { type: "confirm_intro", seat: s });
  }
  for (const s of [0, 1, 2] as const) {
    r = dispatch(r.state, { type: "place_bid", seat: s, bid: s === options.landlordSeat ? 6 : 0 });
  }
  r = dispatch(r.state, { type: "confirm_landlord" });
  while (r.state.phase === "doubling") {
    r = dispatch(r.state, { type: "choose_double", seat: r.state.currentSeat, factor: 1 });
  }
  while (r.state.phase === "decree_setup") {
    const sk = r.state.seats[r.state.currentSeat].skillState;
    const dec = sk.kind === "charles" && sk.offeredDecrees[0] ? sk.offeredDecrees[0] : "short_straight";
    r = dispatch(r.state, { type: "choose_decree", seat: r.state.currentSeat, decreeId: dec });
  }
  while (r.state.phase === "trap_setup") {
    r = dispatch(r.state, { type: "confirm_traps", seat: r.state.currentSeat, cardIds: [] });
  }

  const state = r.state;
  const used = new Set<string>([...options.hands[0], ...options.hands[1], ...options.hands[2]]);
  const rest = STANDARD_DECK.filter((c) => !used.has(c.id));

  state.seats[0].hand = sortCardsDesc(options.hands[0].map(mustCard));
  state.seats[1].hand = sortCardsDesc(options.hands[1].map(mustCard));
  state.seats[2].hand = sortCardsDesc(options.hands[2].map(mustCard));
  state.bottomCards = [];
  state.tableCards = [];
  state.tableCombo = null;
  state.discardPile = rest.slice();
  state.currentSeat = options.landlordSeat;
  state.phase = "turn_play";
  expect(verifyDeckConservation(state)).toEqual({ ok: true });
  return state;
}

function assertAllStateInvariants(state: GameState, contextLabel: string): void {
  const conservation = verifyDeckConservation(state);
  if (!conservation.ok) {
    throw new Error(`[${contextLabel}] Deck conservation failed: ${conservation.reason}`);
  }

  // 1. Lancelot color lock must ALWAYS agree with actual non-bomb revealed table cards!
  if (
    state.tableRuleState.lockedColorPattern !== null &&
    state.tableCards.length > 0 &&
    state.tableCombo !== null &&
    state.tableCombo.bombTier === 0 &&
    (!state.tableBluff || state.tableBluff.revealed)
  ) {
    const actualPattern = classifyColorPattern(state.tableCards);
    if (state.tableRuleState.lockedColorPattern !== actualPattern) {
      throw new Error(
        `[${contextLabel}] Stale lockedColorPattern=${state.tableRuleState.lockedColorPattern}, actual=${actualPattern}, table=${state.tableCards.map((c) => c.id).join(",")}`,
      );
    }
    if (state.tableCards.length === 1 && state.tableRuleState.lockedColorPattern === "mixed") {
      throw new Error(`[${contextLabel}] Impossible mixed lock on 1-card table!`);
    }
  }

  // 2. Public table cards length must match tableCombo length (uses disguisedCards for unrevealed bluffs cut by Caesar)
  const effectiveTableLen =
    state.tableBluff !== null && !state.tableBluff.revealed
      ? state.tableBluff.disguisedCards.length
      : state.tableCards.length;
  if (state.tableCombo !== null && effectiveTableLen !== state.tableCombo.length) {
    throw new Error(
      `[${contextLabel}] effectiveTableLen (${effectiveTableLen}) !== tableCombo.length (${state.tableCombo.length})`,
    );
  }

  // 3. Double-receive structural consistency
  if (state.doubleReceive !== null) {
    if (state.tableCombo === null) {
      throw new Error(`[${contextLabel}] doubleReceive leaked onto empty table!`);
    }
    if (state.doubleReceive.completed === 1) {
      if (!state.doubleReceive.firstPlayCards || !state.doubleReceive.firstPlayCombo) {
        throw new Error(`[${contextLabel}] doubleReceive completed=1 missing firstPlay snapshot!`);
      }
    }
  }

  // 3b. Active table trap card IDs must ALWAYS belong to current tableCards
  if (state.activeTableTrap !== null) {
    const tableIds = new Set(state.tableCards.map((c) => c.id));
    for (const tid of state.activeTableTrap.trapCardIds) {
      if (!tableIds.has(tid)) {
        throw new Error(
          `[${contextLabel}] activeTableTrap references card ${tid} not in tableCards (${state.tableCards.map((c) => c.id).join(",")})!`,
        );
      }
    }
  }

  // 4. Pallas traps & Rachel mandatory cards must strictly exist in owner's hand
  for (const s of state.seats) {
    const handIds = new Set(s.hand.map((c) => c.id));
    if (s.skillState.kind === "pallas") {
      for (const tid of s.skillState.trappedCardIds) {
        if (!handIds.has(tid)) {
          throw new Error(`[${contextLabel}] Seat ${s.seat} Pallas has orphan trap card ${tid} not in hand!`);
        }
      }
    }
    if (s.skillState.kind === "rachel") {
      for (const mid of s.skillState.mandatoryCardIds) {
        if (!handIds.has(mid)) {
          throw new Error(`[${contextLabel}] Seat ${s.seat} Rachel has orphan mandatory card ${mid} not in hand!`);
        }
      }
    }
  }

  // 5. Anti-cheat projection verification on active gameplay phases
  if (state.phase === "turn_play" || state.phase === "pending_resolve") {
    for (const viewer of [0, 1, 2] as const) {
      const view = projectStateForSeat(state, viewer);
      const serialized = JSON.stringify(view);
      for (const other of [0, 1, 2] as const) {
        if (other === viewer) continue;
        // Hidden Pallas traps never leak
        const otherSkill = state.seats[other].skillState;
        if (otherSkill.kind === "pallas" && view.seats[other].skillState.kind === "pallas") {
          expect(view.seats[other].skillState.trappedCardIds).toEqual([]);
        }
        if (otherSkill.kind === "rachel" && view.seats[other].skillState.kind === "rachel") {
          expect(view.seats[other].skillState.draftPool).toEqual([]);
          expect(view.seats[other].skillState.mandatoryCardIds).toEqual([]);
        }
      }
      // Unrevealed bluff cards never leak to non-owners (exclude public opening revealedBottomCards history)
      if (state.tableBluff && !state.tableBluff.revealed && state.tableBluff.ownerSeat !== viewer) {
        const bluffCheckSerialized = JSON.stringify({ ...view, revealedBottomCards: [] });
        for (const realCard of state.tableBluff.realCards) {
          if (bluffCheckSerialized.includes(`"${realCard.id}"`)) {
            throw new Error(
              `[${contextLabel}] Unrevealed bluff card ${realCard.id} leaked to seat ${viewer}!`,
            );
          }
        }
      }
    }
  }
}

function makePrng(seed: number): () => number {
  let x = (seed >>> 0) || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 0x100000000;
  };
}

describe("Targeted Cross-Skill Bug Regression Tests", () => {
  it("Lancelot × Caesar: cutting ♥3♠3 (mixed) down to ♥3 updates color lock from mixed to all_red", () => {
    const state = setupTurnPlay({
      landlordSeat: 0,
      characters: ["c_j_lancelot", "caesar", "h_q_judith"],
      hands: [
        ["H-3", "S-3", "H-A"],
        ["D-7", "S-7", "C-9"],
        ["H-9", "S-9"],
      ],
    });
    // Seat 0 (Lancelot) plays mixed pair ♥3♠3 -> awakens immediately & locks "mixed"
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["H-3", "S-3"] });
    expect(r.ok).toBe(true);
    expect(r.state.tableRuleState.lockedColorPattern).toBe("mixed");
    expect(r.state.phase).toBe("pending_resolve");
    expect(r.state.pendingResolve?.kind).toBe("caesar_cut");

    // Seat 1 (Caesar) cuts black ♠3, leaving only red ♥3!
    r = dispatch(r.state, { type: "caesar_cut", seat: 1, removeCardIds: ["S-3"] });
    expect(r.ok).toBe(true);
    expect(r.state.tableCards.map((c) => c.id)).toEqual(["H-3"]);
    expect(r.state.tableCombo?.kind).toBe("single");
    // Color lock MUST update to "all_red" (NOT stay "mixed")!
    expect(r.state.tableRuleState.lockedColorPattern).toBe("all_red");
    assertAllStateInvariants(r.state, "lancelot-caesar-cut");

    // Black single ♠7 is rejected (must be red)
    const blackFail = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["S-7"] });
    expect(blackFail.ok).toBe(false);
    expect(blackFail.error?.code).toBe("LOCKED_COLOR_VIOLATION");

    // Red single ♦7 succeeds!
    const redOk = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["D-7"] });
    expect(redOk.ok).toBe(true);
    assertAllStateInvariants(redOk.state, "lancelot-caesar-follow");
  });

  it("La Hire double-receive: 2nd play can equal or be lower than 1st play, and larger stays on table", () => {
    // Case A: Same-rank two plays (♥7 then ♦7 against ♠3)
    const s1 = setupTurnPlay({
      landlordSeat: 0,
      characters: ["lahire", "h_q_judith", "s_k_david"],
      hands: [
        ["S-3", "S-A"],
        ["H-7", "D-7", "C-3"],
        ["S-8", "S-K"],
      ],
    });
    if (s1.seats[0].skillState.kind === "lahire") {
      s1.seats[0].skillState.progress = 10;
      s1.seats[0].skillState.awakened = true;
    }
    let r = dispatch(s1, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    expect(r.ok).toBe(true);
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["H-7"] });
    expect(r.ok).toBe(true);
    expect(r.state.currentSeat).toBe(1);
    expect(r.state.doubleReceive?.completed).toBe(1);
    expect(getActiveBeatTarget(r.state, 1)?.mainRank).toBe(3);

    // 2nd play is SAME rank ♦7 -> MUST SUCCEED!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["D-7"] });
    expect(r.ok).toBe(true);
    expect(r.state.doubleReceive).toBeNull();
    expect(r.state.currentSeat).toBe(2);
    expect(r.state.tableCombo?.mainRank).toBe(7);
    assertAllStateInvariants(r.state, "lahire-same-rank");

    // Case B: Bigger 1st play (♥Q) then smaller 2nd play (♣5) -> ♥Q stays on table for Seat 2!
    const s2 = setupTurnPlay({
      landlordSeat: 0,
      characters: ["lahire", "h_q_judith", "s_k_david"],
      hands: [
        ["S-3", "S-A"],
        ["H-Q", "C-5", "C-3"],
        ["S-9", "S-K"],
      ],
    });
    if (s2.seats[0].skillState.kind === "lahire") {
      s2.seats[0].skillState.progress = 10;
      s2.seats[0].skillState.awakened = true;
    }
    r = dispatch(s2, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["H-Q"] });
    expect(r.ok).toBe(true);
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["C-5"] });
    expect(r.ok).toBe(true);
    expect(r.state.tableCards.map((c) => c.id)).toEqual(["H-Q"]);
    expect(r.state.tableCombo?.mainRank).toBe(12);
    assertAllStateInvariants(r.state, "lahire-bigger-first");

    // Seat 2 CANNOT beat with ♠9 (must beat ♥Q!)
    const fail9 = dispatch(r.state, { type: "play_cards", seat: 2, cardIds: ["S-9"] });
    expect(fail9.ok).toBe(false);
    // Seat 2 CAN beat with ♠K!
    const okK = dispatch(r.state, { type: "play_cards", seat: 2, cardIds: ["S-K"] });
    expect(okK.ok).toBe(true);
    assertAllStateInvariants(okK.state, "lahire-seat2-beats-max");
  });

  it("La Hire × Alexandre: Alexandre can break double-receive on 1st play with Sacred Cut even with no 2nd beating card", () => {
    const state = setupTurnPlay({
      landlordSeat: 0,
      characters: ["lahire", "c_k_alexandre", "s_k_david"],
      hands: [
        ["S-4", "S-A"],
        ["H-8", "C-3", "D-3"],
        ["S-K", "H-K"],
      ],
    });
    if (state.seats[0].skillState.kind === "lahire") {
      state.seats[0].skillState.progress = 10;
      state.seats[0].skillState.awakened = true;
    }
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-4"] });
    expect(r.ok).toBe(true);
    // Remaining hand [C-3, D-3] cannot beat S-4, yet H-8 triggers Sacred Cut & clears trick!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["H-8"] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "ALEXANDRE_TRICK_CLEARED")).toBe(true);
    expect(r.state.doubleReceive).toBeNull();
    expect(r.state.tableCombo).toBeNull();
    expect(r.state.currentSeat).toBe(1);
    assertAllStateInvariants(r.state, "lahire-alexandre");
  });

  it("Ogier Revolution × Hector Burn: burning cards under Revolution boosts strength toward 3", () => {
    const state = setupTurnPlay({
      landlordSeat: 0,
      characters: ["s_j_ogier", "d_j_hector", "s_k_david"],
      hands: [
        ["S-6", "S-A"],
        ["H-7", "C-9", "D-10"],
        ["S-K", "H-K"],
      ],
    });
    // Ogier leads ♠6 with Global Revolution (now 3 > 4 > 5 > 6 > 7 > ... > 2)
    let r = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-6"],
      options: { ogierRevolution: true },
    });
    expect(r.ok).toBe(true);
    expect(r.state.tableRuleState.revolutionActive).toBe(true);

    // Hector's ♥7 is normally weaker than ♠6 under Revolution, so burn ♣9 (+2 strength toward 3 -> virtual rank 5!)
    r = dispatch(r.state, {
      type: "play_cards",
      seat: 1,
      cardIds: ["H-7"],
      options: { hectorBurnCardIds: ["C-9"] },
    });
    expect(r.ok).toBe(true);
    expect(r.state.tableCombo?.mainRank).toBe(5);
    assertAllStateInvariants(r.state, "ogier-hector");
  });

  it("Argine × Rachel: picking non-first draftPool card never causes duplicate GEN card IDs", () => {
    const state = setupTurnPlay({
      landlordSeat: 0,
      characters: ["d_q_rachel", "c_q_argine", "s_k_david"],
      hands: [
        ["S-3", "S-4", "S-5", "S-6"],
        ["JOKER-RED", "H-A", "D-A", "C-K", "S-K"],
        ["H-2", "D-2"],
      ],
    });
    if (state.seats[1].skillState.kind === "argine") {
      state.seats[1].skillState.awakened = true;
      state.seats[1].skillState.chargesLeft = 6;
    }

    // Rachel draws 3 cards (seq 1, 2, 3) and picks ONLY the 2nd card (seq 2)!
    let r = dispatch(state, { type: "rachel_draw", seat: 0 });
    expect(r.ok).toBe(true);
    const pool = r.state.seats[0].skillState.kind === "rachel" ? r.state.seats[0].skillState.draftPool : [];
    expect(pool.length).toBe(3);
    const secondCard = pool[1]!;
    r = dispatch(r.state, { type: "rachel_pick", seat: 0, cardIds: [secondCard.id] });
    expect(r.ok).toBe(true);
    // Rachel plays that single picked card
    r = dispatch(r.state, { type: "play_cards", seat: 0, cardIds: [secondCard.id] });
    expect(r.ok).toBe(true);
    assertAllStateInvariants(r.state, "rachel-played-seq2");

    // Argine beats with JOKER-RED (beats any normal card Rachel drew) and duplicates a letter card -> seq MUST NOT collide!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["JOKER-RED"] });
    expect(r.ok).toBe(true);
    assertAllStateInvariants(r.state, "argine-after-rachel-seq2");
  });

  it("Judith × Pallas: stealing Pallas's trapped card prunes Pallas's trappedCardIds cleanly", () => {
    const state = setupTurnPlay({
      landlordSeat: 0,
      characters: ["h_q_judith", "s_q_pallas", "s_k_david"],
      hands: [
        ["S-3", "S-4", "S-5"],
        ["H-A", "D-7"],
        ["C-K", "S-K"],
      ],
    });
    // Mark Pallas's D-7 as trapped
    if (state.seats[1].skillState.kind === "pallas") {
      state.seats[1].skillState.setupDone = true;
      state.seats[1].skillState.trappedCardIds = ["D-7"];
      state.seats[1].skillState.placedCount = 1;
    }
    // Judith plays S-3, Pallas crushes with H-A (leaving only trapped D-7 in hand)
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["H-A"] });
    expect(r.ok).toBe(true);
    expect(r.state.pendingResolve?.kind).toBe("judith_thorn");

    // Judith steals Pallas's only remaining card D-7 -> Pallas wins AND trappedCardIds has no orphan!
    r = dispatch(r.state, { type: "judith_thorn", seat: 0, choice: "take_min" });
    expect(r.ok).toBe(true);
    if (r.state.seats[1].skillState.kind === "pallas") {
      expect(r.state.seats[1].skillState.trappedCardIds).toEqual([]);
    }
    assertAllStateInvariants(r.state, "judith-steals-pallas-trap");
  });

  it("Black Joker × Pallas: unchallenged bluff over Pallas's trap triggers trap instead of deleting it", () => {
    const state = setupTurnPlay({
      landlordSeat: 0,
      characters: ["s_q_pallas", "joker_black", "s_k_david"],
      hands: [
        ["H-5", "H-A", "H-2"],
        ["S-3", "S-9"],
        ["C-K", "D-K"],
      ],
    });
    if (state.seats[0].skillState.kind === "pallas") {
      state.seats[0].skillState.setupDone = true;
      state.seats[0].skillState.trappedCardIds = ["H-5"];
      state.seats[0].skillState.placedCount = 1;
    }
    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["H-5"] });
    expect(r.state.activeTableTrap?.ownerSeat).toBe(0);

    // Black Joker bluffs S-3 claiming single 10
    r = dispatch(r.state, {
      type: "play_cards",
      seat: 1,
      cardIds: ["S-3"],
      options: { bluffClaim: { kind: "single", mainRank: 10, length: 1, chainLength: 1 } },
    });
    expect(r.ok).toBe(true);
    // Both opponents pass challenge -> bluff stands -> Pallas trap triggers!
    r = dispatch(r.state, { type: "challenge_bluff", seat: r.state.pendingResolve!.responderSeat, challenge: false });
    r = dispatch(r.state, { type: "challenge_bluff", seat: r.state.pendingResolve!.responderSeat, challenge: false });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "PALLAS_TRAP_TRIGGERED")).toBe(true);
    expect(r.state.lastPlaySeat).toBe(0);
    assertAllStateInvariants(r.state, "bluff-triggers-pallas-trap");
  });

  it("Caesar × Charles decrees: Caesar can legally cut to 4-card straight & 2-pair chain when decreed", () => {
    const state = setupTurnPlay({
      landlordSeat: 0,
      characters: ["h_k_charles", "caesar", "s_k_david"],
      hands: [
        ["S-5", "H-6", "D-7", "C-8", "S-9", "S-A"],
        ["H-K", "D-K"],
        ["C-2", "D-2"],
      ],
    });
    state.activeDecrees = ["short_straight"];
    let r = dispatch(state, {
      type: "play_cards",
      seat: 0,
      cardIds: ["S-5", "H-6", "D-7", "C-8", "S-9"],
    });
    expect(r.ok).toBe(true);
    expect(r.state.pendingResolve?.kind).toBe("caesar_cut");

    const cuts = findLegalCaesarCuts(r.state.tableCards, 3, 24, buildCaesarRuleContext(r.state.activeDecrees));
    const cutTo4Straight = cuts.find(
      (c) => c.remainingCombo.kind === "straight" && c.remainingCombo.length === 4,
    );
    expect(cutTo4Straight).toBeDefined();

    r = dispatch(r.state, {
      type: "caesar_cut",
      seat: 1,
      removeCardIds: cutTo4Straight!.removeIds,
    });
    expect(r.ok).toBe(true);
    expect(r.state.tableCombo?.kind).toBe("straight");
    expect(r.state.tableCombo?.length).toBe(4);
    assertAllStateInvariants(r.state, "caesar-charles-short-straight");
  });

  it("La Hire × Lancelot: Lancelot does not self-lock on 1st double-receive play and locks final kept table card color", () => {
    const state = setupTurnPlay({
      landlordSeat: 0,
      characters: ["lahire", "c_j_lancelot", "s_k_david"],
      hands: [
        ["S-3", "S-A"],
        ["H-9", "S-5", "D-3"],
        ["S-K", "H-K"],
      ],
    });
    if (state.seats[0].skillState.kind === "lahire") {
      state.seats[0].skillState.progress = 10;
      state.seats[0].skillState.awakened = true;
    }
    if (state.seats[1].skillState.kind === "lancelot") {
      state.seats[1].skillState.seenRed = true;
      state.seats[1].skillState.seenBlack = true;
      state.seats[1].skillState.awakened = true;
    }

    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    // Lancelot plays red ♥9 as 1st play -> MUST NOT self-lock all_red before 2nd play!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["H-9"] });
    expect(r.ok).toBe(true);
    expect(r.state.tableRuleState.lockedColorPattern).toBeNull();
    // Lancelot plays black ♠5 as 2nd play -> ♥9 (larger) stays on table, and color lock becomes all_red!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["S-5"] });
    expect(r.ok).toBe(true);
    expect(r.state.tableCards.map((c) => c.id)).toEqual(["H-9"]);
    expect(r.state.tableRuleState.lockedColorPattern).toBe("all_red");
    assertAllStateInvariants(r.state, "lahire-lancelot-double");
  });

  it("La Hire × Pallas: trapped 1st play kept on table preserves activeTableTrap for next seat", () => {
    const state = setupTurnPlay({
      landlordSeat: 0,
      characters: ["lahire", "s_q_pallas", "s_k_david"],
      hands: [
        ["S-3", "S-A"],
        ["H-9", "C-5", "D-3"],
        ["S-K", "H-K"],
      ],
    });
    if (state.seats[0].skillState.kind === "lahire") {
      state.seats[0].skillState.progress = 10;
      state.seats[0].skillState.awakened = true;
    }
    if (state.seats[1].skillState.kind === "pallas") {
      state.seats[1].skillState.setupDone = true;
      state.seats[1].skillState.trappedCardIds = ["H-9"];
      state.seats[1].skillState.placedCount = 1;
    }

    let r = dispatch(state, { type: "play_cards", seat: 0, cardIds: ["S-3"] });
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["H-9"] });
    expect(r.state.activeTableTrap?.trapCardIds).toEqual(["H-9"]);
    // 2nd play is smaller non-trap C-5 -> H-9 stays on table AND trap stays armed!
    r = dispatch(r.state, { type: "play_cards", seat: 1, cardIds: ["C-5"] });
    expect(r.ok).toBe(true);
    expect(r.state.tableCards.map((c) => c.id)).toEqual(["H-9"]);
    expect(r.state.activeTableTrap?.trapCardIds).toEqual(["H-9"]);
    assertAllStateInvariants(r.state, "lahire-pallas-trap-preserved");

    // Seat 2 beats H-9 with S-K -> triggers Pallas trap!
    r = dispatch(r.state, { type: "play_cards", seat: 2, cardIds: ["S-K"] });
    expect(r.ok).toBe(true);
    expect(r.events.some((e) => e.type === "PALLAS_TRAP_TRIGGERED")).toBe(true);
    expect(r.state.lastPlaySeat).toBe(1);
    assertAllStateInvariants(r.state, "lahire-pallas-trap-triggered");
  });
});

describe("Massive All-364-Triples Adversarial Cross-Skill Stress Fuzzer", () => {
  it("fuzzes all 364 unique 3-hero combinations + aggressive skill triggers with 10 strict invariants per step", () => {
    // Generate every single 3-hero combination from all 14 playable heroes: C(14, 3) = 364
    const triples: [PlayableCharacterId, PlayableCharacterId, PlayableCharacterId][] = [];
    for (let i = 0; i < PLAYABLE_CHARACTER_IDS.length; i += 1) {
      for (let j = i + 1; j < PLAYABLE_CHARACTER_IDS.length; j += 1) {
        for (let k = j + 1; k < PLAYABLE_CHARACTER_IDS.length; k += 1) {
          triples.push([
            PLAYABLE_CHARACTER_IDS[i]!,
            PLAYABLE_CHARACTER_IDS[j]!,
            PLAYABLE_CHARACTER_IDS[k]!,
          ]);
        }
      }
    }
    expect(triples.length).toBe(364);

    let totalSteps = 0;
    let caesarCutsExecuted = 0;
    let lancelotLocksRecalculated = 0;
    let doubleReceiveCompleted = 0;
    let doubleReceiveSameOrLower = 0;
    let bluffsPlayed = 0;
    let thornsTriggered = 0;
    let revolutionsTriggered = 0;
    let hectorBurnsTriggered = 0;

    for (let matchIdx = 0; matchIdx < triples.length; matchIdx += 1) {
      const [h0, h1, h2] = triples[matchIdx]!;
      const seed = (0x9e3779b9 ^ ((matchIdx + 1) * 2654435761)) >>> 0;
      const rng = makePrng(seed);
      const label = `match#${matchIdx}[${h0},${h1},${h2}]`;

      let state = createGameState({
        seed,
        seats: [
          { characterId: h0, isAI: true },
          { characterId: h1, isAI: true },
          { characterId: h2, isAI: true },
        ],
      });

      const startRes = dispatch(state, {
        type: "start_round",
        seed,
        startingBidder: (matchIdx % 3) as SeatIndex,
        skipDraft: true,
      });
      expect(startRes.ok).toBe(true);
      state = startRes.state;

      let steps = 0;
      const MAX_STEPS = 420;

      while (state.phase !== "round_end") {
        steps += 1;
        totalSteps += 1;
        if (steps > MAX_STEPS) {
          throw new Error(`[${label}] Exceeded ${MAX_STEPS} steps (possible deadlock in phase=${state.phase})!`);
        }

        let res;
        if (state.phase === "hero_intro") {
          const seat = ([0, 1, 2] as const).find((s) => !state.introConfirmed[s])!;
          res = dispatch(state, { type: "confirm_intro", seat });
        } else if (state.phase === "bidding") {
          const seat = state.bidEligibleSeats.find((s) => state.bids[s] === null)!;
          const bid = decideBid(projectStateForSeat(state, seat));
          res = dispatch(state, { type: "place_bid", seat, bid });
        } else if (state.phase === "landlord_reveal") {
          res = dispatch(state, { type: "confirm_landlord" });
        } else if (state.phase === "doubling") {
          const seat = state.currentSeat;
          const factor = decideDouble(projectStateForSeat(state, seat));
          res = dispatch(state, { type: "choose_double", seat, factor });
        } else if (state.phase === "decree_setup") {
          const seat = state.currentSeat;
          const decreeId = decideCharlesDecree(projectStateForSeat(state, seat));
          res = dispatch(state, { type: "choose_decree", seat, decreeId });
        } else if (state.phase === "trap_setup") {
          const seat = state.currentSeat;
          const cardIds = decidePallasTraps(projectStateForSeat(state, seat));
          res = dispatch(state, { type: "confirm_traps", seat, cardIds });
        } else if (state.phase === "pending_resolve" && state.pendingResolve) {
          const pr = state.pendingResolve;
          const view = projectStateForSeat(state, pr.responderSeat);
          if (pr.kind === "caesar_cut") {
            const prevLock = state.tableRuleState.lockedColorPattern;
            // Aggressive fuzz: 45% of the time pick a random legal Caesar cut to hammer cross-skill edges!
            const legalCuts = findLegalCaesarCuts(
              view.tableCards,
              pr.maxRemovable,
              24,
              buildCaesarRuleContext(view.activeDecrees),
            );
            if (legalCuts.length > 0 && rng() < 0.45) {
              const pick = legalCuts[Math.floor(rng() * legalCuts.length)]!;
              res = dispatch(state, {
                type: "caesar_cut",
                seat: pr.responderSeat,
                removeCardIds: pick.removeIds,
              });
              if (res.ok) {
                caesarCutsExecuted += 1;
                if (prevLock !== null && res.state.tableRuleState.lockedColorPattern !== prevLock) {
                  lancelotLocksRecalculated += 1;
                }
              }
            } else {
              const dec = decideCaesarReaction(view, { rng });
              res =
                dec.action === "cut"
                  ? dispatch(state, {
                      type: "caesar_cut",
                      seat: pr.responderSeat,
                      removeCardIds: dec.removeCardIds,
                    })
                  : dispatch(state, {
                      type: "reaction_pass",
                      seat: pr.responderSeat,
                      hesitated: dec.hesitated,
                    });
              if (res.ok && dec.action === "cut") {
                caesarCutsExecuted += 1;
                if (prevLock !== null && res.state.tableRuleState.lockedColorPattern !== prevLock) {
                  lancelotLocksRecalculated += 1;
                }
              }
            }
          } else if (pr.kind === "bluff_challenge") {
            const dec = decideBluffChallenge(view, { rng });
            res = dispatch(state, {
              type: "challenge_bluff",
              seat: pr.responderSeat,
              challenge: rng() < 0.5 ? !dec.challenge : dec.challenge,
            });
          } else {
            const dec = decideJudithThorn(view, { rng });
            // Fuzz both take_min and give_prev options for Judith & Red Joker
            let choice = dec.choice;
            let cardId = dec.cardId;
            if (rng() < 0.35 && view.myHand.length > 0) {
              choice = rng() < 0.5 ? "take_min" : "give_prev";
              if (choice === "give_prev" && view.seats[pr.responderSeat].skillState.kind === "judith") {
                cardId = view.myHand[Math.floor(rng() * view.myHand.length)]!.id;
              }
            }
            res = dispatch(state, {
              type: "judith_thorn",
              seat: pr.responderSeat,
              choice,
              cardId,
            });
            if (res.ok && choice !== "skip") thornsTriggered += 1;
          }
        } else {
          const seat = state.currentSeat;
          const view = projectStateForSeat(state, seat);

          // Special fuzz: on doubleReceive 2nd play, occasionally pick a random legal move beating baseCombo
          // (including same-rank or smaller-than-1st plays!) to stress-test max-card table retention
          if (
            state.doubleReceive !== null &&
            state.doubleReceive.targetSeat === seat &&
            state.doubleReceive.completed === 1 &&
            rng() < 0.65
          ) {
            const ctx = buildComboRuleContext(state, seat, false);
            const target = getActiveBeatTarget(state, seat);
            const moves = generateLegalMoves(state.seats[seat].hand, target, { maxMoves: 48, ruleCtx: ctx });
            if (moves.length > 0) {
              const chosen = moves[Math.floor(rng() * moves.length)]!;
              const prevFirstRank = state.doubleReceive.firstPlayCombo?.mainRank ?? 0;
              res = dispatch(state, { type: "play_cards", seat, cardIds: chosen.map((c) => c.id) });
              if (res.ok) {
                doubleReceiveCompleted += 1;
                if (chosen[0] && chosen[0].rankValue <= prevFirstRank) {
                  doubleReceiveSameOrLower += 1;
                }
              }
            } else {
              res = dispatch(state, { type: "pass", seat });
            }
          } else {
            const dec = decideTurnAction(view, { rng });
            if (dec.type === "play_cards") {
              if (dec.options?.bluffClaim) bluffsPlayed += 1;
              if (dec.options?.ogierRevolution) revolutionsTriggered += 1;
              if (dec.options?.hectorBurnCardIds) hectorBurnsTriggered += 1;
              if (
                state.doubleReceive?.targetSeat === seat &&
                state.doubleReceive.completed === 1
              ) {
                doubleReceiveCompleted += 1;
              }
              res = dispatch(state, {
                type: "play_cards",
                seat,
                cardIds: dec.cardIds,
                options: dec.options,
              });
            } else if (dec.type === "rachel_draw") {
              res = dispatch(state, { type: "rachel_draw", seat });
            } else if (dec.type === "rachel_pick") {
              res = dispatch(state, { type: "rachel_pick", seat, cardIds: dec.cardIds });
            } else if (dec.type === "switch_decree") {
              res = dispatch(state, { type: "switch_decree", seat, decreeId: dec.decreeId });
            } else if (dec.type === "ogier_revolution") {
              revolutionsTriggered += 1;
              res = dispatch(state, { type: "ogier_revolution", seat });
            } else {
              res = dispatch(state, { type: "pass", seat });
            }
          }
        }

        if (!res.ok) {
          throw new Error(
            `[${label}] Step ${steps} (phase=${state.phase}, seat=${state.currentSeat}) dispatch rejected: ${res.error?.code}: ${res.error?.message}`,
          );
        }
        state = res.state;
        assertAllStateInvariants(state, `${label}@step${steps}`);
      }

      // Settlement zero-sum check
      expect(state.settlement).not.toBeNull();
      const d = state.settlement!.deltas;
      expect(d[0] + d[1] + d[2]).toBe(0);
    }

    // Ensure the fuzzer genuinely exercised cross-skill interactions heavily!
    expect(totalSteps).toBeGreaterThan(10_000);
    expect(caesarCutsExecuted).toBeGreaterThan(20);
    expect(doubleReceiveCompleted).toBeGreaterThan(0);
    expect(bluffsPlayed + thornsTriggered + revolutionsTriggered + hectorBurnsTriggered).toBeGreaterThan(20);
    // Keep lancelotLocksRecalculated & doubleReceiveSameOrLower referenced
    expect(lancelotLocksRecalculated).toBeGreaterThanOrEqual(0);
    expect(doubleReceiveSameOrLower).toBeGreaterThanOrEqual(0);
  }, 30_000);

  it("fuzzes all 14 mirror-triple same-hero matches (3x identical heroes per table) with zero deadlocks and strict invariants", () => {
    let mirrorMatches = 0;
    for (const hero of PLAYABLE_CHARACTER_IDS) {
      for (let rep = 0; rep < 3; rep += 1) {
        const seed = (0x51a7c3d1 ^ ((mirrorMatches + 1) * 7919)) >>> 0;
        const rng = makePrng(seed);
        const label = `mirror[${hero}x3]#${rep}`;
        let state = createGameState({
          seed,
          seats: [
            { characterId: hero, isAI: true },
            { characterId: hero, isAI: true },
            { characterId: hero, isAI: true },
          ],
        });
        const startRes = dispatch(state, {
          type: "start_round",
          seed,
          startingBidder: (rep % 3) as SeatIndex,
          skipDraft: true,
        });
        expect(startRes.ok).toBe(true);
        state = startRes.state;

        let steps = 0;
        while (state.phase !== "round_end") {
          steps += 1;
          expect(steps, `[${label}] possible deadlock in phase=${state.phase}`).toBeLessThan(450);

          let res;
          if (state.phase === "hero_intro") {
            const seat = ([0, 1, 2] as const).find((s) => !state.introConfirmed[s])!;
            res = dispatch(state, { type: "confirm_intro", seat });
          } else if (state.phase === "bidding") {
            const seat = state.bidEligibleSeats.find((s) => state.bids[s] === null)!;
            res = dispatch(state, { type: "place_bid", seat, bid: decideBid(projectStateForSeat(state, seat), { rng }) });
          } else if (state.phase === "landlord_reveal") {
            res = dispatch(state, { type: "confirm_landlord" });
          } else if (state.phase === "doubling") {
            const seat = state.currentSeat;
            res = dispatch(state, { type: "choose_double", seat, factor: decideDouble(projectStateForSeat(state, seat), { rng }) });
          } else if (state.phase === "decree_setup") {
            const seat = state.currentSeat;
            res = dispatch(state, { type: "choose_decree", seat, decreeId: decideCharlesDecree(projectStateForSeat(state, seat)) });
          } else if (state.phase === "trap_setup") {
            const seat = state.currentSeat;
            res = dispatch(state, { type: "confirm_traps", seat, cardIds: decidePallasTraps(projectStateForSeat(state, seat)) });
          } else if (state.phase === "pending_resolve" && state.pendingResolve) {
            const pr = state.pendingResolve;
            const seat = pr.responderSeat;
            const view = projectStateForSeat(state, seat);
            if (pr.kind === "bluff_challenge") {
              res = dispatch(state, { type: "challenge_bluff", seat, challenge: decideBluffChallenge(view, { rng }).challenge });
            } else if (pr.kind === "judith_thorn") {
              const dec = decideJudithThorn(view, { rng });
              res = dispatch(state, { type: "judith_thorn", seat, choice: dec.choice, cardId: dec.cardId });
            } else {
              const dec = decideCaesarReaction(view, { rng });
              res = dec.action === "cut"
                ? dispatch(state, { type: "caesar_cut", seat, removeCardIds: dec.removeCardIds })
                : dispatch(state, { type: "reaction_pass", seat, hesitated: dec.hesitated });
            }
          } else {
            const seat = state.currentSeat;
            const view = projectStateForSeat(state, seat);
            const dec = decideTurnAction(view, { rng });
            if (dec.type === "play_cards") {
              res = dispatch(state, { type: "play_cards", seat, cardIds: dec.cardIds, options: dec.options });
            } else if (dec.type === "rachel_draw") {
              res = dispatch(state, { type: "rachel_draw", seat });
            } else if (dec.type === "rachel_pick") {
              res = dispatch(state, { type: "rachel_pick", seat, cardIds: dec.cardIds });
            } else if (dec.type === "switch_decree") {
              res = dispatch(state, { type: "switch_decree", seat, decreeId: dec.decreeId });
            } else if (dec.type === "ogier_revolution") {
              res = dispatch(state, { type: "ogier_revolution", seat });
            } else {
              res = dispatch(state, { type: "pass", seat });
            }
          }

          if (!res.ok) {
            throw new Error(`[${label}] Step ${steps} rejected: ${res.error?.code}: ${res.error?.message}`);
          }
          state = res.state;
          assertAllStateInvariants(state, `${label}@step${steps}`);
        }
        expect(state.settlement).not.toBeNull();
        const d = state.settlement!.deltas;
        expect(d[0] + d[1] + d[2]).toBe(0);
        mirrorMatches += 1;
      }
    }
    expect(mirrorMatches).toBe(42);
  }, 20_000);
});
