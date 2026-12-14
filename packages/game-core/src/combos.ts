import { VALUE_TO_RANK_LABEL, sortCardsAsc } from "./cards.js";
import type { BluffClaimInput, Card, Combo, ComboKind } from "./types.js";

export interface ComboRuleContext {
  /** David passive: step-2 harp straights (3-5-7-9-J / 4-6-8-10-Q) replace standard consecutive straights */
  readonly stepStraightOnly?: boolean;
  /** Charles decree: 5 can bridge 1 missing gap inside a 5..12 straight (not active for David's step-only) */
  readonly allowWild5Straight?: boolean;
  /** Ogier revolution: invert normal ranks 3..2 while keeping BJ/RJ at the top */
  readonly revolutionActive?: boolean;
  /** Lancelot lock: non-bomb follow plays must contain at least 1 card matching lockedColor */
  readonly lockedColor?: "red" | "black" | null;
  /** Charles decree: non-bomb follow plays cannot contain any rank-2 card when active */
  readonly kingBlocksTwoActive?: boolean;
  /** Alexandre double-edged penalty: forbid leading single if any non-single exists */
  readonly forbidSingleLead?: boolean;
  /** Charles decree lead_variety: forbid repeating previous lead ComboKind if another kind exists */
  readonly forbiddenLeadKind?: ComboKind | null;
  /** Rachel mandatory play cards: every listed card ID must appear in the played hand */
  readonly mandatoryCardIds?: readonly string[];
}

export function effectiveCompareRank(rankValue: number, revolutionActive?: boolean): number {
  if (!revolutionActive || rankValue >= 16) return rankValue;
  return 18 - rankValue;
}

function buildRankCounts(cards: readonly Card[]): Map<number, number> | null {
  const seen = new Set<string>();
  const counts = new Map<number, number>();
  for (const card of cards) {
    if (seen.has(card.id)) return null;
    seen.add(card.id);
    counts.set(card.rankValue, (counts.get(card.rankValue) ?? 0) + 1);
  }
  return counts;
}

function hasDoubleJoker(counts: ReadonlyMap<number, number>): boolean {
  return (counts.get(16) ?? 0) > 0 && (counts.get(17) ?? 0) > 0;
}

function isConsecutiveChainNo2OrJoker(sortedRanks: readonly number[]): boolean {
  if (sortedRanks.length === 0) return false;
  const last = sortedRanks[sortedRanks.length - 1];
  if (last === undefined || last > 14) return false;
  for (let i = 1; i < sortedRanks.length; i += 1) {
    const prev = sortedRanks[i - 1];
    const curr = sortedRanks[i];
    if (prev === undefined || curr === undefined || curr !== prev + 1) {
      return false;
    }
  }
  return true;
}

function isStep2ChainNo2OrJoker(sortedRanks: readonly number[]): boolean {
  if (sortedRanks.length < 5 || sortedRanks.length > 6) return false;
  const last = sortedRanks[sortedRanks.length - 1];
  if (last === undefined || last > 14) return false;
  for (let i = 1; i < sortedRanks.length; i += 1) {
    const prev = sortedRanks[i - 1];
    const curr = sortedRanks[i];
    if (prev === undefined || curr === undefined || curr !== prev + 2) {
      return false;
    }
  }
  return true;
}

/**
 * Charles decree `wild_five_bridge`: checks if a 5..12 card set (all <= A) forms a straight
 * when ONE card of rank 5 acts as a bridge for any missing rank in 3..14.
 */
function matchWild5BridgeStraight(counts: ReadonlyMap<number, number>, n: number): number | null {
  if (n < 5 || n > 12) return null;
  const fives = counts.get(5) ?? 0;
  if (fives < 1) return null;

  // All cards must be <= A (14), and after removing one 5, every remaining rank must have count 1.
  const remainingRanks: number[] = [];
  for (const [r, c] of counts) {
    if (r > 14) return null;
    const adjusted = r === 5 ? c - 1 : c;
    if (adjusted < 0 || adjusted > 1) return null;
    if (adjusted === 1) remainingRanks.push(r);
  }
  if (remainingRanks.length !== n - 1) return null;
  remainingRanks.sort((a, b) => a - b);

  // Pick the highest valid target rank `sub` (3..14) not in remainingRanks
  const remSet = new Set(remainingRanks);
  for (let sub = 14; sub >= 3; sub -= 1) {
    if (remSet.has(sub)) continue;
    const candidate = [...remainingRanks, sub].sort((a, b) => a - b);
    if (isConsecutiveChainNo2OrJoker(candidate)) {
      return candidate[candidate.length - 1] ?? null;
    }
  }
  return null;
}

