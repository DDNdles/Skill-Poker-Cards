import { findLegalCaesarCuts } from "../caesar.js";
import { nextSeat, sortCardsAsc } from "../cards.js";
import { analyzeCombo, canBeat, generateLegalMoves, hasAnyBeatingMove } from "../combos.js";
import { matchesArgineMission } from "../skills.js";
import type { Card, CardId, Combo, PlayerViewState, SeatIndex } from "../types.js";

export type TurnDecision =
  | { readonly type: "play_cards"; readonly cardIds: readonly CardId[] }
  | { readonly type: "pass" };

export type CaesarReactionDecision =
  | {
      readonly action: "cut";
      readonly removeCardIds: readonly CardId[];
      readonly delayMs: number;
    }
  | {
      readonly action: "pass";
      readonly hesitated: boolean;
      readonly delayMs: number;
    };

export interface AIDecisionOptions {
  /** Conservative mode used for disconnected player auto-play (preserves rare skills & bombs). */
  readonly conservative?: boolean;
  readonly rng?: () => number;
}

function isSameTeam(view: PlayerViewState, a: SeatIndex, b: SeatIndex): boolean {
  if (a === b) return true;
  if (view.landlordSeat === null) return false;
  return a !== view.landlordSeat && b !== view.landlordSeat;
}

function estimateHandTurns(cards: readonly Card[]): number {
  if (cards.length === 0) return 0;
  const counts = new Map<number, number>();
  for (const card of cards) {
    counts.set(card.rankValue, (counts.get(card.rankValue) ?? 0) + 1);
  }

  let turns = 0;
  // Count rocket
  if ((counts.get(16) ?? 0) > 0 && (counts.get(17) ?? 0) > 0) {
    counts.delete(16);
    counts.delete(17);
    turns += 1;
  }

  // Count bombs (support 5+ of a rank from Argine duplication cleanly)
  for (const [r, c] of [...counts.entries()]) {
    if (c >= 4) {
      const rem = c - 4;
      if (rem <= 0) counts.delete(r);
      else counts.set(r, rem);
      turns += 1;
    }
  }

  // Greedily extract 5+ straights from single ranks
  let foundStraight = true;
  while (foundStraight) {
    foundStraight = false;
    let runStart = 3;
    let runLen = 0;
    for (let r = 3; r <= 15; r += 1) {
      if (r <= 14 && (counts.get(r) ?? 0) >= 1) {
        if (runLen === 0) runStart = r;
        runLen += 1;
      } else {
        if (runLen >= 5) {
          for (let k = runStart; k < runStart + runLen; k += 1) {
            const left = (counts.get(k) ?? 0) - 1;
            if (left <= 0) counts.delete(k);
            else counts.set(k, left);
          }
          turns += 1;
          foundStraight = true;
          break;
        }
        runLen = 0;
      }
    }
  }

  // Count triples, pairs, singles; triples can absorb 1 single or 1 pair
  let triples = 0;
  let pairs = 0;
  let singles = 0;
  for (const c of counts.values()) {
    if (c === 3) triples += 1;
    else if (c === 2) pairs += 1;
    else if (c === 1) singles += 1;
  }

  const absorbed = Math.min(triples, singles + pairs);
  turns += triples + Math.max(0, pairs + singles - absorbed);
  return turns;
}

/**
 * Non-cheating bid evaluator based solely on viewer's own 17 cards.
 */
export function decideBid(view: PlayerViewState): 0 | 1 | 2 | 3 {
  const hand = view.myHand;
  const counts = new Map<number, number>();
  for (const card of hand) {
    counts.set(card.rankValue, (counts.get(card.rankValue) ?? 0) + 1);
  }

  let score = 0;
  if (counts.has(17)) score += 4;
  if (counts.has(16)) score += 3;
  score += (counts.get(15) ?? 0) * 2.1; // 2s
  score += (counts.get(14) ?? 0) * 0.9; // Aces
  score += (counts.get(13) ?? 0) * 0.35; // Kings

  for (const [rank, c] of counts) {
    if (c === 4) score += 3.6;
    else if (c === 3 && rank >= 10) score += 1.0;
  }

  const turns = estimateHandTurns(hand);
  if (turns <= 5) score += 2.5;
  else if (turns <= 7) score += 1.0;
  else if (turns >= 10) score -= 1.8;

  const desired: 0 | 1 | 2 | 3 = score >= 11 ? 3 : score >= 7.8 ? 2 : score >= 5.2 ? 1 : 0;
  if (desired > view.highestBid) return desired;
  return 0;
}

