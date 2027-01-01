import {
  SUIT_TO_UNO_COLOR,
  UNO_COLOR_LABEL_ZH,
  UNO_COLOR_TO_SUIT,
  sortCardsAsc,
} from "./cards.js";
import {
  analyzeCombo,
  canBeat,
  checkTableRuleConstraints,
  effectiveCompareRank,
  generateLegalMoves,
  type ComboRuleContext,
} from "./combos.js";
import type {
  Card,
  Combo,
  ComboKind,
  UnoActionKind,
  UnoColor,
  UnoTableState,
} from "./types.js";

export type ConcreteUnoColor = Exclude<UnoColor, "wild">;

export function isUnoActionCard(card: Card): boolean {
  return card.unoAction !== undefined;
}

export function isPureUnoCards(cards: readonly Card[]): boolean {
  return cards.length > 0 && cards.every((c) => Boolean(c.isUno));
}

export function isPureUnoNumberCards(cards: readonly Card[]): boolean {
  return cards.length > 0 && cards.every((c) => Boolean(c.isUno) && c.unoAction === undefined);
}

export function isSingleUnoActionCard(cards: readonly Card[]): boolean {
  return cards.length === 1 && cards[0]?.unoAction !== undefined;
}

export function hasAnyNonUnoCard(cards: readonly Card[]): boolean {
  return cards.some((c) => !c.isUno);
}

export function getCardUnoColor(card: Card): ConcreteUnoColor | null {
  if (card.unoColor === "wild") return null;
  if (card.unoColor) return card.unoColor;
  if (card.suit === "JOKER") return null;
  return SUIT_TO_UNO_COLOR[card.suit];
}

const UNO_COLOR_ORDER: readonly ConcreteUnoColor[] = ["red", "yellow", "blue", "green"];

/**
 * Picks the most abundant concrete UNO color / suit in `hand` (used by AI and as a fallback
 * when a Black +4 card is played without an explicit `unoChosenColor`).
 */
export function pickPreferredUnoColorForHand(hand: readonly Card[]): ConcreteUnoColor {
  const counts: Record<ConcreteUnoColor, number> = {
    red: 0,
    yellow: 0,
    blue: 0,
    green: 0,
  };
  for (const card of hand) {
    const col = getCardUnoColor(card);
    if (!col) continue;
    // Slightly weight UNO cards higher since they can be played on pure-UNO track too
    counts[col] += card.isUno ? 1.15 : 1;
  }
  let best: ConcreteUnoColor = "red";
  let bestScore = -1;
  for (const col of UNO_COLOR_ORDER) {
    if (counts[col] > bestScore) {
      bestScore = counts[col];
      best = col;
    }
  }
  return best;
}

export function getCardUnoNumber(card: Card): number | null {
  if (card.unoAction !== undefined) return null;
  if (card.unoNumber !== undefined) return card.unoNumber;
  switch (card.rank) {
    case "A":
      return 1;
    case "2":
      return 2;
    case "3":
      return 3;
    case "4":
      return 4;
    case "5":
      return 5;
    case "6":
      return 6;
    case "7":
      return 7;
    case "8":
      return 8;
    case "9":
      return 9;
    default:
      return null;
  }
}

/**
 * Returns the distinct UNO anchor color(s) of the highest-rank card(s) in `cards`.
 * If the highest card is a Joker (or wild +4), returns [] so colored UNO action cards cannot match it.
 */
export function getHighestCardsAnchorColors(
  cards: readonly Card[],
  revolutionActive = false,
): ConcreteUnoColor[] {
  if (cards.length === 0) return [];
  if (cards.length === 1 && cards[0]!.unoAction !== undefined) {
    const col = getCardUnoColor(cards[0]!);
    return col ? [col] : [];
  }

  let bestEff = -Infinity;
  for (const c of cards) {
    if (c.unoAction !== undefined) continue;
    const eff = effectiveCompareRank(c.rankValue, revolutionActive);
    if (eff > bestEff) bestEff = eff;
  }
  if (!Number.isFinite(bestEff)) return [];

  const colorSet = new Set<ConcreteUnoColor>();
  for (const c of cards) {
    if (c.unoAction !== undefined) continue;
    if (effectiveCompareRank(c.rankValue, revolutionActive) !== bestEff) continue;
    const col = getCardUnoColor(c);
    if (col) colorSet.add(col);
  }
  return [...colorSet];
}

export function doesUnoNumberMatchTargetCard(unoCard: Card, targetCard: Card): boolean {
  if (!unoCard.isUno || unoCard.unoAction !== undefined) return false;
  // Jokers & wild +4 have neither suit color nor 1-9 number
  if (targetCard.suit === "JOKER" || targetCard.unoColor === "wild") return false;
  const uColor = getCardUnoColor(unoCard);
  const tColor = getCardUnoColor(targetCard);
  if (uColor !== null && tColor !== null && uColor === tColor) return true;
  const uNum = getCardUnoNumber(unoCard);
  const tNum = getCardUnoNumber(targetCard);
  return uNum !== null && tNum !== null && uNum === tNum;
}

