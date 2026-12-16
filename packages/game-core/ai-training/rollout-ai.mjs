import { readFileSync } from "node:fs";
import {
  PLAYABLE_CHARACTER_IDS,
  DEFAULT_MEDIUM_AI_POLICY,
  createGameState,
  decideBid,
  decideBluffChallenge,
  decideCaesarReaction,
  decideCharlesDecree,
  decideDouble,
  decideJudithThorn,
  decideOgierInstantRevolution,
  decidePallasTraps,
  decideRachelPick,
  decideTurnAction,
  dispatch,
  projectStateForSeat,
} from "../dist/index.js";

function parseArgs() {
  const result = {};
  for (let index = 2; index < process.argv.length; index += 1) {
    if (!process.argv[index].startsWith("--")) continue;
    result[process.argv[index].slice(2)] = process.argv[index + 1];
    index += 1;
  }
  return result;
}

function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

function applyTurnDecision(state, seat, decision) {
  if (decision.type === "rachel_draw") return dispatch(state, { type: "rachel_draw", seat });
  if (decision.type === "rachel_pick") {
    return dispatch(state, { type: "rachel_pick", seat, cardIds: decision.cardIds });
  }
  if (decision.type === "switch_decree") {
    return dispatch(state, { type: "switch_decree", seat, decreeId: decision.decreeId });
  }
  if (decision.type === "ogier_revolution") {
    return dispatch(state, { type: "ogier_revolution", seat });
  }
  if (decision.type === "play_cards") {
    return dispatch(state, {
      type: "play_cards",
      seat,
      cardIds: decision.cardIds,
      options: decision.options,
    });
  }
  return dispatch(state, { type: "pass", seat });
}

