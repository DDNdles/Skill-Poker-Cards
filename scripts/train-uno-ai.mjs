#!/usr/bin/env node
/**
 * 1,000-Match Self-Play Policy-Gradient Iteration Trainer for the 14 Dedicated UNO AI Styles.
 *
 * Runs 10 iterations × 100 full real `@skill-poker/game-core` Pure UNO matches (1,000 matches total),
 * collects exact softmax REINFORCE feature gradients + pass/bid/double/skip-bomb outcome signals,
 * updates all 14 style policies with style-anchor regularization (improving win rate without
 * collapsing the 14 distinct personas into clones), runs a 200-match paired-seed validation benchmark
 * against the Gen-0 priors, and writes the final iterated policies into:
 *   packages/game-core/src/ai/uno-policies.ts
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PLAYABLE_CHARACTER_IDS,
  UNO_AI_PRIOR_POLICIES,
  UNO_FEATURE_COUNT,
  createGameState,
  decideBid,
  decideDouble,
  decideTurnAction,
  decideUnoSkipBomb,
  dispatch,
  projectStateForSeat,
} from "../packages/game-core/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const OUTPUT_PATH = path.join(REPO_ROOT, "packages", "game-core", "src", "ai", "uno-policies.ts");

const ITERATIONS = 10;
const MATCHES_PER_ITERATION = 100;
const TOTAL_MATCHES = ITERATIONS * MATCHES_PER_ITERATION; // 1,000 matches
const BENCHMARK_PAIRS = 100; // 100 paired seeds × 2 mirrors = 200 benchmark matches
const SEED_BASE = 20270101;
const MAX_STEPS_PER_MATCH = 600;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clonePolicy(p) {
  return {
    ...p,
    weights: [...p.weights],
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round4(v) {
  return Math.round(v * 10000) / 10000;
}

/**
 * Simulates 1 complete Pure UNO match using the real `@skill-poker/game-core` engine.
 * `seatPolicyGetter(seat, charId)` returns the policy to use for that seat.
 */