/**
 * Rule 1.B: Exact 1-to-1 bijection (Kuhn bipartite perfect matching) between `playedCards`
 * (all pure UNO number cards) and `tableCards`, where each matched pair shares either color or number.
 */
export function canMatchPureUnoCards(
  playedCards: readonly Card[],
  tableCards: readonly Card[],
): boolean {
  const n = playedCards.length;
  if (n === 0 || n !== tableCards.length) return false;
  if (!isPureUnoNumberCards(playedCards)) return false;

  const adj: number[][] = [];
  for (let i = 0; i < n; i += 1) {
    const edges: number[] = [];
    const u = playedCards[i]!;
    for (let j = 0; j < n; j += 1) {
      if (doesUnoNumberMatchTargetCard(u, tableCards[j]!)) {
        edges.push(j);
      }
    }
    if (edges.length === 0) return false;
    adj.push(edges);
  }

  const matchRight = new Int32Array(n).fill(-1);
  const dfs = (u: number, visited: Uint8Array): boolean => {
    for (const v of adj[u]!) {
      if (visited[v]) continue;
      visited[v] = 1;
      if (matchRight[v] === -1 || dfs(matchRight[v]!, visited)) {
        matchRight[v] = u;
        return true;
      }
    }
    return false;
  };

  for (let u = 0; u < n; u += 1) {
    const visited = new Uint8Array(n);
    if (!dfs(u, visited)) return false;
  }
  return true;
}

const EXTRACT_KIND_WEIGHT: Readonly<Record<ComboKind, number>> = {
  rocket: 90,
  bomb: 80,
  airplane_pair: 73,
  airplane_single: 72,
  airplane: 71,
  four_two_pairs: 62,
  four_two_singles: 61,
  double_straight: 50,
  straight: 40,
  triple_pair: 33,
  triple_one: 32,
  triple: 31,
  pair: 20,
  single: 10,
};

function isBetterExtractedCombo(candidate: Combo, current: Combo | null, rev: boolean): boolean {
  if (!current) return true;
  const wc = EXTRACT_KIND_WEIGHT[candidate.kind];
  const wb = EXTRACT_KIND_WEIGHT[current.kind];
  if (wc !== wb) return wc > wb;
  if (candidate.chainLength !== current.chainLength) return candidate.chainLength > current.chainLength;
  if (candidate.length !== current.length) return candidate.length > current.length;
  return effectiveCompareRank(candidate.mainRank, rev) > effectiveCompareRank(current.mainRank, rev);
}

/**
 * Extracts the highest-weight legal Dou Dizhu combo from a non-standard pure-UNO multi-card hand
 * according to strict priority:
 *   炸弹 > 飞机 > 四带 > 连对 > 顺子 > 三带 > 对子 > 单牌
 * Within the same category, longer chain / higher rank wins.
 */
