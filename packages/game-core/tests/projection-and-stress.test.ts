import { describe, expect, it } from "vitest";
import {
  createGameState,
  decideBid,
  decideCaesarReaction,
  decidePallasTraps,
  decideTurnAction,
  dispatch,
  projectStateForSeat,
  sanitizeEventsForSeat,
  verifyDeckConservation,
} from "../src/index.js";
import type { CharacterId, SeatIndex } from "../src/index.js";

describe("Perspective sanitization (anti-cheat projection)", () => {
  it("never leaks opponent hand card IDs, bottom cards during bidding, or opponent reactionMode", () => {
    let state = createGameState({
      seed: 2026,
      seats: [
        { characterId: "lahire", isAI: false },
        { characterId: "caesar", isAI: true },
        { characterId: "h_q_judith", isAI: true },
      ],
    });
    state = dispatch(state, { type: "set_reaction_mode", seat: 1, mode: "OFF" }).state;
    state = dispatch(state, { type: "set_reaction_mode", seat: 2, mode: "ON" }).state;
    state = dispatch(state, { type: "start_round", seed: 2026 }).state;

    const view0 = projectStateForSeat(state, 0);
    const serialized = JSON.stringify(view0);

    // Must never contain any card ID from seat 1, seat 2, or hidden bottomCards
    for (const hiddenCard of [
      ...state.seats[1].hand,
      ...state.seats[2].hand,
      ...state.bottomCards,
    ]) {
      expect(serialized).not.toContain(`"${hiddenCard.id}"`);
    }

    // Must not reveal bottom cards during bidding
    expect(view0.revealedBottomCards).toEqual([]);
    expect(view0.bottomCount).toBe(3);

    // Must never expose opponent reactionMode (seat 0 is AUTO, seat 1 is OFF, seat 2 is ON)
    expect(view0.myReactionMode).toBe("AUTO");
    expect(serialized).not.toContain('"OFF"');
    expect(serialized).not.toContain('"ON"');
    for (const seatView of view0.seats) {
      expect("reactionMode" in seatView).toBe(false);
      expect("hand" in seatView).toBe(false);
    }

    // After landlord decided, revealedBottomCards becomes visible
    state = dispatch(state, { type: "place_bid", seat: 0, bid: 3 }).state;
    const revealedView = projectStateForSeat(state, 1);
    expect(revealedView.revealedBottomCards).toHaveLength(3);
  });

  it("never leaks Pallas's marked trap card IDs or Argine's newly generated card IDs to opponents", () => {
    let state = createGameState({
      seed: 3030,
      seats: [
        { characterId: "s_q_pallas", isAI: false },
        { characterId: "c_q_argine", isAI: true },
        { characterId: "caesar", isAI: true },
      ],
    });
    state = dispatch(state, { type: "start_round", seed: 3030, startingBidder: 0 }).state;
    state = dispatch(state, { type: "place_bid", seat: 0, bid: 3 }).state;
    state = dispatch(state, { type: "confirm_landlord" }).state;
    expect(state.phase).toBe("trap_setup");

    const trapIds = [state.seats[0].hand[0]!.id, state.seats[0].hand[1]!.id];
    const trapRes = dispatch(state, { type: "confirm_traps", seat: 0, cardIds: trapIds });
    expect(trapRes.ok).toBe(true);
    state = trapRes.state;

    // Pallas herself sees her trap IDs
    const pallasView = projectStateForSeat(state, 0);
    expect(pallasView.seats[0].skillState.kind).toBe("pallas");
    if (pallasView.seats[0].skillState.kind === "pallas") {
      expect(pallasView.seats[0].skillState.trappedCardIds).toEqual(trapIds);
    }

    // Opponents MUST NOT see Pallas's trap IDs
    const opponentView = projectStateForSeat(state, 1);
    expect(opponentView.seats[0].skillState.kind).toBe("pallas");
    if (opponentView.seats[0].skillState.kind === "pallas") {
      expect(opponentView.seats[0].skillState.trappedCardIds).toEqual([]);
    }
    const serializedOpponent = JSON.stringify(opponentView);
    expect(serializedOpponent).not.toContain(`"${trapIds[0]}"`);
    expect(serializedOpponent).not.toContain(`"${trapIds[1]}"`);

    // Sanitized events hide Argine's generated card details from other seats
    const fakeGenEvent = [
      {
        type: "ARGINE_LETTER_ADDED" as const,
        seat: 1 as const,
        card: {
          id: "GEN-1-1-S-K",
          suit: "S" as const,
          rank: "K" as const,
          rankValue: 13,
          isRed: false,
          label: "♠K",
          isGenerated: true,
        },
        chargesLeft: 5,
      },
    ];
    expect(sanitizeEventsForSeat(fakeGenEvent, 1)[0]).toMatchObject({ card: { id: "GEN-1-1-S-K" } });
    expect(sanitizeEventsForSeat(fakeGenEvent, 0)[0]).toMatchObject({ card: null });
  });
});

