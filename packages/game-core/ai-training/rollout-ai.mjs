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

function playEpisode({
  episode,
  firstSeed,
  policy,
  policyMap,
  samplePolicy,
  targetCharacter,
  characterPolicies,
  summaryOnly,
}) {
  const seed = (firstSeed + episode * 7919) >>> 0;
  const random = makeRandom(seed ^ 0x9e3779b9);
  const learnerSeat = episode % 3;
  const startingBidder = args.balancePositions === "true"
    ? (learnerSeat + Math.floor(episode / 3) % 3) % 3
    : episode % 3;
  const lineup = [0, 1, 2].map((seat) => {
    if (seat === learnerSeat && targetCharacter) return targetCharacter;
    const offset = seat - learnerSeat;
    return PLAYABLE_CHARACTER_IDS[
      (episode + Math.abs(offset) * 5 + (offset < 0 ? 7 : 0)) % PLAYABLE_CHARACTER_IDS.length
    ];
  });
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
    startingBidder,
  });
  if (!result.ok) throw new Error(`start_round failed: ${result.error?.message}`);

  let state = result.state;
  let steps = 0;
  const traces = [];
  const learnerPolicy = policyMap?.[lineup[learnerSeat]] ?? policy;
  const opponentSamplePolicy = args.opponentDeterministic !== "true";
  const opponentOptions = () => {
    if (characterPolicies) return { characterPolicies };
    return { policy: baselinePolicy };
  };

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
              policy: learnerPolicy,
              samplePolicy,
              rng: random,
              onPolicyDecision: (trace) => traces.push(trace),
            })
          : decideBid(view, { ...opponentOptions(), rng: random, samplePolicy: opponentSamplePolicy });
      result = dispatch(state, { type: "place_bid", seat, bid });
    } else if (state.phase === "landlord_reveal") {
      result = dispatch(state, { type: "confirm_landlord" });
    } else if (state.phase === "doubling") {
      const seat = state.currentSeat;
      const view = projectStateForSeat(state, seat);
      const factor =
        seat === learnerSeat
          ? decideDouble(view, {
              policy: learnerPolicy,
              samplePolicy,
              rng: random,
              onPolicyDecision: (trace) => traces.push(trace),
            })
          : decideDouble(view, { ...opponentOptions(), rng: random, samplePolicy: opponentSamplePolicy });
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
              policy: learnerPolicy,
              samplePolicy,
              rng: random,
              onPolicyDecision: (trace) => traces.push(trace),
            }
          : { ...opponentOptions(), rng: random, samplePolicy: opponentSamplePolicy };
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
          ...(seat === learnerSeat ? { policy: learnerPolicy } : opponentOptions()),
          samplePolicy: seat === learnerSeat ? samplePolicy : opponentSamplePolicy,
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
            policy: learnerPolicy,
            samplePolicy,
            rng: random,
            onPolicyDecision: (trace) => traces.push(trace),
          });
        } else {
          decision = decideTurnAction(view, {
            ...opponentOptions(),
            rng: random,
            samplePolicy: opponentSamplePolicy,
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
  const reward = sideDelta;
  const skillSynergyChoices = traces.reduce((count, trace) => {
    return count + (trace.features[trace.chosenIndex]?.[4] > 0 ? 1 : 0);
  }, 0);

  return {
    seed,
    learnerSeat,
    startingBidder,
    landlordSeat: state.landlordSeat,
    learnerIsLandlord,
    characterId: lineup[learnerSeat],
    learnerWon,
    reward,
    sideDelta,
    multiplier: settlement.multiplier,
    finalChips: settlement.newScores[learnerSeat],
    startingChips: settlement.newScores[learnerSeat] - sideDelta,
    decisions: traces.length,
    skillSynergyChoices,
    traces: summaryOnly ? undefined : traces,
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
const characterPolicies = args.characterPolicies
  ? JSON.parse(readFileSync(args.characterPolicies, "utf8"))
  : undefined;
const policyMap = args.policyMap
  ? JSON.parse(readFileSync(args.policyMap, "utf8"))
  : undefined;
const samplePolicy = args.deterministic !== "true";
const summaryOnly = args.summary === "true";
const targetCharacter = args.character;
if (targetCharacter && !PLAYABLE_CHARACTER_IDS.includes(targetCharacter)) {
  throw new Error(`unknown character ${targetCharacter}`);
}
const targetCharacters = args.characters?.split(",").filter(Boolean);
if (targetCharacters?.some((characterId) => !PLAYABLE_CHARACTER_IDS.includes(characterId))) {
  throw new Error("--characters contains an unknown character");
}
const characterBlockSize = Number(args.characterBlockSize ?? 0);
if (
  !Number.isSafeInteger(characterBlockSize) ||
  characterBlockSize < 0 ||
  (characterBlockSize > 0 && !targetCharacters)
) {
  throw new Error("--characterBlockSize must be a non-negative integer and requires --characters");
}

for (let episode = 0; episode < episodeCount; episode += 1) {
  const targetCharacterIndex = characterBlockSize > 0
    ? Math.floor(episode / characterBlockSize) % targetCharacters.length
    : episode % (targetCharacters?.length ?? 1);
  const result = playEpisode({
    episode,
    firstSeed,
    policy,
    policyMap,
    samplePolicy,
    targetCharacter: targetCharacters?.[targetCharacterIndex] ?? targetCharacter,
    characterPolicies,
    summaryOnly,
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