export function extractHighestWeightCombo(
  cards: readonly Card[],
  ctx?: ComboRuleContext,
): Combo | null {
  const numericCards = cards.filter((c) => c.unoAction === undefined);
  if (numericCards.length === 0) return null;

  const exact = analyzeCombo(numericCards, ctx);
  if (exact) return exact;

  const rev = ctx?.revolutionActive ?? false;
  const counts = new Map<number, number>();
  for (const c of numericCards) {
    counts.set(c.rankValue, (counts.get(c.rankValue) ?? 0) + 1);
  }

  let best: Combo | null = null;
  const consider = (combo: Combo): void => {
    if (isBetterExtractedCombo(combo, best, rev)) {
      best = combo;
    }
  };

  // 0. Rocket (if Jokers ever present)
  if ((counts.get(16) ?? 0) > 0 && (counts.get(17) ?? 0) > 0) {
    consider({ kind: "rocket", mainRank: 17, length: 2, chainLength: 1, bombTier: 2 });
  }

  // 1. Bomb (any 4-of-a-kind)
  for (const [r, cnt] of counts) {
    if (cnt >= 4) {
      consider({ kind: "bomb", mainRank: r, length: 4, chainLength: 1, bombTier: 1 });
    }
  }
  if (best) return best;

  // 2. Airplane (pair wings > single wings > pure), supports David step-2 when ctx.allowStep2Chains
  const steps = ctx?.allowStep2Chains ? [1, 2] : [1];
  for (const step of steps) {
    for (let start = 3; start <= 14; start += 1) {
      let run = 0;
      while (start + run * step <= 14 && (counts.get(start + run * step) ?? 0) >= 3) {
        run += 1;
        if (run >= 2) {
          const top = start + (run - 1) * step;
          const chainSet = new Set<number>();
          for (let i = 0; i < run; i += 1) chainSet.add(start + i * step);

          let remSingles = 0;
          let remPairs = 0;
          let hasDoubleJokerRem = false;
          let remBJ = 0;
          let remRJ = 0;
          for (const [r, cnt] of counts) {
            const left = chainSet.has(r) ? cnt - 3 : cnt;
            if (left <= 0) continue;
            remSingles += left;
            if (!chainSet.has(r) && left >= 2) remPairs += 1;
            if (r === 16) remBJ += left;
            if (r === 17) remRJ += left;
          }
          if (remBJ > 0 && remRJ > 0) hasDoubleJokerRem = true;

          if (remPairs >= run) {
            consider({
              kind: "airplane_pair",
              mainRank: top,
              length: run * 5,
              chainLength: run,
              bombTier: 0,
            });
          }
          if (remSingles >= run && !(hasDoubleJokerRem && remSingles === run)) {
            consider({
              kind: "airplane_single",
              mainRank: top,
              length: run * 4,
              chainLength: run,
              bombTier: 0,
            });
          }
          consider({
            kind: "airplane",
            mainRank: top,
            length: run * 3,
            chainLength: run,
            bombTier: 0,
          });
        }
      }
    }
  }
  if (best) return best;

  // 3. Double straight (>=3 pairs normally, >=2 with Charles decree)
  const minPairs = ctx?.allowTwoPairChain ? 2 : 3;
  for (const step of steps) {
    for (let start = 3; start <= 14; start += 1) {
      let run = 0;
      while (start + run * step <= 14 && (counts.get(start + run * step) ?? 0) >= 2) {
        run += 1;
        if (run >= minPairs) {
          const top = start + (run - 1) * step;
          consider({
            kind: "double_straight",
            mainRank: top,
            length: run * 2,
            chainLength: run,
            bombTier: 0,
          });
        }
      }
    }
  }
  if (best) return best;

  // 4. Straight (>=5 normally, >=4 and up to 2 with Charles decree)
  const minStraight = ctx?.allowShortStraight ? 4 : 5;
  const maxStraightRank = ctx?.allowShortStraight ? 15 : 14;
  for (const step of steps) {
    for (let start = 3; start <= maxStraightRank; start += 1) {
      let run = 0;
      while (
        start + run * step <= maxStraightRank &&
        (counts.get(start + run * step) ?? 0) >= 1
      ) {
        run += 1;
        if (run >= minStraight) {
          const top = start + (run - 1) * step;
          consider({
            kind: "straight",
            mainRank: top,
            length: run,
            chainLength: run,
            bombTier: 0,
          });
        }
      }
    }
  }
  if (best) return best;

  // 5. Triple (triple_pair > triple_one > triple)
  for (const [r, cnt] of counts) {
    if (cnt < 3) continue;
    let hasOtherPair = false;
    let hasOtherSingle = false;
    for (const [or, oc] of counts) {
      if (or === r) continue;
      if (oc >= 2) hasOtherPair = true;
      if (oc >= 1) hasOtherSingle = true;
    }
    if (hasOtherPair) {
      consider({ kind: "triple_pair", mainRank: r, length: 5, chainLength: 1, bombTier: 0 });
    } else if (hasOtherSingle) {
      consider({ kind: "triple_one", mainRank: r, length: 4, chainLength: 1, bombTier: 0 });
    } else {
      consider({ kind: "triple", mainRank: r, length: 3, chainLength: 1, bombTier: 0 });
    }
  }
  if (best) return best;

  // 6. Pair
  for (const [r, cnt] of counts) {
    if (cnt >= 2) {
      consider({ kind: "pair", mainRank: r, length: 2, chainLength: 1, bombTier: 0 });
    }
  }
  if (best) return best;

  // 7. Single
  for (const r of counts.keys()) {
    consider({ kind: "single", mainRank: r, length: 1, chainLength: 1, bombTier: 0 });
  }
  return best;
}

export function findBombsAndRockets(hand: readonly Card[]): Card[][] {
  const results: Card[][] = [];
  const groups = new Map<number, Card[]>();
  for (const c of sortCardsAsc(hand)) {
    if (c.unoAction !== undefined) continue;
    const list = groups.get(c.rankValue);
    if (list) list.push(c);
    else groups.set(c.rankValue, [c]);
  }
  for (const [rank, list] of groups) {
    if (rank <= 15 && list.length >= 4) {
      results.push(list.slice(0, 4));
    }
  }
  const bj = groups.get(16)?.[0];
  const rj = groups.get(17)?.[0];
  if (bj && rj) {
    results.push([bj, rj]);
  }
  return results;
}