function findConsecutiveTripleChains(
  counts: ReadonlyMap<number, number>,
  chainLength: number,
  exactThree: boolean,
): number[][] {
  const eligible: number[] = [];
  for (let r = 3; r <= 14; r += 1) {
    const c = counts.get(r) ?? 0;
    if (exactThree ? c === 3 : c >= 3) {
      eligible.push(r);
    }
  }
  const chains: number[][] = [];
  for (let start = 0; start + chainLength <= eligible.length; start += 1) {
    const slice = eligible.slice(start, start + chainLength);
    if (isConsecutiveChainNo2OrJoker(slice)) {
      chains.push(slice);
    }
  }
  return chains;
}

export function analyzeCombo(cards: readonly Card[], ctx?: ComboRuleContext): Combo | null {
  const n = cards.length;
  if (n === 0) return null;

  const counts = buildRankCounts(cards);
  if (!counts) return null;

  const ranks = [...counts.keys()].sort((a, b) => a - b);
  const unique = ranks.length;

  if (n === 1) {
    const r = ranks[0];
    if (r === undefined) return null;
    return { kind: "single", mainRank: r, length: 1, chainLength: 1, bombTier: 0 };
  }

  if (n === 2) {
    if (hasDoubleJoker(counts)) {
      return { kind: "rocket", mainRank: 17, length: 2, chainLength: 1, bombTier: 2 };
    }
    if (unique === 1) {
      const r = ranks[0];
      if (r === undefined) return null;
      return { kind: "pair", mainRank: r, length: 2, chainLength: 1, bombTier: 0 };
    }
    return null;
  }

  if (n === 3) {
    if (unique === 1) {
      const r = ranks[0];
      if (r === undefined) return null;
      return { kind: "triple", mainRank: r, length: 3, chainLength: 1, bombTier: 0 };
    }
    return null;
  }

  if (n === 4) {
    if (unique === 1) {
      const r = ranks[0];
      if (r === undefined) return null;
      return { kind: "bomb", mainRank: r, length: 4, chainLength: 1, bombTier: 1 };
    }
    if (unique === 2) {
      let tripleRank: number | null = null;
      for (const [r, c] of counts) {
        if (c === 3) tripleRank = r;
      }
      if (tripleRank !== null) {
        return { kind: "triple_one", mainRank: tripleRank, length: 4, chainLength: 1, bombTier: 0 };
      }
    }
    return null;
  }

  if (n === 5 && unique === 2) {
    let tripleRank: number | null = null;
    let hasPair = false;
    for (const [r, c] of counts) {
      if (c === 3) tripleRank = r;
      else if (c === 2) hasPair = true;
    }
    if (tripleRank !== null && hasPair) {
      return { kind: "triple_pair", mainRank: tripleRank, length: 5, chainLength: 1, bombTier: 0 };
    }
    return null;
  }

  // Straight (5..12 cards, no 2 or jokers)
  if (n >= 5 && n <= 12) {
    if (ctx?.stepStraightOnly) {
      // David passive: ONLY step-2 harp straights (5..6 cards) are legal straights
      if (unique === n && isStep2ChainNo2OrJoker(ranks)) {
        const top = ranks[n - 1];
        if (top !== undefined) {
          return { kind: "straight", mainRank: top, length: n, chainLength: n, bombTier: 0 };
        }
      }
    } else {
      if (unique === n && isConsecutiveChainNo2OrJoker(ranks)) {
        const top = ranks[n - 1];
        if (top !== undefined) {
          return { kind: "straight", mainRank: top, length: n, chainLength: n, bombTier: 0 };
        }
      }
      if (ctx?.allowWild5Straight) {
        const top = matchWild5BridgeStraight(counts, n);
        if (top !== null) {
          return { kind: "straight", mainRank: top, length: n, chainLength: n, bombTier: 0 };
        }
      }
    }
  }

  // Double straight (>=3 consecutive pairs, no 2 or jokers)
  if (n >= 6 && n % 2 === 0 && unique === n / 2) {
    let allPairs = true;
    for (const c of counts.values()) {
      if (c !== 2) {
        allPairs = false;
        break;
      }
    }
    if (allPairs && isConsecutiveChainNo2OrJoker(ranks)) {
      const top = ranks[unique - 1];
      if (top === undefined) return null;
      return { kind: "double_straight", mainRank: top, length: n, chainLength: unique, bombTier: 0 };
    }
  }

  // Pure airplane (>=2 consecutive triples, no 2 or jokers)
  if (n >= 6 && n % 3 === 0 && unique === n / 3) {
    let allTriples = true;
    for (const c of counts.values()) {
      if (c !== 3) {
        allTriples = false;
        break;
      }
    }
    if (allTriples && isConsecutiveChainNo2OrJoker(ranks)) {
      const top = ranks[unique - 1];
      if (top === undefined) return null;
      return { kind: "airplane", mainRank: top, length: n, chainLength: unique, bombTier: 0 };
    }
  }

  // Four with two singles (not a bomb; double joker cannot be carried as wings)
  if (n === 6) {
    let fourRank: number | null = null;
    for (const [r, c] of counts) {
      if (c === 4) {
        fourRank = r;
        break;
      }
    }
    if (fourRank !== null) {
      const rem = new Map(counts);
      rem.delete(fourRank);
      if (!hasDoubleJoker(rem)) {
        return { kind: "four_two_singles", mainRank: fourRank, length: 6, chainLength: 1, bombTier: 0 };
      }
    }
  }

  // Four with two distinct pairs (not a bomb)
  if (n === 8) {
    let fourRank: number | null = null;
    for (const [r, c] of counts) {
      if (c === 4) {
        fourRank = r;
        break;
      }
    }
    if (fourRank !== null) {
      const remEntries = [...counts.entries()].filter(([r]) => r !== fourRank);
      if (remEntries.length === 2 && remEntries.every(([, c]) => c === 2)) {
        return { kind: "four_two_pairs", mainRank: fourRank, length: 8, chainLength: 1, bombTier: 0 };
      }
    }
  }

  // Airplane with single wings (4*k cards, k >= 2, no 4-of-a-kind wing, no double-joker wing)
  if (n >= 8 && n % 4 === 0) {
    const k = n / 4;
    if (k >= 2) {
      const chains = findConsecutiveTripleChains(counts, k, false);
      for (let idx = chains.length - 1; idx >= 0; idx -= 1) {
        const chain = chains[idx];
        if (!chain) continue;
        const rem = new Map(counts);
        for (const r of chain) {
          const left = (rem.get(r) ?? 0) - 3;
          if (left <= 0) rem.delete(r);
          else rem.set(r, left);
        }
        let remTotal = 0;
        let hasQuadWing = false;
        for (const c of rem.values()) {
          remTotal += c;
          if (c >= 4) hasQuadWing = true;
        }
        if (remTotal === k && !hasQuadWing && !hasDoubleJoker(rem)) {
          const top = chain[chain.length - 1];
          if (top !== undefined) {
            return {
              kind: "airplane_single",
              mainRank: top,
              length: n,
              chainLength: k,
              bombTier: 0,
            };
          }
        }
      }
    }
  }

  // Airplane with pair wings (5*k cards, k >= 2, every wing must be a distinct pair)
  if (n >= 10 && n % 5 === 0) {
    const k = n / 5;
    if (k >= 2) {
      const chains = findConsecutiveTripleChains(counts, k, true);
      for (let idx = chains.length - 1; idx >= 0; idx -= 1) {
        const chain = chains[idx];
        if (!chain) continue;
        const rem = new Map(counts);
        for (const r of chain) {
          rem.delete(r);
        }
        const remEntries = [...rem.entries()];
        if (remEntries.length === k && remEntries.every(([, c]) => c === 2)) {
          const top = chain[chain.length - 1];
          if (top !== undefined) {
            return {
              kind: "airplane_pair",
              mainRank: top,
              length: n,
              chainLength: k,
              bombTier: 0,
            };
          }
        }
      }
    }
  }

  return null;
}