describe("50-match randomized AI-vs-AI stress test", () => {
  it("completes 50 full games with zero deadlocks, zero errors, strict card conservation, and <100ms AI decisions", () => {
    const roster: [CharacterId, CharacterId, CharacterId][] = [
      ["lahire", "caesar", "c_q_argine"],
      ["c_q_argine", "s_q_pallas", "caesar"],
      ["s_q_pallas", "lahire", "caesar"],
      ["s_q_pallas", "c_q_argine", "lahire"],
      ["caesar", "c_q_argine", "s_q_pallas"],
    ];

    let totalSteps = 0;
    let maxDecisionMs = 0;
    let caesarCutsTriggered = 0;
    let laHireAwakenings = 0;
    let argineAwakenings = 0;
    let argineLettersAdded = 0;
    let pallasTrapsTriggered = 0;

    for (let matchIdx = 0; matchIdx < 50; matchIdx += 1) {
      const lineup = roster[matchIdx % roster.length]!;
      const seed = 10_000 + matchIdx * 97;
      let state = createGameState({
        seed,
        startingBidder: (matchIdx % 3) as SeatIndex,
        seats: [
          { characterId: lineup[0], isAI: true },
          { characterId: lineup[1], isAI: true },
          { characterId: lineup[2], isAI: true },
        ],
      });

      let res = dispatch(state, { type: "start_round", seed });
      expect(res.ok).toBe(true);
      state = res.state;
      expect(verifyDeckConservation(state)).toEqual({ ok: true });

      let steps = 0;
      while (state.phase !== "round_end") {
        steps += 1;
        totalSteps += 1;
        expect(steps).toBeLessThan(600);

        if (state.phase === "bidding") {
          const seat = state.currentSeat;
          const view = projectStateForSeat(state, seat);
          const t0 = performance.now();
          const bid = decideBid(view);
          maxDecisionMs = Math.max(maxDecisionMs, performance.now() - t0);
          res = dispatch(state, { type: "place_bid", seat, bid });
          expect(res.ok, res.error?.message).toBe(true);
          state = res.state;
        } else if (state.phase === "landlord_reveal") {
          res = dispatch(state, { type: "confirm_landlord" });
          expect(res.ok, res.error?.message).toBe(true);
          state = res.state;
        } else if (state.phase === "trap_setup") {
          const seat = state.currentSeat;
          const view = projectStateForSeat(state, seat);
          const t0 = performance.now();
          const trapIds = decidePallasTraps(view);
          maxDecisionMs = Math.max(maxDecisionMs, performance.now() - t0);
          res = dispatch(state, { type: "confirm_traps", seat, cardIds: trapIds });
          expect(res.ok, res.error?.message).toBe(true);
          state = res.state;
        } else if (state.phase === "pending_resolve" && state.pendingResolve) {
          const responder = state.pendingResolve.responderSeat;
          const view = projectStateForSeat(state, responder);
          const t0 = performance.now();
          const reaction = decideCaesarReaction(view);
          maxDecisionMs = Math.max(maxDecisionMs, performance.now() - t0);
          if (reaction.action === "cut") {
            res = dispatch(state, {
              type: "caesar_cut",
              seat: responder,
              removeCardIds: reaction.removeCardIds,
            });
            if (res.ok) caesarCutsTriggered += 1;
          } else {
            res = dispatch(state, {
              type: "reaction_pass",
              seat: responder,
              hesitated: reaction.hesitated,
            });
          }
          expect(res.ok, res.error?.message).toBe(true);
          state = res.state;
        } else if (state.phase === "turn_play") {
          const seat = state.currentSeat;
          const view = projectStateForSeat(state, seat);
          const t0 = performance.now();
          const action = decideTurnAction(view);
          maxDecisionMs = Math.max(maxDecisionMs, performance.now() - t0);
          res =
            action.type === "play_cards"
              ? dispatch(state, { type: "play_cards", seat, cardIds: action.cardIds })
              : dispatch(state, { type: "pass", seat });
          expect(res.ok, `Match ${matchIdx} step ${steps}: ${res.error?.message}`).toBe(true);
          for (const ev of res.events) {
            if (ev.type === "LA_HIRE_AWAKENED") laHireAwakenings += 1;
            if (ev.type === "ARGINE_AWAKENED") argineAwakenings += 1;
            if (ev.type === "ARGINE_LETTER_ADDED") argineLettersAdded += 1;
            if (ev.type === "PALLAS_TRAP_TRIGGERED") pallasTrapsTriggered += 1;
          }
          state = res.state;
        } else {
          throw new Error(`Unexpected phase: ${state.phase}`);
        }

        const conserved = verifyDeckConservation(state);
        expect(conserved, conserved.ok ? "" : conserved.reason).toEqual({ ok: true });
      }

      expect(state.settlement).not.toBeNull();
      // Scores must remain strictly zero-sum (sum of 3 seats === 3000)
      const totalScore = state.seats[0].score + state.seats[1].score + state.seats[2].score;
      expect(totalScore).toBe(3000);
    }

    expect(totalSteps).toBeGreaterThan(200);
    expect(maxDecisionMs).toBeLessThan(100);
    expect(laHireAwakenings).toBeGreaterThan(0);
    expect(caesarCutsTriggered).toBeGreaterThan(0);
    expect(argineAwakenings).toBeGreaterThan(0);
    expect(argineLettersAdded).toBeGreaterThan(0);
    expect(pallasTrapsTriggered).toBeGreaterThan(0);
  });
});