export function hasAnyBombOrRocket(hand: readonly Card[]): boolean {
  return findBombsAndRockets(hand).length > 0;
}

export interface UnoPlayValidationContext {
  readonly tableCards: readonly Card[];
  readonly tableCombo: Combo | null;
  readonly beatTarget: Combo | null;
  readonly unoState: UnoTableState;
  readonly ruleCtx?: ComboRuleContext;
}

export type UnoPlayClassification =
  | {
      readonly ok: true;
      readonly mode: "uno_action";
      readonly action: UnoActionKind;
      readonly card: Card;
    }
  | {
      readonly ok: true;
      readonly mode: "uno_pure";
      readonly combo: Combo;
      readonly extracted: boolean;
    }
  | {
      readonly ok: true;
      readonly mode: "ddz";
      readonly combo: Combo;
      readonly cancelsReverse?: boolean;
      readonly passesPenaltyBomb?: boolean;
    }
  | {
      readonly ok: false;
      readonly code: string;
      readonly message: string;
    };

export function isUnoTableEmpty(
  tableCards: readonly Card[],
  tableCombo: Combo | null,
  unoState: UnoTableState | null,
): boolean {
  return (
    tableCards.length === 0 &&
    tableCombo === null &&
    (!unoState || (unoState.pendingDraw === 0 && unoState.tableActionCard === null))
  );
}

/**
 * Authoritative validator for playing `effectivePlayedCards` under UNO mode rules.
 * Handles:
 * 1) Active +2/+4 draw chain (stack +2/+4, or Bomb/Rocket to forward-pass the penalty)
 * 2) Active bomb-pass penalty chain (only bigger Bomb / Rocket)
 * 3) Standing Skip / Reverse colored action card ("不炸就按照花色来", Bomb cancels Reverse)
 * 4) Free lead (single UNO / legal DDZ combo / UNO action)
 * 5) Normal following:
 *    - UNO action card (colored matches highest-card anchor color; +4 matches any non-bomb)
 *    - Pure UNO number cards (1-to-1 bijection by color or number, plus automatic 4-bomb recognition)
 *    - Pure Poker or Poker + UNO mixed (standard DDZ track beating tableCombo / extracted combo)
 */