export function canBeat(candidate: Combo, target: Combo | null, ctx?: ComboRuleContext): boolean {
  if (target === null) return true;
  if (candidate.bombTier === 2) return true;
  if (target.bombTier === 2) return false;
  const rev = ctx?.revolutionActive ?? false;
  if (candidate.bombTier === 1) {
    if (target.bombTier === 0) return true;
    return effectiveCompareRank(candidate.mainRank, rev) > effectiveCompareRank(target.mainRank, rev);
  }
  if (target.bombTier === 1) return false;
  return (
    candidate.kind === target.kind &&
    candidate.length === target.length &&
    candidate.chainLength === target.chainLength &&
    effectiveCompareRank(candidate.mainRank, rev) > effectiveCompareRank(target.mainRank, rev)
  );
}

export function checkTableRuleConstraints(
  cards: readonly Card[],
  combo: Combo,
  isLead: boolean,
  ctx?: ComboRuleContext,
): { readonly ok: true } | { readonly ok: false; readonly code: string; readonly message: string } {
  if (!ctx) return { ok: true };
  if (!isLead && combo.bombTier === 0) {
    if (ctx.lockedColor === "red" && !cards.some((c) => c.isRed)) {
      return {
        ok: false,
        code: "LOCKED_COLOR_VIOLATION",
        message: "兰斯洛特纹章锁色生效：本墩非炸弹接牌必须包含红牌（♥/♦/大王）",
      };
    }
    if (ctx.lockedColor === "black" && !cards.some((c) => !c.isRed)) {
      return {
        ok: false,
        code: "LOCKED_COLOR_VIOLATION",
        message: "兰斯洛特纹章锁色生效：本墩非炸弹接牌必须包含黑牌（♠/♣/小王）",
      };
    }
    if (ctx.kingBlocksTwoActive && cards.some((c) => c.rank === "2")) {
      return {
        ok: false,
        code: "KING_BLOCKS_TWO",
        message: "查理敕令【王权禁二】：本墩不可用含 2 的非炸弹牌压制",
      };
    }
  }
  return { ok: true };
}

/**
 * Validates and constructs a Combo from a Black Joker bluff claim (1..5 cards).
 */
