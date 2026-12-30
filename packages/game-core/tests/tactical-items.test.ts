import { describe, expect, it } from "vitest";
import {
  TACTICAL_ITEM_DEFINITIONS,
  createGameState,
  dispatch,
  getPlayableHandCards,
  projectStateForSeat,
  sanitizeEventsForSeat,
  sortCardsDesc,
  verifyDeckConservation,
  type GameCommand,
  type GameState,
  type SeatIndex,
} from "../src/index.js";

function mustAct(state: GameState, cmd: GameCommand) {
  const res = dispatch(state, cmd);
  if (!res.ok) {
    throw new Error(`Command ${cmd.type} failed: [${res.error?.code}] ${res.error?.message}`);
  }
  const check = verifyDeckConservation(res.state);
  if (!check.ok) {
    throw new Error(`Deck conservation violated after ${cmd.type}: ${check.reason}`);
  }
  return res;
}

function setupTurnPlay(seed = 20261230): GameState {
  let state = createGameState({
    seed,
    seats: [
      {
        name: "P0",
        characterId: "s_k_david",
        isAI: false,
        itemInventory: { fog_of_war: 3, dayun_truck: 3, zhang_xuefeng: 3, troublemaker: 3 },
      },
      {
        name: "P1",
        characterId: "s_k_david",
        isAI: false,
        itemInventory: { fog_of_war: 3, dayun_truck: 3, zhang_xuefeng: 3, troublemaker: 3 },
      },
      {
        name: "P2",
        characterId: "s_k_david",
        isAI: false,
        itemInventory: { fog_of_war: 3, dayun_truck: 3, zhang_xuefeng: 3, troublemaker: 3 },
      },
    ],
  });
  state = mustAct(state, { type: "start_round", seed, startingBidder: 0, skipDraft: true }).state;
  for (const s of [0, 1, 2] as const) {
    state = mustAct(state, { type: "confirm_intro", seat: s }).state;
  }
  state = mustAct(state, { type: "place_bid", seat: 0, bid: 3 }).state;
  state = mustAct(state, { type: "place_bid", seat: 1, bid: 0 }).state;
  state = mustAct(state, { type: "place_bid", seat: 2, bid: 0 }).state;
  state = mustAct(state, { type: "confirm_landlord", seat: 0 }).state;
  while (state.phase === "doubling") {
    state = mustAct(state, { type: "choose_double", seat: state.currentSeat, factor: 1 }).state;
  }
  expect(state.phase).toBe("turn_play");
  expect(state.currentSeat).toBe(0);
  return state;
}

