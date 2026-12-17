import { describe, expect, it } from "vitest";
import {
  PLAYABLE_CHARACTER_IDS,
  createGameState,
  decideBid,
  decideBluffChallenge,
  decideCaesarReaction,
  decideCharlesDecree,
  decideDouble,
  decideDraftHero,
  decideJudithThorn,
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
    state = dispatch(state, { type: "start_round", seed: 2026, skipDraft: true }).state;
    expect(state.phase).toBe("hero_intro");
    for (const s of [0, 1, 2] as const) {
      state = dispatch(state, { type: "confirm_intro", seat: s }).state;
    }
    expect(state.phase).toBe("bidding");

    const view0 = projectStateForSeat(state, 0);
    const serialized = JSON.stringify(view0);

    for (const hiddenCard of [
      ...state.seats[1].hand,
      ...state.seats[2].hand,
      ...state.bottomCards,
    ]) {
      expect(serialized).not.toContain(`"${hiddenCard.id}"`);
    }

    expect(view0.revealedBottomCards).toEqual([]);
    expect(view0.bottomCount).toBe(3);

    expect(view0.myReactionMode).toBe("AUTO");
    expect(serialized).not.toContain('"OFF"');
    expect(serialized).not.toContain('"ON"');
    for (const seatView of view0.seats) {
      expect("reactionMode" in seatView).toBe(false);
      expect("hand" in seatView).toBe(false);
    }

    state = dispatch(state, { type: "place_bid", seat: 0, bid: 6 }).state;
    // Sealed bid: seat 1 sees -1 for seat 0 while bidding is still in progress
    expect(projectStateForSeat(state, 1).bids[0]).toBe(-1);
    expect(projectStateForSeat(state, 0).bids[0]).toBe(6);
    state = dispatch(state, { type: "place_bid", seat: 1, bid: 0 }).state;
    state = dispatch(state, { type: "place_bid", seat: 2, bid: 0 }).state;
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
    state = dispatch(state, { type: "start_round", seed: 3030, startingBidder: 0, skipDraft: true }).state;
    for (const s of [0, 1, 2] as const) {
      state = dispatch(state, { type: "confirm_intro", seat: s }).state;
    }
    state = dispatch(state, { type: "place_bid", seat: 0, bid: 6 }).state;
    state = dispatch(state, { type: "place_bid", seat: 1, bid: 0 }).state;
    state = dispatch(state, { type: "place_bid", seat: 2, bid: 0 }).state;
    state = dispatch(state, { type: "confirm_landlord" }).state;
    while (state.phase === "doubling") {
      state = dispatch(state, { type: "choose_double", seat: state.currentSeat, factor: 1 }).state;
    }
    expect(state.phase).toBe("trap_setup");

    const trapIds = [state.seats[0].hand[0]!.id, state.seats[0].hand[1]!.id];
    const trapRes = dispatch(state, { type: "confirm_traps", seat: 0, cardIds: trapIds });
    expect(trapRes.ok).toBe(true);
    state = trapRes.state;

    const pallasView = projectStateForSeat(state, 0);
    expect(pallasView.seats[0].skillState.kind).toBe("pallas");
    if (pallasView.seats[0].skillState.kind === "pallas") {
      expect(pallasView.seats[0].skillState.trappedCardIds).toEqual(trapIds);
    }

    const opponentView = projectStateForSeat(state, 1);
    expect(opponentView.seats[0].skillState.kind).toBe("pallas");
    if (opponentView.seats[0].skillState.kind === "pallas") {
      expect(opponentView.seats[0].skillState.trappedCardIds).toEqual([]);
    }
    const serializedOpponent = JSON.stringify(opponentView);
    expect(serializedOpponent).not.toContain(`"${trapIds[0]}"`);
    expect(serializedOpponent).not.toContain(`"${trapIds[1]}"`);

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

describe("100-match randomized 14-hero AI-vs-AI stress test", () => {
  it("completes 100 full games covering all 14 Paris heroes with zero deadlocks, zero errors, strict card conservation, and <100ms AI decisions", () => {
    expect(PLAYABLE_CHARACTER_IDS).toHaveLength(14);

    let totalSteps = 0;
    let maxDecisionMs = 0;
    const eventCounts = new Map<string, number>();

    const bump = (type: string): void => {
      eventCounts.set(type, (eventCounts.get(type) ?? 0) + 1);
    };

    for (let matchIdx = 0; matchIdx < 100; matchIdx += 1) {
      const lineup: [CharacterId, CharacterId, CharacterId] = [
        PLAYABLE_CHARACTER_IDS[(matchIdx * 3) % 14]!,
        PLAYABLE_CHARACTER_IDS[(matchIdx * 3 + 1) % 14]!,
        PLAYABLE_CHARACTER_IDS[(matchIdx * 3 + 2) % 14]!,
      ];
      const seed = 20_000 + matchIdx * 131;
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
        expect(steps).toBeLessThan(800);

        if (state.phase === "hero_draft") {
          const seat = ([0, 1, 2] as const).find((s) => state.draftPicks[s] === null)!;
          const view = projectStateForSeat(state, seat);
          const characterId = decideDraftHero(view);
          res = dispatch(state, { type: "pick_draft_hero", seat, characterId });
          expect(res.ok, res.error?.message).toBe(true);
          state = res.state;
        } else if (state.phase === "hero_intro") {
          const seat = ([0, 1, 2] as const).find((s) => !state.introConfirmed[s])!;
          res = dispatch(state, { type: "confirm_intro", seat });
          expect(res.ok, res.error?.message).toBe(true);
          state = res.state;
        } else if (state.phase === "bidding") {
          const seat = state.bidEligibleSeats.find((s) => state.bids[s] === null)!;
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
        } else if (state.phase === "doubling") {
          const seat = state.currentSeat;
          const view = projectStateForSeat(state, seat);
          const t0 = performance.now();
          const factor = decideDouble(view);
          maxDecisionMs = Math.max(maxDecisionMs, performance.now() - t0);
          res = dispatch(state, { type: "choose_double", seat, factor });
          expect(res.ok, res.error?.message).toBe(true);
          for (const ev of res.events) bump(ev.type);
          state = res.state;
        } else if (state.phase === "decree_setup") {
          const seat = state.currentSeat;
          const view = projectStateForSeat(state, seat);
          const t0 = performance.now();
          const decreeId = decideCharlesDecree(view);
          maxDecisionMs = Math.max(maxDecisionMs, performance.now() - t0);
          res = dispatch(state, { type: "choose_decree", seat, decreeId });
          expect(res.ok, res.error?.message).toBe(true);
          for (const ev of res.events) bump(ev.type);
          state = res.state;
        } else if (state.phase === "trap_setup") {
          const seat = state.currentSeat;
          const view = projectStateForSeat(state, seat);
          const t0 = performance.now();
          const trapIds = decidePallasTraps(view);
          maxDecisionMs = Math.max(maxDecisionMs, performance.now() - t0);
          res = dispatch(state, { type: "confirm_traps", seat, cardIds: trapIds });
          expect(res.ok, res.error?.message).toBe(true);
          for (const ev of res.events) bump(ev.type);
          state = res.state;
        } else if (state.phase === "pending_resolve" && state.pendingResolve) {
          const pending = state.pendingResolve;
          const responder = pending.responderSeat;
          const view = projectStateForSeat(state, responder);
          const t0 = performance.now();
          if (pending.kind === "bluff_challenge") {
            const decision = decideBluffChallenge(view);
            maxDecisionMs = Math.max(maxDecisionMs, performance.now() - t0);
            res = dispatch(state, {
              type: "challenge_bluff",
              seat: responder,
              challenge: decision.challenge,
            });
          } else if (pending.kind === "judith_thorn") {
            const decision = decideJudithThorn(view);
            maxDecisionMs = Math.max(maxDecisionMs, performance.now() - t0);
            res = dispatch(state, {
              type: "judith_thorn",
              seat: responder,
              choice: decision.choice,
            });
          } else {
            const reaction = decideCaesarReaction(view);
            maxDecisionMs = Math.max(maxDecisionMs, performance.now() - t0);
            res =
              reaction.action === "cut"
                ? dispatch(state, {
                    type: "caesar_cut",
                    seat: responder,
                    removeCardIds: reaction.removeCardIds,
                  })
                : dispatch(state, {
                    type: "reaction_pass",
                    seat: responder,
                    hesitated: reaction.hesitated,
                  });
          }
          expect(res.ok, `Match ${matchIdx} pending(${pending.kind}): ${res.error?.message}`).toBe(true);
          for (const ev of res.events) bump(ev.type);
          state = res.state;
        } else if (state.phase === "turn_play") {
          const seat = state.currentSeat;
          const view = projectStateForSeat(state, seat);
          const t0 = performance.now();
          const action = decideTurnAction(view);
          maxDecisionMs = Math.max(maxDecisionMs, performance.now() - t0);
          if (action.type === "rachel_draw") {
            res = dispatch(state, { type: "rachel_draw", seat });
          } else if (action.type === "rachel_pick") {
            res = dispatch(state, { type: "rachel_pick", seat, cardIds: action.cardIds });
          } else if (action.type === "switch_decree") {
            res = dispatch(state, { type: "switch_decree", seat, decreeId: action.decreeId });
          } else if (action.type === "ogier_revolution") {
            res = dispatch(state, { type: "ogier_revolution", seat });
          } else if (action.type === "play_cards") {
            res = dispatch(state, {
              type: "play_cards",
              seat,
              cardIds: action.cardIds,
              options: action.options,
            });
          } else {
            res = dispatch(state, { type: "pass", seat });
          }
          expect(
            res.ok,
            `Match ${matchIdx} (${lineup.join(",")}) step ${steps}: ${res.error?.message}`,
          ).toBe(true);
          for (const ev of res.events) bump(ev.type);
          state = res.state;
        } else {
          throw new Error(`Unexpected phase: ${state.phase}`);
        }

        const conserved = verifyDeckConservation(state);
        expect(conserved, conserved.ok ? "" : conserved.reason).toEqual({ ok: true });
      }

      expect(state.settlement).not.toBeNull();
      const totalScore = state.seats[0].score + state.seats[1].score + state.seats[2].score;
      expect(totalScore).toBe(3000);
    }

    expect(totalSteps).toBeGreaterThan(500);
    expect(maxDecisionMs).toBeLessThan(100);
    // Verify major new & existing skill mechanics all fired organically across the 100 matches
    expect(eventCounts.get("LA_HIRE_AWAKENED") ?? 0).toBeGreaterThan(0);
    expect(eventCounts.get("CAESAR_CUT") ?? 0).toBeGreaterThan(0);
    expect(eventCounts.get("ARGINE_AWAKENED") ?? 0).toBeGreaterThan(0);
    expect(eventCounts.get("PALLAS_TRAP_TRIGGERED") ?? 0).toBeGreaterThan(0);
    expect(eventCounts.get("CHARLES_DECREE_CHOSEN") ?? 0).toBeGreaterThan(0);
    expect(eventCounts.get("ALEXANDRE_TRICK_CLEARED") ?? 0).toBeGreaterThan(0);
    expect(eventCounts.get("RACHEL_PICKED") ?? 0).toBeGreaterThan(0);
    expect(eventCounts.get("LANCELOT_COLOR_LOCKED") ?? 0).toBeGreaterThan(0);
    expect(eventCounts.get("DOUBLE_CHOSEN") ?? 0).toBeGreaterThan(0);
    expect(eventCounts.get("JUDITH_THORN_TRIGGERED") ?? 0).toBeGreaterThan(0);
    expect(eventCounts.get("OGIER_REVOLUTION_TRIGGERED") ?? 0).toBeGreaterThan(0);
    expect(eventCounts.get("BLUFF_PLAYED") ?? 0).toBeGreaterThan(0);
  });
});