export function buildComboFromBluffClaim(claim: BluffClaimInput, actualCardCount: number): Combo | null {
  if (claim.length !== actualCardCount || actualCardCount < 1 || actualCardCount > 5) return null;
  switch (claim.kind) {
    case "single":
      if (claim.length !== 1 || claim.chainLength !== 1 || claim.mainRank < 3 || claim.mainRank > 17) return null;
      return { kind: "single", mainRank: claim.mainRank, length: 1, chainLength: 1, bombTier: 0 };
    case "pair":
      if (claim.length !== 2 || claim.chainLength !== 1 || claim.mainRank < 3 || claim.mainRank > 15) return null;
      return { kind: "pair", mainRank: claim.mainRank, length: 2, chainLength: 1, bombTier: 0 };
    case "rocket":
      if (claim.length !== 2 || claim.chainLength !== 1 || claim.mainRank !== 17) return null;
      return { kind: "rocket", mainRank: 17, length: 2, chainLength: 1, bombTier: 2 };
    case "triple":
      if (claim.length !== 3 || claim.chainLength !== 1 || claim.mainRank < 3 || claim.mainRank > 15) return null;
      return { kind: "triple", mainRank: claim.mainRank, length: 3, chainLength: 1, bombTier: 0 };
    case "triple_one":
      if (claim.length !== 4 || claim.chainLength !== 1 || claim.mainRank < 3 || claim.mainRank > 15) return null;
      return { kind: "triple_one", mainRank: claim.mainRank, length: 4, chainLength: 1, bombTier: 0 };
    case "bomb":
      if (claim.length !== 4 || claim.chainLength !== 1 || claim.mainRank < 3 || claim.mainRank > 15) return null;
      return { kind: "bomb", mainRank: claim.mainRank, length: 4, chainLength: 1, bombTier: 1 };
    case "triple_pair":
      if (claim.length !== 5 || claim.chainLength !== 1 || claim.mainRank < 3 || claim.mainRank > 15) return null;
      return { kind: "triple_pair", mainRank: claim.mainRank, length: 5, chainLength: 1, bombTier: 0 };
    case "straight":
      if (claim.length !== 5 || claim.chainLength !== 5 || claim.mainRank < 7 || claim.mainRank > 14) return null;
      return { kind: "straight", mainRank: claim.mainRank, length: 5, chainLength: 5, bombTier: 0 };
    default:
      return null;
  }
}

function groupByRank(cards: readonly Card[], preferredColor?: "red" | "black" | null): Map<number, Card[]> {
  const groups = new Map<number, Card[]>();
  for (const card of sortCardsAsc(cards)) {
    const list = groups.get(card.rankValue);
    if (list) list.push(card);
    else groups.set(card.rankValue, [card]);
  }
  // When Lancelot color lock is active, put matching-color cards first inside each rank bucket
  if (preferredColor) {
    const wantRed = preferredColor === "red";
    for (const list of groups.values()) {
      list.sort((a, b) => Number(b.isRed === wantRed) - Number(a.isRed === wantRed));
    }
  }
  return groups;
}

function takeCards(groups: ReadonlyMap<number, Card[]>, rank: number, count: number): Card[] | null {
  const list = groups.get(rank);
  if (!list || list.length < count) return null;
  return list.slice(0, count);
}

function pickKDistinctSingles(
  remaining: readonly Card[],
  k: number,
  maxCombinations: number,
): Card[][] {
  if (k === 0) return [[]];
  if (remaining.length < k) return [];

  const results: Card[][] = [];
  const seenSig = new Set<string>();
  const sorted = sortCardsAsc(remaining);

  const chosen: Card[] = [];
  const rankUsage = new Map<number, number>();

  function dfs(start: number): void {
    if (results.length >= maxCombinations) return;
    if (chosen.length === k) {
      const hasBJ = (rankUsage.get(16) ?? 0) > 0;
      const hasRJ = (rankUsage.get(17) ?? 0) > 0;
      if (hasBJ && hasRJ) return;
      for (const c of rankUsage.values()) {
        if (c >= 4) return;
      }
      const sig = chosen.map((c) => c.rankValue).join(",");
      if (!seenSig.has(sig)) {
        seenSig.add(sig);
        results.push(chosen.slice());
      }
      return;
    }
    const needed = k - chosen.length;
    for (let i = start; i <= sorted.length - needed; i += 1) {
      const card = sorted[i];
      if (!card) continue;
      if (i > start) {
        const prev = sorted[i - 1];
        if (prev && prev.rankValue === card.rankValue && (rankUsage.get(card.rankValue) ?? 0) === 0) {
          continue;
        }
      }
      chosen.push(card);
      rankUsage.set(card.rankValue, (rankUsage.get(card.rankValue) ?? 0) + 1);
      dfs(i + 1);
      chosen.pop();
      const nextCount = (rankUsage.get(card.rankValue) ?? 1) - 1;
      if (nextCount <= 0) rankUsage.delete(card.rankValue);
      else rankUsage.set(card.rankValue, nextCount);
      if (results.length >= maxCombinations) return;
    }
  }

  dfs(0);
  return results;
}