describe("tactical shop items (战争迷雾 / 大运 / 张雪峰 / 捣蛋鬼)", () => {
  it("defines exact shop prices, daily limits, and turn durations", () => {
    expect(TACTICAL_ITEM_DEFINITIONS.fog_of_war).toMatchObject({
      price: 2000,
      dailyLimit: 3,
      durationTurns: 3,
    });
    expect(TACTICAL_ITEM_DEFINITIONS.dayun_truck).toMatchObject({
      price: 1500,
      dailyLimit: 3,
      durationTurns: 2,
    });
    expect(TACTICAL_ITEM_DEFINITIONS.zhang_xuefeng).toMatchObject({
      price: 2000,
      dailyLimit: 3,
      durationTurns: 3,
    });
    expect(TACTICAL_ITEM_DEFINITIONS.troublemaker).toMatchObject({
      price: 2000,
      dailyLimit: 3,
      durationTurns: 4,
    });
  });

  it("rejects using items without stock or targeting self", () => {
    let state = setupTurnPlay(11);
    state.seats[0].itemInventory.fog_of_war = 0;

    const noStock = dispatch(state, {
      type: "use_tactical_item",
      seat: 0,
      targetSeat: 1,
      item: "fog_of_war",
    });
    expect(noStock.ok).toBe(false);
    expect(noStock.error?.code).toBe("ITEM_OUT_OF_STOCK");

    const selfCast = dispatch(state, {
      type: "use_tactical_item",
      seat: 0,
      targetSeat: 0,
      item: "dayun_truck",
    });
    expect(selfCast.ok).toBe(false);
    expect(selfCast.error?.code).toBe("INVALID_TARGET");
  });

  it("战争迷雾: allows hint before 1st play, wastes turn on blind miss, reveals left/right neighbors & locks hint after 1st success, lasts 3 turns", () => {
    let state = setupTurnPlay(42);
    // Seat 1 casts 战争迷雾 on Seat 0 (landlord leading)
    const castRes = mustAct(state, {
      type: "use_tactical_item",
      seat: 1,
      targetSeat: 0,
      item: "fog_of_war",
    });
    state = castRes.state;
    expect(state.seats[1].itemInventory.fog_of_war).toBe(2);

    // Before first successful play: hint is NOT locked yet
    let v0 = projectStateForSeat(state, 0);
    expect(v0.seats[0].statusEffects.fogOfWar?.turnsLeft).toBe(3);
    expect(v0.seats[0].statusEffects.fogOfWar?.hintLocked).toBe(false);
    expect(v0.myHintLocked).toBe(false);

    // Blind invalid lead play (pick 2 cards of different ranks) -> wastes turn instead of failing!
    const sorted0 = sortCardsDesc(state.seats[0].hand);
    const diffPair = [sorted0[0]!, sorted0.find((c) => c.rankValue !== sorted0[0]!.rankValue)!];
    const missRes = mustAct(state, {
      type: "play_cards",
      seat: 0,
      cardIds: diffPair.map((c) => c.id),
    });
    state = missRes.state;
    expect(missRes.events.some((e) => e.type === "FOG_PLAY_FAILED")).toBe(true);
    expect(state.currentSeat).toBe(1);
    expect(state.seats[0].statusEffects.fogOfWar?.turnsLeft).toBe(2);
    expect(state.seats[0].statusEffects.fogOfWar?.hintLocked).toBe(false);

    // Seat 1 plays lowest single, Seat 2 passes -> back to Seat 0
    const s1Low = sortCardsDesc(state.seats[1].hand).at(-1)!;
    state = mustAct(state, { type: "play_cards", seat: 1, cardIds: [s1Low.id] }).state;
    state = mustAct(state, { type: "pass", seat: 2 }).state;
    expect(state.currentSeat).toBe(0);

    // Seat 0 makes a valid single play from the middle of their hand -> reveals immediate left & right neighbors + locks hint!
    const hand0Before = sortCardsDesc(state.seats[0].hand);
    const playIdx = hand0Before.findIndex((c, idx) => idx > 0 && idx < hand0Before.length - 1 && c.rankValue > s1Low.rankValue);
    expect(playIdx).toBeGreaterThan(0);
    const leftNeighbor = hand0Before[playIdx - 1]!;
    const targetCard = hand0Before[playIdx]!;
    const rightNeighbor = hand0Before[playIdx + 1]!;

    const playRes = mustAct(state, { type: "play_cards", seat: 0, cardIds: [targetCard.id] });
    state = playRes.state;

    const revealEv = playRes.events.find((e) => e.type === "FOG_NEIGHBORS_REVEALED");
    expect(revealEv && revealEv.type === "FOG_NEIGHBORS_REVEALED").toBe(true);
    if (revealEv && revealEv.type === "FOG_NEIGHBORS_REVEALED") {
      expect(revealEv.hintLockedNow).toBe(true);
      expect(revealEv.revealedCardIds).toEqual([leftNeighbor.id, rightNeighbor.id]);
    }
    // Anti-cheat: opponent sanitized event strips revealedCardIds
    const oppRevealEv = sanitizeEventsForSeat(playRes.events, 1).find((e) => e.type === "FOG_NEIGHBORS_REVEALED");
    if (oppRevealEv && oppRevealEv.type === "FOG_NEIGHBORS_REVEALED") {
      expect(oppRevealEv.revealedCardIds).toBeNull();
    }

    v0 = projectStateForSeat(state, 0);
    expect(v0.seats[0].statusEffects.fogOfWar?.turnsLeft).toBe(1);
    expect(v0.seats[0].statusEffects.fogOfWar?.hintLocked).toBe(true);
    expect(v0.myHintLocked).toBe(true);
    expect(v0.seats[0].statusEffects.fogOfWar?.revealedCardIds).toEqual([leftNeighbor.id, rightNeighbor.id]);

    // Anti-cheat: opponent projection hides revealedCardIds
    const v1 = projectStateForSeat(state, 1);
    expect(v1.seats[0].statusEffects.fogOfWar?.revealedCardIds).toEqual([]);

    // Complete 3rd turn -> fog expires!
    state = mustAct(state, { type: "pass", seat: 1 }).state;
    state = mustAct(state, { type: "pass", seat: 2 }).state;
    const expireCard = sortCardsDesc(state.seats[0].hand).at(-1)!;
    const turn3Res = mustAct(state, { type: "play_cards", seat: 0, cardIds: [expireCard.id] });
    state = turn3Res.state;
    expect(turn3Res.events.some((e) => e.type === "TACTICAL_EFFECT_EXPIRED" && e.item === "fog_of_war")).toBe(true);
    expect(state.seats[0].statusEffects.fogOfWar).toBeNull();
    expect(projectStateForSeat(state, 0).myHintLocked).toBe(false);
  });

  it("大运: knocks random 50% of target cards into near-death (濒死) blocking play for 2 turns, then revives", () => {
    let state = setupTurnPlay(77);
    const initialCount = state.seats[0].hand.length;
    const res = mustAct(state, {
      type: "use_tactical_item",
      seat: 1,
      targetSeat: 0,
      item: "dayun_truck",
    });
    state = res.state;
    const expectedDying = Math.floor(initialCount * 0.5);
    const fx = state.seats[0].statusEffects.dayunTruck!;
    expect(fx.turnsLeft).toBe(2);
    expect(fx.dyingCardIds).toHaveLength(expectedDying);

    // Anti-cheat check: seat 1 sees count only, not card IDs
    const oppView = projectStateForSeat(state, 1);
    expect(oppView.seats[0].statusEffects.dayunTruck?.dyingCount).toBe(expectedDying);
    expect(oppView.seats[0].statusEffects.dayunTruck?.dyingCardIds).toEqual([]);

    // Trying to play a dying card is rejected
    const badPlay = dispatch(state, { type: "play_cards", seat: 0, cardIds: [fx.dyingCardIds[0]!] });
    expect(badPlay.ok).toBe(false);
    expect(badPlay.error?.code).toBe("CARD_DYING");

    // Playing a healthy card works and ticks turn 2 -> 1
    const healthy = getPlayableHandCards(state.seats[0].hand, fx.dyingCardIds);
    state = mustAct(state, { type: "play_cards", seat: 0, cardIds: [healthy[0]!.id] }).state;
    expect(state.seats[0].statusEffects.dayunTruck?.turnsLeft).toBe(1);

    // Next turn completes -> dying cards revive!
    state = mustAct(state, { type: "pass", seat: 1 }).state;
    state = mustAct(state, { type: "pass", seat: 2 }).state;
    const healthy2 = getPlayableHandCards(state.seats[0].hand, state.seats[0].statusEffects.dayunTruck?.dyingCardIds);
    const reviveRes = mustAct(state, { type: "play_cards", seat: 0, cardIds: [healthy2[0]!.id] });
    state = reviveRes.state;
    expect(reviveRes.events.some((e) => e.type === "TACTICAL_EFFECT_EXPIRED" && e.item === "dayun_truck")).toBe(true);
    expect(state.seats[0].statusEffects.dayunTruck).toBeNull();
  });

  it("张雪峰: locks hint, sets 10s timer, survives pass when unable to beat, instantly eliminates when passing/timing out with legal play", () => {
    let state = setupTurnPlay(99);
    // Cast 张雪峰 on seat 1
    state = mustAct(state, {
      type: "use_tactical_item",
      seat: 0,
      targetSeat: 1,
      item: "zhang_xuefeng",
    }).state;

    const v1 = projectStateForSeat(state, 1);
    expect(v1.myHintLocked).toBe(true);
    expect(v1.myTurnDurationMs).toBe(10000);
    expect(v1.seats[1].statusEffects.zhangXuefeng?.turnsLeft).toBe(3);

    // Seat 0 plays a small single that Seat 1 CAN beat
    const s0Low = sortCardsDesc(state.seats[0].hand).at(-1)!;
    state = mustAct(state, { type: "play_cards", seat: 0, cardIds: [s0Low.id] }).state;
    expect(state.currentSeat).toBe(1);

    // Branch A: Seat 1 clicks pass despite having a beating card -> instant death!
    const killByPass = mustAct(state, { type: "pass", seat: 1 });
    expect(killByPass.events.some((e) => e.type === "SEAT_ELIMINATED" && e.cause === "passed_with_legal_move")).toBe(true);
    expect(killByPass.state.phase).toBe("round_end");
    expect(killByPass.state.settlement?.eliminatedBy).toBe(1);
    expect(killByPass.state.settlement?.eliminationReason).toBe("zhang_xuefeng");
    expect(killByPass.state.settlement?.winnerSide).toBe("landlord");
    // Zero-sum score invariant holds
    const sumDeltas = killByPass.state.settlement!.deltas.reduce((a, b) => a + b, 0);
    expect(sumDeltas).toBe(0);

    // Branch B: Seat 1 times out on the 10s timer while able to beat -> instant death!
    const killByTimeout = mustAct(state, { type: "turn_timeout", seat: 1 });
    expect(killByTimeout.events.some((e) => e.type === "SEAT_ELIMINATED" && e.cause === "timeout_with_legal_move")).toBe(true);
    expect(killByTimeout.state.phase).toBe("round_end");

    // Branch C: If Seat 0 plays an unbeatable card (e.g. highest card in deck / rocket), Seat 1 can safely pass!
    let stateC = setupTurnPlay(99);
    stateC = mustAct(stateC, {
      type: "use_tactical_item",
      seat: 0,
      targetSeat: 1,
      item: "zhang_xuefeng",
    }).state;
    // Give seat 0 red joker if needed or find a card higher than all of seat 1's cards
    const maxS1 = Math.max(...stateC.seats[1].hand.map((c) => c.rankValue));
    const unbeatenCard = stateC.seats[0].hand.find((c) => c.rankValue > maxS1);
    if (unbeatenCard) {
      // Ensure seat 1 has no bombs either
      const counts = new Map<number, number>();
      for (const c of stateC.seats[1].hand) counts.set(c.rankValue, (counts.get(c.rankValue) ?? 0) + 1);
      const hasBomb = [...counts.values()].some((v) => v >= 4) || (counts.has(16) && counts.has(17));
      if (!hasBomb) {
        stateC = mustAct(stateC, { type: "play_cards", seat: 0, cardIds: [unbeatenCard.id] }).state;
        const safePass = mustAct(stateC, { type: "pass", seat: 1 });
        expect(safePass.state.phase).toBe("turn_play");
        expect(safePass.state.seats[1].statusEffects.zhangXuefeng?.turnsLeft).toBe(2);
      }
    }
  });

  it("捣蛋鬼: scrambles target hand order & locks hint for 4 turns, then auto-restores sorted order", () => {
    let state = setupTurnPlay(123);
    const sortedBefore = sortCardsDesc(state.seats[0].hand).map((c) => c.id);

    state = mustAct(state, {
      type: "use_tactical_item",
      seat: 2,
      targetSeat: 0,
      item: "troublemaker",
    }).state;

    const v0 = projectStateForSeat(state, 0);
    expect(v0.myHintLocked).toBe(true);
    expect(v0.seats[0].statusEffects.troublemaker?.turnsLeft).toBe(4);
    const scrambledIds = v0.myHand.map((c) => c.id);
    expect(scrambledIds).toHaveLength(sortedBefore.length);
    expect(scrambledIds).not.toEqual(sortedBefore);

    // Play 4 turns on Seat 0 -> expires after 4th turn and returns to sorted order
    for (let turn = 1; turn <= 4; turn += 1) {
      const card = state.seats[0].hand[0]!;
      state = mustAct(state, { type: "play_cards", seat: 0, cardIds: [card.id] }).state;
      if (turn < 4) {
        expect(state.seats[0].statusEffects.troublemaker?.turnsLeft).toBe(4 - turn);
        state = mustAct(state, { type: "pass", seat: 1 }).state;
        state = mustAct(state, { type: "pass", seat: 2 }).state;
      }
    }

    expect(state.seats[0].statusEffects.troublemaker).toBeNull();
    const afterView = projectStateForSeat(state, 0);
    expect(afterView.myHintLocked).toBe(false);
    expect(afterView.myHand.map((c) => c.id)).toEqual(sortCardsDesc(state.seats[0].hand).map((c) => c.id));
  });
});
