import { sortCardsAsc, stepSeat } from "../cards.js";
import type { ComboRuleContext } from "../combos.js";
import {
  generateUnoLegalMoves,
  getCardUnoColor,
  getHighestCardsAnchorColors,
  hasAnyUnoLegalMove,
  isUnoTableEmpty,
  validateUnoPlay,
  type ConcreteUnoColor,
} from "../uno.js";
import type {
  BidValue,
  Card,
  CardId,
  CharacterId,
  Combo,
  DoubleFactor,
  PlayerViewState,
  SeatIndex,
} from "../types.js";
import {
  UNO_AI_POLICIES,
  UNO_FEATURE_COUNT,
  type UnoAIPolicy,
  type UnoFeatureVector,
} from "./uno-policies.js";

export interface UnoPolicyTrace {
  readonly seat: SeatIndex;
  readonly styleId: CharacterId;
  readonly decisionKind: "turn" | "penalty" | "skip_bomb" | "bid" | "double";
  readonly features: readonly UnoFeatureVector[];
  readonly probabilities: readonly number[];
  readonly chosenIndex: number;
  readonly chosenIsPass: boolean;
}

export interface UnoDecisionOptions {
  readonly conservative?: boolean;
  readonly rng?: () => number;
  readonly unoPolicy?: UnoAIPolicy;
  readonly unoCharacterPolicies?: Partial<Record<CharacterId, UnoAIPolicy>>;
  readonly samplePolicy?: boolean;
  readonly onUnoPolicyDecision?: (trace: UnoPolicyTrace) => void;
}

export type UnoTurnDecision =
  | {
      readonly type: "play_cards";
      readonly cardIds: readonly CardId[];
      readonly options?: { readonly unoChosenColor?: ConcreteUnoColor };
    }
  | { readonly type: "pass" };

export type UnoSkipBombActionDecision =
  | { readonly action: "bomb"; readonly cardIds: readonly CardId[]; readonly delayMs: number }
  | { readonly action: "pass"; readonly delayMs: number };

const CONCRETE_COLORS: readonly ConcreteUnoColor[] = ["red", "yellow", "blue", "green"];

export function getUnoAIPolicy(
  characterId: CharacterId,
  overrides?: Partial<Record<CharacterId, UnoAIPolicy>>,
): UnoAIPolicy {
  return overrides?.[characterId] ?? UNO_AI_POLICIES[characterId] ?? UNO_AI_POLICIES.c_j_lancelot;
}

function getPolicyForUnoView(view: PlayerViewState, options?: UnoDecisionOptions): UnoAIPolicy {
  if (options?.conservative) return UNO_AI_POLICIES.c_j_lancelot;
  if (options?.unoPolicy) return options.unoPolicy;
  const charId = view.seats[view.viewerSeat]?.characterId ?? "c_j_lancelot";
  return getUnoAIPolicy(charId, options?.unoCharacterPolicies);
}

function isSameTeam(view: PlayerViewState, a: SeatIndex, b: SeatIndex): boolean {
  if (a === b) return true;
  if (view.landlordSeat === null) return false;
  return a !== view.landlordSeat && b !== view.landlordSeat;
}

function getOpponentMinHandCount(view: PlayerViewState): number {
  let min = 30;
  for (const s of view.seats) {
    if (!isSameTeam(view, view.viewerSeat, s.seat)) {
      min = Math.min(min, s.handCount);
    }
  }
  return min;
}

function getActiveBeatTarget(view: PlayerViewState, viewer: SeatIndex): Combo | null {
  if (view.doubleReceive && view.doubleReceive.targetSeat === viewer) {
    return view.doubleReceive.baseCombo;
  }
  return view.tableCombo;
}

/**
 * Estimates remaining turns for a UNO+DDZ hybrid hand.
 * Recognizes DDZ structures (rocket, bombs, straights, triples+wings, pairs) AND
 * gives a small structural bonus when UNO number cards share concentrated colors.
 */