function pickKDistinctPairs(
  groups: ReadonlyMap<number, Card[]>,
  excludedRanks: ReadonlySet<number>,
  k: number,
  maxCombinations: number,
): Card[][] {
  const pairRanks: number[] = [];
  for (const [rank, list] of groups) {
    if (!excludedRanks.has(rank) && list.length >= 2) {
      pairRanks.push(rank);
    }
  }
  pairRanks.sort((a, b) => a - b);
  if (pairRanks.length < k) return [];

  const results: Card[][] = [];
  const chosen: number[] = [];

  function dfs(start: number): void {
    if (results.length >= maxCombinations) return;
    if (chosen.length === k) {
      const cards: Card[] = [];
      for (const r of chosen) {
        const pair = takeCards(groups, r, 2);
        if (!pair) return;
        cards.push(...pair);
      }
      results.push(cards);
      return;
    }
    const needed = k - chosen.length;
    for (let i = start; i <= pairRanks.length - needed; i += 1) {
      const r = pairRanks[i];
      if (r === undefined) continue;
      chosen.push(r);
      dfs(i + 1);
      chosen.pop();
      if (results.length >= maxCombinations) return;
    }
  }

  dfs(0);
  return results;
}

function generateSameKindMoves(
  hand: readonly Card[],
  groups: ReadonlyMap<number, Card[]>,
  kind: ComboKind,
  chainLength: number,
  target: Combo | null,
  limit: number,
  ctx?: ComboRuleContext,
): Card[][] {
  const results: Card[][] = [];
  const ranks = [...groups.keys()].sort((a, b) => a - b);
  const isLead = target === null;

  const pushVerified = (cards: Card[]): boolean => {
    const combo = analyzeCombo(cards, ctx);
    if (!combo || combo.kind !== kind || combo.chainLength !== chainLength) {
      return false;
    }
    if (!isLead) {
      if (!canBeat(combo, target, ctx)) return false;
      if (!checkTableRuleConstraints(cards, combo, false, ctx).ok) return false;
    }
    results.push(cards);
    return results.length >= limit;
  };

  switch (kind) {
    case "single": {
      for (const r of ranks) {
        const list = groups.get(r);
        if (!list) continue;
        // When lockedColor is set, try first matching card
        const c = list.slice(0, 1);
        if (pushVerified(c)) return results;
      }
      return results;
    }
    case "pair": {
      for (const r of ranks) {
        const c = takeCards(groups, r, 2);
        if (c && pushVerified(c)) return results;
      }
      return results;
    }
    case "triple": {
      for (const r of ranks) {
        const c = takeCards(groups, r, 3);
        if (c && pushVerified(c)) return results;
      }
      return results;
    }
    case "triple_one": {
      for (const r of ranks) {
        const core = takeCards(groups, r, 3);
        if (!core) continue;
        for (const w of ranks) {
          if (w === r) continue;
          const wing = takeCards(groups, w, 1);
          if (wing && pushVerified([...core, ...wing])) return results;
        }
      }
      return results;
    }
    case "triple_pair": {
      for (const r of ranks) {
        const core = takeCards(groups, r, 3);
        if (!core) continue;
        for (const w of ranks) {
          if (w === r) continue;
          const wing = takeCards(groups, w, 2);
          if (wing && pushVerified([...core, ...wing])) return results;
        }
      }
      return results;
    }
    case "straight": {
      if (ctx?.stepStraightOnly) {
        if (chainLength === 5 || chainLength === 6) {
          for (let start = 3; start + (chainLength - 1) * 2 <= 14; start += 1) {
            const seq: Card[] = [];
            let ok = true;
            for (let i = 0; i < chainLength; i += 1) {
              const card = takeCards(groups, start + i * 2, 1);
              if (!card) {
                ok = false;
                break;
              }
              seq.push(...card);
            }
            if (ok && pushVerified(seq)) return results;
          }
        }
        return results;
      }

      // Standard consecutive straights
      for (let start = 3; start + chainLength - 1 <= 14; start += 1) {
        const seq: Card[] = [];
        let ok = true;
        for (let r = start; r < start + chainLength; r += 1) {
          const card = takeCards(groups, r, 1);
          if (!card) {
            ok = false;
            break;
          }
          seq.push(...card);
        }
        if (ok && pushVerified(seq)) return results;
      }

      // Charles decree: wild-5 bridge straights (when holding at least one 5)
      if (ctx?.allowWild5Straight && (groups.get(5)?.length ?? 0) >= 1) {
        const fiveList = groups.get(5)!;
        for (let start = 3; start + chainLength - 1 <= 14; start += 1) {
          const missing: number[] = [];
          const seq: Card[] = [];
          let usesNaturalFive = false;
          for (let r = start; r < start + chainLength; r += 1) {
            const card = takeCards(groups, r, 1);
            if (!card) {
              missing.push(r);
            } else {
              if (r === 5) usesNaturalFive = true;
              seq.push(...card);
            }
          }
          if (missing.length === 1) {
            const bridgeFive = usesNaturalFive ? fiveList[1] : fiveList[0];
            if (bridgeFive) {
              if (pushVerified([...seq, bridgeFive])) return results;
            }
          }
        }
      }
      return results;
    }
    case "double_straight": {
      for (let start = 3; start + chainLength - 1 <= 14; start += 1) {
        const seq: Card[] = [];
        let ok = true;
        for (let r = start; r < start + chainLength; r += 1) {
          const pair = takeCards(groups, r, 2);
          if (!pair) {
            ok = false;
            break;
          }
          seq.push(...pair);
        }
        if (ok && pushVerified(seq)) return results;
      }
      return results;
    }
    case "airplane": {
      for (let start = 3; start + chainLength - 1 <= 14; start += 1) {
        const seq: Card[] = [];
        let ok = true;
        for (let r = start; r < start + chainLength; r += 1) {
          const triple = takeCards(groups, r, 3);
          if (!triple) {
            ok = false;
            break;
          }
          seq.push(...triple);
        }
        if (ok && pushVerified(seq)) return results;
      }
      return results;
    }
    case "airplane_single": {
      for (let start = 3; start + chainLength - 1 <= 14; start += 1) {
        const core: Card[] = [];
        const coreIds = new Set<string>();
        let ok = true;
        for (let r = start; r < start + chainLength; r += 1) {
          const triple = takeCards(groups, r, 3);
          if (!triple) {
            ok = false;
            break;
          }
          for (const c of triple) {
            core.push(c);
            coreIds.add(c.id);
          }
        }
        if (!ok) continue;
        const remaining = hand.filter((c) => !coreIds.has(c.id));
        const wingsList = pickKDistinctSingles(remaining, chainLength, Math.min(8, limit));
        for (const wings of wingsList) {
          if (pushVerified([...core, ...wings])) return results;
        }
      }
      return results;
    }
    case "airplane_pair": {
      for (let start = 3; start + chainLength - 1 <= 14; start += 1) {
        const core: Card[] = [];
        const excluded = new Set<number>();
        let ok = true;
        for (let r = start; r < start + chainLength; r += 1) {
          const triple = takeCards(groups, r, 3);
          if (!triple) {
            ok = false;
            break;
          }
          core.push(...triple);
          excluded.add(r);
        }
        if (!ok) continue;
        const wingsList = pickKDistinctPairs(groups, excluded, chainLength, Math.min(8, limit));
        for (const wings of wingsList) {
          if (pushVerified([...core, ...wings])) return results;
        }
      }
      return results;
    }
    case "four_two_singles": {
      for (const r of ranks) {
        const core = takeCards(groups, r, 4);
        if (!core) continue;
        const remaining = hand.filter((c) => c.rankValue !== r);
        const wingsList = pickKDistinctSingles(remaining, 2, Math.min(8, limit));
        for (const wings of wingsList) {
          if (pushVerified([...core, ...wings])) return results;
        }
      }
      return results;
    }
    case "four_two_pairs": {
      for (const r of ranks) {
        const core = takeCards(groups, r, 4);
        if (!core) continue;
        const wingsList = pickKDistinctPairs(groups, new Set([r]), 2, Math.min(8, limit));
        for (const wings of wingsList) {
          if (pushVerified([...core, ...wings])) return results;
        }
      }
      return results;
    }
    case "bomb": {
      for (const r of ranks) {
        const c = takeCards(groups, r, 4);
        if (c && pushVerified(c)) return results;
      }
      return results;
    }
    case "rocket": {
      const bj = takeCards(groups, 16, 1);
      const rj = takeCards(groups, 17, 1);
      if (bj && rj) pushVerified([...bj, ...rj]);
      return results;
    }
  }
}