function getOpponentMinHandCount(view: PlayerViewState): number {
  let min = 20;
  for (const seat of view.seats) {
    if (!isSameTeam(view, view.viewerSeat, seat.seat)) {
      min = Math.min(min, seat.handCount);
    }
  }
  return min;
}

function getTeammateSeat(view: PlayerViewState): SeatIndex | null {
  if (view.landlordSeat === null || view.viewerSeat === view.landlordSeat) return null;
  for (const seat of view.seats) {
    if (seat.seat !== view.viewerSeat && seat.seat !== view.landlordSeat) {
      return seat.seat;
    }
  }
  return null;
}

function scoreMove(
  hand: readonly Card[],
  move: readonly Card[],
  combo: Combo,
  view: PlayerViewState,
  isLead: boolean,
  conservative: boolean,
): number {
  const moveIds = new Set<string>(move.map((c) => c.id));
  const remaining = hand.filter((c) => !moveIds.has(c.id));

  // Immediate win is always top priority
  if (remaining.length === 0) return 100_000;

  const opponentDanger = getOpponentMinHandCount(view) <= 2;
  const beforeTurns = estimateHandTurns(hand);
  const afterTurns = estimateHandTurns(remaining);
  const turnGain = beforeTurns - afterTurns;

  let value = turnGain * 24 + move.length * 4.5 - combo.mainRank * 1.65;

  // Prefer shedding multi-card combos when leading
  if (isLead) {
    if (combo.kind === "straight" || combo.kind === "double_straight" || combo.kind.startsWith("airplane")) {
      value += 14 + move.length * 1.4;
    } else if (combo.kind === "triple_one" || combo.kind === "triple_pair") {
      value += 10;
    } else if (combo.kind === "pair" && combo.mainRank <= 12) {
      value += 4;
    }
    // Avoid breaking high pairs or bombs on lead
    if (combo.kind === "single" && combo.mainRank >= 15 && remaining.length > 2) {
      value -= 12;
    }
    // Feed teammate if teammate has 1 card left
    const teammate = getTeammateSeat(view);
    if (teammate !== null && view.seats[teammate].handCount === 1 && combo.kind === "single" && combo.mainRank <= 10) {
      value += 35;
    }
    // Block opponent with 1 card left by avoiding low singles
    if (opponentDanger && combo.kind === "single" && combo.mainRank <= 11) {
      value -= 30;
    }
  } else {
    // Following: prefer cheapest beat that does not shred hand structure
    if (combo.bombTier >= 1) {
      const targetIsBomb = (view.tableCombo?.bombTier ?? 0) >= 1;
      if (conservative && !opponentDanger && remaining.length > 3) {
        value -= 80;
      } else if (!opponentDanger && !targetIsBomb && remaining.length > 5) {
        value -= 45;
      } else {
        value += opponentDanger ? 25 : -10;
      }
      if (combo.bombTier === 2 && !opponentDanger && remaining.length > 4) {
        value -= 25;
      }
    }
    if (opponentDanger && combo.mainRank >= 14) {
      value += 10;
    }
  }

  // La Hire bonus: prefer pushing across awakening threshold when close
  const mySeat = view.seats[view.viewerSeat];
  if (mySeat.skillState.kind === "lahire" && !mySeat.skillState.awakened) {
    const gap = mySeat.skillState.threshold - mySeat.skillState.progress;
    if (move.length >= gap) {
      value += 12;
    }
  }

  // Argine bonus: prioritize completing the per-round awakening mission
  if (
    mySeat.skillState.kind === "argine" &&
    !mySeat.skillState.awakened &&
    mySeat.skillState.mission &&
    matchesArgineMission(mySeat.skillState.mission, move, combo)
  ) {
    value += 26;
  }

  // Pallas bonus: deploy trapped cards mid-round when opponents are likely to beat them
  if (
    mySeat.skillState.kind === "pallas" &&
    mySeat.skillState.trappedCardIds.length > 0 &&
    remaining.length >= 3 &&
    combo.bombTier === 0 &&
    combo.mainRank <= 13
  ) {
    const trapSet = new Set(mySeat.skillState.trappedCardIds);
    if (move.some((c) => trapSet.has(c.id))) {
      value += 10;
    }
  }

  // Slight penalty for breaking a bomb in hand to play a single/pair
  const handRankCounts = new Map<number, number>();
  for (const c of hand) handRankCounts.set(c.rankValue, (handRankCounts.get(c.rankValue) ?? 0) + 1);
  if (combo.bombTier === 0) {
    for (const c of move) {
      if ((handRankCounts.get(c.rankValue) ?? 0) === 4) {
        value -= 28;
        break;
      }
    }
  }

  return value;
}

