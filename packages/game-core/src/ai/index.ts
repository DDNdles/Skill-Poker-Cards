import { findLegalCaesarCuts } from "../caesar.js";
import { NORMAL_RANKS, createWildDisguisedCard, sortCardsAsc, stepSeat } from "../cards.js";
import { CHARLES_DECREES } from "../characters.js";
import {
  analyzeCombo,
  boostRankInOrder,
  canBeat,
  checkTableRuleConstraints,
  classifyColorPattern,
  findMovesContainingAllCards,
  generateLegalMoves,
  hasAnyBeatingMove,
  type ComboRuleContext,
} from "../combos.js";
import { buildCaesarRuleContext, buildComboRuleContextFromView, getActiveBeatTarget } from "../engine.js";
import { checkAlexandreSacredCut, matchesArgineMission } from "../skills.js";
import type {
  BidValue,
  Card,
  CardId,
  CharlesDecreeId,
  Combo,
  DoubleFactor,
  NormalCardRank,
  PlayCardsOptions,
  PlayerViewState,
  SeatIndex,
} from "../types.js";

export type TurnDecision =
  | { readonly type: "play_cards"; readonly cardIds: readonly CardId[]; readonly options?: PlayCardsOptions }
  | { readonly type: "switch_decree"; readonly decreeId: CharlesDecreeId }
  | { readonly type: "rachel_draw" }
  | { readonly type: "rachel_pick"; readonly cardIds: readonly CardId[] }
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

export interface BluffChallengeDecision {
  readonly challenge: boolean;
  readonly delayMs: number;
}

export interface JudithThornDecision {
  readonly choice: "take_min" | "give_prev" | "skip";
  readonly cardId?: CardId;
  readonly delayMs: number;
}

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
  if ((counts.get(16) ?? 0) > 0 && (counts.get(17) ?? 0) > 0) {
    counts.delete(16);
    counts.delete(17);
    turns += 1;
  }

  for (const [r, c] of [...counts.entries()]) {
    if (c >= 4) {
      const rem = c - 4;
      if (rem <= 0) counts.delete(r);
      else counts.set(r, rem);
      turns += 1;
    }
  }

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

function evaluateHandStrength(hand: readonly Card[]): number {
  const counts = new Map<number, number>();
  for (const card of hand) {
    counts.set(card.rankValue, (counts.get(card.rankValue) ?? 0) + 1);
  }

  let score = 0;
  if (counts.has(17)) score += 4;
  if (counts.has(16)) score += 3;
  score += (counts.get(15) ?? 0) * 2.1;
  score += (counts.get(14) ?? 0) * 0.9;
  score += (counts.get(13) ?? 0) * 0.35;

  for (const [rank, c] of counts) {
    if (c === 4) score += 3.6;
    else if (c === 3 && rank >= 10) score += 1.0;
  }

  const turns = estimateHandTurns(hand);
  if (turns <= 5) score += 2.5;
  else if (turns <= 7) score += 1.0;
  else if (turns >= 10) score -= 1.8;
  return score;
}

export function decideBid(view: PlayerViewState): BidValue {
  const score = evaluateHandStrength(view.myHand);
  const desired: BidValue =
    score >= 14.5
      ? 6
      : score >= 12.2
        ? 5
        : score >= 10.2
          ? 4
          : score >= 8.4
            ? 3
            : score >= 6.8
              ? 2
              : score >= 5.0
                ? 1
                : 0;
  // Simultaneous bidding: submit own honest strength multiplier; on a tie runoff, push +1 if hand is strong
  if (view.bidTieRound > 0 && desired > 0) {
    const bumped = Math.min(6, Math.max(desired, view.bidTieFloor + (score >= 11.5 ? 1 : 0))) as BidValue;
    return bumped;
  }
  return desired;
}