export function validateUnoPlay(
  effectivePlayedCards: readonly Card[],
  ctx: UnoPlayValidationContext,
): UnoPlayClassification {
  if (effectivePlayedCards.length === 0) {
    return { ok: false, code: "EMPTY_PLAY", message: "请选择要打出的牌" };
  }

  const { tableCards, tableCombo, beatTarget, unoState, ruleCtx } = ctx;
  const rev = ruleCtx?.revolutionActive ?? false;

  if (ruleCtx?.mandatoryCardIds && ruleCtx.mandatoryCardIds.length > 0) {
    const idSet = new Set(effectivePlayedCards.map((c) => c.id));
    for (const reqId of ruleCtx.mandatoryCardIds) {
      if (!idSet.has(reqId)) {
        return {
          ok: false,
          code: "RACHEL_MUST_PLAY_PICKED",
          message: "♦Q 剪纸拼贴拿走的牌必须在本手全部打出",
        };
      }
    }
  }

  const hasActionCard = effectivePlayedCards.some((c) => c.unoAction !== undefined);

  if (hasActionCard && effectivePlayedCards.length > 1) {
    return { ok: false, code: "UNO_ACTION_SINGLE_ONLY", message: "UNO 功能牌只能单张打出" };
  }

  // ---------- 1. Active +2/+4 or Bomb-Pass Penalty Chain ----------
  if (unoState.pendingDraw > 0) {
    if (unoState.pendingDrawKind === "bomb") {
      if (hasActionCard) {
        return {
          ok: false,
          code: "BOMB_PENALTY_REQUIRES_BOMB",
          message: `当前为炸弹传牌（+${unoState.pendingDraw}），只能用更大的炸弹或王炸接力`,
        };
      }
      const combo = analyzeCombo(effectivePlayedCards, ruleCtx);
      if (!combo || combo.bombTier < 1) {
        return {
          ok: false,
          code: "BOMB_PENALTY_REQUIRES_BOMB",
          message: `当前为炸弹传牌（+${unoState.pendingDraw}），只能用更大的炸弹或王炸接力`,
        };
      }
      if (!canBeat(combo, beatTarget ?? tableCombo, ruleCtx)) {
        return {
          ok: false,
          code: "CANNOT_BEAT",
          message: "必须出比桌面上更大的炸弹或王炸才能继续传牌",
        };
      }
      return { ok: true, mode: "ddz", combo, passesPenaltyBomb: true };
    }

    // Active +2 / +4 chain: MUST stack +2/+4 or drop a Bomb/Rocket; Skip & Reverse are forbidden!
    if (hasActionCard) {
      const card = effectivePlayedCards[0]!;
      const action = card.unoAction!;
      if (action === "skip" || action === "reverse") {
        return {
          ok: false,
          code: "UNO_PENALTY_NO_SKIP_REVERSE",
          message: `面临 +${unoState.pendingDraw} 惩罚时不能出${action === "skip" ? "跳过" : "反转"}，只能叠加 +2/+4 或出炸弹`,
        };
      }
      if (unoState.pendingDrawKind === "draw4" && action === "draw2") {
        return {
          ok: false,
          code: "UNO_DRAW4_ONLY_DRAW4_OR_BOMB",
          message: "+4 惩罚只能叠加 +4 或用炸弹传递",
        };
      }
      return { ok: true, mode: "uno_action", action, card };
    }

    const combo = analyzeCombo(effectivePlayedCards, ruleCtx);
    if (combo && combo.bombTier >= 1) {
      return { ok: true, mode: "ddz", combo, passesPenaltyBomb: true };
    }
    return {
      ok: false,
      code: "UNO_MUST_RESPOND_PENALTY",
      message: `当前累计 +${unoState.pendingDraw} 惩罚，请叠加 +2/+4、出炸弹传给下家，或点过牌领罚`,
    };
  }

  // ---------- 2. Free Lead (Empty Table) ----------
  const isEmpty = isUnoTableEmpty(tableCards, tableCombo, unoState);
  if (isEmpty) {
    if (hasActionCard) {
      const card = effectivePlayedCards[0]!;
      return { ok: true, mode: "uno_action", action: card.unoAction!, card };
    }
    const combo = analyzeCombo(effectivePlayedCards, ruleCtx);
    if (!combo) {
      return { ok: false, code: "INVALID_COMBO", message: "先手出牌必须为单张或合法斗地主牌型" };
    }
    if (isPureUnoNumberCards(effectivePlayedCards) && combo.bombTier === 0) {
      return { ok: true, mode: "uno_pure", combo, extracted: false };
    }
    return { ok: true, mode: "ddz", combo };
  }

  // ---------- 3. Following a Standing Colored Action Card (Skip / Reverse) ----------
  if (unoState.tableActionCard !== null && unoState.tableActionColor !== null) {
    const reqColor = unoState.tableActionColor;
    const reqSuit = UNO_COLOR_TO_SUIT[reqColor];
    const colorZh = UNO_COLOR_LABEL_ZH[reqColor];

    if (hasActionCard) {
      const card = effectivePlayedCards[0]!;
      const action = card.unoAction!;
      if (action === "draw4") {
        return { ok: true, mode: "uno_action", action, card };
      }
      if (card.unoColor === reqColor || action === unoState.tableActionCard) {
        return { ok: true, mode: "uno_action", action, card };
      }
      return {
        ok: false,
        code: "UNO_COLOR_MISMATCH",
        message: `需出${colorZh}色牌、同功能牌、+4 或炸弹`,
      };
    }

    // Bomb / Rocket always beats (and cancels a fresh Reverse!)
    const combo = analyzeCombo(effectivePlayedCards, ruleCtx);
    if (combo && combo.bombTier >= 1) {
      return {
        ok: true,
        mode: "ddz",
        combo,
        cancelsReverse: unoState.tableActionCard === "reverse" && unoState.reverseCancellable,
      };
    }

    // Non-bomb follow: "不炸就按照花色来" -> single card matching color/suit!
    if (effectivePlayedCards.length === 1) {
      const card = effectivePlayedCards[0]!;
      if (card.isUno) {
        if (card.unoColor === reqColor && combo) {
          const constraint = checkTableRuleConstraints(effectivePlayedCards, combo, false, ruleCtx);
          if (!constraint.ok) {
            return { ok: false, code: constraint.code, message: constraint.message };
          }
          return { ok: true, mode: "uno_pure", combo, extracted: false };
        }
        return {
          ok: false,
          code: "UNO_COLOR_MISMATCH",
          message:
            unoState.tableActionCard === "draw4"
              ? `黑 +4 已指定${colorZh}色花色：请出${colorZh}色单牌、${colorZh}色功能牌、+4 或炸弹`
              : unoState.tableActionCard === "draw2"
                ? `须接上一个 +2 的${colorZh}色花色：请出${colorZh}色单牌、${colorZh}色功能牌、+2/+4 或炸弹`
                : `不炸需按花色接牌：请出${colorZh}色 UNO 牌、对应花色扑克单牌或炸弹`,
        };
      }
      if (card.suit === reqSuit && combo) {
        const constraint = checkTableRuleConstraints(effectivePlayedCards, combo, false, ruleCtx);
        if (!constraint.ok) {
          return { ok: false, code: constraint.code, message: constraint.message };
        }
        return { ok: true, mode: "ddz", combo };
      }
      return {
        ok: false,
        code: "UNO_COLOR_MISMATCH",
        message:
          unoState.tableActionCard === "draw4"
            ? `黑 +4 已指定${colorZh}色花色：请出${colorZh}色（对应花色）单牌、+4 或炸弹`
            : unoState.tableActionCard === "draw2"
              ? `须接上一个 +2 的${colorZh}色花色：请出${colorZh}色（对应花色）单牌、+2/+4 或炸弹`
              : `不炸需按花色接牌：请出${colorZh}色（对应花色）单牌、+4 或炸弹`,
      };
    }

    return {
      ok: false,
      code: "UNO_COLOR_MISMATCH",
      message:
        unoState.tableActionCard === "draw4"
          ? `黑 +4 已指定${colorZh}色花色：只能出${colorZh}色单牌、${colorZh}色功能牌、+4 或炸弹`
          : unoState.tableActionCard === "draw2"
            ? `须接上一个 +2 的${colorZh}色花色：只能出${colorZh}色单牌、${colorZh}色功能牌、+2/+4 或炸弹`
            : `接功能牌只能出${colorZh}色单牌、同功能牌、+4 或炸弹`,
    };
  }

  // ---------- 4. Following Normal / Extracted Table Play ----------
  const target = beatTarget ?? tableCombo;
  const tableIsBomb = (target?.bombTier ?? 0) >= 1;

  // 4a. Playing a UNO Action Card (+2 / +4 / Skip / Reverse)
  if (hasActionCard) {
    if (tableIsBomb) {
      return {
        ok: false,
        code: "UNO_ACTION_CANNOT_BEAT_BOMB",
        message: "炸弹/王炸只能用更大的炸弹或王炸压制",
      };
    }
    const card = effectivePlayedCards[0]!;
    const action = card.unoAction!;
    if (action === "draw4") {
      return { ok: true, mode: "uno_action", action, card };
    }
    const anchorColors = getHighestCardsAnchorColors(tableCards, rev);
    if (anchorColors.length === 0) {
      return {
        ok: false,
        code: "UNO_COLOR_MISMATCH",
        message: "桌牌最大牌为大小王（无花色），彩色 UNO 功能牌无法接",
      };
    }
    if (card.unoColor && card.unoColor !== "wild" && anchorColors.includes(card.unoColor)) {
      return { ok: true, mode: "uno_action", action, card };
    }
    const allowedText = anchorColors.map((c) => UNO_COLOR_LABEL_ZH[c]).join("/");
    return {
      ok: false,
      code: "UNO_COLOR_MISMATCH",
      message: `彩色功能牌须匹配上家最大牌颜色（${allowedText}色）`,
    };
  }

  // 4b. Check Bomb / Rocket first (valid regardless of pure-UNO, mixed, or pure-poker!)
  const ddzCombo = analyzeCombo(effectivePlayedCards, ruleCtx);
  if (ddzCombo && ddzCombo.bombTier >= 1) {
    if (!canBeat(ddzCombo, target, ruleCtx)) {
      return { ok: false, code: "CANNOT_BEAT", message: "炸弹点数必须大于桌上炸弹" };
    }
    return { ok: true, mode: "ddz", combo: ddzCombo };
  }

  if (tableIsBomb) {
    return { ok: false, code: "CANNOT_BEAT", message: "炸弹/王炸只能用更大的炸弹或王炸压制" };
  }

  // 4c. Pure UNO Number Cards -> MUST follow UNO Track (Rule 1.B: exact 1-to-1 color/number match)
  if (isPureUnoNumberCards(effectivePlayedCards)) {
    if (canMatchPureUnoCards(effectivePlayedCards, tableCards)) {
      const exactCombo = ddzCombo;
      const extractedCombo = exactCombo ?? extractHighestWeightCombo(effectivePlayedCards, ruleCtx);
      if (!extractedCombo) {
        return { ok: false, code: "INVALID_COMBO", message: "无法解析牌型" };
      }
      const constraint = checkTableRuleConstraints(effectivePlayedCards, extractedCombo, false, ruleCtx);
      if (!constraint.ok) {
        return { ok: false, code: constraint.code, message: constraint.message };
      }
      return {
        ok: true,
        mode: "uno_pure",
        combo: extractedCombo,
        extracted: exactCombo === null,
      };
    }
    if (effectivePlayedCards.length === 1 && tableCards.length === 1) {
      return {
        ok: false,
        code: "UNO_RULE_MISMATCH",
        message: "纯 UNO 牌走 UNO 规则：须与桌牌同色或同数字（按斗地主比大小须出扑克牌）",
      };
    }
    return {
      ok: false,
      code: "UNO_RULE_MISMATCH",
      message: "纯 UNO 牌须与桌牌张数相同且逐张对应同色或同数字（按斗地主出牌须含扑克牌）",
    };
  }

  // 4d. Pure Poker OR Poker + UNO Mixed -> MUST follow Dou Dizhu Track
  if (!ddzCombo) {
    return { ok: false, code: "INVALID_COMBO", message: "不是合法斗地主牌型" };
  }
  if (!canBeat(ddzCombo, target, ruleCtx)) {
    return { ok: false, code: "CANNOT_BEAT", message: "无法压过目标牌型" };
  }
  const constraint = checkTableRuleConstraints(effectivePlayedCards, ddzCombo, false, ruleCtx);
  if (!constraint.ok) {
    return { ok: false, code: constraint.code, message: constraint.message };
  }
  return { ok: true, mode: "ddz", combo: ddzCombo };
}