/**
 * Non-cheating heuristic turn AI. Uses strictly `PlayerViewState`.
 * Fast (< 5ms typical, guaranteed < 100ms).
 */
export function decideTurnAction(view: PlayerViewState, options?: AIDecisionOptions): TurnDecision {
  const conservative = options?.conservative ?? false;
  const hand = view.myHand;
  if (hand.length === 0) return { type: "pass" };

  const isLead = view.tableCombo === null;
  const isDoubleReceiveFirst =
    view.doubleReceive !== null &&
    view.doubleReceive.targetSeat === view.viewerSeat &&
    view.doubleReceive.completed === 0;
  const isDoubleReceiveSecond =
    view.doubleReceive !== null &&
    view.doubleReceive.targetSeat === view.viewerSeat &&
    view.doubleReceive.completed === 1;

  // Teammate cooperation: don't aggressively beat teammate's strong play unless we can win immediately
  if (
    !isLead &&
    !isDoubleReceiveSecond &&
    view.lastPlaySeat !== null &&
    isSameTeam(view, view.viewerSeat, view.lastPlaySeat)
  ) {
    const teammate = view.seats[view.lastPlaySeat];
    const tableCombo = view.tableCombo;
    // Check if we can empty our hand in 1 shot
    const wholeCombo = analyzeCombo(hand);
    if (wholeCombo && canBeat(wholeCombo, tableCombo)) {
      return { type: "play_cards", cardIds: hand.map((c) => c.id) };
    }
    if (
      tableCombo &&
      (tableCombo.bombTier >= 1 ||
        tableCombo.mainRank >= 13 ||
        teammate.handCount <= 3 ||
        isDoubleReceiveFirst)
    ) {
      return { type: "pass" };
    }
  }

  const candidates = generateLegalMoves(hand, view.tableCombo, { maxMoves: 96 });
  if (candidates.length === 0) {
    return isLead
      ? { type: "play_cards", cardIds: [sortCardsAsc(hand)[0]!.id] }
      : { type: "pass" };
  }

  // Handle La Hire double-receive 1st hand: filter to moves that either empty hand, are bombs, or have a valid 2nd hand
  if (isDoubleReceiveFirst) {
    let bestMove: Card[] | null = null;
    let bestScore = -Infinity;

    for (const move of candidates) {
      const combo = analyzeCombo(move);
      if (!combo) continue;
      const moveIds = new Set<string>(move.map((c) => c.id));
      const remaining = hand.filter((c) => !moveIds.has(c.id));

      if (remaining.length > 0 && combo.bombTier === 0 && !hasAnyBeatingMove(remaining, combo)) {
        continue;
      }

      let score = scoreMove(hand, move, combo, view, false, conservative);
      if (combo.bombTier >= 1) {
        // Breaking double-receive with a bomb is valuable if opponent is dangerous or we're close to winning
        score += getOpponentMinHandCount(view) <= 4 || remaining.length <= 5 ? 20 : -18;
      }
      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
    }

    if (!bestMove || (!conservative && bestScore < -22 && getOpponentMinHandCount(view) > 3)) {
      return { type: "pass" };
    }
    if (conservative && bestScore < -35) {
      return { type: "pass" };
    }
    return { type: "play_cards", cardIds: bestMove.map((c) => c.id) };
  }

  // Standard lead / follow / double-receive 2nd hand
  let bestMove: Card[] | null = null;
  let bestScore = -Infinity;

  for (const move of candidates) {
    const combo = analyzeCombo(move);
    if (!combo) continue;
    const score = scoreMove(hand, move, combo, view, isLead, conservative);
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }

  if (!bestMove) {
    return isLead
      ? { type: "play_cards", cardIds: [sortCardsAsc(hand)[0]!.id] }
      : { type: "pass" };
  }

  if (!isLead && !isDoubleReceiveSecond) {
    const opponentDanger = getOpponentMinHandCount(view) <= 2;
    const passThreshold = conservative ? -12 : opponentDanger ? -65 : -24;
    if (bestScore < passThreshold) {
      return { type: "pass" };
    }
  }

  return { type: "play_cards", cardIds: bestMove.map((c) => c.id) };
}