export function estimateUnoHandTurns(cards: readonly Card[]): number {
  const numeric = cards.filter((c) => c.unoAction === undefined);
  const actionCount = cards.length - numeric.length;
  if (numeric.length === 0) return actionCount;

  const counts = new Map<number, number>();
  const unoColorCounts: Record<ConcreteUnoColor, number> = { red: 0, yellow: 0, blue: 0, green: 0 };
  for (const card of numeric) {
    counts.set(card.rankValue, (counts.get(card.rankValue) ?? 0) + 1);
    if (card.isUno) {
      const col = getCardUnoColor(card);
      if (col) unoColorCounts[col] += 1;
    }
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
  const rawTurns = triples + Math.max(0, pairs + singles - absorbed) + actionCount;

  // Color concentration bonus: clustered UNO cards can be dumped together via 1-to-1 color matching
  const maxUnoColor = Math.max(
    unoColorCounts.red,
    unoColorCounts.yellow,
    unoColorCounts.blue,
    unoColorCounts.green,
  );
  const colorSynergyDiscount = maxUnoColor >= 4 ? Math.min(1.2, (maxUnoColor - 3) * 0.35) : 0;
  return Math.max(1, rawTurns - colorSynergyDiscount);
}

/**
 * UNO-specific hand evaluation for bidding & doubling.
 * Weights bombs/rockets (penalty reflection + skip counter + multiplier), UNO action cards,
 * high control ranks, and color concentration.
 */
export function evaluateUnoHandStrength(hand: readonly Card[]): number {
  const counts = new Map<number, number>();
  const colorCounts: Record<ConcreteUnoColor, number> = { red: 0, yellow: 0, blue: 0, green: 0 };
  let score = 0;

  for (const card of hand) {
    if (card.unoAction !== undefined) {
      if (card.unoAction === "draw4") score += 2.9;
      else if (card.unoAction === "draw2") score += 1.85;
      else if (card.unoAction === "skip") score += 1.3;
      else if (card.unoAction === "reverse") score += 1.05;
    } else {
      counts.set(card.rankValue, (counts.get(card.rankValue) ?? 0) + 1);
    }
    const col = getCardUnoColor(card);
    if (col) colorCounts[col] += card.isUno ? 1.2 : 0.9;
  }

  const hasRedJoker = counts.has(17);
  const hasBlackJoker = counts.has(16);
  if (hasRedJoker && hasBlackJoker) score += 7.6;
  else {
    if (hasRedJoker) score += 3.6;
    if (hasBlackJoker) score += 2.7;
  }

  score += (counts.get(15) ?? 0) * 1.9;
  score += (counts.get(14) ?? 0) * 0.85;
  score += (counts.get(13) ?? 0) * 0.3;

  for (const [rank, c] of counts) {
    if (c >= 4) score += 4.35; // Extra valuable in UNO (reflects +N & cancels Skip)
    else if (c === 3 && rank >= 10) score += 0.9;
  }

  const maxColor = Math.max(colorCounts.red, colorCounts.yellow, colorCounts.blue, colorCounts.green);
  if (maxColor >= 6) score += 1.25;
  else if (maxColor >= 4.5) score += 0.6;

  const turns = estimateUnoHandTurns(hand);
  if (turns <= 6) score += 2.4;
  else if (turns <= 8.5) score += 1.0;
  else if (turns >= 12) score -= 1.8;

  return score;
}

/**
 * Counts visible color densities from public discard + table + own hand (strictly non-cheating).
 * Higher visible density for a color means FEWER cards of that color remain in opponents' hands.
 */
function computeColorStats(
  remainingHand: readonly Card[],
  view: PlayerViewState,
): {
  readonly handScore: Record<ConcreteUnoColor, number>;
  readonly handActionBonus: Record<ConcreteUnoColor, number>;
  readonly visibleRatio: Record<ConcreteUnoColor, number>;
} {
  const handScore: Record<ConcreteUnoColor, number> = { red: 0, yellow: 0, blue: 0, green: 0 };
  const handActionBonus: Record<ConcreteUnoColor, number> = { red: 0, yellow: 0, blue: 0, green: 0 };
  const visibleCount: Record<ConcreteUnoColor, number> = { red: 0, yellow: 0, blue: 0, green: 0 };

  for (const c of remainingHand) {
    const col = getCardUnoColor(c);
    if (!col) continue;
    handScore[col] += c.isUno ? 1.25 : 0.85;
    if (c.unoAction !== undefined) handActionBonus[col] += 0.9;
    visibleCount[col] += 1;
  }
  for (const c of view.discardCards) {
    const col = getCardUnoColor(c);
    if (col) visibleCount[col] += 1;
  }
  for (const c of view.tableCards) {
    const col = getCardUnoColor(c);
    if (col) visibleCount[col] += 1;
  }

  // Full 154-card UNO+DDZ deck has ~37 cards per concrete color (13 DDZ + 18 UNO nums + 6 UNO actions)
  const visibleRatio: Record<ConcreteUnoColor, number> = {
    red: Math.min(1, visibleCount.red / 37),
    yellow: Math.min(1, visibleCount.yellow / 37),
    blue: Math.min(1, visibleCount.blue / 37),
    green: Math.min(1, visibleCount.green / 37),
  };

  return { handScore, handActionBonus, visibleRatio };
}

/**
 * Style-aware Black +4 color declaration combining self hand synergy with non-cheating
 * opponent color-starvation inference from public discard/table cards.
 */
export function chooseUnoBlackDraw4Color(
  remainingHand: readonly Card[],
  view: PlayerViewState,
  policy: UnoAIPolicy,
): ConcreteUnoColor {
  const { handScore, handActionBonus, visibleRatio } = computeColorStats(remainingHand, view);
  const maxHand = Math.max(1, handScore.red, handScore.yellow, handScore.blue, handScore.green);
  const starveW = Math.max(0, Math.min(0.95, policy.starveColorWeight));

  let bestColor: ConcreteUnoColor = "red";
  let bestVal = -Infinity;

  for (const col of CONCRETE_COLORS) {
    const selfNorm = (handScore[col] + handActionBonus[col] * 0.75) / maxHand;
    const starveNorm = visibleRatio[col];
    // Avoid declaring a color we have zero cards in unless starving is strongly favored and we have few cards
    const zeroPenalty = handScore[col] === 0 && remainingHand.length > 1 ? -0.45 : 0;
    const val = selfNorm * (1 - starveW * 0.55) + starveNorm * starveW + zeroPenalty;
    if (val > bestVal) {
      bestVal = val;
      bestColor = col;
    }
  }
  return bestColor;
}

function findBombsAndRockets(cards: readonly Card[]): Card[][] {
  const results: Card[][] = [];
  const byRank = new Map<number, Card[]>();
  for (const c of cards) {
    if (c.unoAction !== undefined) continue;
    const arr = byRank.get(c.rankValue) ?? [];
    arr.push(c);
    byRank.set(c.rankValue, arr);
  }
  const ranks = [...byRank.keys()].sort((a, b) => a - b);
  for (const r of ranks) {
    const list = byRank.get(r)!;
    if (list.length >= 4) results.push(list.slice(0, 4));
  }
  const bj = byRank.get(16)?.[0];
  const rj = byRank.get(17)?.[0];
  if (bj && rj) results.push([bj, rj]);
  return results;
}

function dotWeights(weights: UnoFeatureVector, features: UnoFeatureVector): number {
  let sum = 0;
  for (let i = 0; i < UNO_FEATURE_COUNT; i += 1) {
    sum += weights[i]! * features[i]!;
  }
  return sum;
}

function selectSoftmaxAction(
  scores: readonly number[],
  temperature: number,
  sample: boolean,
  rng: () => number,
): { readonly index: number; readonly probabilities: readonly number[] } {
  if (scores.length <= 1) return { index: 0, probabilities: [1] };
  const temp = Math.max(0.25, temperature);
  let maxScore = -Infinity;
  for (const s of scores) if (s > maxScore) maxScore = s;

  const exps = scores.map((s) => Math.exp(Math.max(-40, Math.min(40, (s - maxScore) / temp))));
  let sumExp = 0;
  for (const e of exps) sumExp += e;
  const probabilities = exps.map((e) => (sumExp > 0 ? e / sumExp : 1 / scores.length));

  if (!sample) {
    let bestIdx = 0;
    for (let i = 1; i < scores.length; i += 1) {
      if (scores[i]! > scores[bestIdx]!) bestIdx = i;
    }
    return { index: bestIdx, probabilities };
  }

  let roll = rng();
  let chosen = probabilities.length - 1;
  for (let i = 0; i < probabilities.length; i += 1) {
    roll -= probabilities[i]!;
    if (roll <= 0) {
      chosen = i;
      break;
    }
  }
  return { index: chosen, probabilities };
}

function computeDdzBaseSynergy(
  move: readonly Card[],
  combo: Combo,
  isLead: boolean,
  handLen: number,
  opponentDanger: boolean,
): number {
  let s = 0;
  if (combo.bombTier === 0) {
    // Reward multi-card shedding structures (straights, airplanes, double straights, triples)
    if (combo.kind === "straight" || combo.kind === "double_straight" || combo.kind.startsWith("airplane")) {
      s += 1.45 + Math.min(1.0, move.length * 0.14);
    } else if (combo.kind.startsWith("triple")) {
      s += 1.05;
    } else if (combo.kind === "pair") {
      s += 0.65;
    } else if (combo.kind === "single") {
      s += isLead ? 0.15 : 0.35;
    }
    // Prefer shedding smaller ranks when leading or early-game
    const rankPenalty = Math.max(0, (combo.mainRank - 8) / 9);
    s -= rankPenalty * (opponentDanger ? 0.35 : 0.95);
    if (isLead && handLen > 8 && combo.mainRank >= 14) s -= 0.75;
  } else {
    s -= combo.bombTier === 2 ? 0.45 : 0.25;
  }
  return Math.max(-2.5, Math.min(3.0, s));
}

interface CandidateContext {
  readonly view: PlayerViewState;
  readonly hand: readonly Card[];
  readonly handTurns: number;
  readonly isLead: boolean;
  readonly beatTarget: Combo | null;
  readonly pendingDraw: number;
  readonly nextSeat: SeatIndex;
  readonly prevSeat: SeatIndex;
  readonly nextIsEnemy: boolean;
  readonly prevIsEnemy: boolean;
  readonly nextHandCount: number;
  readonly prevHandCount: number;
  readonly oppMinHand: number;
  readonly lastPlayIsTeammate: boolean;
  readonly teammateHandCount: number;
  readonly policy: UnoAIPolicy;
}

function extractMoveFeatureVector(
  move: readonly Card[],
  remaining: readonly Card[],
  cls: ReturnType<typeof validateUnoPlay> & { readonly ok: true },
  ctx: CandidateContext,
): UnoFeatureVector {
  const {
    view,
    hand,
    handTurns,
    isLead,
    beatTarget,
    pendingDraw,
    nextIsEnemy,
    prevIsEnemy,
    nextHandCount,
    prevHandCount,
    oppMinHand,
    lastPlayIsTeammate,
    teammateHandCount,
    policy,
  } = ctx;

  const remTurns = remaining.length === 0 ? 0 : estimateUnoHandTurns(remaining);
  const turnGain = Math.max(-1.5, Math.min(3.0, (handTurns - remTurns) / 1.5));
  const cardShed = Math.min(2.5, (move.length / Math.max(1, hand.length)) * 3.2 + move.length * 0.12);

  // Determine anchor color(s) resulting from this move
  const colorStats = computeColorStats(remaining, view);
  const maxHandColor = Math.max(
    1,
    colorStats.handScore.red,
    colorStats.handScore.yellow,
    colorStats.handScore.blue,
    colorStats.handScore.green,
  );

  let anchorColors: ConcreteUnoColor[];
  if (cls.mode === "uno_action" && cls.action === "draw4") {
    anchorColors = [chooseUnoBlackDraw4Color(remaining, view, policy)];
  } else {
    anchorColors = getHighestCardsAnchorColors(move, view.tableRuleState.revolutionActive);
  }

  let colorControl = 0;
  let colorStarvation = 0;
  if (anchorColors.length > 0) {
    let bestCtrl = 0;
    let bestStarve = 0;
    for (const col of anchorColors) {
      const ctrl = (colorStats.handScore[col] + colorStats.handActionBonus[col] * 0.8) / maxHandColor;
      const starve = colorStats.visibleRatio[col];
      if (ctrl > bestCtrl) bestCtrl = ctrl;
      if (starve > bestStarve) bestStarve = starve;
    }
    colorControl = bestCtrl * 1.4 - 0.35;
    colorStarvation = bestStarve * 1.6 - 0.4;
  }

  let unoPureCrush = 0;
  let attackDraw = 0;
  let tempoDisrupt = 0;
  let penaltyEscalate = 0;
  let bombReflect = 0;
  let bombAggression = 0;
  let ddzComboSynergy = 0;
  let rankConservation = 0;
  let teamCoop = 0;
  let endgameRush = 0;

  const oppDanger = oppMinHand <= 4 ? 1.5 : oppMinHand <= 7 ? 0.7 : 0;

  if (cls.mode === "uno_action") {
    if (pendingDraw > 0) {
      // Stacking +2 / +4 onto an existing penalty chain!
      const stackBoost = Math.min(2.6, 0.85 + pendingDraw * 0.3);
      penaltyEscalate = nextIsEnemy ? stackBoost : -stackBoost * 0.7;
      attackDraw = nextIsEnemy ? 0.9 + oppDanger * 0.5 : -1.2;
      if (cls.action === "draw4") {
        // Save +4 slightly if a +2 is available, unless chain is huge
        rankConservation = pendingDraw >= 4 ? 0.1 : -0.55;
      }
    } else if (cls.action === "draw2") {
      attackDraw = nextIsEnemy
        ? 1.35 + (nextHandCount <= 4 ? 1.15 : nextHandCount <= 8 ? 0.45 : 0)
        : -1.65;
      rankConservation = isLead && hand.length > 12 && oppMinHand > 8 ? -0.35 : 0.15;
    } else if (cls.action === "draw4") {
      attackDraw = nextIsEnemy
        ? 1.6 + (nextHandCount <= 4 ? 1.35 : nextHandCount <= 8 ? 0.55 : 0)
        : -1.9;
      // Black +4 is precious wild escape; conserve early unless enemy is threatening or breaking high rank
      const breakingHigh = !isLead && beatTarget !== null && beatTarget.mainRank >= 14;
      rankConservation = breakingHigh ? 0.55 : isLead && hand.length > 9 && oppMinHand > 7 ? -1.1 : -0.25;
    } else if (cls.action === "skip") {
      tempoDisrupt = nextIsEnemy
        ? 1.25 + (nextHandCount <= 4 ? 1.25 : nextHandCount <= 8 ? 0.45 : 0)
        : -1.6;
    } else if (cls.action === "reverse") {
      if (!prevIsEnemy) {
        // Reversing passes turn directly to teammate!
        tempoDisrupt = 1.45 + (nextIsEnemy && nextHandCount <= 5 ? 0.95 : 0);
        teamCoop = 1.4 + (prevHandCount <= 4 ? 0.85 : 0.25);
      } else if (nextIsEnemy) {
        // Landlord reversing between two farmers: shift to farmer with MORE cards
        const diff = prevHandCount - nextHandCount;
        tempoDisrupt = diff > 0 ? Math.min(1.4, 0.45 + diff * 0.15) : -0.45;
      } else {
        // Next is teammate, prev is enemy -> reversing hurts your own team!
        tempoDisrupt = -1.35;
        teamCoop = -1.5;
      }
    }

    if (!isLead && beatTarget && beatTarget.mainRank >= 14 && pendingDraw === 0) {
      unoPureCrush += 0.85; // Answering Ace/2 with an action card breaks enemy control cheaply
    }
  } else if (cls.mode === "uno_pure") {
    const highBeatBonus =
      !isLead && beatTarget && beatTarget.mainRank >= 13
        ? (beatTarget.mainRank - 11) * 0.35 - (cls.combo.mainRank / 16) * 0.45
        : 0;
    const extractBonus = cls.extracted ? 0.85 + Math.min(0.8, move.length * 0.12) : 0.35;
    unoPureCrush = Math.max(-0.5, Math.min(2.8, highBeatBonus + extractBonus + 0.45));
    // Pure UNO cards preserve high DDZ ranks!
    rankConservation = 0.65 - (cls.combo.mainRank >= 14 ? 0.55 : 0);
    if (cls.combo.bombTier >= 1) {
      bombAggression = 1.1;
      rankConservation = -0.85;
    }
  } else {
    // DDZ track (pure DDZ or UNO+DDZ mixed)
    ddzComboSynergy = computeDdzBaseSynergy(move, cls.combo, isLead, hand.length, oppMinHand <= 4);

    if (cls.combo.bombTier >= 1) {
      const isRocket = cls.combo.bombTier === 2;
      if (pendingDraw > 0) {
        // Reflecting accumulated +N penalty via Bomb/Rocket!
        const reflectScale = Math.min(2.8, 0.75 + pendingDraw * 0.38);
        bombReflect = (nextIsEnemy ? reflectScale : reflectScale * 0.55) - (isRocket ? 0.4 : 0);
        rankConservation = isRocket ? -0.95 : -0.45;
      } else {
        // Proactive bomb / rocket outside penalty chain
        const urgency =
          remaining.length <= 3 ? 1.85 : oppMinHand <= 3 ? 1.55 : oppMinHand <= 6 ? 0.65 : -0.65;
        bombAggression = urgency - (isRocket ? 0.45 : 0);
        rankConservation = remaining.length <= 3 || oppMinHand <= 3 ? 0.15 : isRocket ? -1.85 : -1.2;
      }
    } else {
      // Non-bomb DDZ play: conserve Aces, 2s, Jokers early
      let highCost = 0;
      for (const c of move) {
        if (c.rankValue >= 16) highCost += 0.95;
        else if (c.rankValue === 15) highCost += 0.55;
        else if (c.rankValue === 14) highCost += 0.25;
      }
      rankConservation = isLead ? -highCost * (hand.length > 8 ? 1.0 : 0.45) : -highCost * 0.55 + 0.25;
    }

    if (cls.cancelsReverse) {
      tempoDisrupt += nextIsEnemy ? 0.95 : -0.5;
    }
  }

  // Teammate cooperation when overriding teammate's play
  if (lastPlayIsTeammate && !isLead && pendingDraw === 0) {
    if (teammateHandCount <= 3) teamCoop -= 2.2;
    else if (beatTarget && (beatTarget.bombTier >= 1 || beatTarget.mainRank >= 14)) teamCoop -= 1.45;
    else if (remaining.length <= 2) teamCoop += 0.7;
    else teamCoop -= 0.55;
  }

  // Endgame rush: aggressively shed cards when near winning or opponent is near winning
  if (remaining.length <= 2) {
    endgameRush = 2.4 - remaining.length * 0.5;
  } else if (remaining.length <= 4) {
    endgameRush = 1.1 + move.length * 0.22;
  } else if (oppMinHand <= 3) {
    endgameRush = 0.85 + (cls.mode === "uno_action" && nextIsEnemy ? 0.7 : 0);
  }

  return [
    turnGain,
    cardShed,
    unoPureCrush,
    colorControl,
    colorStarvation,
    attackDraw,
    tempoDisrupt,
    penaltyEscalate,
    bombReflect,
    bombAggression,
    ddzComboSynergy,
    rankConservation,
    teamCoop,
    endgameRush,
  ];
}

function extractPassFeatureVector(ctx: CandidateContext): UnoFeatureVector {
  const { pendingDraw, oppMinHand, lastPlayIsTeammate, teammateHandCount, hand, policy } = ctx;
  // Passing in UNO draws +1 (or eats +pendingDraw)!
  const drawCost = pendingDraw > 0 ? pendingDraw : 1;
  const turnGain = -Math.min(2.6, 0.35 + drawCost * 0.32);
  const cardShed = -Math.min(2.2, 0.25 + drawCost * 0.22);
  const penaltyEscalate = pendingDraw > 0 ? -Math.min(2.4, 0.6 + pendingDraw * 0.35) : 0;
  const rankConservation =
    pendingDraw > 0
      ? pendingDraw <= 2 && hand.length > 7
        ? 0.45
        : -0.4
      : hand.length > 10
        ? 0.55
        : 0.15;
  const teamCoop =
    lastPlayIsTeammate && pendingDraw === 0
      ? teammateHandCount <= 3
        ? 2.2
        : teammateHandCount <= 6
          ? 0.95
          : 0.35
      : 0;
  const endgameRush = oppMinHand <= 3 ? -1.65 : oppMinHand <= 5 ? -0.7 : 0;

  return [
    turnGain,
    cardShed,
    0,
    0,
    0,
    0,
    0,
    penaltyEscalate,
    0,
    0,
    policy.passBias * 0.35,
    rankConservation,
    teamCoop,
    endgameRush,
  ];
}

export function decideUnoBid(view: PlayerViewState, options?: UnoDecisionOptions): BidValue {
  const policy = getPolicyForUnoView(view, options);
  const rng = options?.rng ?? Math.random;
  const score = evaluateUnoHandStrength(view.myHand) + policy.bidBias;

  if (view.bidTieRound > 0) {
    const desired: BidValue =
      score >= 15.2 ? 4 : score >= 12.6 ? 3 : score >= 10.0 ? 2 : score >= 7.4 ? 1 : 0;
    const candidates = [0, 1, 2, 3, 4] as const;
    const scores = candidates.map((b) => (b === desired ? 8 : -Math.abs(b - desired) * 3.8));
    const pick = selectSoftmaxAction(
      scores,
      Math.max(0.8, policy.temperature * 0.85),
      !options?.conservative && options?.samplePolicy !== false,
      rng,
    );
    return candidates[pick.index]!;
  }

  const desired: BidValue =
    score >= 15.5
      ? 6
      : score >= 13.0
        ? 5
        : score >= 10.8
          ? 4
          : score >= 8.8
            ? 3
            : score >= 7.0
              ? 2
              : score >= 5.2
                ? 1
                : 0;
  const candidates = [0, 1, 2, 3, 4, 5, 6] as const;
  const scores = candidates.map((b) => (b === desired ? 8 : -Math.abs(b - desired) * 3.8));
  const pick = selectSoftmaxAction(
    scores,
    Math.max(0.45, policy.temperature * 0.55),
    !options?.conservative && options?.samplePolicy !== false,
    rng,
  );
  return candidates[pick.index]!;
}

export function decideUnoDouble(view: PlayerViewState, options?: UnoDecisionOptions): DoubleFactor {
  const policy = getPolicyForUnoView(view, options);
  const rng = options?.rng ?? Math.random;
  const isLandlord = view.landlordSeat === view.viewerSeat;
  const score = evaluateUnoHandStrength(view.myHand) + policy.doubleBias;

  const superThresh = isLandlord ? 15.8 : 14.2;
  const doubleThresh = isLandlord ? 11.0 : 9.6;
  const desired: DoubleFactor = score >= superThresh ? 4 : score >= doubleThresh ? 2 : 1;

  const candidates = [1, 2, 4] as const;
  const scores = candidates.map((f) =>
    f === desired ? 8 : -Math.abs(Math.log2(f) - Math.log2(desired)) * 4.5,
  );
  const pick = selectSoftmaxAction(
    scores,
    Math.max(0.45, policy.temperature * 0.55),
    !options?.conservative && options?.samplePolicy !== false,
    rng,
  );
  return candidates[pick.index]!;
}

export function decideUnoSkipBombAction(
  view: PlayerViewState,
  options?: UnoDecisionOptions,
): UnoSkipBombActionDecision {
  const rng = options?.rng ?? Math.random;
  const conservative = options?.conservative ?? false;
  const pending = view.pendingResolve;
  if (!pending || pending.kind !== "uno_skip_counter" || pending.responderSeat !== view.viewerSeat) {
    return { action: "pass", delayMs: 0 };
  }

  const delayMs = Math.round(680 + rng() * 520);
  if (conservative || isSameTeam(view, view.viewerSeat, pending.sourceSeat)) {
    return { action: "pass", delayMs: 360 };
  }

  const dying = view.seats[view.viewerSeat].statusEffects.dayunTruck?.dyingCardIds;
  const dyingSet = dying && dying.length > 0 ? new Set<string>(dying) : null;
  const playable = dyingSet ? view.myHand.filter((c) => !dyingSet.has(c.id)) : view.myHand;
  const bombs = findBombsAndRockets(playable);
  if (bombs.length === 0) {
    return { action: "pass", delayMs: 300 };
  }

  const policy = getPolicyForUnoView(view, options);
  const chosen = bombs[0]!;
  const isRocket = chosen.length === 2;
  const myCount = view.myHand.length;
  const sourceCount = view.seats[pending.sourceSeat].handCount;

  // Immediate win always bombs!
  if (myCount <= chosen.length) {
    return { action: "bomb", cardIds: chosen.map((c) => c.id), delayMs };
  }

  const bombScore =
    policy.skipBombBias * 1.4 +
    policy.weights[8] * (sourceCount <= 4 ? 1.15 : 0.45) +
    policy.weights[9] * (bombs.length >= 2 ? 0.85 : 0.25) +
    policy.weights[13] * (myCount <= 6 || sourceCount <= 3 ? 0.85 : 0) -
    policy.weights[11] * (isRocket ? 1.35 : 0.65);

  const passScore = 1.6 + (isRocket ? 1.4 : 0) + (sourceCount >= 10 ? 1.1 : 0);
  const pick = selectSoftmaxAction(
    [bombScore, passScore],
    Math.max(0.55, policy.temperature * 0.7),
    options?.samplePolicy !== false,
    rng,
  );

  if (pick.index === 0) {
    return { action: "bomb", cardIds: chosen.map((c) => c.id), delayMs };
  }
  return { action: "pass", delayMs: 400 };
}

export function decideUnoTurnAction(
  view: PlayerViewState,
  hand: readonly Card[],
  ruleCtx: ComboRuleContext,
  options?: UnoDecisionOptions,
): UnoTurnDecision {
  const unoState = view.unoState!;
  const conservative = options?.conservative ?? false;
  const rng = options?.rng ?? Math.random;
  const mySeat = view.seats[view.viewerSeat];
  const fx = mySeat.statusEffects;
  const isLead = isUnoTableEmpty(view.tableCards, view.tableCombo, unoState);
  const beatTarget = getActiveBeatTarget(view, view.viewerSeat);

  if (!isLead && view.tableRuleState.lockedOutSeats.includes(view.viewerSeat)) {
    return { type: "pass" };
  }

  const unoCtx = {
    tableCards: view.tableCards,
    tableCombo: view.tableCombo,
    beatTarget,
    unoState,
    ruleCtx,
  };

  // Fog of War blind play after 1st free hint locked
  if (!conservative && options?.samplePolicy !== false && fx.fogOfWar?.hintLocked) {
    const revealedSet = new Set(fx.fogOfWar.revealedCardIds);
    const visibleCards = hand.filter((c) => revealedSet.has(c.id));
    const visibleMoves =
      visibleCards.length > 0 ? generateUnoLegalMoves(visibleCards, unoCtx, 16) : [];
    if (visibleMoves.length > 0) {
      return { type: "play_cards", cardIds: visibleMoves[0]!.map((c) => c.id) };
    }
    if (!isLead && !fx.zhangXuefeng && unoState.pendingDraw === 0 && rng() < 0.35) {
      return { type: "pass" };
    }
    const desiredCount = isLead ? 1 : Math.min(hand.length, Math.max(1, view.tableCards.length));
    const pool = hand.slice();
    const picked: CardId[] = [];
    for (let i = 0; i < desiredCount && pool.length > 0; i += 1) {
      const idx = Math.floor(rng() * pool.length);
      picked.push(pool.splice(idx, 1)[0]!.id);
    }
    if (picked.length > 0) return { type: "play_cards", cardIds: picked };
  }

  const rawMoves = generateUnoLegalMoves(hand, unoCtx, 96);
  const isDoubleReceiveFirst =
    view.doubleReceive !== null &&
    view.doubleReceive.targetSeat === view.viewerSeat &&
    view.doubleReceive.completed === 0;
  const isDoubleReceiveSecond =
    view.doubleReceive !== null &&
    view.doubleReceive.targetSeat === view.viewerSeat &&
    view.doubleReceive.completed === 1;

  // Enforce Rachel mandatory cards on lead if in skill_uno
  let legalMoves = rawMoves;
  if (ruleCtx.mandatoryCardIds && ruleCtx.mandatoryCardIds.length > 0) {
    const reqSet = new Set(ruleCtx.mandatoryCardIds);
    const filtered = rawMoves.filter((m) => {
      const mSet = new Set(m.map((c) => c.id));
      for (const req of reqSet) if (!mSet.has(req)) return false;
      return true;
    });
    if (filtered.length > 0) legalMoves = filtered;
  }

  if (legalMoves.length === 0) {
    if (isLead) {
      return { type: "play_cards", cardIds: [sortCardsAsc(hand)[0]!.id] };
    }
    return { type: "pass" };
  }

  const policy = getPolicyForUnoView(view, options);
  const nextSeat = stepSeat(view.viewerSeat, view.turnDirection);
  const prevSeat = stepSeat(view.viewerSeat, view.turnDirection === 1 ? -1 : 1);
  const nextIsEnemy = !isSameTeam(view, view.viewerSeat, nextSeat);
  const prevIsEnemy = !isSameTeam(view, view.viewerSeat, prevSeat);
  const lastPlayIsTeammate =
    view.lastPlaySeat !== null && isSameTeam(view, view.viewerSeat, view.lastPlaySeat);
  const teammateHandCount =
    lastPlayIsTeammate && view.lastPlaySeat !== null ? view.seats[view.lastPlaySeat].handCount : 20;

  const buildPlayDecision = (move: readonly Card[], remaining: readonly Card[]): UnoTurnDecision => {
    const cardIds = move.map((c) => c.id);
    if (move.length === 1 && move[0]?.unoAction === "draw4") {
      return {
        type: "play_cards",
        cardIds,
        options: { unoChosenColor: chooseUnoBlackDraw4Color(remaining, view, policy) },
      };
    }
    return { type: "play_cards", cardIds };
  };

  const ctx: CandidateContext = {
    view,
    hand,
    handTurns: estimateUnoHandTurns(hand),
    isLead,
    beatTarget,
    pendingDraw: unoState.pendingDraw,
    nextSeat,
    prevSeat,
    nextIsEnemy,
    prevIsEnemy,
    nextHandCount: view.seats[nextSeat].handCount,
    prevHandCount: view.seats[prevSeat].handCount,
    oppMinHand: getOpponentMinHandCount(view),
    lastPlayIsTeammate,
    teammateHandCount,
    policy,
  };

  const candidateDecisions: UnoTurnDecision[] = [];
  const candidateFeatures: UnoFeatureVector[] = [];
  const candidateScores: number[] = [];

  const scrambleJitter = !conservative && options?.samplePolicy !== false && fx.troublemaker !== null;

  for (const move of legalMoves) {
    const cls = validateUnoPlay(move, unoCtx);
    if (!cls.ok) continue;

    const moveIds = new Set<string>(move.map((c) => c.id));
    const remaining = hand.filter((c) => !moveIds.has(c.id));

    // Guaranteed immediate win!
    if (remaining.length === 0) {
      return buildPlayDecision(move, remaining);
    }

    if (
      isDoubleReceiveFirst &&
      view.doubleReceive &&
      cls.mode !== "uno_action" &&
      cls.combo.bombTier === 0
    ) {
      const hasFollow = hasAnyUnoLegalMove(remaining, {
        ...unoCtx,
        beatTarget: view.doubleReceive.baseCombo,
      });
      if (!hasFollow) continue;
    }

    const feat = extractMoveFeatureVector(move, remaining, cls, ctx);
    let score = dotWeights(policy.weights, feat);
    if (scrambleJitter) score += (rng() - 0.5) * 3.5;

    candidateDecisions.push(buildPlayDecision(move, remaining));
    candidateFeatures.push(feat);
    candidateScores.push(score);
  }

  if (candidateDecisions.length === 0) {
    return isLead
      ? buildPlayDecision([sortCardsAsc(hand)[0]!], hand.slice(1))
      : { type: "pass" };
  }

  // Add `pass` as an explicit scored candidate whenever passing is legal & non-suicidal
  const canConsiderPass =
    !isLead &&
    !isDoubleReceiveSecond &&
    fx.zhangXuefeng === null;

  if (canConsiderPass) {
    const passFeat = extractPassFeatureVector(ctx);
    let passScore = dotWeights(policy.weights, passFeat) + policy.passBias;
    if (conservative && unoState.pendingDraw === 0) passScore += 0.65;
    if (scrambleJitter) passScore += (rng() - 0.5) * 2.5;
    candidateDecisions.push({ type: "pass" });
    candidateFeatures.push(passFeat);
    candidateScores.push(passScore);
  }

  const shouldSample = !conservative && options?.samplePolicy !== false;
  const { index, probabilities } = selectSoftmaxAction(
    candidateScores,
    policy.temperature,
    shouldSample,
    rng,
  );

  const chosen = candidateDecisions[index]!;
  if (options?.onUnoPolicyDecision && candidateFeatures.length > 1) {
    options.onUnoPolicyDecision({
      seat: view.viewerSeat,
      styleId: policy.styleId,
      decisionKind: unoState.pendingDraw > 0 ? "penalty" : "turn",
      features: candidateFeatures,
      probabilities,
      chosenIndex: index,
      chosenIsPass: chosen.type === "pass",
    });
  }

  return chosen;
}
