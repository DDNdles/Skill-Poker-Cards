import { findLegalCaesarCuts } from "../caesar.js";
import { NORMAL_RANKS, createWildDisguisedCard, sortCardsAsc, stepSeat } from "../cards.js";
import { CHARLES_DECREES, PLAYABLE_CHARACTER_IDS, isPlayableCharacterId } from "../characters.js";
import {
  analyzeCombo,
  boostRankInOrder,
  buildComboFromBluffClaim,
  canBeat,
  checkTableRuleConstraints,
  classifyColorPattern,
  effectiveCompareRank,
  findMovesContainingAllCards,
  generateLegalMoves,
  hasAnyBeatingMove,
  type ComboRuleContext,
} from "../combos.js";
import {
  buildCaesarRuleContext,
  buildComboRuleContextFromView,
  getActiveBeatTarget,
  getPlayableHandCards,
} from "../engine.js";
import { checkAlexandreSacredCut, matchesArgineMission } from "../skills.js";
import {
  findBombsAndRockets,
  generateUnoLegalMoves,
  hasAnyUnoLegalMove,
  isUnoTableEmpty,
  pickPreferredUnoColorForHand,
  validateUnoPlay,
} from "../uno.js";
import { CHARACTER_AI_POLICIES } from "./character-policies.js";
import { MEDIUM_AI_POLICY } from "./trained-policy.js";
import {
  TABLE_PROP_COSTS,
  TACTICAL_ITEM_DEFINITIONS,
  type BidValue,
  type BluffClaimInput,
  type Card,
  type CardId,
  type CharacterId,
  type CharlesDecreeId,
  type Combo,
  type DoubleFactor,
  type NormalCardRank,
  type PlayableCharacterId,
  type PlayCardsOptions,
  type PlayerViewState,
  type SeatIndex,
  type TablePropKind,
  type TacticalItemId,
} from "../types.js";

interface AIPersonality {
  readonly ambition: number;
  readonly risk: number;
  readonly teamwork: number;
  readonly bombConservation: number;
  readonly skillDrive: number;
}

export const AI_POLICY_FEATURES = [
  "turns_saved",
  "cards_shed",
  "rank_preservation",
  "bomb_use",
  "skill_synergy",
  "pair_integrity",
  "bid_level",
  "double_level",
  "role_pressure",
] as const;

export interface AIPlayPolicy {
  readonly version: 1;
  readonly temperature: number;
  readonly weights: readonly number[];
}

export const TRAINABLE_AI_POLICY_FEATURE_COUNT = 9;

export interface AIPlayPolicyTrace {
  readonly features: readonly (readonly number[])[];
  readonly baseScores: readonly number[];
  readonly probabilities: readonly number[];
  readonly chosenIndex: number;
}

export const DEFAULT_MEDIUM_AI_POLICY: AIPlayPolicy = MEDIUM_AI_POLICY;

export function getCharacterAIPolicy(characterId: CharacterId): AIPlayPolicy {
  return CHARACTER_AI_POLICIES[characterId] ?? DEFAULT_MEDIUM_AI_POLICY;
}

function getPolicyForView(view: PlayerViewState, options?: AIDecisionOptions): AIPlayPolicy {
  const characterId = view.seats[view.viewerSeat].characterId;
  return options?.characterPolicies?.[characterId] ?? options?.policy ?? getCharacterAIPolicy(characterId);
}

const AI_PERSONALITIES: Readonly<Record<CharacterId, AIPersonality>> = {
  lahire: { ambition: 0.65, risk: 0.7, teamwork: 0.25, bombConservation: 0.2, skillDrive: 0.55 },
  caesar: { ambition: 0.15, risk: 0.05, teamwork: 0.5, bombConservation: 0.45, skillDrive: 0.9 },
  s_k_david: { ambition: -0.2, risk: -0.25, teamwork: 0.55, bombConservation: 0.8, skillDrive: 0.2 },
  h_k_charles: { ambition: 0.05, risk: -0.1, teamwork: 0.55, bombConservation: 0.5, skillDrive: 0.8 },
  c_k_alexandre: { ambition: 0.25, risk: 0.3, teamwork: 0.3, bombConservation: 0.2, skillDrive: 0.75 },
  s_q_pallas: { ambition: -0.1, risk: -0.2, teamwork: 0.85, bombConservation: 0.7, skillDrive: 0.85 },
  h_q_judith: { ambition: 0.2, risk: 0.25, teamwork: 0.4, bombConservation: 0.35, skillDrive: 0.8 },
  d_q_rachel: { ambition: 0.3, risk: 0.45, teamwork: 0.3, bombConservation: 0.2, skillDrive: 0.9 },
  c_q_argine: { ambition: 0.05, risk: -0.15, teamwork: 0.55, bombConservation: 0.65, skillDrive: 0.7 },
  s_j_ogier: { ambition: 0.2, risk: 0.35, teamwork: 0.3, bombConservation: 0.25, skillDrive: 0.9 },
  d_j_hector: { ambition: 0.25, risk: 0.3, teamwork: 0.35, bombConservation: 0.2, skillDrive: 0.8 },
  c_j_lancelot: { ambition: -0.1, risk: -0.2, teamwork: 0.8, bombConservation: 0.75, skillDrive: 0.65 },
  joker_red: { ambition: 0.35, risk: 0.4, teamwork: 0.25, bombConservation: 0.15, skillDrive: 0.8 },
  joker_black: { ambition: 0.3, risk: 0.75, teamwork: 0.15, bombConservation: 0.1, skillDrive: 0.95 },
};

function getPersonality(view: PlayerViewState): AIPersonality {
  return AI_PERSONALITIES[view.seats[view.viewerSeat].characterId];
}

export type TurnDecision =
  | { readonly type: "play_cards"; readonly cardIds: readonly CardId[]; readonly options?: PlayCardsOptions }
  | { readonly type: "switch_decree"; readonly decreeId: CharlesDecreeId }
  | { readonly type: "ogier_revolution" }
  | { readonly type: "rachel_draw" }
  | { readonly type: "rachel_pick"; readonly cardIds: readonly CardId[] }
  | { readonly type: "pass" };

export interface OgierInstantDecision {
  readonly trigger: boolean;
  readonly delayMs: number;
}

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

export type UnoSkipBombDecision =
  | {
      readonly action: "bomb";
      readonly cardIds: readonly CardId[];
      readonly delayMs: number;
    }
  | {
      readonly action: "pass";
      readonly delayMs: number;
    };

export interface AIDecisionOptions {
  /** Conservative mode used for disconnected player auto-play (preserves rare skills & bombs). */
  readonly conservative?: boolean;
  readonly rng?: () => number;
  readonly policy?: AIPlayPolicy;
  readonly characterPolicies?: Partial<Record<CharacterId, AIPlayPolicy>>;
  readonly samplePolicy?: boolean;
  readonly onPolicyDecision?: (trace: AIPlayPolicyTrace) => void;
}

function isSameTeam(view: PlayerViewState, a: SeatIndex, b: SeatIndex): boolean {
  if (a === b) return true;
  if (view.landlordSeat === null) return false;
  return a !== view.landlordSeat && b !== view.landlordSeat;
}