/**
 * Finds up to `limit` distinct pure-UNO subsets of `hand` of length `tableCards.length`
 * that form a valid 1-to-1 color/number match with `tableCards`.
 */
export function findPureUnoMatchingMoves(
  hand: readonly Card[],
  tableCards: readonly Card[],
  limit = 16,
): Card[][] {
  const k = tableCards.length;
  if (k === 0 || limit <= 0) return [];
  const unoNumbers = sortCardsAsc(hand.filter((c) => Boolean(c.isUno) && c.unoAction === undefined));
  if (unoNumbers.length < k) return [];

  // Pre-filter: if any target card is Joker, no pure UNO number card can match it
  if (tableCards.some((t) => t.suit === "JOKER" || t.unoColor === "wild")) return [];

  const results: Card[][] = [];
  const seenSig = new Set<string>();
  const used = new Uint8Array(unoNumbers.length);
  const chosen: Card[] = [];

  // Order target slots by scarcest candidate count first (MRV heuristic) for instant search even on 5..8 cards!
  const targetSlots = tableCards
    .map((target, idx) => {
      const cands: number[] = [];
      for (let i = 0; i < unoNumbers.length; i += 1) {
        if (doesUnoNumberMatchTargetCard(unoNumbers[i]!, target)) cands.push(i);
      }
      return { idx, target, cands };
    })
    .sort((a, b) => a.cands.length - b.cands.length);

  if (targetSlots.some((s) => s.cands.length === 0)) return [];

  let nodesVisited = 0;
  const MAX_NODES = 2400;

  const dfs = (slotIdx: number): void => {
    if (results.length >= limit || nodesVisited >= MAX_NODES) return;
    nodesVisited += 1;
    if (slotIdx === k) {
      const sig = chosen
        .map((c) => c.id)
        .slice()
        .sort()
        .join("|");
      if (!seenSig.has(sig)) {
        seenSig.add(sig);
        results.push(chosen.slice());
      }
      return;
    }

    const slot = targetSlots[slotIdx]!;
    const triedColorNum = new Set<string>();
    for (const candIdx of slot.cands) {
      if (used[candIdx]) continue;
      const card = unoNumbers[candIdx]!;
      const dedupKey = `${card.unoColor}:${card.unoNumber}`;
      if (triedColorNum.has(dedupKey)) continue;
      triedColorNum.add(dedupKey);

      used[candIdx] = 1;
      chosen.push(card);
      dfs(slotIdx + 1);
      chosen.pop();
      used[candIdx] = 0;
      if (results.length >= limit || nodesVisited >= MAX_NODES) return;
    }
  };

  dfs(0);
  return results;
}

