import { analyzeCombo, type ComboRuleContext } from "./combos.js";
import type { CaesarCutPreview, Card, CardId, Combo } from "./types.js";

/**
 * Pure preview helper used both by the authoritative reducer and the client UI
 * to verify whether cutting `removeIds` from `tableCards` produces a legal remaining combo.
 */
export function previewCaesarCut(
  tableCards: readonly Card[],
  removeIds: readonly CardId[],
  maxRemovable?: number,
  ctx?: ComboRuleContext,
): CaesarCutPreview {
  if (tableCards.length < 2) {
    return {
      legal: false,
      remainingCards: tableCards.slice(),
      remainingCombo: analyzeCombo(tableCards, ctx),
      reason: "TABLE_TOO_SMALL",
      message: "桌牌不足两张，无法削牌",
    };
  }

  if (removeIds.length === 0) {
    return {
      legal: false,
      remainingCards: tableCards.slice(),
      remainingCombo: analyzeCombo(tableCards, ctx),
      reason: "EMPTY_SELECTION",
      message: "请至少点选 1 张待削桌牌",
    };
  }

  const removeSet = new Set<string>();
  const tableIdSet = new Set<string>(tableCards.map((c) => c.id));
  for (const id of removeIds) {
    if (removeSet.has(id)) {
      return {
        legal: false,
        remainingCards: tableCards.slice(),
        remainingCombo: analyzeCombo(tableCards, ctx),
        reason: "DUPLICATE_REMOVE_ID",
        message: "包含重复选择的桌牌",
      };
    }
    if (!tableIdSet.has(id)) {
      return {
        legal: false,
        remainingCards: tableCards.slice(),
        remainingCombo: analyzeCombo(tableCards, ctx),
        reason: "CARD_NOT_ON_TABLE",
        message: "所选牌不在当前桌面上",
      };
    }
    removeSet.add(id);
  }

  const allowedMax = Math.min(3, maxRemovable ?? 3, tableCards.length - 1);
  if (removeIds.length > allowedMax) {
    return {
      legal: false,
      remainingCards: tableCards.slice(),
      remainingCombo: analyzeCombo(tableCards, ctx),
      reason: "EXCEEDS_MAX_REMOVABLE",
      message: `本次最多只能削去 ${allowedMax} 张，且至少保留 1 张`,
    };
  }

  const remainingCards = tableCards.filter((card) => !removeSet.has(card.id));
  const remainingCombo = analyzeCombo(remainingCards, ctx);

  if (!remainingCombo) {
    return {
      legal: false,
      remainingCards,
      remainingCombo: null,
      reason: "INVALID_REMAINING_COMBO",
      message: "剩余桌牌不构成合法斗地主牌型",
    };
  }

  return {
    legal: true,
    remainingCards,
    remainingCombo,
  };
}

export interface LegalCaesarCutOption {
  readonly removeIds: readonly CardId[];
  readonly remainingCards: readonly Card[];
  readonly remainingCombo: Combo;
}

/**
 * Enumerates distinct legal Caesar cuts (deduplicated by rank multiset) up to `maxRemovable`.
 * Guaranteed fast even on 20-card combos because max removal size <= 3.
 */
export function findLegalCaesarCuts(
  tableCards: readonly Card[],
  maxRemovable: number,
  maxResults = 64,
  ctx?: ComboRuleContext,
): LegalCaesarCutOption[] {
  const limit = Math.min(3, maxRemovable, tableCards.length - 1);
  if (tableCards.length < 2 || limit < 1) return [];

  // Group indices by rank so we avoid redundant same-rank suit permutations
  const rankBuckets = new Map<number, Card[]>();
  for (const card of tableCards) {
    const bucket = rankBuckets.get(card.rankValue);
    if (bucket) bucket.push(card);
    else rankBuckets.set(card.rankValue, [card]);
  }
  const ranks = [...rankBuckets.keys()].sort((a, b) => a - b);

  const results: LegalCaesarCutOption[] = [];
  const chosenCounts = new Map<number, number>();

  function dfs(rankIdx: number, remainingToPick: number): void {
    if (results.length >= maxResults) return;
    if (remainingToPick === 0) {
      const removeIds: CardId[] = [];
      for (const [r, count] of chosenCounts) {
        const bucket = rankBuckets.get(r);
        if (!bucket) continue;
        for (let i = 0; i < count; i += 1) {
          const card = bucket[i];
          if (card) removeIds.push(card.id);
        }
      }
      const preview = previewCaesarCut(tableCards, removeIds, limit, ctx);
      if (preview.legal && preview.remainingCombo) {
        results.push({
          removeIds,
          remainingCards: preview.remainingCards,
          remainingCombo: preview.remainingCombo,
        });
      }
      return;
    }

    if (rankIdx >= ranks.length) return;
    const rank = ranks[rankIdx];
    if (rank === undefined) return;
    const bucket = rankBuckets.get(rank);
    const maxForRank = Math.min(remainingToPick, bucket?.length ?? 0);

    for (let take = 0; take <= maxForRank; take += 1) {
      if (take > 0) chosenCounts.set(rank, take);
      else chosenCounts.delete(rank);
      dfs(rankIdx + 1, remainingToPick - take);
      if (results.length >= maxResults) break;
    }
    chosenCounts.delete(rank);
  }

  for (let size = 1; size <= limit; size += 1) {
    dfs(0, size);
    if (results.length >= maxResults) break;
  }

  return results;
}

export function hasAnyLegalCaesarCut(
  tableCards: readonly Card[],
  maxRemovable: number,
  ctx?: ComboRuleContext,
): boolean {
  return findLegalCaesarCuts(tableCards, maxRemovable, 1, ctx).length > 0;
}