/**
 * Fast exact check: does `hand` contain at least one legal play that beats `target` under `ctx`?
 */
export function hasAnyBeatingMove(
  hand: readonly Card[],
  target: Combo,
  ctx?: ComboRuleContext,
): boolean {
  if (hand.length === 0) return false;
  if (target.bombTier === 2) return false;

  const groups = groupByRank(hand, ctx?.lockedColor);
  if (groups.has(16) && groups.has(17)) return true;

  for (const [rank, list] of groups) {
    if (list.length >= 4) {
      const bombCombo: Combo = { kind: "bomb", mainRank: rank, length: 4, chainLength: 1, bombTier: 1 };
      if (canBeat(bombCombo, target, ctx)) return true;
    }
  }

  if (target.bombTier === 1) return false;

  const moves = generateSameKindMoves(hand, groups, target.kind, target.chainLength, target, 1, ctx);
  return moves.length > 0;
}

export interface GenerateMovesOptions {
  readonly maxMoves?: number;
  readonly ruleCtx?: ComboRuleContext;
}

export function generateLegalMoves(
  hand: readonly Card[],
  target: Combo | null,
  options?: GenerateMovesOptions,
): Card[][] {
  if (hand.length === 0) return [];
  const maxMoves = options?.maxMoves ?? 120;
  const ctx = options?.ruleCtx;
  const groups = groupByRank(hand, target ? ctx?.lockedColor : null);
  const results: Card[][] = [];

  const append = (moves: Card[][]): boolean => {
    for (const move of moves) {
      results.push(move);
      if (results.length >= maxMoves) return true;
    }
    return false;
  };

  if (target !== null) {
    if (target.bombTier === 2) return [];
    if (target.bombTier === 0) {
      if (append(generateSameKindMoves(hand, groups, target.kind, target.chainLength, target, maxMoves, ctx))) {
        return results;
      }
    }
    if (append(generateSameKindMoves(hand, groups, "bomb", 1, target, maxMoves - results.length, ctx))) {
      return results;
    }
    append(generateSameKindMoves(hand, groups, "rocket", 1, target, maxMoves - results.length, ctx));
    return results;
  }

  // Leading: enumerate combos across all 14 kinds
  const addKind = (kind: ComboKind, chainLength: number, cap: number): void => {
    if (results.length >= maxMoves) return;
    append(generateSameKindMoves(hand, groups, kind, chainLength, null, Math.min(cap, maxMoves - results.length), ctx));
  };

  const wholeCombo = analyzeCombo(hand, ctx);
  if (wholeCombo) {
    results.push(sortCardsAsc(hand));
  }

  addKind("single", 1, 20);
  addKind("pair", 1, 15);
  addKind("triple", 1, 10);
  addKind("triple_one", 1, 16);
  addKind("triple_pair", 1, 16);

  const maxStraightLen = ctx?.stepStraightOnly ? Math.min(6, hand.length) : Math.min(12, hand.length);
  for (let len = 5; len <= maxStraightLen; len += 1) {
    addKind("straight", len, 10);
  }
  for (let pairs = 3; pairs * 2 <= hand.length; pairs += 1) {
    addKind("double_straight", pairs, 8);
  }
  for (let triples = 2; triples * 3 <= hand.length; triples += 1) {
    addKind("airplane", triples, 6);
    if (triples * 4 <= hand.length) addKind("airplane_single", triples, 8);
    if (triples * 5 <= hand.length) addKind("airplane_pair", triples, 8);
  }
  if (hand.length >= 6) addKind("four_two_singles", 1, 6);
  if (hand.length >= 8) addKind("four_two_pairs", 1, 6);
  addKind("bomb", 1, 6);
  addKind("rocket", 1, 1);

  // Deduplicate exact card ID sets
  let deduped: Card[][] = [];
  const seen = new Set<string>();
  for (const move of results) {
    const key = move
      .map((c) => c.id)
      .sort()
      .join("|");
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(move);
    }
  }

  // Enforce Rachel mandatory cards on lead when present
  if (ctx?.mandatoryCardIds && ctx.mandatoryCardIds.length > 0) {
    const reqSet = new Set(ctx.mandatoryCardIds);
    const matching = deduped.filter((move) => {
      const moveSet = new Set(move.map((c) => c.id));
      for (const req of reqSet) {
        if (!moveSet.has(req)) return false;
      }
      return true;
    });
    if (matching.length > 0) {
      deduped = matching;
    } else {
      // Exact targeted search for a legal combo containing all mandatory cards
      const targeted = findMovesContainingAllCards(hand, ctx.mandatoryCardIds, ctx, 24);
      if (targeted.length > 0) deduped = targeted;
    }
  }

  // Apply soft lead constraints (with automatic anti-deadlock fallback if no alternative exists)
  if (ctx?.forbidSingleLead) {
    const nonSingles = deduped.filter((m) => m.length > 1);
    if (nonSingles.length > 0) deduped = nonSingles;
  }
  if (ctx?.forbiddenLeadKind) {
    const forbidden = ctx.forbiddenLeadKind;
    const alt = deduped.filter((m) => analyzeCombo(m, ctx)?.kind !== forbidden);
    if (alt.length > 0) deduped = alt;
  }

  return deduped;
}