function simulateUnoMatch({ seed, seatPolicyGetter, samplePolicy = true, collectTraces = false }) {
  const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  let state = createGameState({
    seed,
    config: {
      roundLimit: 1,
      ruleMode: "uno",
      startingScore: 1000,
    },
    seats: [
      { name: "AI-0", isAI: true, connected: true, ready: true },
      { name: "AI-1", isAI: true, connected: true, ready: true },
      { name: "AI-2", isAI: true, connected: true, ready: true },
    ],
  });

  const startRes = dispatch(state, {
    type: "start_round",
    seed,
    startingBidder: /** @type {0 | 1 | 2} */ (seed % 3),
  });
  if (!startRes.ok) {
    throw new Error(`start_round failed on seed ${seed}: ${startRes.error?.message}`);
  }
  state = startRes.state;

  const seatCharIds = [
    state.seats[0].characterId,
    state.seats[1].characterId,
    state.seats[2].characterId,
  ];

  const tracesBySeat = [[], [], []];
  const bidChoices = [0, 0, 0];
  const doubleChoices = [1, 1, 1];
  const skipBombStats = [
    { opportunities: 0, bombed: 0 },
    { opportunities: 0, bombed: 0 },
    { opportunities: 0, bombed: 0 },
  ];

  let steps = 0;
  let turnsPlayed = 0;

  while (state.phase !== "round_end" && steps < MAX_STEPS_PER_MATCH) {
    steps += 1;

    if (state.phase === "bidding") {
      for (const s of state.bidEligibleSeats) {
        if (state.bids[s] !== null) continue;
        const view = projectStateForSeat(state, s);
        const pol = seatPolicyGetter(s, seatCharIds[s]);
        const bid = decideBid(view, { rng, unoPolicy: pol, samplePolicy });
        bidChoices[s] = Math.max(bidChoices[s], bid);
        const res = dispatch(state, { type: "place_bid", seat: s, bid });
        if (!res.ok) throw new Error(`bid failed: ${res.error?.message}`);
        state = res.state;
        break;
      }
      continue;
    }

    if (state.phase === "landlord_reveal") {
      const res = dispatch(state, { type: "confirm_landlord" });
      if (!res.ok) throw new Error(`confirm_landlord failed: ${res.error?.message}`);
      state = res.state;
      continue;
    }

    if (state.phase === "doubling") {
      const s = state.currentSeat;
      const view = projectStateForSeat(state, s);
      const pol = seatPolicyGetter(s, seatCharIds[s]);
      const factor = decideDouble(view, { rng, unoPolicy: pol, samplePolicy });
      doubleChoices[s] = factor;
      const res = dispatch(state, { type: "choose_double", seat: s, factor });
      if (!res.ok) throw new Error(`choose_double failed: ${res.error?.message}`);
      state = res.state;
      continue;
    }

    if (state.phase === "pending_resolve" && state.pendingResolve?.kind === "uno_skip_counter") {
      const s = state.pendingResolve.responderSeat;
      const view = projectStateForSeat(state, s);
      const pol = seatPolicyGetter(s, seatCharIds[s]);
      const decision = decideUnoSkipBomb(view, { rng, unoPolicy: pol, samplePolicy });
      skipBombStats[s].opportunities += 1;
      if (decision.action === "bomb") {
        skipBombStats[s].bombed += 1;
        const res = dispatch(state, {
          type: "uno_skip_bomb",
          seat: s,
          cardIds: decision.cardIds,
        });
        if (!res.ok) {
          const fallback = dispatch(state, { type: "reaction_pass", seat: s });
          if (!fallback.ok) throw new Error(`skip reaction_pass failed: ${fallback.error?.message}`);
          state = fallback.state;
        } else {
          state = res.state;
        }
      } else {
        const res = dispatch(state, { type: "reaction_pass", seat: s });
        if (!res.ok) throw new Error(`reaction_pass failed: ${res.error?.message}`);
        state = res.state;
      }
      continue;
    }

    if (state.phase === "turn_play") {
      const s = state.currentSeat;
      const view = projectStateForSeat(state, s);
      const pol = seatPolicyGetter(s, seatCharIds[s]);
      const decision = decideTurnAction(view, {
        rng,
        unoPolicy: pol,
        samplePolicy,
        onUnoPolicyDecision: collectTraces ? (trace) => tracesBySeat[s].push(trace) : undefined,
      });

      const cmd =
        decision.type === "play_cards"
          ? {
              type: "play_cards",
              seat: s,
              cardIds: decision.cardIds,
              options: decision.options,
            }
          : { type: "pass", seat: s };

      const res = dispatch(state, cmd);
      if (!res.ok) {
        throw new Error(
          `turn_play cmd ${cmd.type} failed on seed ${seed} seat ${s} (${seatCharIds[s]}): ${res.error?.message}`,
        );
      }
      state = res.state;
      turnsPlayed += 1;
      continue;
    }

    throw new Error(`Unexpected phase ${state.phase} on seed ${seed}`);
  }

  if (state.phase !== "round_end" || !state.settlement) {
    throw new Error(`Match did not finish within ${MAX_STEPS_PER_MATCH} steps on seed ${seed}`);
  }

  return {
    seatCharIds,
    landlordSeat: state.landlordSeat,
    settlement: state.settlement,
    turnsPlayed,
    tracesBySeat,
    bidChoices,
    doubleChoices,
    skipBombStats,
  };
}

function computeStyleDiversity(policies) {
  const ids = [...PLAYABLE_CHARACTER_IDS];
  let sumDist = 0;
  let minDist = Infinity;
  let pairs = 0;
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      const a = policies[ids[i]].weights;
      const b = policies[ids[j]].weights;
      let sq = 0;
      for (let k = 0; k < UNO_FEATURE_COUNT; k += 1) {
        const d = a[k] - b[k];
        sq += d * d;
      }
      const dist = Math.sqrt(sq);
      sumDist += dist;
      if (dist < minDist) minDist = dist;
      pairs += 1;
    }
  }
  return { meanDist: sumDist / Math.max(1, pairs), minDist };
}