function playEpisode({ episode, firstSeed, policy, samplePolicy }) {
  const seed = (firstSeed + episode * 7919) >>> 0;
  const random = makeRandom(seed ^ 0x9e3779b9);
  const learnerSeat = episode % 3;
  const lineup = [0, 1, 2].map(
    (offset) => PLAYABLE_CHARACTER_IDS[(episode + offset * 5) % PLAYABLE_CHARACTER_IDS.length],
  );
  const stateInit = createGameState({
    seed,
    seats: [
      { characterId: lineup[0], isAI: true },
      { characterId: lineup[1], isAI: true },
      { characterId: lineup[2], isAI: true },
    ],
  });
  let result = dispatch(stateInit, {
    type: "start_round",
    seed,
    startingBidder: episode % 3,
  });
  if (!result.ok) throw new Error(`start_round failed: ${result.error?.message}`);

  let state = result.state;
  let steps = 0;
  const traces = [];

  while (state.phase !== "round_end") {
    steps += 1;
    if (steps > 800) throw new Error(`episode ${episode} exceeded 800 steps in ${state.phase}`);

    if (state.phase === "hero_intro") {
      const seat = [0, 1, 2].find((candidate) => !state.introConfirmed[candidate]);
      result = dispatch(state, { type: "confirm_intro", seat });
    } else if (state.phase === "bidding") {
      const seat = state.bidEligibleSeats.find((candidate) => state.bids[candidate] === null);
      const view = projectStateForSeat(state, seat);
      const bid =
        seat === learnerSeat
          ? decideBid(view, {
              policy,
              samplePolicy,
              rng: random,
              onPolicyDecision: (trace) => traces.push(trace),
            })
          : decideBid(view, { policy: baselinePolicy, samplePolicy: true });
      result = dispatch(state, { type: "place_bid", seat, bid });
    } else if (state.phase === "landlord_reveal") {
      result = dispatch(state, { type: "confirm_landlord" });
    } else if (state.phase === "doubling") {
      const seat = state.currentSeat;
      const view = projectStateForSeat(state, seat);
      const factor =
        seat === learnerSeat
          ? decideDouble(view, {
              policy,
              samplePolicy,
              rng: random,
              onPolicyDecision: (trace) => traces.push(trace),
            })
          : decideDouble(view, { policy: baselinePolicy, samplePolicy: true });
      result = dispatch(state, { type: "choose_double", seat, factor });
    } else if (state.phase === "decree_setup") {
      const seat = state.currentSeat;
      const decreeId = decideCharlesDecree(projectStateForSeat(state, seat));
      result = dispatch(state, { type: "choose_decree", seat, decreeId });
    } else if (state.phase === "trap_setup") {
      const seat = state.currentSeat;
      const cardIds = decidePallasTraps(projectStateForSeat(state, seat));
      result = dispatch(state, { type: "confirm_traps", seat, cardIds });
    } else if (state.phase === "pending_resolve" && state.pendingResolve) {
      const pending = state.pendingResolve;
      const seat = pending.responderSeat;
      const view = projectStateForSeat(state, seat);
      const decisionOptions =
        seat === learnerSeat
          ? {
              policy,
              samplePolicy,
              rng: random,
              onPolicyDecision: (trace) => traces.push(trace),
            }
          : { policy: baselinePolicy, rng: random, samplePolicy: true };
      if (pending.kind === "bluff_challenge") {
        const decision = decideBluffChallenge(view, decisionOptions);
        result = dispatch(state, {
          type: "challenge_bluff",
          seat,
          challenge: decision.challenge,
        });
      } else if (pending.kind === "judith_thorn") {
        const decision = decideJudithThorn(view, decisionOptions);
        result = dispatch(state, {
          type: "judith_thorn",
          seat,
          choice: decision.choice,
          cardId: decision.cardId,
        });
      } else {
        const decision = decideCaesarReaction(view, decisionOptions);
        result =
          decision.action === "cut"
            ? dispatch(state, { type: "caesar_cut", seat, removeCardIds: decision.removeCardIds })
            : dispatch(state, { type: "reaction_pass", seat, hesitated: decision.hesitated });
      }
    } else if (state.phase === "turn_play") {
      const offTurnOgier = [0, 1, 2].find((seat) => {
        if (seat === state.currentSeat) return false;
        return decideOgierInstantRevolution(projectStateForSeat(state, seat), {
          rng: random,
          policy: seat === learnerSeat ? policy : baselinePolicy,
          samplePolicy: seat === learnerSeat ? samplePolicy : true,
          onPolicyDecision:
            seat === learnerSeat ? (trace) => traces.push(trace) : undefined,
        }).trigger;
      });
      if (offTurnOgier !== undefined) {
        result = dispatch(state, { type: "ogier_revolution", seat: offTurnOgier });
      } else {
        const seat = state.currentSeat;
        const view = projectStateForSeat(state, seat);
        let decision;
        if (seat === learnerSeat) {
          decision = decideTurnAction(view, {
            policy,
            samplePolicy,
            rng: random,
            onPolicyDecision: (trace) => traces.push(trace),
          });
        } else {
          decision = decideTurnAction(view, {
            policy: baselinePolicy,
            rng: random,
            samplePolicy: true,
          });
        }
        result = applyTurnDecision(state, seat, decision);
      }
    } else {
      throw new Error(`unexpected phase ${state.phase}`);
    }

    if (!result.ok) {
      throw new Error(`episode ${episode} rejected ${state.phase}: ${result.error?.message}`);
    }
    state = result.state;
  }

  const settlement = state.settlement;
  if (!settlement) throw new Error(`episode ${episode} ended without settlement`);
  const learnerIsLandlord = state.landlordSeat === learnerSeat;
  const learnerWon = settlement.winnerSide === (learnerIsLandlord ? "landlord" : "farmers");
  const sideDelta = settlement.deltas[learnerSeat];
  const maxDelta = Math.max(1, ...settlement.deltas.map((delta) => Math.abs(delta)));
  const reward = (learnerWon ? 1 : -1) + (sideDelta / maxDelta) * 0.2;
  const skillSynergyChoices = traces.reduce((count, trace) => {
    return count + (trace.features[trace.chosenIndex]?.[4] > 0 ? 1 : 0);
  }, 0);

  return {
    seed,
    learnerSeat,
    learnerIsLandlord,
    characterId: lineup[learnerSeat],
    learnerWon,
    reward,
    sideDelta,
    multiplier: settlement.multiplier,
    decisions: traces.length,
    skillSynergyChoices,
    traces,
  };
}

const args = parseArgs();
const episodeCount = Number(args.episodes ?? 1);
const firstSeed = Number(args.seed ?? 1);
const policy =
  args.policy === "runtime-default"
    ? DEFAULT_MEDIUM_AI_POLICY
    : args.policy
      ? JSON.parse(readFileSync(args.policy, "utf8"))
      : {
          version: 1,
          temperature: Number(args.temperature ?? 18),
          weights: [0, 0, 0, 0, 0, 0, 0, 0, 0],
        };
const baselinePolicy = args.baselinePolicy
  ? JSON.parse(readFileSync(args.baselinePolicy, "utf8"))
  : DEFAULT_MEDIUM_AI_POLICY;
const samplePolicy = args.deterministic !== "true";

for (let episode = 0; episode < episodeCount; episode += 1) {
  const result = playEpisode({ episode, firstSeed, policy, samplePolicy });
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