/**
 * Checks/finds legal lead combos from `hand` that include ALL `requiredIds` (1..3 cards).
 * Used for Rachel's `rachel_pick` anti-deadlock validation and AI/UI helper.
 */
export function findMovesContainingAllCards(
  hand: readonly Card[],
  requiredIds: readonly string[],
  ctx?: ComboRuleContext,
  limit = 16,
): Card[][] {
  if (requiredIds.length === 0) return [];
  const reqSet = new Set(requiredIds);
  const reqCards = hand.filter((c) => reqSet.has(c.id));
  if (reqCards.length !== reqSet.size) return [];

  const found: Card[][] = [];
  const seen = new Set<string>();
  const pushIfValid = (cards: Card[]): boolean => {
    const combo = analyzeCombo(cards, ctx);
    if (!combo) return false;
    const key = cards
      .map((c) => c.id)
      .sort()
      .join("|");
    if (!seen.has(key)) {
      seen.add(key);
      found.push(cards);
    }
    return found.length >= limit;
  };

  // Direct check: required cards alone form a legal combo (always true for 1 card!)
  if (pushIfValid(reqCards)) return found;

  // Build targeted combos around required cards (pairs, triples, triple+wings, bombs, straights, double straights, four_two)
  const others = hand.filter((c) => !reqSet.has(c.id));
  const othersByRank = groupByRank(others);

  // Add 1..3 extra cards from matching ranks or small wings (covers pair, triple, triple_one, triple_pair, bomb)
  const reqRanks = new Set(reqCards.map((c) => c.rankValue));
  const sameRankExtras = others.filter((c) => reqRanks.has(c.rankValue));
  const nonSameExtras = sortCardsAsc(others.filter((c) => !reqRanks.has(c.rankValue)));

  // Try combining required cards with 1..3 same-rank cards
  const subSame: Card[][] = [[]];
  for (const c of sameRankExtras.slice(0, 8)) {
    const len = subSame.length;
    for (let i = 0; i < len; i += 1) {
      const next = [...subSame[i]!, c];
      if (reqCards.length + next.length <= 6) {
        subSame.push(next);
        if (pushIfValid([...reqCards, ...next])) return found;
      }
    }
  }

  // Try triple_one / triple_pair / four_two with 1..2 wing cards
  const wingCandidates = nonSameExtras.slice(0, 10);
  for (const extra of subSame) {
    const base = [...reqCards, ...extra];
    if (base.length > 6) continue;
    for (let i = 0; i < wingCandidates.length; i += 1) {
      const w1 = wingCandidates[i]!;
      if (pushIfValid([...base, w1])) return found;
      for (let j = i + 1; j < wingCandidates.length; j += 1) {
        const w2 = wingCandidates[j]!;
        if (pushIfValid([...base, w1, w2])) return found;
      }
    }
  }

  // Try straights (standard, step-2, or wild-5) containing all required cards
  const allNormal = reqCards.every((c) => c.rankValue <= 14);
  if (allNormal) {
    const reqRankCounts = new Map<number, number>();
    for (const c of reqCards) reqRankCounts.set(c.rankValue, (reqRankCounts.get(c.rankValue) ?? 0) + 1);
    const maxDup = Math.max(...reqRankCounts.values());

    if (maxDup === 1) {
      // Single straight
      for (let len = 5; len <= Math.min(12, hand.length); len += 1) {
        for (let start = 3; start + len - 1 <= 14; start += 1) {
          const seq: Card[] = [...reqCards];
          const usedRanks = new Set(reqCards.map((c) => c.rankValue));
          let ok = true;
          for (const rr of usedRanks) {
            if (rr < start || rr >= start + len) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
          for (let r = start; r < start + len; r += 1) {
            if (usedRanks.has(r)) continue;
            const c = othersByRank.get(r)?.[0];
            if (!c) {
              ok = false;
              break;
            }
            seq.push(c);
          }
          if (ok && pushIfValid(seq)) return found;
        }
      }
    }

    if (maxDup <= 2) {
      // Double straight
      for (let pairs = 3; pairs * 2 <= Math.min(16, hand.length); pairs += 1) {
        for (let start = 3; start + pairs - 1 <= 14; start += 1) {
          let ok = true;
          for (const rr of reqRankCounts.keys()) {
            if (rr < start || rr >= start + pairs) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
          const seq: Card[] = [...reqCards];
          for (let r = start; r < start + pairs; r += 1) {
            const need = 2 - (reqRankCounts.get(r) ?? 0);
            if (need <= 0) continue;
            const avail = othersByRank.get(r);
            if (!avail || avail.length < need) {
              ok = false;
              break;
            }
            seq.push(...avail.slice(0, need));
          }
          if (ok && pushIfValid(seq)) return found;
        }
      }
    }
  }

  return found;
}

export function formatComboLabel(combo: Combo): string {
  const rank = VALUE_TO_RANK_LABEL[combo.mainRank] ?? String(combo.mainRank);
  switch (combo.kind) {
    case "single":
      return `单张 ${rank}`;
    case "pair":
      return `对子 ${rank}`;
    case "triple":
      return `三张 ${rank}`;
    case "triple_one":
      return `三带一 ${rank}`;
    case "triple_pair":
      return `三带对 ${rank}`;
    case "straight":
      return `${combo.chainLength}连顺子（至${rank}）`;
    case "double_straight":
      return `${combo.chainLength}连对（至${rank}）`;
    case "airplane":
      return `${combo.chainLength}连飞机`;
    case "airplane_single":
      return `${combo.chainLength}连飞机带单`;
    case "airplane_pair":
      return `${combo.chainLength}连飞机带对`;
    case "four_two_singles":
      return `四带二单 ${rank}`;
    case "four_two_pairs":
      return `四带二对 ${rank}`;
    case "bomb":
      return `炸弹 ${rank}`;
    case "rocket":
      return "王炸";
  }
}
