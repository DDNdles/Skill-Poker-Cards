import { VALUE_TO_RANK_LABEL, sortCardsAsc } from "./cards.js";
import type { Card, Combo, ComboKind } from "./types.js";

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

export function analyzeCombo(cards: readonly Card[]): Combo | null {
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

  // Straight (5..12 cards, all single, no 2 or jokers)
  if (n >= 5 && n <= 12 && unique === n && isConsecutiveChainNo2OrJoker(ranks)) {
    const top = ranks[n - 1];
    if (top === undefined) return null;
    return { kind: "straight", mainRank: top, length: n, chainLength: n, bombTier: 0 };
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
      // Choose highest mainRank deterministically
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
          if (c === 4) hasQuadWing = true;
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

export function canBeat(candidate: Combo, target: Combo | null): boolean {
  if (target === null) return true;
  if (candidate.bombTier === 2) return true;
  if (target.bombTier === 2) return false;
  if (candidate.bombTier === 1) {
    if (target.bombTier === 0) return true;
    return candidate.mainRank > target.mainRank;
  }
  if (target.bombTier === 1) return false;
  return (
    candidate.kind === target.kind &&
    candidate.length === target.length &&
    candidate.chainLength === target.chainLength &&
    candidate.mainRank > target.mainRank
  );
}

function groupByRank(cards: readonly Card[]): Map<number, Card[]> {
  const groups = new Map<number, Card[]>();
  for (const card of sortCardsAsc(cards)) {
    const list = groups.get(card.rankValue);
    if (list) list.push(card);
    else groups.set(card.rankValue, [card]);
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

  // Prefer lower-rank single cards first (deduplicated by rank multiset)
  const results: Card[][] = [];
  const seenSig = new Set<string>();
  const sorted = sortCardsAsc(remaining);

  const chosen: Card[] = [];
  const rankUsage = new Map<number, number>();

  function dfs(start: number): void {
    if (results.length >= maxCombinations) return;
    if (chosen.length === k) {
      // Disallow carrying both jokers as wings and disallow 4-of-a-kind wing
      const hasBJ = (rankUsage.get(16) ?? 0) > 0;
      const hasRJ = (rankUsage.get(17) ?? 0) > 0;
      if (hasBJ && hasRJ) return;
      for (const c of rankUsage.values()) {
        if (c === 4) return;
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
      // Skip duplicate card of same rank at same recursion depth to keep branching tiny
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

/**
 * Fast exact check: does `hand` contain at least one legal play that beats `target`?
 * Used both for La Hire double-receive anti-deadlock validation and AI lookahead.
 */
export function hasAnyBeatingMove(hand: readonly Card[], target: Combo): boolean {
  if (hand.length === 0) return false;
  if (target.bombTier === 2) return false;

  const groups = groupByRank(hand);
  // Rocket beats anything except rocket
  if (groups.has(16) && groups.has(17)) return true;

  // Bombs beat any non-bomb or lower bomb
  const minBombRank = target.bombTier === 1 ? target.mainRank + 1 : 3;
  for (const [rank, list] of groups) {
    if (list.length === 4 && rank >= minBombRank) return true;
  }

  if (target.bombTier === 1) return false;

  // Same-kind non-bomb beating check
  const moves = generateSameKindMoves(hand, groups, target.kind, target.chainLength, target.mainRank, 1);
  return moves.length > 0;
}

function generateSameKindMoves(
  hand: readonly Card[],
  groups: ReadonlyMap<number, Card[]>,
  kind: ComboKind,
  chainLength: number,
  minMainRankExclusive: number,
  limit: number,
): Card[][] {
  const results: Card[][] = [];
  const ranks = [...groups.keys()].sort((a, b) => a - b);

  const pushVerified = (cards: Card[]): boolean => {
    const combo = analyzeCombo(cards);
    if (!combo || combo.kind !== kind || combo.chainLength !== chainLength || combo.mainRank <= minMainRankExclusive) {
      return false;
    }
    results.push(cards);
    return results.length >= limit;
  };

  switch (kind) {
    case "single": {
      for (const r of ranks) {
        if (r <= minMainRankExclusive) continue;
        const c = takeCards(groups, r, 1);
        if (c && pushVerified(c)) return results;
      }
      return results;
    }
    case "pair": {
      for (const r of ranks) {
        if (r <= minMainRankExclusive) continue;
        const c = takeCards(groups, r, 2);
        if (c && pushVerified(c)) return results;
      }
      return results;
    }
    case "triple": {
      for (const r of ranks) {
        if (r <= minMainRankExclusive) continue;
        const c = takeCards(groups, r, 3);
        if (c && pushVerified(c)) return results;
      }
      return results;
    }
    case "triple_one": {
      for (const r of ranks) {
        if (r <= minMainRankExclusive) continue;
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
        if (r <= minMainRankExclusive) continue;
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
      const startMin = Math.max(3, minMainRankExclusive - chainLength + 2);
      for (let start = startMin; start + chainLength - 1 <= 14; start += 1) {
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
      return results;
    }
    case "double_straight": {
      const startMin = Math.max(3, minMainRankExclusive - chainLength + 2);
      for (let start = startMin; start + chainLength - 1 <= 14; start += 1) {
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
      const startMin = Math.max(3, minMainRankExclusive - chainLength + 2);
      for (let start = startMin; start + chainLength - 1 <= 14; start += 1) {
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
      const startMin = Math.max(3, minMainRankExclusive - chainLength + 2);
      for (let start = startMin; start + chainLength - 1 <= 14; start += 1) {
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
      const startMin = Math.max(3, minMainRankExclusive - chainLength + 2);
      for (let start = startMin; start + chainLength - 1 <= 14; start += 1) {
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
        if (r <= minMainRankExclusive) continue;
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
        if (r <= minMainRankExclusive) continue;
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
        if (r <= minMainRankExclusive) continue;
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

export interface GenerateMovesOptions {
  readonly maxMoves?: number;
}

export function generateLegalMoves(
  hand: readonly Card[],
  target: Combo | null,
  options?: GenerateMovesOptions,
): Card[][] {
  if (hand.length === 0) return [];
  const maxMoves = options?.maxMoves ?? 120;
  const groups = groupByRank(hand);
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
      if (append(generateSameKindMoves(hand, groups, target.kind, target.chainLength, target.mainRank, maxMoves))) {
        return results;
      }
    }
    const minBombRank = target.bombTier === 1 ? target.mainRank : 2;
    if (append(generateSameKindMoves(hand, groups, "bomb", 1, minBombRank, maxMoves - results.length))) {
      return results;
    }
    append(generateSameKindMoves(hand, groups, "rocket", 1, 0, maxMoves - results.length));
    return results;
  }

  // Leading: enumerate combos across all 14 kinds (most impactful multi-card shapes first + singles)
  const addKind = (kind: ComboKind, chainLength: number, cap: number): void => {
    if (results.length >= maxMoves) return;
    append(generateSameKindMoves(hand, groups, kind, chainLength, 2, Math.min(cap, maxMoves - results.length)));
  };

  // Check if entire hand itself is one valid combo first!
  const wholeCombo = analyzeCombo(hand);
  if (wholeCombo) {
    results.push(sortCardsAsc(hand));
  }

  addKind("single", 1, 20);
  addKind("pair", 1, 15);
  addKind("triple", 1, 10);
  addKind("triple_one", 1, 16);
  addKind("triple_pair", 1, 16);

  for (let len = 5; len <= Math.min(12, hand.length); len += 1) {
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
  const deduped: Card[][] = [];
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
  return deduped;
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