/**
 * Non-cheating Caesar AI reaction decision with natural human-like pacing (650ms-1400ms)
 * and strategic hesitation acting (`hesitated: true`).
 */
export function decideCaesarReaction(
  view: PlayerViewState,
  options?: AIDecisionOptions,
): CaesarReactionDecision {
  const rng = options?.rng ?? Math.random;
  const delayMs = Math.round(650 + rng() * 750);
  const conservative = options?.conservative ?? false;

  const pending = view.pendingResolve;
  if (!pending || pending.responderSeat !== view.viewerSeat) {
    return { action: "pass", hesitated: false, delayMs: 0 };
  }

  // Disconnected human托管: never waste rare Caesar active charges
  if (conservative) {
    return { action: "pass", hesitated: false, delayMs: 450 };
  }

  const mySeat = view.seats[view.viewerSeat];
  if (mySeat.skillState.kind !== "caesar" || mySeat.skillState.charges <= 0 || mySeat.skillState.quota <= 0) {
    return { action: "pass", hesitated: false, delayMs: 0 };
  }

  // Don't sabotage own play or teammate's play
  if (isSameTeam(view, view.viewerSeat, pending.sourceSeat)) {
    return { action: "pass", hesitated: false, delayMs: 450 };
  }

  const tableCombo = view.tableCombo;
  if (!tableCombo) {
    return { action: "pass", hesitated: false, delayMs: 450 };
  }

  const legalCuts = findLegalCaesarCuts(view.tableCards, pending.maxRemovable, 48);
  if (legalCuts.length === 0) {
    return { action: "pass", hesitated: false, delayMs: 450 };
  }

  const sourceHandCount = view.seats[pending.sourceSeat].handCount;
  const nextAfterSource = nextSeat(pending.sourceSeat);
  const nextIsFriendly = isSameTeam(view, view.viewerSeat, nextAfterSource);

  let bestCut: (typeof legalCuts)[number] | null = null;
  let bestCutScore = -Infinity;

  for (const cut of legalCuts) {
    let score = 0;

    // Cutting a bomb or rocket into a weak single is huge value
    if (tableCombo.kind === "bomb") {
      score += cut.remainingCombo.kind === "single" ? 90 : cut.remainingCombo.kind === "pair" ? 55 : 25;
    } else if (tableCombo.kind === "rocket") {
      score += 85;
    } else if (tableCombo.kind.startsWith("airplane") || tableCombo.kind === "double_straight") {
      score += 52;
    } else if (tableCombo.kind === "straight" && tableCombo.length >= 6) {
      score += 38;
    } else if (tableCombo.kind === "triple_pair" || tableCombo.kind === "triple_one") {
      score += tableCombo.mainRank >= 11 ? 36 : 18;
    } else if (tableCombo.kind === "pair" && tableCombo.mainRank >= 14) {
      score += 32;
    } else {
      score += 8;
    }

    // Bonus if the transformed table combo can now be beaten by our own hand (when we act next)
    if (nextAfterSource === view.viewerSeat) {
      const couldBeatBefore = hasAnyBeatingMove(view.myHand, tableCombo);
      const canBeatAfter = hasAnyBeatingMove(view.myHand, cut.remainingCombo);
      if (!couldBeatBefore && canBeatAfter) score += 32;
      else if (couldBeatBefore && tableCombo.bombTier === 0) score -= 22;
    } else if (nextIsFriendly) {
      score += 10;
    }

    // Extra urgency if opponent is low on cards
    if (sourceHandCount <= 4) score += 20;

    // Prefer leaving lower mainRank and conserving quota slightly when value is equal
    score -= cut.remainingCombo.mainRank * 1.1;
    score -= cut.removeIds.length * 3.5;

    // Penalize spending last charge on mediocre plays
    if (mySeat.skillState.charges === 1 && tableCombo.bombTier === 0 && sourceHandCount > 5) {
      score -= 18;
    }

    if (score > bestCutScore) {
      bestCutScore = score;
      bestCut = cut;
    }
  }

  if (bestCut && bestCutScore >= 42) {
    return {
      action: "cut",
      removeCardIds: bestCut.removeIds,
      delayMs,
    };
  }

  // Hesitation acting on notable opponent plays when holding charges
  const notablePlay =
    tableCombo.bombTier >= 1 ||
    tableCombo.length >= 4 ||
    (tableCombo.kind === "pair" && tableCombo.mainRank >= 10) ||
    sourceHandCount <= 5;

  return {
    action: "pass",
    hesitated: notablePlay,
    delayMs,
  };
}