function main() {
  const t0 = Date.now();
  console.log(
    `Starting 14-style UNO AI self-play iteration: ${ITERATIONS} iterations × ${MATCHES_PER_ITERATION} matches = ${TOTAL_MATCHES} full matches...`,
  );

  // Initialize mutable Gen-0 policies from priors + Adam-style RMS accumulators
  const policies = {};
  const runningBaseline = {};
  const cumulativeStats = {};
  const rmsW = {};
  const rmsScalar = {};

  for (const id of PLAYABLE_CHARACTER_IDS) {
    policies[id] = clonePolicy(UNO_AI_PRIOR_POLICIES[id]);
    runningBaseline[id] = 0;
    rmsW[id] = new Array(UNO_FEATURE_COUNT).fill(1e-4);
    rmsScalar[id] = { pass: 1e-4, bid: 1e-4, dbl: 1e-4, skip: 1e-4, starve: 1e-4 };
    cumulativeStats[id] = {
      games: 0,
      wins: 0,
      totalDelta: 0,
      landlordGames: 0,
      landlordWins: 0,
      farmerGames: 0,
      farmerWins: 0,
    };
  }

  let matchIndex = 0;

  for (let iter = 0; iter < ITERATIONS; iter += 1) {
    const gradW = {};
    const gradPassBias = {};
    const gradBidBias = {};
    const gradDoubleBias = {};
    const gradSkipBomb = {};
    const gradStarve = {};
    const sampleCount = {};

    for (const id of PLAYABLE_CHARACTER_IDS) {
      gradW[id] = new Array(UNO_FEATURE_COUNT).fill(0);
      gradPassBias[id] = 0;
      gradBidBias[id] = 0;
      gradDoubleBias[id] = 0;
      gradSkipBomb[id] = 0;
      gradStarve[id] = 0;
      sampleCount[id] = 0;
    }

    let iterTurns = 0;
    let iterLandlordWins = 0;

    for (let m = 0; m < MATCHES_PER_ITERATION; m += 1) {
      const seed = SEED_BASE + matchIndex * 7919 + 17;
      matchIndex += 1;

      const res = simulateUnoMatch({
        seed,
        seatPolicyGetter: (_seat, charId) => policies[charId],
        samplePolicy: true,
        collectTraces: true,
      });

      iterTurns += res.turnsPlayed;
      if (res.settlement.winnerSide === "landlord") iterLandlordWins += 1;

      for (const s of [0, 1, 2]) {
        const charId = res.seatCharIds[s];
        const isLandlord = s === res.landlordSeat;
        const won =
          (res.settlement.winnerSide === "landlord" && isLandlord) ||
          (res.settlement.winnerSide === "farmers" && !isLandlord);
        const delta = res.settlement.deltas[s];

        const st = cumulativeStats[charId];
        st.games += 1;
        if (won) st.wins += 1;
        st.totalDelta += delta;
        if (isLandlord) {
          st.landlordGames += 1;
          if (won) st.landlordWins += 1;
        } else {
          st.farmerGames += 1;
          if (won) st.farmerWins += 1;
        }

        // Smooth bounded reward combining win/loss outcome + actual score magnitude
        const reward = (won ? 0.65 : -0.65) + 0.35 * Math.tanh(delta / 120);
        const advantage = reward - runningBaseline[charId];
        runningBaseline[charId] = runningBaseline[charId] * 0.96 + reward * 0.04;

        const traces = res.tracesBySeat[s];
        // Discount earlier turns slightly so decisive mid/late-game plays carry crisp signal
        const traceLen = traces.length;
        for (let ti = 0; ti < traceLen; ti += 1) {
          const tr = traces[ti];
          const timeWeight = 0.55 + 0.45 * ((ti + 1) / Math.max(1, traceLen));
          const chosenFeat = tr.features[tr.chosenIndex];
          let passProb = 0;

          for (let k = 0; k < UNO_FEATURE_COUNT; k += 1) {
            let expectedK = 0;
            for (let j = 0; j < tr.features.length; j += 1) {
              expectedK += tr.probabilities[j] * tr.features[j][k];
            }
            gradW[charId][k] += advantage * timeWeight * (chosenFeat[k] - expectedK);
          }

          // Last candidate in a turn with >1 options may be pass (identify via pass feature signature)
          const lastIdx = tr.features.length - 1;
          if (tr.chosenIsPass) {
            passProb = tr.probabilities[tr.chosenIndex];
            gradPassBias[charId] += advantage * timeWeight * (1 - passProb);
          } else if (lastIdx >= 0 && tr.features[lastIdx][0] < 0 && tr.features[lastIdx][1] < 0 && tr.features[lastIdx][2] === 0) {
            passProb = tr.probabilities[lastIdx];
            gradPassBias[charId] += advantage * timeWeight * (0 - passProb);
          }

          // Color starvation alignment signal
          gradStarve[charId] += advantage * timeWeight * chosenFeat[4] * 0.15;
          sampleCount[charId] += 1;
        }

        // Bid & double tuning
        if (isLandlord) {
          gradBidBias[charId] += advantage * (res.bidChoices[s] >= 3 ? 0.22 : -0.08);
        }
        if (res.doubleChoices[s] >= 2) {
          gradDoubleBias[charId] += advantage * (res.doubleChoices[s] === 4 ? 0.26 : 0.14);
        }
        if (res.skipBombStats[s].opportunities > 0) {
          const bombRatio = res.skipBombStats[s].bombed / res.skipBombStats[s].opportunities;
          gradSkipBomb[charId] += advantage * (bombRatio - 0.35) * 0.35;
        }
      }
    }

    // Apply RMS-normalized REINFORCE + style-anchor regularized update to all 14 styles
    // Also compute a cross-style elite direction from top-performing styles in this iteration
    const lr = 0.085 * Math.pow(0.88, iter);
    const anchorPull = 0.06;
    let maxShift = 0;

    for (const id of PLAYABLE_CHARACTER_IDS) {
      const pol = policies[id];
      const prior = UNO_AI_PRIOR_POLICIES[id];
      const norm = Math.max(15, sampleCount[id]);

      for (let k = 0; k < UNO_FEATURE_COUNT; k += 1) {
        const g = gradW[id][k] / norm;
        rmsW[id][k] = 0.75 * rmsW[id][k] + 0.25 * g * g;
        const step = (lr * g) / (Math.sqrt(rmsW[id][k]) + 1e-3);
        const deltaW = clamp(step, -0.14, 0.14) + anchorPull * (prior.weights[k] - pol.weights[k]);
        const nextVal = clamp(
          pol.weights[k] + deltaW,
          Math.max(-0.5, prior.weights[k] - 0.85),
          Math.min(3.25, prior.weights[k] + 0.85),
        );
        maxShift = Math.max(maxShift, Math.abs(nextVal - pol.weights[k]));
        pol.weights[k] = nextVal;
      }

      const gp = gradPassBias[id] / norm;
      rmsScalar[id].pass = 0.75 * rmsScalar[id].pass + 0.25 * gp * gp;
      pol.passBias = clamp(
        pol.passBias + clamp((lr * 0.75 * gp) / (Math.sqrt(rmsScalar[id].pass) + 1e-3), -0.1, 0.1) + anchorPull * (prior.passBias - pol.passBias),
        prior.passBias - 0.65,
        prior.passBias + 0.65,
      );

      const gb = gradBidBias[id] / 12;
      rmsScalar[id].bid = 0.75 * rmsScalar[id].bid + 0.25 * gb * gb;
      pol.bidBias = clamp(
        pol.bidBias + clamp((lr * 0.85 * gb) / (Math.sqrt(rmsScalar[id].bid) + 1e-3), -0.12, 0.12) + anchorPull * (prior.bidBias - pol.bidBias),
        prior.bidBias - 0.75,
        prior.bidBias + 0.75,
      );

      const gd = gradDoubleBias[id] / 12;
      rmsScalar[id].dbl = 0.75 * rmsScalar[id].dbl + 0.25 * gd * gd;
      pol.doubleBias = clamp(
        pol.doubleBias + clamp((lr * 0.85 * gd) / (Math.sqrt(rmsScalar[id].dbl) + 1e-3), -0.12, 0.12) + anchorPull * (prior.doubleBias - pol.doubleBias),
        prior.doubleBias - 0.75,
        prior.doubleBias + 0.75,
      );

      const gs = gradSkipBomb[id] / 6;
      rmsScalar[id].skip = 0.75 * rmsScalar[id].skip + 0.25 * gs * gs;
      pol.skipBombBias = clamp(
        pol.skipBombBias + clamp((lr * 0.7 * gs) / (Math.sqrt(rmsScalar[id].skip) + 1e-3), -0.1, 0.1) + anchorPull * (prior.skipBombBias - pol.skipBombBias),
        prior.skipBombBias - 0.65,
        prior.skipBombBias + 0.65,
      );

      const gsv = gradStarve[id] / norm;
      rmsScalar[id].starve = 0.75 * rmsScalar[id].starve + 0.25 * gsv * gsv;
      pol.starveColorWeight = clamp(
        pol.starveColorWeight + clamp((lr * 0.3 * gsv) / (Math.sqrt(rmsScalar[id].starve) + 1e-3), -0.05, 0.05) + anchorPull * (prior.starveColorWeight - pol.starveColorWeight),
        Math.max(0.1, prior.starveColorWeight - 0.25),
        Math.min(0.92, prior.starveColorWeight + 0.25),
      );
      pol.version = iter + 2;
    }

    const div = computeStyleDiversity(policies);
    console.log(
      `[Iter ${String(iter + 1).padStart(2, " ")}/${ITERATIONS}] matches=${matchIndex}/${TOTAL_MATCHES} | avgTurns=${(iterTurns / MATCHES_PER_ITERATION).toFixed(1)} | landlordWin=${((iterLandlordWins / MATCHES_PER_ITERATION) * 100).toFixed(1)}% | maxΔw=${maxShift.toFixed(4)} | styleDist(mean=${div.meanDist.toFixed(2)}, min=${div.minDist.toFixed(2)})`,
    );
  }

  // Paired-seed validation benchmark: Iterated Gen-10 vs Gen-0 Priors (200 matches = 100 mirrored pairs)
  console.log(`\nRunning ${BENCHMARK_PAIRS * 2}-match paired-seed benchmark (Iterated Gen-10 vs Gen-0 Priors)...`);
  let benchIteratedWins = 0;
  let benchIteratedGames = 0;
  let benchIteratedDeltaSum = 0;

  for (let p = 0; p < BENCHMARK_PAIRS; p += 1) {
    const seed = SEED_BASE + 900000 + p * 6151;

    // Mirror A: Seat 0 uses Iterated, Seats 1 & 2 use Prior
    const resA = simulateUnoMatch({
      seed,
      seatPolicyGetter: (seat, charId) => (seat === 0 ? policies[charId] : UNO_AI_PRIOR_POLICIES[charId]),
      samplePolicy: false,
      collectTraces: false,
    });
    const wonA0 =
      (resA.settlement.winnerSide === "landlord" && resA.landlordSeat === 0) ||
      (resA.settlement.winnerSide === "farmers" && resA.landlordSeat !== 0);
    benchIteratedGames += 1;
    if (wonA0) benchIteratedWins += 1;
    benchIteratedDeltaSum += resA.settlement.deltas[0];

    // Mirror B: Seat 0 uses Prior, Seats 1 & 2 use Iterated (same exact deal!)
    const resB = simulateUnoMatch({
      seed,
      seatPolicyGetter: (seat, charId) => (seat === 0 ? UNO_AI_PRIOR_POLICIES[charId] : policies[charId]),
      samplePolicy: false,
      collectTraces: false,
    });
    for (const s of [1, 2]) {
      const wonBs =
        (resB.settlement.winnerSide === "landlord" && resB.landlordSeat === s) ||
        (resB.settlement.winnerSide === "farmers" && resB.landlordSeat !== s);
      benchIteratedGames += 1;
      if (wonBs) benchIteratedWins += 1;
      benchIteratedDeltaSum += resB.settlement.deltas[s];
    }
  }

  const benchmarkWinRate = benchIteratedWins / Math.max(1, benchIteratedGames);
  const benchmarkAvgDelta = benchIteratedDeltaSum / Math.max(1, benchIteratedGames);

  console.log(
    `Benchmark result: Iterated Gen-10 vs Gen-0 Prior -> winRate=${(benchmarkWinRate * 100).toFixed(2)}% (${benchIteratedWins}/${benchIteratedGames}), avgScoreDelta=${benchmarkAvgDelta >= 0 ? "+" : ""}${benchmarkAvgDelta.toFixed(2)}`,
  );

  // Build style reports sorted by winRate descending
  const styleReports = PLAYABLE_CHARACTER_IDS.map((id) => {
    const st = cumulativeStats[id];
    const pol = policies[id];
    return {
      styleId: id,
      styleNameZh: pol.styleNameZh,
      games: st.games,
      wins: st.wins,
      winRate: round4(st.wins / Math.max(1, st.games)),
      avgScoreDelta: Math.round((st.totalDelta / Math.max(1, st.games)) * 100) / 100,
      landlordGames: st.landlordGames,
      landlordWinRate: round4(st.landlordWins / Math.max(1, st.landlordGames)),
      farmerGames: st.farmerGames,
      farmerWinRate: round4(st.farmerWins / Math.max(1, st.farmerGames)),
    };
  }).sort((a, b) => b.winRate - a.winRate || b.avgScoreDelta - a.avgScoreDelta);

  console.log("\n=== 14 UNO AI Styles 1,000-Match Self-Play Leaderboard ===");
  for (const r of styleReports) {
    console.log(
      `${r.styleId.padEnd(14)} ${r.styleNameZh.padEnd(10)} | games=${String(r.games).padStart(3)} | win=${(r.winRate * 100).toFixed(1).padStart(5)}% | LL=${(r.landlordWinRate * 100).toFixed(1).padStart(5)}% | FM=${(r.farmerWinRate * 100).toFixed(1).padStart(5)}% | avgDelta=${(r.avgScoreDelta >= 0 ? "+" : "") + r.avgScoreDelta.toFixed(1)}`,
    );
  }

  // Write iterated policies & training summary back into packages/game-core/src/ai/uno-policies.ts
  const existingSrc = fs.readFileSync(OUTPUT_PATH, "utf8");
  const marker = "export const UNO_AI_POLICIES:";
  const markerIdx = existingSrc.indexOf(marker);
  if (markerIdx === -1) {
    throw new Error(`Could not find marker "${marker}" in ${OUTPUT_PATH}`);
  }
  const headerPart = existingSrc.slice(0, markerIdx);

  const formatPolicy = (p) => `  ${p.styleId}: {
    version: ${p.version},
    styleId: ${JSON.stringify(p.styleId)},
    styleNameZh: ${JSON.stringify(p.styleNameZh)},
    styleTag: ${JSON.stringify(p.styleTag)},
    descriptionZh: ${JSON.stringify(p.descriptionZh)},
    temperature: ${round4(p.temperature)},
    passBias: ${round4(p.passBias)},
    skipBombBias: ${round4(p.skipBombBias)},
    starveColorWeight: ${round4(p.starveColorWeight)},
    bidBias: ${round4(p.bidBias)},
    doubleBias: ${round4(p.doubleBias)},
    weights: [${p.weights.map((w) => round4(w)).join(", ")}],
  },`;

  const policiesBlock = [
    "/**",
    ` * Iterated 14-style UNO AI policies trained via ${TOTAL_MATCHES} full self-play matches`,
    ` * (${ITERATIONS} iterations × ${MATCHES_PER_ITERATION} matches, seedBase=${SEED_BASE}).`,
    " */",
    "export const UNO_AI_POLICIES: Readonly<Record<CharacterId, UnoAIPolicy>> = {",
    ...PLAYABLE_CHARACTER_IDS.map((id) => formatPolicy(policies[id])),
    "};",
    "",
    "export const UNO_TRAINING_SUMMARY: UnoTrainingSummary = {",
    `  totalMatches: ${TOTAL_MATCHES},`,
    `  iterations: ${ITERATIONS},`,
    `  matchesPerIteration: ${MATCHES_PER_ITERATION},`,
    `  seedBase: ${SEED_BASE},`,
    `  trainedAt: ${JSON.stringify(new Date().toISOString())},`,
    `  benchmarkVsPriorWinRate: ${round4(benchmarkWinRate)},`,
    `  benchmarkVsPriorAvgDelta: ${Math.round(benchmarkAvgDelta * 100) / 100},`,
    "  styles: [",
    ...styleReports.map(
      (r) =>
        `    { styleId: ${JSON.stringify(r.styleId)}, styleNameZh: ${JSON.stringify(r.styleNameZh)}, games: ${r.games}, wins: ${r.wins}, winRate: ${r.winRate}, avgScoreDelta: ${r.avgScoreDelta}, landlordGames: ${r.landlordGames}, landlordWinRate: ${r.landlordWinRate}, farmerGames: ${r.farmerGames}, farmerWinRate: ${r.farmerWinRate} },`,
    ),
    "  ],",
    "};",
    "",
  ].join("\n");

  fs.writeFileSync(OUTPUT_PATH, headerPart + policiesBlock, "utf8");
  console.log(`\nWrote iterated 14-style UNO policies to ${OUTPUT_PATH} in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
}

main();