/**
 * Unified legal move generator for UNO modes (used by Hint, Zhang Xuefeng check, and UNO AI).
 * Returns moves across all valid UNO + DDZ tracks (excluding special active skills like Bluff/Burn/Wild).
 */
export function generateUnoLegalMoves(
  playableHand: readonly Card[],
  ctx: UnoPlayValidationContext,
  maxMoves = 96,
): Card[][] {
  if (playableHand.length === 0) return [];
  const { tableCards, tableCombo, beatTarget, unoState, ruleCtx } = ctx;
  const results: Card[][] = [];
  const seen = new Set<string>();

  const pushValidated = (cards: Card[]): boolean => {
    const key = cards
      .map((c) => c.id)
      .slice()
      .sort()
      .join("|");
    if (seen.has(key)) return false;
    const v = validateUnoPlay(cards, ctx);
    if (!v.ok) return false;
    seen.add(key);
    results.push(cards);
    return results.length >= maxMoves;
  };

  const actionCards = playableHand.filter((c) => c.unoAction !== undefined);
  const numericHand = playableHand.filter((c) => c.unoAction === undefined);

  // 1. Active penalty chain
  if (unoState.pendingDraw > 0) {
    if (unoState.pendingDrawKind !== "bomb") {
      for (const card of actionCards) {
        if (pushValidated([card])) return results;
      }
    }
    for (const bomb of findBombsAndRockets(numericHand)) {
      if (pushValidated(bomb)) return results;
    }
    return results;
  }

  // 2. Free lead
  if (isUnoTableEmpty(tableCards, tableCombo, unoState)) {
    const ddzLeads = generateLegalMoves(numericHand, null, {
      maxMoves: Math.max(16, maxMoves - actionCards.length),
      ruleCtx,
    });
    for (const move of ddzLeads) {
      if (pushValidated(move)) return results;
    }
    for (const card of actionCards) {
      if (pushValidated([card])) return results;
    }
    return results;
  }

  // 3. Standing Skip / Reverse action card ("不炸就按照花色来")
  if (unoState.tableActionCard !== null && unoState.tableActionColor !== null) {
    const reqColor = unoState.tableActionColor;
    const reqSuit = UNO_COLOR_TO_SUIT[reqColor];
    for (const card of sortCardsAsc(numericHand)) {
      if (card.isUno ? card.unoColor === reqColor : card.suit === reqSuit) {
        if (pushValidated([card])) return results;
      }
    }
    for (const card of actionCards) {
      if (pushValidated([card])) return results;
    }
    for (const bomb of findBombsAndRockets(numericHand)) {
      if (pushValidated(bomb)) return results;
    }
    return results;
  }

  // 4. Normal following:
  const target = beatTarget ?? tableCombo;
  const targetIsBomb = (target?.bombTier ?? 0) >= 1;

  // 4a. DDZ moves (pure poker / mixed poker+UNO / bombs & rockets)
  if (target) {
    // Do NOT cap raw DDZ generation by small `maxMoves` (e.g. maxMoves=1 in hasAnyUnoLegalMove),
    // because low-rank pure-UNO candidates can be rejected by UNO-track validation and mask
    // higher-rank Poker moves or Bombs!
    const rawLimit = Math.max(64, maxMoves * 2);
    const rawDdz = generateLegalMoves(numericHand, target, {
      maxMoves: rawLimit,
      ruleCtx,
    });
    for (const move of rawDdz) {
      if (pushValidated(move)) return results;
    }
    // Note: if numericHand has a same-rank poker card that generateLegalMoves didn't pick (because groupByRank picked an UNO card first!),
    // ensure we also try swapping 1 UNO card with a poker card of the same rank so pure-poker / mixed DDZ moves are never missed!
    const pokerOnlyHand: Card[] = [];
    const pokerByRank = new Map<number, Card[]>();
    for (const c of numericHand) {
      if (c.isUno) continue;
      pokerOnlyHand.push(c);
      const list = pokerByRank.get(c.rankValue);
      if (list) list.push(c);
      else pokerByRank.set(c.rankValue, [c]);
    }
    for (const move of rawDdz) {
      if (!isPureUnoNumberCards(move)) continue;
      for (let i = 0; i < move.length; i += 1) {
        const pokerAlt = pokerByRank.get(move[i]!.rankValue)?.[0];
        if (pokerAlt) {
          const swapped = move.slice();
          swapped[i] = pokerAlt;
          if (pushValidated(swapped)) return results;
          break;
        }
      }
    }
    // Pure-poker fallback: guarantees pure-Poker DDZ plays are never crowded out by many invalid pure-UNO combos
    if (pokerOnlyHand.length > 0 && results.length < maxMoves) {
      const purePokerDdz = generateLegalMoves(pokerOnlyHand, target, {
        maxMoves: Math.max(32, maxMoves),
        ruleCtx,
      });
      for (const move of purePokerDdz) {
        if (pushValidated(move)) return results;
      }
    }
    // Explicit Bomb / Rocket pass: guarantees bombs & rockets (including mixed Poker+UNO bombs) are never missed
    if (results.length < maxMoves) {
      for (const bomb of findBombsAndRockets(numericHand)) {
        if (pushValidated(bomb)) return results;
      }
    }
  }

  if (!targetIsBomb) {
    // 4b. Pure UNO matching moves (1-to-1 bijection)
    const pureUnoMoves = findPureUnoMatchingMoves(
      numericHand,
      tableCards,
      Math.min(20, Math.max(4, maxMoves - results.length)),
    );
    for (const move of pureUnoMoves) {
      if (pushValidated(move)) return results;
    }

    // 4c. Matching colored UNO action cards & +4
    for (const card of actionCards) {
      if (pushValidated([card])) return results;
    }
  }

  return results;
}

export function hasAnyUnoLegalMove(
  playableHand: readonly Card[],
  ctx: UnoPlayValidationContext,
): boolean {
  return generateUnoLegalMoves(playableHand, ctx, 1).length > 0;
}