/**
 * Non-cheating Pallas opening trap selector.
 * Prefers mid-rank non-bomb cards (6..Q) that opponents are very likely to beat mid-game.
 */
export function decidePallasTraps(view: PlayerViewState): CardId[] {
  const mySeat = view.seats[view.viewerSeat];
  if (mySeat.skillState.kind !== "pallas" || mySeat.skillState.setupDone) {
    return [];
  }
  const maxTraps = mySeat.skillState.maxTraps;
  if (maxTraps <= 0 || view.myHand.length === 0) return [];

  const rankCounts = new Map<number, number>();
  for (const c of view.myHand) {
    rankCounts.set(c.rankValue, (rankCounts.get(c.rankValue) ?? 0) + 1);
  }

  const scored = view.myHand.map((card) => {
    const count = rankCounts.get(card.rankValue) ?? 1;
    let score = 0;
    // Ideal trap bait: 7..Q singles/pairs (easy to lead and very likely to be beaten)
    if (card.rankValue >= 7 && card.rankValue <= 12) score += 20;
    else if (card.rankValue >= 5 && card.rankValue <= 13) score += 12;
    else if (card.rankValue >= 15) score -= 25; // Don't waste traps on 2s / Jokers
    if (count === 1) score += 10;
    else if (count === 2) score += 6;
    else if (count >= 4) score -= 30; // Keep bombs clean
    return { card, score };
  });

  scored.sort((a, b) => b.score - a.score || a.card.rankValue - b.card.rankValue);

  const picked: CardId[] = [];
  const usedRanks = new Set<number>();
  for (const item of scored) {
    if (picked.length >= maxTraps) break;
    // Spread traps across distinct ranks so Pallas gets two separate ambush opportunities
    if (usedRanks.has(item.card.rankValue)) continue;
    picked.push(item.card.id);
    usedRanks.add(item.card.rankValue);
  }
  // Fallback if hand somehow had fewer distinct ranks than maxTraps
  for (const item of scored) {
    if (picked.length >= maxTraps) break;
    if (!picked.includes(item.card.id)) picked.push(item.card.id);
  }
  return picked;
}
