import { describe, expect, it } from "vitest";
import {
  createGameState,
  decideBid,
  decideCaesarReaction,
  decideTurnAction,
  dispatch,
  projectStateForSeat,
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
});

describe("50-match randomized AI-vs-AI stress test", () => {
  it("completes 50 full games with zero deadlocks, zero errors, strict 54-card conservation, and <100ms AI decisions", () => {
    const roster: [CharacterId, CharacterId, CharacterId][] = [
      ["lahire", "caesar", "h_q_judith"],
      ["caesar", "lahire", "c_j_lancelot"],
      ["s_q_pallas", "lahire", "caesar"],
      ["caesar", "caesar", "lahire"],
      ["lahire", "lahire", "caesar"],
    ];

    let totalSteps = 0;
    let maxDecisionMs = 0;
    let caesarCutsTriggered = 0;
    let laHireAwakenings = 0;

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
  });
});