export function decideDouble(view: PlayerViewState): DoubleFactor {
  const score = evaluateHandStrength(view.myHand);
  const isLandlord = view.landlordSeat === view.viewerSeat;
  const thresholdSuper = isLandlord ? 14.5 : 13.0;
  const thresholdDouble = isLandlord ? 10.0 : 8.8;
  if (score >= thresholdSuper) return 4;
  if (score >= thresholdDouble) return 2;
  return 1;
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

  if (remaining.length === 0) return 100_000;

  const opponentDanger = getOpponentMinHandCount(view) <= 2;
  const beforeTurns = estimateHandTurns(hand);
  const afterTurns = estimateHandTurns(remaining);
  const turnGain = beforeTurns - afterTurns;

  let value = turnGain * 24 + move.length * 4.5 - combo.mainRank * 1.65;

  if (isLead) {
    if (combo.kind === "straight" || combo.kind === "double_straight" || combo.kind.startsWith("airplane")) {
      value += 14 + move.length * 1.4;
    } else if (combo.kind === "triple_one" || combo.kind === "triple_pair") {
      value += 10;
    } else if (combo.kind === "pair" && combo.mainRank <= 12) {
      value += 4;
    }
    if (combo.kind === "single" && combo.mainRank >= 15 && remaining.length > 2) {
      value -= 12;
    }
    const teammate = getTeammateSeat(view);
    if (teammate !== null && view.seats[teammate].handCount === 1 && combo.kind === "single" && combo.mainRank <= 10) {
      value += 35;
    }
    if (opponentDanger && combo.kind === "single" && combo.mainRank <= 11) {
      value -= 30;
    }
  } else {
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

  const mySeat = view.seats[view.viewerSeat];

  if (mySeat.skillState.kind === "lahire" && !mySeat.skillState.awakened) {
    const gap = mySeat.skillState.threshold - mySeat.skillState.progress;
    if (move.length >= gap) value += 12;
  }

  if (
    mySeat.skillState.kind === "argine" &&
    !mySeat.skillState.awakened &&
    mySeat.skillState.mission &&
    matchesArgineMission(mySeat.skillState.mission, move, combo)
  ) {
    value += 26;
  }

  if (
    mySeat.skillState.kind === "pallas" &&
    mySeat.skillState.trappedCardIds.length > 0 &&
    remaining.length >= 3 &&
    combo.bombTier === 0 &&
    combo.mainRank <= 13
  ) {
    const trapSet = new Set(mySeat.skillState.trappedCardIds);
    if (move.some((c) => trapSet.has(c.id))) value += 10;
  }

  // Alexandre bonus: strongly favor combos that trigger 【圣数斩墩】 (sum % 3 === 0 or containing 8)
  if (
    mySeat.skillState.kind === "alexandre" &&
    mySeat.skillState.triggersLeft > 0 &&
    checkAlexandreSacredCut(move) !== null
  ) {
    value += 30;
  }

  // Lancelot awakening bonus: favor playing unseen red/black color
  if (mySeat.skillState.kind === "lancelot" && !mySeat.skillState.awakened) {
    const hasRed = move.some((c) => c.isRed);
    const hasBlack = move.some((c) => !c.isRed);
    if ((hasRed && !mySeat.skillState.seenRed) || (hasBlack && !mySeat.skillState.seenBlack)) {
      value += 16;
    }
  }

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
 * Picks the best 1..3 cards from Rachel's 3-card draftPool that form a legal lead combo with hand.
 */
export function decideRachelPick(view: PlayerViewState): CardId[] {
  const mySeat = view.seats[view.viewerSeat];
  if (mySeat.skillState.kind !== "rachel" || mySeat.skillState.draftPool.length === 0) return [];
  const pool = mySeat.skillState.draftPool;
  const ctx = buildComboRuleContextFromView(view);

  // Try subsets of size 3, 2, 1 and pick the one yielding highest combo length / rank synergy
  const subsets: Card[][] = [];
  for (let mask = 1; mask < 1 << pool.length; mask += 1) {
    const sub: Card[] = [];
    for (let i = 0; i < pool.length; i += 1) {
      if ((mask & (1 << i)) !== 0) sub.push(pool[i]!);
    }
    subsets.push(sub);
  }

  let bestPick: CardId[] = [pool[0]!.id];
  let bestScore = -Infinity;

  for (const sub of subsets) {
    const ids = sub.map((c) => c.id);
    const combined = [...view.myHand, ...sub];
    const moves = findMovesContainingAllCards(combined, ids, ctx, 6);
    if (moves.length === 0) continue;
    for (const move of moves) {
      const combo = analyzeCombo(move, ctx);
      if (!combo) continue;
      // Prefer shedding more real hand cards along with the picked collage cards!
      const realCardsShed = move.length - sub.length;
      const sc = realCardsShed * 18 + move.length * 4 + combo.bombTier * 35 + sub.length * 2;
      if (sc > bestScore) {
        bestScore = sc;
        bestPick = ids;
      }
    }
  }

  return bestPick;
}

export function decideTurnAction(view: PlayerViewState, options?: AIDecisionOptions): TurnDecision {
  const conservative = options?.conservative ?? false;
  const rng = options?.rng ?? Math.random;
  const hand = view.myHand;
  if (hand.length === 0) return { type: "pass" };

  const mySeat = view.seats[view.viewerSeat];
  const isLead = view.tableCombo === null;
  const ruleCtx: ComboRuleContext = buildComboRuleContextFromView(view);

  // Rachel pending draft pick MUST be resolved immediately
  if (mySeat.skillState.kind === "rachel" && mySeat.skillState.draftPool.length > 0) {
    return { type: "rachel_pick", cardIds: decideRachelPick(view) };
  }

  // Rachel proactive lead draw when leading with >= 4 cards and charges remaining
  if (
    !conservative &&
    isLead &&
    mySeat.skillState.kind === "rachel" &&
    mySeat.skillState.charges > 0 &&
    mySeat.skillState.mandatoryCardIds.length === 0 &&
    hand.length >= 4 &&
    rng() < 0.45
  ) {
    return { type: "rachel_draw" };
  }

  // Locked out by failed Black Joker bluff challenge -> must pass
  if (!isLead && view.tableRuleState.lockedOutSeats.includes(view.viewerSeat)) {
    return { type: "pass" };
  }

  const isDoubleReceiveFirst =
    view.doubleReceive !== null &&
    view.doubleReceive.targetSeat === view.viewerSeat &&
    view.doubleReceive.completed === 0;
  const isDoubleReceiveSecond =
    view.doubleReceive !== null &&
    view.doubleReceive.targetSeat === view.viewerSeat &&
    view.doubleReceive.completed === 1;
  const beatTarget = getActiveBeatTarget(view, view.viewerSeat);

  // Teammate cooperation
  if (
    !isLead &&
    !isDoubleReceiveSecond &&
    view.lastPlaySeat !== null &&
    isSameTeam(view, view.viewerSeat, view.lastPlaySeat)
  ) {
    const teammate = view.seats[view.lastPlaySeat];
    const wholeCombo = analyzeCombo(hand, ruleCtx);
    if (
      wholeCombo &&
      canBeat(wholeCombo, beatTarget, ruleCtx) &&
      checkTableRuleConstraints(hand, wholeCombo, false, ruleCtx).ok
    ) {
      return { type: "play_cards", cardIds: hand.map((c) => c.id) };
    }
    if (
      beatTarget &&
      (beatTarget.bombTier >= 1 ||
        beatTarget.mainRank >= 13 ||
        teammate.handCount <= 3 ||
        isDoubleReceiveFirst)
    ) {
      return { type: "pass" };
    }
  }

  const candidates = generateLegalMoves(hand, beatTarget, { maxMoves: 96, ruleCtx });

  // Ogier active 【逆转革命】(global toggle): if unable to beat normally, try flipping global revolution!
  if (
    !conservative &&
    !isLead &&
    mySeat.skillState.kind === "ogier" &&
    mySeat.skillState.charges > 0 &&
    beatTarget &&
    beatTarget.bombTier === 0 &&
    ((!view.tableRuleState.revolutionActive && beatTarget.mainRank >= 13) ||
      (view.tableRuleState.revolutionActive && beatTarget.mainRank <= 5)) &&
    candidates.length === 0
  ) {
    const nextRev = !view.tableRuleState.revolutionActive;
    const revCtx: ComboRuleContext = { ...ruleCtx, revolutionActive: nextRev };
    const revMoves = generateLegalMoves(hand, beatTarget, { maxMoves: 24, ruleCtx: revCtx });
    const nonBombRev = revMoves.find((m) => {
      if ((analyzeCombo(m, revCtx)?.bombTier ?? 1) !== 0) return false;
      if (!isDoubleReceiveFirst) return true;
      const moveSet = new Set(m.map((c) => c.id));
      const rem = hand.filter((c) => !moveSet.has(c.id));
      return rem.length === 0 || hasAnyBeatingMove(rem, beatTarget, revCtx);
    });
    if (nonBombRev) {
      return {
        type: "play_cards",
        cardIds: nonBombRev.map((c) => c.id),
        options: { ogierRevolution: true },
      };
    }
  }

  // Hector active 【焚稿升阶】: if following and unable to beat normally, try burning 1 low single (+2 rank in active order) to beat!
  if (
    !conservative &&
    !isLead &&
    !isDoubleReceiveFirst &&
    mySeat.skillState.kind === "hector" &&
    mySeat.skillState.charges > 0 &&
    beatTarget &&
    beatTarget.bombTier === 0 &&
    beatTarget.mainRank <= 15 &&
    candidates.length === 0 &&
    hand.length >= beatTarget.length + 1
  ) {
    const allOwnLeads = generateLegalMoves(hand, null, { maxMoves: 48, ruleCtx });
    const sortedLow = sortCardsAsc(hand);
    const revActive = ruleCtx.revolutionActive ?? false;
    for (const move of allOwnLeads) {
      const c = analyzeCombo(move, ruleCtx);
      if (!c || c.kind !== beatTarget.kind || c.length !== beatTarget.length || c.chainLength !== beatTarget.chainLength) {
        continue;
      }
      if (c.mainRank >= 16) continue;
      const moveSet = new Set(move.map((x) => x.id));
      const waste = sortedLow.filter((x) => !moveSet.has(x.id) && x.rankValue <= 10);
      for (const burnCount of [1, 2] as const) {
        if (waste.length < burnCount) continue;
        const boosted: Combo = {
          ...c,
          mainRank: boostRankInOrder(c.mainRank, burnCount * 2, revActive),
        };
        if (
          canBeat(boosted, beatTarget, ruleCtx) &&
          checkTableRuleConstraints(move, boosted, false, ruleCtx).ok
        ) {
          return {
            type: "play_cards",
            cardIds: move.map((x) => x.id),
            options: { hectorBurnCardIds: waste.slice(0, burnCount).map((x) => x.id) },
          };
        }
      }
    }
  }

  // Red Joker active 【百变小丑】: disguise 1 spare normal card (3~2, never forming bomb) to beat opponent or complete a pair/triple/straight
  if (
    !conservative &&
    !isDoubleReceiveFirst &&
    !isDoubleReceiveSecond &&
    mySeat.skillState.kind === "joker_red" &&
    mySeat.skillState.charges > 0 &&
    !isLead &&
    candidates.length === 0 &&
    beatTarget &&
    beatTarget.bombTier === 0 &&
    (beatTarget.kind === "pair" || beatTarget.kind === "triple" || beatTarget.kind === "straight") &&
    hand.length >= beatTarget.length &&
    rng() < 0.55
  ) {
    const normalCards = sortCardsAsc(hand).filter((c) => c.suit !== "JOKER");
    const spare = normalCards[0];
    if (spare && beatTarget.kind === "pair") {
      // Pair up a single high normal card + spare disguised as that rank
      for (const anchor of sortCardsAsc(hand).filter((c) => c.suit !== "JOKER" && c.id !== spare.id)) {
        if (anchor.rank === spare.rank) continue;
        const asRank = anchor.rank as NormalCardRank;
        const disguised = createWildDisguisedCard(spare, asRank);
        const eff = [anchor, disguised];
        const combo = analyzeCombo(eff, ruleCtx);
        if (
          combo &&
          combo.kind === "pair" &&
          canBeat(combo, beatTarget, ruleCtx) &&
          checkTableRuleConstraints(eff, combo, false, ruleCtx).ok
        ) {
          return {
            type: "play_cards",
            cardIds: [anchor.id, spare.id],
            options: { jokerRedWild: { cardId: spare.id, asRank } },
          };
        }
      }
    }
  }

  // Charles active 【转换敕令】: on own turn with switches left, if leading and another decree scores substantially better for remaining hand
  if (
    !conservative &&
    isLead &&
    mySeat.skillState.kind === "charles" &&
    mySeat.skillState.switchesLeft > 0 &&
    hand.length >= 6 &&
    rng() < 0.25
  ) {
    const currentDecree = mySeat.skillState.chosenDecree;
    const altDecrees = CHARLES_DECREES.map((d) => d.id).filter((id) => id !== currentDecree);
    const scoreDecree = (d: CharlesDecreeId | null): number => {
      if (d === "king_decree_skip") return hand.filter((c) => c.rank === "K").length * 14;
      if (d === "two_pair_chain") {
        const cnts = new Map<number, number>();
        for (const c of hand) cnts.set(c.rankValue, (cnts.get(c.rankValue) ?? 0) + 1);
        let pairs = 0;
        for (const [r, cnt] of cnts) if (r <= 14 && cnt >= 2) pairs += 1;
        return pairs >= 2 ? pairs * 7 : 0;
      }
      if (d === "short_straight") return hand.some((c) => c.rank === "2") && hand.length >= 8 ? 16 : 0;
      if (d === "heavy_combo_double") return hand.length >= 12 ? 10 : 4;
      return 0;
    };
    const currentScore = scoreDecree(currentDecree);
    let bestAlt: CharlesDecreeId | null = null;
    let bestAltScore = currentScore;
    for (const d of altDecrees) {
      const s = scoreDecree(d);
      if (s > bestAltScore) {
        bestAltScore = s;
        bestAlt = d;
      }
    }
    if (bestAlt && bestAltScore >= currentScore + 10) {
      return { type: "switch_decree", decreeId: bestAlt };
    }
  }

  // Black Joker active 【薛定谔的暗牌】: occasional smart bluff when unable to beat an opponent's single/pair
  if (
    !conservative &&
    !isLead &&
    !isDoubleReceiveFirst &&
    !isDoubleReceiveSecond &&
    mySeat.skillState.kind === "joker_black" &&
    mySeat.skillState.charges > 0 &&
    beatTarget &&
    beatTarget.bombTier === 0 &&
    (beatTarget.kind === "single" || beatTarget.kind === "pair") &&
    beatTarget.mainRank <= 14 &&
    hand.length > beatTarget.length + 1 &&
    candidates.length === 0 &&
    rng() < 0.35
  ) {
    const lowCards = sortCardsAsc(hand).slice(0, beatTarget.length);
    const claimRank = view.tableRuleState.revolutionActive
      ? Math.max(3, beatTarget.mainRank - 1)
      : Math.min(15, beatTarget.mainRank + 1);
    const claimed: Combo = {
      kind: beatTarget.kind,
      mainRank: claimRank,
      length: beatTarget.length,
      chainLength: 1,
      bombTier: 0,
    };
    if (canBeat(claimed, beatTarget, ruleCtx)) {
      return {
        type: "play_cards",
        cardIds: lowCards.map((c) => c.id),
        options: {
          bluffClaim: {
            kind: claimed.kind,
            mainRank: claimed.mainRank,
            length: claimed.length,
            chainLength: claimed.chainLength,
          },
        },
      };
    }
  }

  if (candidates.length === 0) {
    if (isLead) {
      // Fallback: if mandatoryCardIds exist, find guaranteed valid move containing them; else lowest card
      if (ruleCtx.mandatoryCardIds && ruleCtx.mandatoryCardIds.length > 0) {
        const fallback = findMovesContainingAllCards(hand, ruleCtx.mandatoryCardIds, ruleCtx, 1)[0];
        if (fallback) return { type: "play_cards", cardIds: fallback.map((c) => c.id) };
      }
      return { type: "play_cards", cardIds: [sortCardsAsc(hand)[0]!.id] };
    }
    return { type: "pass" };
  }

  if (isDoubleReceiveFirst && view.doubleReceive) {
    let bestMove: Card[] | null = null;
    let bestScore = -Infinity;
    const baseCombo = view.doubleReceive.baseCombo;

    for (const move of candidates) {
      const combo = analyzeCombo(move, ruleCtx);
      if (!combo) continue;
      const moveIds = new Set<string>(move.map((c) => c.id));
      const remaining = hand.filter((c) => !moveIds.has(c.id));
      const willAlexandreClear =
        mySeat.skillState.kind === "alexandre" &&
        mySeat.skillState.triggersLeft > 0 &&
        checkAlexandreSacredCut(move) !== null;

      if (
        remaining.length > 0 &&
        combo.bombTier === 0 &&
        !willAlexandreClear &&
        !hasAnyBeatingMove(remaining, baseCombo, ruleCtx)
      ) {
        continue;
      }

      let score = scoreMove(hand, move, combo, view, false, conservative);
      if (combo.bombTier >= 1) {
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

  let bestMove: Card[] | null = null;
  let bestScore = -Infinity;

  for (const move of candidates) {
    const combo = analyzeCombo(move, ruleCtx);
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

export function decideCaesarReaction(
  view: PlayerViewState,
  options?: AIDecisionOptions,
): CaesarReactionDecision {
  const rng = options?.rng ?? Math.random;
  const delayMs = Math.round(1100 + rng() * 750);
  const conservative = options?.conservative ?? false;

  const pending = view.pendingResolve;
  if (!pending || pending.kind !== "caesar_cut" || pending.responderSeat !== view.viewerSeat) {
    return { action: "pass", hesitated: false, delayMs: 0 };
  }

  if (conservative) {
    return { action: "pass", hesitated: false, delayMs: 450 };
  }

  const mySeat = view.seats[view.viewerSeat];
  if (mySeat.skillState.kind !== "caesar" || mySeat.skillState.charges <= 0 || mySeat.skillState.quota <= 0) {
    return { action: "pass", hesitated: false, delayMs: 0 };
  }

  if (isSameTeam(view, view.viewerSeat, pending.sourceSeat)) {
    return { action: "pass", hesitated: false, delayMs: 450 };
  }

  const tableCombo = view.tableCombo;
  if (!tableCombo) {
    return { action: "pass", hesitated: false, delayMs: 450 };
  }

  const legalCuts = findLegalCaesarCuts(
    view.tableCards,
    pending.maxRemovable,
    48,
    buildCaesarRuleContext(view.activeDecrees),
  );
  if (legalCuts.length === 0) {
    return { action: "pass", hesitated: false, delayMs: 450 };
  }

  const sourceHandCount = view.seats[pending.sourceSeat].handCount;
  const nextAfterSource = stepSeat(pending.sourceSeat, view.turnDirection);
  const nextIsFriendly = isSameTeam(view, view.viewerSeat, nextAfterSource);
  const ruleCtx = buildComboRuleContextFromView(view);

  let bestCut: (typeof legalCuts)[number] | null = null;
  let bestCutScore = -Infinity;

  for (const cut of legalCuts) {
    let score = 0;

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

    if (nextAfterSource === view.viewerSeat) {
      const couldBeatBefore = hasAnyBeatingMove(view.myHand, tableCombo, ruleCtx);
      const cutCtx = ruleCtx.lockedColorPattern
        ? { ...ruleCtx, lockedColorPattern: classifyColorPattern(cut.remainingCards) }
        : ruleCtx;
      const canBeatAfter = hasAnyBeatingMove(view.myHand, cut.remainingCombo, cutCtx);
      if (!couldBeatBefore && canBeatAfter) score += 32;
      else if (couldBeatBefore && tableCombo.bombTier === 0) score -= 22;
    } else if (nextIsFriendly) {
      score += 10;
    }

    if (sourceHandCount <= 4) score += 20;

    score -= cut.remainingCombo.mainRank * 1.1;
    score -= cut.removeIds.length * 3.5;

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

export function decideBluffChallenge(
  view: PlayerViewState,
  options?: AIDecisionOptions,
): BluffChallengeDecision {
  const rng = options?.rng ?? Math.random;
  const delayMs = Math.round(1050 + rng() * 700);
  const conservative = options?.conservative ?? false;
  const pending = view.pendingResolve;
  if (!pending || pending.kind !== "bluff_challenge" || pending.responderSeat !== view.viewerSeat) {
    return { challenge: false, delayMs: 0 };
  }
  // Never challenge teammate or when conservative
  if (conservative || isSameTeam(view, view.viewerSeat, pending.sourceSeat)) {
    return { challenge: false, delayMs: 450 };
  }

  // Basic non-cheating card counting: if we already hold cards making their claim impossible (e.g. claimed bomb of rank we hold!), challenge!
  const claim = pending.claimedCombo;
  const mySameRank = view.myHand.filter((c) => c.rankValue === claim.mainRank).length;
  const discardSameRank = view.discardCards.filter((c) => c.rankValue === claim.mainRank).length;
  if (claim.kind === "bomb" && mySameRank + discardSameRank >= 1) {
    return { challenge: true, delayMs };
  }
  if (claim.kind === "rocket" && view.myHand.some((c) => c.suit === "JOKER")) {
    return { challenge: true, delayMs };
  }
  if ((claim.kind === "triple" || claim.kind === "triple_one" || claim.kind === "triple_pair") && mySameRank >= 2) {
    return { challenge: true, delayMs };
  }

  // Otherwise challenge ~40% on high claims / low opponent hand count
  const suspicious = claim.bombTier >= 1 || claim.mainRank >= 14 || view.seats[pending.sourceSeat].handCount <= 4;
  return { challenge: suspicious ? rng() < 0.45 : rng() < 0.22, delayMs };
}

export function decideJudithThorn(
  view: PlayerViewState,
  options?: AIDecisionOptions,
): JudithThornDecision {
  const rng = options?.rng ?? Math.random;
  const delayMs = Math.round(1000 + rng() * 650);
  const conservative = options?.conservative ?? false;
  const pending = view.pendingResolve;
  if (!pending || pending.kind !== "judith_thorn" || pending.responderSeat !== view.viewerSeat) {
    return { choice: "skip", delayMs: 0 };
  }
  if (conservative || isSameTeam(view, view.viewerSeat, pending.sourceSeat)) {
    return { choice: "skip", delayMs: 400 };
  }

  const mySeat = view.seats[view.viewerSeat];
  if (mySeat.skillState.kind === "judith" && mySeat.skillState.chargesLeft > 0) {
    const beaterCount = view.seats[pending.sourceSeat].handCount;
    // Prefer discarding a low single from own hand to slow down opponent AND shed a card!
    if (view.myHand.length > 0) {
      const lowest = sortCardsAsc(view.myHand)[0];
      if (lowest && (beaterCount <= 6 || lowest.rankValue <= 10 || beaterCount <= 1)) {
        return { choice: "give_prev", cardId: lowest.id, delayMs };
      }
    }
    // Otherwise randomly steal a card from opponent (avoid gifting opponent a 0-card win!)
    if (beaterCount >= 2 && view.myHand.length >= 3) {
      return { choice: "take_min", delayMs };
    }
    if (view.myHand.length > 0) {
      const lowest = sortCardsAsc(view.myHand)[0];
      if (lowest) return { choice: "give_prev", cardId: lowest.id, delayMs };
    }
    return { choice: "skip", delayMs };
  }

  return { choice: "skip", delayMs };
}

export function decideCharlesDecree(view: PlayerViewState): CharlesDecreeId {
  const mySeat = view.seats[view.viewerSeat];
  if (mySeat.skillState.kind !== "charles" || mySeat.skillState.offeredDecrees.length === 0) {
    return "short_straight";
  }
  const offered = mySeat.skillState.offeredDecrees;
  const hand = view.myHand;
  let best = offered[0]!;
  let bestScore = -Infinity;

  for (const decree of offered) {
    let score = 0;
    if (decree === "short_straight") {
      score = hand.filter((c) => c.rankValue <= 15).length * 0.9 + (hand.some((c) => c.rank === "2") ? 6 : 0);
    } else if (decree === "two_pair_chain") {
      const counts = new Map<number, number>();
      for (const c of hand) counts.set(c.rankValue, (counts.get(c.rankValue) ?? 0) + 1);
      let pairs = 0;
      for (const [r, cnt] of counts) if (r <= 14 && cnt >= 2) pairs += 1;
      score = pairs * 6;
    } else if (decree === "king_decree_skip") {
      score = hand.filter((c) => c.rank === "K").length * 14 + 4;
    } else if (decree === "heavy_combo_double") {
      score = hand.length >= 17 ? 12 : 7;
    }
    if (score > bestScore) {
      bestScore = score;
      best = decree;
    }
  }
  return best;
}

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
    if (card.rankValue >= 7 && card.rankValue <= 12) score += 20;
    else if (card.rankValue >= 5 && card.rankValue <= 13) score += 12;
    else if (card.rankValue >= 15) score -= 25;
    if (count === 1) score += 10;
    else if (count === 2) score += 6;
    else if (count >= 4) score -= 30;
    return { card, score };
  });

  scored.sort((a, b) => b.score - a.score || a.card.rankValue - b.card.rankValue);

  const picked: CardId[] = [];
  const usedRanks = new Set<number>();
  for (const item of scored) {
    if (picked.length >= maxTraps) break;
    if (usedRanks.has(item.card.rankValue)) continue;
    picked.push(item.card.id);
    usedRanks.add(item.card.rankValue);
  }
  for (const item of scored) {
    if (picked.length >= maxTraps) break;
    if (!picked.includes(item.card.id)) picked.push(item.card.id);
  }
  return picked;
}