function estimateHandTurns(cards: readonly Card[]): number {
  const numeric = cards.filter((c) => c.unoAction === undefined);
  const actionCount = cards.length - numeric.length;
  if (numeric.length === 0) return actionCount;
  const counts = new Map<number, number>();
  for (const card of numeric) {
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
  turns += triples + Math.max(0, pairs + singles - absorbed) + actionCount;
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

export function decideBid(view: PlayerViewState, options?: AIDecisionOptions): BidValue {
  const score = evaluateHandStrength(view.myHand) + getPersonality(view).ambition * 0.8;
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
  // Simultaneous bidding: in tie runoff rounds, bids MULTIPLY onto prior accumulated bidTieFloor!
  if (view.bidTieRound > 0) {
    const tieBid: BidValue =
      score >= 14.5 ? 4 : score >= 12.2 ? 3 : score >= 9.6 ? 2 : score >= 7.0 ? 1 : 0;
    const candidates = [0, 1, 2, 3, 4] as const;
    const choice = choosePolicyAction(
      candidates.map((bid) => (bid === tieBid ? 16 : -Math.abs(bid - tieBid) * 8)),
      candidates.map((bid) => [0, 0, 0, 0, 0, 0, bid / 4, 0, 0]),
      options,
      getPolicyForView(view, options),
      options?.rng ?? Math.random,
    );
    return candidates[choice.index]!;
  }
  const candidates = [0, 1, 2, 3, 4, 5, 6] as const;
  const choice = choosePolicyAction(
    candidates.map((bid) => (bid === desired ? 16 : -Math.abs(bid - desired) * 8)),
    candidates.map((bid) => [0, 0, 0, 0, 0, 0, bid / 6, 0, 0]),
    options,
    getPolicyForView(view, options),
    options?.rng ?? Math.random,
  );
  return candidates[choice.index]!;
}

export function decideDouble(view: PlayerViewState, options?: AIDecisionOptions): DoubleFactor {
  const personality = getPersonality(view);
  const score = evaluateHandStrength(view.myHand) + personality.ambition * 0.8;
  const isLandlord = view.landlordSeat === view.viewerSeat;
  const thresholdSuper = (isLandlord ? 14.5 : 13.0) - personality.risk * 0.7;
  const thresholdDouble = (isLandlord ? 10.0 : 8.8) - personality.risk * 0.7;
  const baseline: DoubleFactor = score >= thresholdSuper ? 4 : score >= thresholdDouble ? 2 : 1;
  const candidates = [1, 2, 4] as const;
  const choice = choosePolicyAction(
    candidates.map((factor) => (
      factor === baseline ? 16 : -Math.abs(Math.log2(factor) - Math.log2(baseline)) * 8
    )),
    candidates.map((factor) => [
      0, 0, 0, 0, 0, 0, 0,
      Math.log2(factor) / 2,
      isLandlord ? 1 : -1,
    ]),
    options,
    getPolicyForView(view, options),
    options?.rng ?? Math.random,
  );
  return candidates[choice.index]!;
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

function evaluateHandOrderControl(hand: readonly Card[], revolutionActive: boolean): number {
  const counts = new Map<number, number>();
  for (const c of hand) {
    counts.set(c.rankValue, (counts.get(c.rankValue) ?? 0) + 1);
  }
  let score = 0;
  for (const [rankValue, count] of counts) {
    if (rankValue >= 16) continue; // Jokers invariant under revolution
    const eff = effectiveCompareRank(rankValue, revolutionActive);
    if (eff === 15) score += count * 3.4 + (count >= 2 ? 1.5 : 0);
    else if (eff === 14) score += count * 2.4 + (count >= 2 ? 1.0 : 0);
    else if (eff === 13) score += count * 1.4 + (count >= 2 ? 0.5 : 0);
    else if (eff === 12) score += count * 0.6;
    else if (eff <= 5 && count === 1) score -= 0.55;
  }
  return score;
}

function pickWeakestTrashCards(hand: readonly Card[], count: number, revolutionActive: boolean): Card[] {
  const rankCounts = new Map<number, number>();
  for (const c of hand) {
    rankCounts.set(c.rankValue, (rankCounts.get(c.rankValue) ?? 0) + 1);
  }
  const scored = hand.map((card) => {
    const cnt = rankCounts.get(card.rankValue) ?? 1;
    const eff = effectiveCompareRank(card.rankValue, revolutionActive);
    // Prefer dumping isolated low cards; strongly avoid breaking bombs or discarding Jokers/top cards
    let keepCost = eff * 2;
    if (card.suit === "JOKER") keepCost += 40;
    if (cnt === 4) keepCost += 50;
    else if (cnt === 3) keepCost += 18;
    else if (cnt === 2) keepCost += 9;
    return { card, keepCost };
  });
  scored.sort((a, b) => a.keepCost - b.keepCost);
  return scored.slice(0, count).map((x) => x.card);
}

function tryBuildBlackJokerBluff(
  view: PlayerViewState,
  candidates: readonly Card[][],
  beatTarget: Combo | null,
  ruleCtx: ComboRuleContext,
  isLead: boolean,
  rng: () => number,
): TurnDecision | null {
  const hand = view.myHand;
  const mySeat = view.seats[view.viewerSeat];
  if (mySeat.skillState.kind !== "joker_black" || mySeat.skillState.charges <= 0) return null;
  if (hand.length < 2) return null;

  const rev = view.tableRuleState.revolutionActive;
  const opponentDanger = getOpponentMinHandCount(view) <= 4;

  const makeBluff = (cards: readonly Card[], claim: BluffClaimInput): TurnDecision | null => {
    if (cards.length < 1 || cards.length > 5 || cards.length >= hand.length) return null;
    const combo = buildComboFromBluffClaim(claim, cards.length);
    if (!combo) return null;
    if (!isLead && !canBeat(combo, beatTarget, ruleCtx)) return null;
    return {
      type: "play_cards",
      cardIds: cards.map((c) => c.id),
      options: { bluffClaim: claim },
    };
  };

  if (!isLead && beatTarget) {
    // Do not waste bluff on a teammate's play
    if (view.lastPlaySeat !== null && isSameTeam(view, view.viewerSeat, view.lastPlaySeat)) {
      return null;
    }

    const naturalNonBomb = candidates.filter((m) => (analyzeCombo(m, ruleCtx)?.bombTier ?? 1) === 0);

    // 1) Truth Trap while following: lay down a REAL strong beating play (2..5 cards) face-down to bait a failed challenge!
    if (naturalNonBomb.length > 0 && rng() < 0.42) {
      const strongTruth = naturalNonBomb.find((m) => {
        if (m.length < 2 || m.length > 5 || m.length >= hand.length) return false;
        const c = analyzeCombo(m, ruleCtx);
        if (!c) return false;
        return (
          c.kind === "triple" ||
          c.kind === "triple_one" ||
          c.kind === "triple_pair" ||
          c.kind === "straight" ||
          (c.kind === "pair" && effectiveCompareRank(c.mainRank, rev) >= 12)
        );
      });
      if (strongTruth) {
        const real = analyzeCombo(strongTruth, ruleCtx);
        if (real) {
          const decision = makeBluff(strongTruth, {
            kind: real.kind,
            mainRank: real.mainRank,
            length: real.length,
            chainLength: real.chainLength,
          });
          if (decision) return decision;
        }
      }
    }

    // 2) Smart Bluff when unable to beat naturally (or only holding bombs)
    if (naturalNonBomb.length === 0 && rng() < (opponentDanger ? 0.85 : 0.7)) {
      if (
        beatTarget.bombTier === 0 &&
        beatTarget.length >= 1 &&
        beatTarget.length <= 5 &&
        hand.length > beatTarget.length &&
        (beatTarget.kind === "single" ||
          beatTarget.kind === "pair" ||
          beatTarget.kind === "triple" ||
          beatTarget.kind === "triple_one" ||
          beatTarget.kind === "triple_pair" ||
          beatTarget.kind === "straight")
      ) {
        let claimRank: number | null = null;
        if (beatTarget.kind === "single") {
          if (beatTarget.mainRank === 16) {
            claimRank = 17;
          } else if (beatTarget.mainRank < 16) {
            const eff = effectiveCompareRank(beatTarget.mainRank, rev);
            if (eff >= 15) {
              claimRank = rng() < 0.5 ? 16 : 17;
            } else {
              const step = eff <= 12 && rng() < 0.45 ? 2 : 1;
              claimRank = boostRankInOrder(beatTarget.mainRank, step, rev);
            }
          }
        } else if (beatTarget.kind === "straight") {
          // 5-card straight only allows normal sequential top rank 7..14
          if (beatTarget.length === 5 && beatTarget.mainRank < 14) {
            claimRank = Math.min(14, beatTarget.mainRank + 1);
          }
        } else {
          // pair / triple / triple_one / triple_pair (ranks 3..15)
          const eff = effectiveCompareRank(beatTarget.mainRank, rev);
          if (eff < 15) {
            const step = eff <= 12 && rng() < 0.4 ? 2 : 1;
            claimRank = boostRankInOrder(beatTarget.mainRank, step, rev);
          }
        }

        if (claimRank !== null) {
          const trash = pickWeakestTrashCards(hand, beatTarget.length, rev);
          const decision = makeBluff(trash, {
            kind: beatTarget.kind,
            mainRank: claimRank,
            length: beatTarget.length,
            chainLength: beatTarget.kind === "straight" ? 5 : 1,
          });
          if (decision) return decision;
        }
      }

      // Bluff a 4-card bomb when stuck against a big play or low-card opponent
      if (beatTarget.bombTier <= 1 && hand.length >= 5 && (opponentDanger || rng() < 0.5)) {
        const minBombEff = beatTarget.bombTier === 1 ? effectiveCompareRank(beatTarget.mainRank, rev) + 1 : 10;
        const candidateRanks = [14, 15, 13, 12, 11, 3, 4, 5].filter((r) => {
          const eff = effectiveCompareRank(r, rev);
          if (eff < minBombEff) return false;
          const discarded = view.discardCards.filter((c) => c.rankValue === r).length;
          return discarded === 0;
        });
        const bombRank = candidateRanks[0];
        if (bombRank !== undefined) {
          const trash = pickWeakestTrashCards(hand, 4, rev);
          const decision = makeBluff(trash, {
            kind: "bomb",
            mainRank: bombRank,
            length: 4,
            chainLength: 1,
          });
          if (decision) return decision;
        }
      }

      // Bluff a rocket if opponent is about to win and neither Joker is visibly discarded
      if (
        beatTarget.bombTier <= 1 &&
        hand.length >= 3 &&
        opponentDanger &&
        !view.discardCards.some((c) => c.suit === "JOKER")
      ) {
        const trash = pickWeakestTrashCards(hand, 2, rev);
        const decision = makeBluff(trash, {
          kind: "rocket",
          mainRank: 17,
          length: 2,
          chainLength: 1,
        });
        if (decision) return decision;
      }
    }
    return null;
  }

  // Leading with Black Joker: either Truth Trap OR Tempo Bluff!
  if (isLead && hand.length >= 4) {
    // 1) Truth Trap Lead (~38%): play a real strong 2..5 card combo face-down!
    if (rng() < 0.38) {
      const strongLeads = candidates.filter((m) => {
        if (m.length < 2 || m.length > 5 || m.length >= hand.length) return false;
        const c = analyzeCombo(m, ruleCtx);
        if (!c || c.bombTier >= 1) return false;
        return (
          c.kind === "triple_one" ||
          c.kind === "triple_pair" ||
          c.kind === "straight" ||
          (c.kind === "pair" && effectiveCompareRank(c.mainRank, rev) >= 13)
        );
      });
      const picked = strongLeads[0];
      if (picked) {
        const real = analyzeCombo(picked, ruleCtx);
        if (real) {
          const decision = makeBluff(picked, {
            kind: real.kind,
            mainRank: real.mainRank,
            length: real.length,
            chainLength: real.chainLength,
          });
          if (decision) return decision;
        }
      }
    }

    // 2) Tempo Bluff Lead (~32% when holding >= 6 cards): shed 2..5 trash cards claiming a strong combo
    if (hand.length >= 6 && rng() < 0.32) {
      const roll = rng();
      if (roll < 0.4 && hand.length >= 7) {
        // Dump 4 trash cards as a Triple+1 of K or Q (or 5/4 under revolution)
        const claimRank = rev ? 5 : 13;
        const trash = pickWeakestTrashCards(hand, 4, rev);
        const decision = makeBluff(trash, {
          kind: "triple_one",
          mainRank: claimRank,
          length: 4,
          chainLength: 1,
        });
        if (decision) return decision;
      } else if (roll < 0.72 && hand.length >= 7) {
        // Dump 5 trash cards as a 5-card straight (10-J-Q-K-A)
        const trash = pickWeakestTrashCards(hand, 5, rev);
        const decision = makeBluff(trash, {
          kind: "straight",
          mainRank: 14,
          length: 5,
          chainLength: 5,
        });
        if (decision) return decision;
      } else {
        // Dump 2 trash cards as a high pair (A or 4 under revolution)
        const claimRank = rev ? 4 : 14;
        const trash = pickWeakestTrashCards(hand, 2, rev);
        const decision = makeBluff(trash, {
          kind: "pair",
          mainRank: claimRank,
          length: 2,
          chainLength: 1,
        });
        if (decision) return decision;
      }
    }
  }

  return null;
}

/**
 * Evaluates whether an AI Ogier wants to trigger 【逆转革命】 instantaneously OFF-TURN
 * (since Ogier can activate at any time during active play!).
 */
export function decideOgierInstantRevolution(
  view: PlayerViewState,
  options?: AIDecisionOptions,
): OgierInstantDecision {
  const rng = options?.rng ?? Math.random;
  const conservative = options?.conservative ?? false;
  if (conservative || view.phase !== "turn_play" || view.currentSeat === view.viewerSeat) {
    return { trigger: false, delayMs: 0 };
  }
  const mySeat = view.seats[view.viewerSeat];
  if (mySeat.skillState.kind !== "ogier" || mySeat.skillState.charges <= 0 || view.myHand.length < 2) {
    return { trigger: false, delayMs: 0 };
  }
  if (
    view.lastPlaySeat === null ||
    isSameTeam(view, view.viewerSeat, view.lastPlaySeat) ||
    !view.tableCombo ||
    view.tableCombo.bombTier >= 1
  ) {
    return { trigger: false, delayMs: 0 };
  }

  const rev = view.tableRuleState.revolutionActive;
  const playedEff = effectiveCompareRank(view.tableCombo.mainRank, rev);
  // Only interrupt off-turn when an opponent just slammed a dominant normal card (K/A/2 in normal; 5/4/3 in rev)
  if (playedEff < 13) return { trigger: false, delayMs: 0 };

  const curCtrl = evaluateHandOrderControl(view.myHand, rev);
  const altCtrl = evaluateHandOrderControl(view.myHand, !rev);
  const oppLow = view.seats[view.lastPlaySeat].handCount <= 4;

  // Flipping immediately demotes the opponent's K/A/2 into a tiny 5/4/3 (or vice versa)
  const worthIt =
    (oppLow && altCtrl >= curCtrl - 1.2) ||
    (playedEff >= 14 && altCtrl >= curCtrl + 1.4) ||
    altCtrl >= curCtrl + 3.0;

  if (!worthIt) return { trigger: false, delayMs: 0 };
  const activation = choosePolicyAction(
    [0, 5 + Math.max(0, altCtrl - curCtrl)],
    [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0]],
    options,
    getPolicyForView(view, options),
    rng,
  );
  if (activation.index !== 1) return { trigger: false, delayMs: 0 };
  return { trigger: true, delayMs: Math.round(520 + rng() * 380) };
}

function scoreMove(
  hand: readonly Card[],
  move: readonly Card[],
  combo: Combo,
  view: PlayerViewState,
  isLead: boolean,
  conservative: boolean,
): number {
  const personality = conservative
    ? { ambition: 0, risk: 0, teamwork: 0, bombConservation: 0, skillDrive: 0 }
    : getPersonality(view);
  const moveIds = new Set<string>(move.map((c) => c.id));
  const remaining = hand.filter((c) => !moveIds.has(c.id));

  if (remaining.length === 0) return 100_000;

  const rev = view.tableRuleState.revolutionActive;
  const effRank = effectiveCompareRank(combo.mainRank, rev);
  const opponentDanger = getOpponentMinHandCount(view) <= 2;
  const beforeTurns = estimateHandTurns(hand);
  const afterTurns = estimateHandTurns(remaining);
  const turnGain = beforeTurns - afterTurns;

  let value = turnGain * 24 + move.length * 4.5 - effRank * 1.65;

  if (isLead) {
    value += personality.risk * move.length * 0.8;
    if (combo.kind === "straight" || combo.kind === "double_straight" || combo.kind.startsWith("airplane")) {
      value += 14 + move.length * 1.4;
    } else if (combo.kind === "triple_one" || combo.kind === "triple_pair") {
      value += 10;
    } else if (combo.kind === "pair" && effRank <= 12) {
      value += 4;
    }
    if (combo.kind === "single" && effRank >= 15 && remaining.length > 2) {
      value -= 12;
    }
    const teammate = getTeammateSeat(view);
    if (teammate !== null && view.seats[teammate].handCount === 1 && combo.kind === "single" && effRank <= 10) {
      value += 35;
    }
    if (opponentDanger && combo.kind === "single" && effRank <= 11) {
      value -= 30;
    }
  } else {
    if (combo.bombTier >= 1) {
      const targetIsBomb = (view.tableCombo?.bombTier ?? 0) >= 1;
      if (conservative && !opponentDanger && remaining.length > 3) {
        value -= 80;
      } else if (!opponentDanger && !targetIsBomb && remaining.length > 5) {
        value -= 45 + personality.bombConservation * 18 - personality.risk * 12;
      } else {
        value += opponentDanger
          ? 25
          : -10 + personality.risk * 8 - personality.bombConservation * 10;
      }
      if (combo.bombTier === 2 && !opponentDanger && remaining.length > 4) {
        value -= 25;
      }
    }
    if (opponentDanger && effRank >= 14) {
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
    effRank <= 13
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
 * Picks the best 0..3 cards from Rachel's 3-card draftPool (declining all with [] when none help).
 */
export function decideRachelPick(view: PlayerViewState): CardId[] {
  const mySeat = view.seats[view.viewerSeat];
  if (mySeat.skillState.kind !== "rachel" || mySeat.skillState.draftPool.length === 0) return [];
  const pool = mySeat.skillState.draftPool;
  const ctx = buildComboRuleContextFromView(view);
  const baseTurns = estimateHandTurns(view.myHand);

  // Baseline: pick 0 cards and lead from existing hand
  let bestPick: CardId[] = [];
  let bestScore = -Infinity;
  const baseMoves = generateLegalMoves(view.myHand, null, { maxMoves: 48, ruleCtx: ctx });
  for (const move of baseMoves) {
    const combo = analyzeCombo(move, ctx);
    if (!combo) continue;
    const moveIds = new Set(move.map((c) => c.id));
    const remaining = view.myHand.filter((c) => !moveIds.has(c.id));
    const turnsSaved = baseTurns - estimateHandTurns(remaining);
    const sc = turnsSaved * 24 + move.length * 14 + combo.bombTier * 35;
    if (sc > bestScore) {
      bestScore = sc;
      bestPick = [];
    }
  }

  // Try non-empty subsets of size 1..3 and keep whichever beats the 0-card baseline
  for (let mask = 1; mask < 1 << pool.length; mask += 1) {
    const sub: Card[] = [];
    for (let i = 0; i < pool.length; i += 1) {
      if ((mask & (1 << i)) !== 0) sub.push(pool[i]!);
    }
    const ids = sub.map((c) => c.id);
    const combined = [...view.myHand, ...sub];
    const moves = findMovesContainingAllCards(combined, ids, ctx, 6);
    if (moves.length === 0) continue;
    for (const move of moves) {
      const combo = analyzeCombo(move, ctx);
      if (!combo) continue;
      const moveIds = new Set(move.map((c) => c.id));
      const remaining = view.myHand.filter((c) => !moveIds.has(c.id));
      const turnsSaved = baseTurns - estimateHandTurns(remaining);
      const realCardsShed = move.length - sub.length;
      const synergyBonus = realCardsShed > 0 ? sub.length * 4 : -8;
      const sc = turnsSaved * 24 + realCardsShed * 14 + combo.bombTier * 35 + synergyBonus;
      if (sc > bestScore) {
        bestScore = sc;
        bestPick = ids;
      }
    }
  }

  return bestPick;
}

function extractMoveFeatures(
  hand: readonly Card[],
  move: readonly Card[],
  combo: Combo,
  view: PlayerViewState,
): number[] {
  const moveIds = new Set(move.map((card) => card.id));
  const remaining = hand.filter((card) => !moveIds.has(card.id));
  const turnsSaved = estimateHandTurns(hand) - estimateHandTurns(remaining);
  const skill = view.seats[view.viewerSeat].skillState;
  let skillSynergy = false;

  if (skill.kind === "lahire" && !skill.awakened) {
    skillSynergy = move.length >= skill.threshold - skill.progress;
  } else if (skill.kind === "argine" && !skill.awakened && skill.mission) {
    skillSynergy = matchesArgineMission(skill.mission, move, combo);
  } else if (skill.kind === "alexandre" && skill.triggersLeft > 0) {
    skillSynergy = checkAlexandreSacredCut(move) !== null;
  } else if (skill.kind === "lancelot" && !skill.awakened) {
    const hasRed = move.some((card) => card.isRed);
    const hasBlack = move.some((card) => !card.isRed);
    skillSynergy =
      (hasRed && !skill.seenRed) ||
      (hasBlack && !skill.seenBlack) ||
      (hasRed && hasBlack && !skill.seenMixed);
  } else if (skill.kind === "pallas" && skill.trappedCardIds.length > 0) {
    skillSynergy = move.some((card) => skill.trappedCardIds.includes(card.id));
  }

  const counts = new Map<number, number>();
  const playedCounts = new Map<number, number>();
  for (const card of hand) counts.set(card.rankValue, (counts.get(card.rankValue) ?? 0) + 1);
  for (const card of move) playedCounts.set(card.rankValue, (playedCounts.get(card.rankValue) ?? 0) + 1);
  let brokenGroups = 0;
  let groups = 0;
  for (const [rank, count] of counts) {
    if (count < 2 || count > 3) continue;
    groups += 1;
    const played = playedCounts.get(rank) ?? 0;
    if (played > 0 && played < count) brokenGroups += 1;
  }

  const opponentDanger = getOpponentMinHandCount(view) <= 2;
  const rankValue = effectiveCompareRank(combo.mainRank, view.tableRuleState.revolutionActive);
  return [
    Math.max(-1, Math.min(1, turnsSaved / 3)),
    move.length / Math.max(1, hand.length),
    -rankValue / 17,
    combo.bombTier > 0 ? -1 : 0,
    skillSynergy ? 1 : 0,
    groups > 0 ? -brokenGroups / groups : 0,
    0,
    0,
    0,
  ];
}

function policyScore(baseScore: number, features: readonly number[], policy: AIPlayPolicy): number {
  let adjustment = 0;
  for (let index = 0; index < features.length; index += 1) {
    adjustment += features[index]! * (policy.weights[index] ?? 0);
  }
  return baseScore + adjustment * 24;
}

function softmax(scores: readonly number[], temperature: number): number[] {
  const maxScore = Math.max(...scores);
  const scale = Math.max(1, temperature);
  const values = scores.map((score) => Math.exp((score - maxScore) / scale));
  const total = values.reduce((sum, value) => sum + value, 0);
  return values.map((value) => value / total);
}

function choosePolicyIndex(probabilities: readonly number[], rng: () => number): number {
  const roll = rng();
  let cumulative = 0;
  for (let index = 0; index < probabilities.length; index += 1) {
    cumulative += probabilities[index]!;
    if (roll <= cumulative) return index;
  }
  return probabilities.length - 1;
}

function choosePolicyAction(
  baseScores: readonly number[],
  features: readonly (readonly number[])[],
  options: AIDecisionOptions | undefined,
  policy: AIPlayPolicy,
  rng: () => number,
): { readonly index: number; readonly scores: number[]; readonly probabilities: number[] } {
  const normalizedFeatures = features.map((row) =>
    Array.from({ length: AI_POLICY_FEATURES.length }, (_, index) => row[index] ?? 0),
  );
  const normalizedBaseScores = baseScores.map((score) => {
    if (Number.isNaN(score)) return 0;
    if (score === Infinity) return 100_000;
    if (score === -Infinity) return -100_000;
    return Math.max(-100_000, Math.min(100_000, score));
  });
  const scores = normalizedBaseScores.map((score, index) =>
    policyScore(score, normalizedFeatures[index]!, policy),
  );
  const probabilities = softmax(scores, policy.temperature);
  const shouldSample = options?.samplePolicy ?? false;
  const index =
    shouldSample && !options?.conservative
      ? choosePolicyIndex(probabilities, rng)
      : scores.reduce((best, score, candidateIndex) => (
          score > scores[best]! ? candidateIndex : best
        ), 0);
  if (options?.onPolicyDecision) {
    options.onPolicyDecision({
      features: normalizedFeatures,
      baseScores: normalizedBaseScores,
      probabilities,
      chosenIndex: index,
    });
  }
  return { index, scores, probabilities };
}

function decideUnoTurnAction(
  view: PlayerViewState,
  hand: readonly Card[],
  ruleCtx: ComboRuleContext,
  options?: AIDecisionOptions,
): TurnDecision {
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

  const nextSeatInOrder = stepSeat(view.viewerSeat, view.turnDirection);
  const prevSeatInOrder = stepSeat(view.viewerSeat, view.turnDirection === 1 ? -1 : 1);
  const nextIsEnemy = !isSameTeam(view, view.viewerSeat, nextSeatInOrder);
  const prevIsEnemy = !isSameTeam(view, view.viewerSeat, prevSeatInOrder);
  const opponentDanger = getOpponentMinHandCount(view) <= 3;

  const buildUnoPlayDecision = (move: readonly Card[]): TurnDecision => {
    const cardIds = move.map((c) => c.id);
    if (move.length === 1 && move[0]?.unoAction === "draw4") {
      const idSet = new Set<string>(cardIds);
      const remaining = hand.filter((c) => !idSet.has(c.id));
      return {
        type: "play_cards",
        cardIds,
        options: { unoChosenColor: pickPreferredUnoColorForHand(remaining) },
      };
    }
    return { type: "play_cards", cardIds };
  };

  // Active +2/+4 or bomb-pass penalty chain
  if (unoState.pendingDraw > 0) {
    let bestMove: Card[] | null = null;
    let bestScore = -Infinity;
    for (const move of legalMoves) {
      const cls = validateUnoPlay(move, unoCtx);
      if (!cls.ok) continue;
      const remainingLen = hand.length - move.length;
      if (remainingLen === 0) return buildUnoPlayDecision(move);

      let score = 0;
      if (cls.mode === "uno_action") {
        score = cls.action === "draw2" ? 72 : 54;
        score += nextIsEnemy ? 22 : -18;
        score += unoState.pendingDraw * 5;
      } else if (cls.mode === "ddz") {
        // Bomb / Rocket passing the penalty forward!
        score = cls.combo.bombTier === 2 ? 24 : 44;
        score += unoState.pendingDraw * 12;
        score += nextIsEnemy ? 28 : -16;
        score -= cls.combo.mainRank * 1.1;
        if (conservative && unoState.pendingDraw <= 2 && remainingLen > 4) score -= 45;
      }
      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
    }
    if (bestMove && (bestScore >= 10 || fx.zhangXuefeng !== null || unoState.pendingDraw >= 4)) {
      return buildUnoPlayDecision(bestMove);
    }
    return { type: "pass" };
  }

  // Teammate cooperation (when not facing penalty or Zhang Xuefeng)
  if (
    !isLead &&
    !isDoubleReceiveSecond &&
    !fx.zhangXuefeng &&
    view.lastPlaySeat !== null &&
    isSameTeam(view, view.viewerSeat, view.lastPlaySeat)
  ) {
    const winMove = legalMoves.find((m) => m.length === hand.length);
    if (winMove) return buildUnoPlayDecision(winMove);
    const teammate = view.seats[view.lastPlaySeat];
    if (teammate.handCount <= 3 || (beatTarget && beatTarget.bombTier >= 1)) {
      return { type: "pass" };
    }
  }

  const policy = conservative ? DEFAULT_MEDIUM_AI_POLICY : getPolicyForView(view, options);
  const scrambleJitter = !conservative && options?.samplePolicy !== false && fx.troublemaker !== null;

  let bestMove: Card[] | null = null;
  let bestScore = -Infinity;

  for (const move of legalMoves) {
    const cls = validateUnoPlay(move, unoCtx);
    if (!cls.ok) continue;

    const moveIds = new Set<string>(move.map((c) => c.id));
    const remaining = hand.filter((c) => !moveIds.has(c.id));
    if (remaining.length === 0) {
      return buildUnoPlayDecision(move);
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

    let score = 0;
    if (cls.mode === "uno_action") {
      const turnGain = estimateHandTurns(hand) - estimateHandTurns(remaining);
      score = turnGain * 18 + 14;
      if (cls.action === "draw2") {
        score += nextIsEnemy ? 30 + (opponentDanger ? 22 : 0) : -32;
      } else if (cls.action === "draw4") {
        score += nextIsEnemy ? 22 + (opponentDanger ? 30 : 0) : -38;
        if (isLead && hand.length > 8 && !opponentDanger) score -= 18;
      } else if (cls.action === "skip") {
        score += nextIsEnemy ? 24 + (view.seats[nextSeatInOrder].handCount <= 4 ? 24 : 0) : -30;
      } else if (cls.action === "reverse") {
        // Flipping shifts turn to prevSeatInOrder: great if prev is teammate or next is enemy with low cards!
        score += !prevIsEnemy ? 26 : nextIsEnemy && view.seats[nextSeatInOrder].handCount <= 4 ? 18 : 6;
      }
      if (!isLead && beatTarget && beatTarget.mainRank >= 14) {
        score += 18; // Breaking high card with action card is high value!
      }
    } else if (cls.mode === "uno_pure") {
      const turnGain = estimateHandTurns(hand) - estimateHandTurns(remaining);
      score = turnGain * 24 + move.length * 6.5;
      if (!isLead && beatTarget && beatTarget.mainRank >= 14) {
        // Crushing an Ace/2 with a cheap color-matched UNO card is huge!
        score += 24 - cls.combo.mainRank * 0.8;
      } else {
        score -= cls.combo.mainRank * 0.9;
      }
      if (cls.extracted) {
        // Shedding messy non-consecutive UNO cards via 1-to-1 match is great tempo
        score += 12;
      }
    } else {
      const base = scoreMove(hand, move, cls.combo, view, isLead, conservative);
      const features = extractMoveFeatures(hand, move, cls.combo, view);
      score = policyScore(base, features, policy);
      if (cls.cancelsReverse && nextIsEnemy) score += 16;
    }

    if (scrambleJitter) {
      score += (rng() - 0.5) * 18;
    } else if (!conservative && options?.samplePolicy !== false) {
      score += (rng() - 0.5) * 3.5;
    }

    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }

  if (!bestMove) {
    return isLead
      ? buildUnoPlayDecision([sortCardsAsc(hand)[0]!])
      : { type: "pass" };
  }

  if (!isLead && !isDoubleReceiveSecond) {
    // Passing in UNO draws +1 card, so AI is more proactive than classic DDZ
    const passThreshold = conservative ? -18 : opponentDanger ? -72 : -34;
    if (fx.zhangXuefeng !== null) {
      if (!conservative && options?.samplePolicy !== false && bestScore < passThreshold) {
        if (rng() < (fx.troublemaker !== null ? 0.25 : 0.12)) return { type: "pass" };
      }
      return buildUnoPlayDecision(bestMove);
    }
    if (bestScore < passThreshold) {
      return { type: "pass" };
    }
  }

  return buildUnoPlayDecision(bestMove);
}

export function decideUnoSkipBomb(
  view: PlayerViewState,
  options?: AIDecisionOptions,
): UnoSkipBombDecision {
  const rng = options?.rng ?? Math.random;
  const conservative = options?.conservative ?? false;
  const pending = view.pendingResolve;
  if (!pending || pending.kind !== "uno_skip_counter" || pending.responderSeat !== view.viewerSeat) {
    return { action: "pass", delayMs: 0 };
  }

  const delayMs = Math.round(700 + rng() * 550);
  if (conservative || isSameTeam(view, view.viewerSeat, pending.sourceSeat)) {
    return { action: "pass", delayMs: 360 };
  }

  const playable = getPlayableHandCards(
    view.myHand,
    view.seats[view.viewerSeat].statusEffects.dayunTruck?.dyingCardIds,
  );
  const bombs = findBombsAndRockets(playable);
  if (bombs.length === 0) {
    return { action: "pass", delayMs: 300 };
  }

  const sourceCount = view.seats[pending.sourceSeat].handCount;
  const myCount = view.myHand.length;
  // Prefer smallest 4-bomb over rocket unless we can win right away or opponent has <= 3 cards
  const chosen = bombs[0]!;
  const isRocket = chosen.length === 2;
  const canWinImmediately = myCount <= chosen.length;
  const shouldBomb =
    canWinImmediately ||
    sourceCount <= 4 ||
    (myCount <= 6 && !isRocket) ||
    (!isRocket && bombs.length >= 2) ||
    (!isRocket && rng() < 0.38);

  if (shouldBomb) {
    return { action: "bomb", cardIds: chosen.map((c) => c.id), delayMs };
  }
  return { action: "pass", delayMs: 420 };
}

export function decideTurnAction(view: PlayerViewState, options?: AIDecisionOptions): TurnDecision {
  const conservative = options?.conservative ?? false;
  const rng = options?.rng ?? Math.random;
  const mySeat = view.seats[view.viewerSeat];
  const fx = mySeat.statusEffects;
  const rawHand = view.myHand;
  if (rawHand.length === 0) return { type: "pass" };

  // Exclude near-death (濒死) cards struck by Dayun Truck
  const hand = getPlayableHandCards(rawHand, fx.dayunTruck?.dyingCardIds);
  if (hand.length === 0) {
    return { type: "pass" };
  }
  const effectiveView: PlayerViewState = hand.length === rawHand.length ? view : { ...view, myHand: hand };
  const isLead = isUnoTableEmpty(effectiveView.tableCards, effectiveView.tableCombo, effectiveView.unoState);
  const ruleCtx: ComboRuleContext = buildComboRuleContextFromView(effectiveView);

  // Rachel pending draft pick MUST be resolved immediately
  if (mySeat.skillState.kind === "rachel" && mySeat.skillState.draftPool.length > 0) {
    return { type: "rachel_pick", cardIds: decideRachelPick(effectiveView) };
  }

  // UNO Mode (pure UNO or Skill + UNO) decision layer
  if (effectiveView.unoState !== null) {
    return decideUnoTurnAction(effectiveView, hand, ruleCtx, options);
  }

  // Fog of War blind play after the 1st free hint has been locked:
  // AI only clearly sees revealed neighbors; otherwise attempts a realistic blind guess (which may miss!)
  if (!conservative && options?.samplePolicy !== false && fx.fogOfWar?.hintLocked) {
    const revealedSet = new Set(fx.fogOfWar.revealedCardIds);
    const visibleCards = hand.filter((c) => revealedSet.has(c.id));
    const beatTarget = getActiveBeatTarget(effectiveView, effectiveView.viewerSeat);
    const visibleMoves =
      visibleCards.length > 0
        ? generateLegalMoves(visibleCards, isLead ? null : beatTarget, { maxMoves: 24, ruleCtx })
        : [];
    if (visibleMoves.length > 0) {
      const chosenVisible = visibleMoves[0]!;
      return { type: "play_cards", cardIds: chosenVisible.map((c) => c.id) };
    }
    if (!isLead && !fx.zhangXuefeng && rng() < 0.35) {
      return { type: "pass" };
    }
    // Blind pick from fogged hand
    const desiredCount = isLead
      ? Math.min(hand.length, rng() < 0.6 ? 1 : 2)
      : Math.min(hand.length, Math.max(1, beatTarget?.length ?? 1));
    const pool = hand.slice();
    const picked: CardId[] = [];
    for (let i = 0; i < desiredCount && pool.length > 0; i += 1) {
      const idx = Math.floor(rng() * pool.length);
      picked.push(pool.splice(idx, 1)[0]!.id);
    }
    if (picked.length > 0) {
      return { type: "play_cards", cardIds: picked };
    }
  }

  const personality = conservative
    ? { ambition: 0, risk: 0, teamwork: 0, bombConservation: 0, skillDrive: 0 }
    : getPersonality(effectiveView);
  const policy = conservative ? DEFAULT_MEDIUM_AI_POLICY : getPolicyForView(effectiveView, options);
  const viewForDecision = effectiveView;

  // Rachel proactive lead draw when leading with >= 4 cards and charges remaining
  if (
    !conservative &&
    isLead &&
    mySeat.skillState.kind === "rachel" &&
    mySeat.skillState.charges > 0 &&
    mySeat.skillState.mandatoryCardIds.length === 0 &&
    hand.length >= 4
  ) {
    const skillFeature = [0, 0, 0, 0, 1, 0] as const;
    const activation = choosePolicyAction(
      [0, 1.5 + getPersonality(viewForDecision).skillDrive],
      [[0, 0, 0, 0, 0, 0], skillFeature],
      options,
      policy,
      rng,
    );
    if (activation.index === 1) return { type: "rachel_draw" };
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

  // Teammate cooperation (disabled under Zhang Xuefeng mandatory-beat pressure!)
  if (
    !isLead &&
    !isDoubleReceiveSecond &&
    !fx.zhangXuefeng &&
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
        effectiveCompareRank(beatTarget.mainRank, view.tableRuleState.revolutionActive) >= 13 ||
        teammate.handCount <= (personality.teamwork >= 0.7 ? 6 : 3) ||
        isDoubleReceiveFirst)
    ) {
      return { type: "pass" };
    }
  }

  const candidates = generateLegalMoves(hand, beatTarget, { maxMoves: 96, ruleCtx });

  // Ogier active 【逆转革命】(anytime global toggle):
  // 1) Tactical counter-beat when unable to beat opponent without a bomb
  // 2) Proactive hand-control revolution on lead when reversed order dramatically boosts our hand control (or restoring normal order when only high cards remain!)
  if (
    !conservative &&
    mySeat.skillState.kind === "ogier" &&
    mySeat.skillState.charges > 0 &&
    hand.length >= 2
  ) {
    const rev = view.tableRuleState.revolutionActive;
    const curCtrl = evaluateHandOrderControl(hand, rev);
    const altCtrl = evaluateHandOrderControl(hand, !rev);
    const opponentDanger = getOpponentMinHandCount(view) <= 3;

    if (!isLead && beatTarget && beatTarget.bombTier === 0) {
      const nonBombCandidates = candidates.filter((m) => (analyzeCombo(m, ruleCtx)?.bombTier ?? 1) === 0);
      if (nonBombCandidates.length === 0) {
        const revCtx: ComboRuleContext = { ...ruleCtx, revolutionActive: !rev };
        const revMoves = generateLegalMoves(hand, beatTarget, { maxMoves: 24, ruleCtx: revCtx });
        const nonBombRev = revMoves.find((m) => {
          if ((analyzeCombo(m, revCtx)?.bombTier ?? 1) !== 0) return false;
          if (!isDoubleReceiveFirst) return true;
          const moveSet = new Set(m.map((c) => c.id));
          const rem = hand.filter((c) => !moveSet.has(c.id));
          return rem.length === 0 || hasAnyBeatingMove(rem, beatTarget, revCtx);
        });
        if (nonBombRev && (altCtrl >= curCtrl - 1.5 || opponentDanger || hand.length <= 6)) {
          const activation = choosePolicyAction(
            [0, Math.max(1, altCtrl - curCtrl + 2)],
            [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0]],
            options,
            policy,
            rng,
          );
          if (activation.index === 1) return { type: "ogier_revolution" };
        }
      }
    } else if (isLead && hand.length >= 3) {
      // Proactive flip when reversed order strongly dominates current hand (margin >= 3.2 prevents oscillation)
      if (altCtrl >= curCtrl + 3.2 - getPersonality(view).skillDrive * 0.8) {
        const activation = choosePolicyAction(
          [0, altCtrl - curCtrl],
          [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0]],
          options,
          policy,
          rng,
        );
        if (activation.index === 1) return { type: "ogier_revolution" };
      }
    }
  }

  // Hector can also turn a lead into a two-card shed when burning isolated low cards reduces hand turns.
  if (
    !conservative &&
    isLead &&
    mySeat.skillState.kind === "hector" &&
    mySeat.skillState.charges > 0 &&
    hand.length >= 6
  ) {
    const ordinaryScore = candidates.reduce((best, move) => {
      const combo = analyzeCombo(move, ruleCtx);
      return combo ? Math.max(best, scoreMove(hand, move, combo, view, true, false)) : best;
    }, -Infinity);
    const rankCounts = new Map<number, number>();
    for (const card of hand) rankCounts.set(card.rankValue, (rankCounts.get(card.rankValue) ?? 0) + 1);
    const expendable = sortCardsAsc(hand).filter(
      (card) => card.rankValue <= 10 && rankCounts.get(card.rankValue) === 1,
    );
    let bestBurn:
      | { readonly move: Card[]; readonly burnIds: CardId[]; readonly score: number }
      | undefined;

    for (const move of candidates) {
      const combo = analyzeCombo(move, ruleCtx);
      if (!combo) continue;
      const moveIds = new Set(move.map((card) => card.id));
      const remaining = hand.filter((card) => !moveIds.has(card.id));
      const availableBurn = expendable.filter((card) => !moveIds.has(card.id));
      for (let burnCount = 1; burnCount <= Math.min(2, availableBurn.length); burnCount += 1) {
        const burnCards = availableBurn.slice(0, burnCount);
        const burnIds = burnCards.map((card) => card.id);
        const burnIdSet = new Set(burnIds);
        const afterBurn = remaining.filter((card) => !burnIdSet.has(card.id));
        const turnsSaved = estimateHandTurns(remaining) - estimateHandTurns(afterBurn);
        if (turnsSaved <= 0) continue;

        const score =
          scoreMove(hand, move, combo, view, true, false) +
          turnsSaved * 24 +
          burnCount * 4 -
          (mySeat.skillState.charges === 1 ? 8 : 4);
        if (!bestBurn || score > bestBurn.score) bestBurn = { move, burnIds, score };
      }
    }

    if (bestBurn && bestBurn.score > ordinaryScore + 2) {
      const activation = choosePolicyAction(
        [0, bestBurn.score - ordinaryScore],
        [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0]],
        options,
        policy,
        rng,
      );
      if (activation.index === 1) {
        return {
          type: "play_cards",
          cardIds: bestBurn.move.map((card) => card.id),
          options: { hectorBurnCardIds: bestBurn.burnIds },
        };
      }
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

  // Red Joker can spend a wild charge to improve a legal response or complete a pair, triple, or straight.
  if (
    !conservative &&
    !isDoubleReceiveFirst &&
    !isDoubleReceiveSecond &&
    mySeat.skillState.kind === "joker_red" &&
    mySeat.skillState.charges > 0 &&
    !isLead &&
    beatTarget &&
    beatTarget.bombTier === 0 &&
    (beatTarget.kind === "pair" || beatTarget.kind === "triple" || beatTarget.kind === "straight") &&
    hand.length >= beatTarget.length
  ) {
    const ordinaryScore = candidates.reduce((best, move) => {
      const combo = analyzeCombo(move, ruleCtx);
      return combo ? Math.max(best, scoreMove(hand, move, combo, view, false, false)) : best;
    }, -Infinity);
    let bestWild:
      | { readonly move: Card[]; readonly sourceId: CardId; readonly asRank: NormalCardRank; readonly score: number }
      | undefined;
    const rankCounts = new Map<number, number>();
    for (const card of hand) rankCounts.set(card.rankValue, (rankCounts.get(card.rankValue) ?? 0) + 1);
    const wildSources = sortCardsAsc(hand).filter(
      (card) => card.suit !== "JOKER" && rankCounts.get(card.rankValue) === 1,
    );

    for (const source of wildSources) {
      for (const asRank of NORMAL_RANKS) {
        if (asRank === source.rank) continue;
        const disguised = createWildDisguisedCard(source, asRank as NormalCardRank);
        const substitutedHand = hand.map((card) => (card.id === source.id ? disguised : card));
        const wildMoves = generateLegalMoves(substitutedHand, beatTarget, { maxMoves: 32, ruleCtx });
        for (const move of wildMoves) {
          if (!move.some((card) => card.id === source.id)) continue;
          const combo = analyzeCombo(move, ruleCtx);
          if (
            !combo ||
            !["pair", "triple", "straight"].includes(combo.kind) ||
            !canBeat(combo, beatTarget, ruleCtx) ||
            !checkTableRuleConstraints(move, combo, false, ruleCtx).ok
          ) {
            continue;
          }
          const activationCost = mySeat.skillState.charges === 1 ? 8 : 4;
          const score = scoreMove(hand, move, combo, view, false, false) + 8 - activationCost;
          if (!bestWild || score > bestWild.score) bestWild = { move, sourceId: source.id, asRank, score };
        }
      }
    }

    if (bestWild && bestWild.score > ordinaryScore + 4) {
      const activation = choosePolicyAction(
        [0, bestWild.score - ordinaryScore],
        [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0]],
        options,
        policy,
        rng,
      );
      if (activation.index === 1) {
        return {
          type: "play_cards",
          cardIds: bestWild.move.map((card) => card.id),
          options: { jokerRedWild: { cardId: bestWild.sourceId, asRank: bestWild.asRank } },
        };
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
    rng() < 0.25 + getPersonality(view).skillDrive * 0.15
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
    if (bestAlt && bestAltScore >= currentScore + 10 - getPersonality(view).skillDrive * 2) {
      const activation = choosePolicyAction(
        [0, bestAltScore - currentScore],
        [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0]],
        options,
        policy,
        rng,
      );
      if (activation.index === 1) return { type: "switch_decree", decreeId: bestAlt };
    }
  }

  // Black Joker active 【薛定谔的暗牌】: truth traps + smart bluffs (lead or follow, 1-5 cards)
  if (!conservative && !isDoubleReceiveFirst && !isDoubleReceiveSecond) {
    const bluffDecision = tryBuildBlackJokerBluff(effectiveView, candidates, beatTarget, ruleCtx, isLead, rng);
    if (bluffDecision) {
      const activation = choosePolicyAction(
        [0, 7],
        [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0]],
        options,
        policy,
        rng,
      );
      if (activation.index === 1) return bluffDecision;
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

    if (!bestMove) {
      return { type: "pass" };
    }
    if (!fx.zhangXuefeng && !conservative && bestScore < -22 && getOpponentMinHandCount(view) > 3) {
      return { type: "pass" };
    }
    if (!fx.zhangXuefeng && conservative && bestScore < -35) {
      return { type: "pass" };
    }
    return { type: "play_cards", cardIds: bestMove.map((c) => c.id) };
  }

  const scoredMoves: Array<{ move: Card[]; score: number; baseScore: number; features: number[] }> = [];
  const scrambleJitter = !conservative && options?.samplePolicy !== false && fx.troublemaker !== null;
  for (const move of candidates) {
    const combo = analyzeCombo(move, ruleCtx);
    if (!combo) continue;
    const rawBaseScore = scoreMove(hand, move, combo, view, isLead, conservative);
    const baseScore = scrambleJitter ? rawBaseScore + (rng() - 0.5) * 18 : rawBaseScore;
    const features = extractMoveFeatures(hand, move, combo, view);
    scoredMoves.push({
      move,
      score: policyScore(baseScore, features, policy),
      baseScore,
      features,
    });
  }

  const choice = choosePolicyAction(
    scoredMoves.map((candidate) => candidate.baseScore),
    scoredMoves.map((candidate) => candidate.features),
    options,
    policy,
    rng,
  );
  const scores = choice.scores;
  const chosenIndex = choice.index;
  const chosen = scoredMoves[chosenIndex];
  const bestMove = chosen?.move ?? null;
  const bestScore = chosen?.score ?? -Infinity;

  if (!bestMove) {
    return isLead
      ? { type: "play_cards", cardIds: [sortCardsAsc(hand)[0]!.id] }
      : { type: "pass" };
  }

  if (!isLead && !isDoubleReceiveSecond) {
    const opponentDanger = getOpponentMinHandCount(view) <= 2;
    const passThreshold = conservative
      ? -12
      : (opponentDanger ? -65 : -24) + personality.risk * 8;
    if (fx.zhangXuefeng !== null) {
      // Zhang Xuefeng: must beat if able! Only under high pressure (would have passed + sampling enabled)
      // does AI occasionally panic under the 10s clock and slip up.
      if (!conservative && options?.samplePolicy !== false && bestScore < passThreshold) {
        const panicChance = fx.troublemaker !== null ? 0.28 : 0.14;
        if (rng() < panicChance) {
          return { type: "pass" };
        }
      }
      return { type: "play_cards", cardIds: bestMove.map((c) => c.id) };
    }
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

  if (bestCut && bestCutScore >= 42 - getPersonality(view).skillDrive * 8) {
    const threshold = 42 - getPersonality(view).skillDrive * 8;
    const activation = choosePolicyAction(
      [0, bestCutScore - threshold],
      [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0]],
      options,
      getPolicyForView(view, options),
      rng,
    );
    if (activation.index === 1) {
      return {
        action: "cut",
        removeCardIds: bestCut.removeIds,
        delayMs,
      };
    }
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
  const challengeChance = (suspicious ? 0.45 : 0.22) + getPersonality(view).risk * 0.12;
  return { challenge: rng() < Math.max(0.05, Math.min(0.8, challengeChance)), delayMs };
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
    const lowest = sortCardsAsc(view.myHand)[0];
    const canGive = lowest !== undefined;
    const canTake = beaterCount >= 2 && view.myHand.length >= 3;
    const prioritizeGive =
      canGive && (beaterCount <= 6 || lowest.rankValue <= 10 || beaterCount <= 1);
    const choices: Array<"skip" | "give_prev" | "take_min"> = ["skip"];
    const baseScores = [0];
    const features: number[][] = [[0, 0, 0, 0, 0, 0]];
    if (canGive) {
      choices.push("give_prev");
      baseScores.push(prioritizeGive ? 10 : canTake ? 0 : 7);
      features.push([0, 0.1, 0, 0, 1, 0]);
    }
    if (canTake) {
      choices.push("take_min");
      baseScores.push(prioritizeGive ? -2 : 7 + getPersonality(view).skillDrive);
      features.push([0, 0, 0, 0, 0.75, 0]);
    }
    const choice = choosePolicyAction(
      baseScores,
      features,
      options,
      getPolicyForView(view, options),
      rng,
    );
    const selected = choices[choice.index]!;
    return selected === "give_prev" && lowest
      ? { choice: "give_prev", cardId: lowest.id, delayMs }
      : selected === "take_min"
        ? { choice: "take_min", delayMs }
        : { choice: "skip", delayMs };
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

/**
 * Selects one hero from the viewer's 3 random draft options during `hero_draft`.
 */
export function decideDraftHero(view: PlayerViewState, options?: AIDecisionOptions): PlayableCharacterId {
  const candidates = view.myDraftOptions.filter((id): id is PlayableCharacterId => isPlayableCharacterId(id));
  if (candidates.length === 0) {
    return PLAYABLE_CHARACTER_IDS[0] ?? "lahire";
  }
  if (options?.conservative) {
    return candidates[0]!;
  }
  const rng = options?.rng ?? Math.random;
  const idx = Math.floor(rng() * candidates.length);
  return candidates[idx] ?? candidates[0]!;
}

export type AIItemDecision =
  | { readonly type: "use_tactical_item"; readonly targetSeat: SeatIndex; readonly item: TacticalItemId }
  | { readonly type: "throw_prop"; readonly targetSeat: SeatIndex; readonly prop: TablePropKind }
  | null;

export interface AIItemDecisionOptions extends AIDecisionOptions {
  readonly tacticalUsedThisRound?: number;
  readonly tacticalUsedThisMatch?: number;
  readonly tableTacticalUsedThisRound?: number;
  readonly propsUsedThisRound?: number;
  readonly tablePropsUsedThisRound?: number;
  readonly maxTacticalPerRound?: number;
  readonly maxTacticalPerMatch?: number;
  readonly maxTableTacticalPerRound?: number;
  readonly maxPropsPerRound?: number;
  readonly maxTablePropsPerRound?: number;
}

/**
 * Decides whether an AI bot should spend chips (or warehouse stock) to throw a tactical item
 * or fun interaction prop (egg / cappuccino) at an opponent during `turn_play`.
 * Never triggers in `conservative` (disconnected human auto-play) mode and never targets teammates.
 * Kept intentionally restrained so tactical debuffs and eggs remain occasional highlights rather than spam.
 */
export function decideAIItemAction(
  view: PlayerViewState,
  options?: AIItemDecisionOptions,
): AIItemDecision {
  if (options?.conservative) return null;
  if (view.phase !== "turn_play") return null;

  const mySeat = view.seats[view.viewerSeat];
  if (!mySeat) return null;
  const rng = options?.rng ?? Math.random;

  const opponents = view.seats.filter(
    (s) => s.seat !== view.viewerSeat && !isSameTeam(view, view.viewerSeat, s.seat) && s.handCount > 0,
  );
  if (opponents.length === 0) return null;

  // Prefer the opponent closest to winning (fewest cards)
  opponents.sort((a, b) => a.handCount - b.handCount);
  const primaryTarget = opponents[0]!;
  const fx = primaryTarget.statusEffects;
  const activeDebuffCount =
    Number(fx.fogOfWar !== null) +
    Number(fx.dayunTruck !== null) +
    Number(fx.zhangXuefeng !== null) +
    Number(fx.troublemaker !== null);

  const usedRound = options?.tacticalUsedThisRound ?? 0;
  const usedMatch = options?.tacticalUsedThisMatch ?? 0;
  const tableUsedRound = options?.tableTacticalUsedThisRound ?? 0;
  const maxRound = options?.maxTacticalPerRound ?? 1;
  const maxMatch = options?.maxTacticalPerMatch ?? 2;
  const maxTableRound = options?.maxTableTacticalPerRound ?? 1;

  // 1) Tactical items: only when an opponent is genuinely threatening (<= 12 cards),
  // not already debuffed, round has progressed past opening hands, and AI isn't about to win.
  const pastOpening = view.discardCards.length >= 6 || primaryTarget.handCount <= 8;
  if (
    usedRound < maxRound &&
    usedMatch < maxMatch &&
    tableUsedRound < maxTableRound &&
    activeDebuffCount === 0 &&
    mySeat.handCount > 2 &&
    primaryTarget.handCount <= 12 &&
    pastOpening
  ) {
    const canUse = (item: TacticalItemId): boolean =>
      (view.myItemInventory[item] ?? 0) > 0 || mySeat.score >= TACTICAL_ITEM_DEFINITIONS[item].price;

    const weighted: Array<{ item: TacticalItemId; weight: number }> = [];
    if (fx.zhangXuefeng === null && primaryTarget.handCount <= 9 && canUse("zhang_xuefeng")) {
      weighted.push({
        item: "zhang_xuefeng",
        weight: primaryTarget.handCount <= 6 ? 3.0 : 1.3,
      });
    }
    if (fx.dayunTruck === null && primaryTarget.handCount >= 3 && canUse("dayun_truck")) {
      weighted.push({
        item: "dayun_truck",
        weight: primaryTarget.handCount <= 9 ? 2.6 : 1.7,
      });
    }
    if (fx.fogOfWar === null && primaryTarget.handCount >= 4 && canUse("fog_of_war")) {
      weighted.push({
        item: "fog_of_war",
        weight: primaryTarget.handCount >= 6 ? 2.1 : 1.1,
      });
    }
    if (fx.troublemaker === null && primaryTarget.handCount >= 5 && canUse("troublemaker")) {
      weighted.push({
        item: "troublemaker",
        weight: primaryTarget.handCount >= 8 ? 1.8 : 1.0,
      });
    }

    if (weighted.length > 0) {
      const personality = getPersonality(view);
      // Restrained per-turn probability (~25%-35% total chance across a full round)
      const baseChance =
        primaryTarget.handCount <= 4
          ? 0.11
          : primaryTarget.handCount <= 8
            ? 0.065
            : 0.03;
      const triggerChance = Math.max(0.02, Math.min(0.15, baseChance + personality.risk * 0.025));
      if (rng() < triggerChance) {
        const totalWeight = weighted.reduce((sum, x) => sum + x.weight, 0);
        let roll = rng() * totalWeight;
        let chosen = weighted[0]!.item;
        for (const entry of weighted) {
          roll -= entry.weight;
          if (roll <= 0) {
            chosen = entry.item;
            break;
          }
        }
        return {
          type: "use_tactical_item",
          targetSeat: primaryTarget.seat,
          item: chosen,
        };
      }
    }
  }

  // 2) Lighthearted interaction props (egg / cappuccino): rare, capped per round & table-wide
  const propsUsedRound = options?.propsUsedThisRound ?? 0;
  const tablePropsUsedRound = options?.tablePropsUsedThisRound ?? 0;
  const maxPropsRound = options?.maxPropsPerRound ?? 1;
  const maxTablePropsRound = options?.maxTablePropsPerRound ?? 1;
  const hasActionYet = view.discardCards.length >= 4 || view.bombCount > 0 || view.rocketCount > 0;
  if (propsUsedRound < maxPropsRound && tablePropsUsedRound < maxTablePropsRound && hasActionYet) {
    const propChance = view.bombCount > 0 || view.rocketCount > 0 ? 0.04 : 0.022;
    if (rng() < propChance) {
      const target = opponents[Math.floor(rng() * opponents.length)] ?? primaryTarget;
      const canAffordCap =
        (view.myItemInventory.cappuccino ?? 0) > 0 || mySeat.score >= TABLE_PROP_COSTS.cappuccino;
      const prop: TablePropKind = canAffordCap && rng() < 0.45 ? "cappuccino" : "egg";
      return {
        type: "throw_prop",
        targetSeat: target.seat,
        prop,
      };
    }
  }

  return null;
}
