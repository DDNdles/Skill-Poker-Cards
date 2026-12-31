import type {
  Card,
  CardId,
  CardRank,
  Combo,
  NormalCardRank,
  SeatIndex,
  Suit,
  UnoActionKind,
  UnoColor,
} from "./types.js";

export const SUITS: readonly Exclude<Suit, "JOKER">[] = ["S", "H", "D", "C"] as const;

export const UNO_COLORS: readonly Exclude<UnoColor, "wild">[] = [
  "red",
  "yellow",
  "blue",
  "green",
] as const;

export const UNO_COLOR_TO_SUIT: Readonly<Record<Exclude<UnoColor, "wild">, Exclude<Suit, "JOKER">>> = {
  red: "H",
  yellow: "D",
  blue: "S",
  green: "C",
};

export const SUIT_TO_UNO_COLOR: Readonly<Record<Exclude<Suit, "JOKER">, Exclude<UnoColor, "wild">>> = {
  H: "red",
  D: "yellow",
  S: "blue",
  C: "green",
};

export const UNO_COLOR_LABEL_ZH: Readonly<Record<UnoColor, string>> = {
  red: "红",
  yellow: "黄",
  blue: "蓝",
  green: "绿",
  wild: "黑",
};

export const UNO_ACTION_LABEL_ZH: Readonly<Record<UnoActionKind, string>> = {
  skip: "跳过",
  reverse: "反转",
  draw2: "+2",
  draw4: "+4",
};

const UNO_COLOR_CODE: Readonly<Record<Exclude<UnoColor, "wild">, string>> = {
  red: "R",
  yellow: "Y",
  blue: "B",
  green: "G",
};

export const SUIT_SYMBOL: Record<Exclude<Suit, "JOKER">, string> = {
  S: "♠",
  H: "♥",
  D: "♦",
  C: "♣",
};

export const NORMAL_RANKS: readonly NormalCardRank[] = [
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
  "A",
  "2",
] as const;

export const RANK_VALUE_MAP: Record<CardRank, number> = {
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
  "2": 15,
  BJ: 16,
  RJ: 17,
  UNO_REVERSE: 21,
  UNO_SKIP: 22,
  UNO_DRAW2: 23,
  UNO_DRAW4: 24,
};

/** Face value used for Alexandre's 21-sum check (A=1, 2=2, 3..10=face, J=11, Q=12, K=13; Jokers not eligible). */
export const FACE_POINT_MAP: Partial<Record<CardRank, number>> = {
  A: 1,
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  J: 11,
  Q: 12,
  K: 13,
};

export const VALUE_TO_RANK_LABEL: Record<number, string> = {
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
  15: "2",
  16: "小王",
  17: "大王",
  21: "反转",
  22: "跳过",
  23: "+2",
  24: "+4",
};

const SUIT_ORDER: Record<Suit, number> = {
  S: 0,
  H: 1,
  D: 2,
  C: 3,
  JOKER: 4,
};

export const STANDARD_DECK: readonly Card[] = (() => {
  const deck: Card[] = [];
  for (const rank of NORMAL_RANKS) {
    const rankValue = RANK_VALUE_MAP[rank];
    for (const suit of SUITS) {
      const isRed = suit === "H" || suit === "D";
      deck.push(
        Object.freeze({
          id: `${suit}-${rank}`,
          suit,
          rank,
          rankValue,
          isRed,
          label: `${SUIT_SYMBOL[suit]}${rank}`,
        }),
      );
    }
  }
  deck.push(
    Object.freeze({
      id: "JOKER-BLACK",
      suit: "JOKER",
      rank: "BJ",
      rankValue: 16,
      isRed: false,
      label: "小王",
    }),
    Object.freeze({
      id: "JOKER-RED",
      suit: "JOKER",
      rank: "RJ",
      rankValue: 17,
      isRed: true,
      label: "大王",
    }),
  );
  return Object.freeze(deck);
})();

const CARD_BY_ID = new Map<CardId, Card>(STANDARD_DECK.map((card) => [card.id, card]));

const UNO_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/**
 * 100-card UNO deck (no 0, no Wild Color):
 * - 72 number cards: 4 colors x (1..9) x 2 copies (1=A, 2=2, 3..9=3..9)
 * - 24 colored action cards: 4 colors x (skip, reverse, draw2) x 2 copies
 * - 4 black +4 cards
 */
export const STANDARD_UNO_DECK: readonly Card[] = (() => {
  const deck: Card[] = [];
  for (const color of UNO_COLORS) {
    const suit = UNO_COLOR_TO_SUIT[color];
    const isRed = suit === "H" || suit === "D";
    const colorCode = UNO_COLOR_CODE[color];
    const colorZh = UNO_COLOR_LABEL_ZH[color];

    for (const num of UNO_NUMBERS) {
      const rank: NormalCardRank = num === 1 ? "A" : num === 2 ? "2" : (String(num) as NormalCardRank);
      const rankValue = RANK_VALUE_MAP[rank];
      for (const copy of [1, 2] as const) {
        deck.push(
          Object.freeze({
            id: `UNO-${colorCode}-${num}-${copy}`,
            suit,
            rank,
            rankValue,
            isRed,
            label: `${colorZh}${num}`,
            isUno: true,
            unoColor: color,
            unoNumber: num,
          }),
        );
      }
    }

    const actions: readonly {
      readonly action: Exclude<UnoActionKind, "draw4">;
      readonly rank: CardRank;
      readonly code: string;
    }[] = [
      { action: "skip", rank: "UNO_SKIP", code: "SKIP" },
      { action: "reverse", rank: "UNO_REVERSE", code: "REV" },
      { action: "draw2", rank: "UNO_DRAW2", code: "D2" },
    ];
    for (const spec of actions) {
      for (const copy of [1, 2] as const) {
        deck.push(
          Object.freeze({
            id: `UNO-${colorCode}-${spec.code}-${copy}`,
            suit,
            rank: spec.rank,
            rankValue: RANK_VALUE_MAP[spec.rank],
            isRed,
            label: `${colorZh}${UNO_ACTION_LABEL_ZH[spec.action]}`,
            isUno: true,
            unoColor: color,
            unoAction: spec.action,
          }),
        );
      }
    }
  }

  for (const copy of [1, 2, 3, 4] as const) {
    deck.push(
      Object.freeze({
        id: `UNO-W-D4-${copy}`,
        suit: "JOKER",
        rank: "UNO_DRAW4",
        rankValue: RANK_VALUE_MAP.UNO_DRAW4,
        isRed: false,
        label: "黑+4",
        isUno: true,
        unoColor: "wild",
        unoAction: "draw4",
      }),
    );
  }
  return Object.freeze(deck);
})();

const UNO_CARD_BY_ID = new Map<CardId, Card>(STANDARD_UNO_DECK.map((card) => [card.id, card]));

export function createStandardUnoDeck(): Card[] {
  return [...STANDARD_UNO_DECK];
}

export function isUnoCardId(id: CardId): boolean {
  return UNO_CARD_BY_ID.has(id);
}

export const LETTER_RANKS: ReadonlySet<CardRank> = new Set<CardRank>(["J", "Q", "K", "A"]);

export const GENERATED_CARD_ID_REGEX =
  /^GEN-([0-9]+)-([0-9]+)-(?:(S|H|D|C)-(3|4|5|6|7|8|9|10|J|Q|K|A|2)|JOKER-(BJ|RJ))$/;

export function isLetterCard(card: Card): boolean {
  return !card.unoAction && LETTER_RANKS.has(card.rank);
}

export function isGeneratedCardId(id: CardId): boolean {
  return GENERATED_CARD_ID_REGEX.test(id);
}

export function isValidCardId(id: CardId): boolean {
  return CARD_BY_ID.has(id) || UNO_CARD_BY_ID.has(id) || isGeneratedCardId(id);
}

export function createGeneratedCard(
  suit: Suit,
  rank: CardRank,
  roundNumber: number,
  seq: number,
): Card {
  if (suit === "JOKER" || rank === "BJ" || rank === "RJ") {
    const jokerRank: "BJ" | "RJ" = rank === "RJ" ? "RJ" : "BJ";
    const isRed = jokerRank === "RJ";
    return Object.freeze({
      id: `GEN-${roundNumber}-${seq}-JOKER-${jokerRank}`,
      suit: "JOKER",
      rank: jokerRank,
      rankValue: RANK_VALUE_MAP[jokerRank],
      isRed,
      label: isRed ? "大王" : "小王",
      isGenerated: true,
    });
  }
  const isRed = suit === "H" || suit === "D";
  return Object.freeze({
    id: `GEN-${roundNumber}-${seq}-${suit}-${rank}`,
    suit,
    rank,
    rankValue: RANK_VALUE_MAP[rank],
    isRed,
    label: `${SUIT_SYMBOL[suit]}${rank}`,
    isGenerated: true,
  });
}

export function createGeneratedCardFromSource(source: Card, roundNumber: number, seq: number): Card {
  return createGeneratedCard(source.suit, source.rank, roundNumber, seq);
}

export function createGeneratedLetterCard(source: Card, roundNumber: number, seq: number): Card {
  const suit = source.suit === "JOKER" ? "S" : source.suit;
  const rank = isLetterCard(source) ? source.rank : "A";
  return createGeneratedCard(suit, rank, roundNumber, seq);
}

export const BLUFF_MASK_CARD_ID_REGEX = /^BLUFF-MASK-[0-4]$/;

export function isBluffMaskCardId(id: CardId): boolean {
  return BLUFF_MASK_CARD_ID_REGEX.test(id);
}

const VALUE_TO_NORMAL_RANK: Record<number, NormalCardRank> = {
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
  15: "2",
};

function makeBluffDisguiseCard(index: number, suit: Suit, rank: CardRank): Card {
  if (suit === "JOKER" || rank === "BJ" || rank === "RJ") {
    const jokerRank: "BJ" | "RJ" = rank === "RJ" ? "RJ" : "BJ";
    const isRed = jokerRank === "RJ";
    return Object.freeze({
      id: `BLUFF-MASK-${index}`,
      suit: "JOKER",
      rank: jokerRank,
      rankValue: RANK_VALUE_MAP[jokerRank],
      isRed,
      label: isRed ? "大王" : "小王",
      isBluffDisguise: true,
    });
  }
  const isRed = suit === "H" || suit === "D";
  return Object.freeze({
    id: `BLUFF-MASK-${index}`,
    suit,
    rank,
    rankValue: RANK_VALUE_MAP[rank],
    isRed,
    label: `${SUIT_SYMBOL[suit]}${rank}`,
    isBluffDisguise: true,
  });
}

/**
 * Synthesizes deterministic face-up disguised table cards from a Black Joker bluff `claimedCombo`.
 * Constructed purely from `claimedCombo` (never touches `realCards`), so zero secret info can leak.
 */
export function createBluffDisguiseCards(claimedCombo: Combo): Card[] {
  const rankOf = (v: number): NormalCardRank => VALUE_TO_NORMAL_RANK[v] ?? "A";
  const mainRank = claimedCombo.mainRank;

  switch (claimedCombo.kind) {
    case "single": {
      if (mainRank === 17) return [makeBluffDisguiseCard(0, "JOKER", "RJ")];
      if (mainRank === 16) return [makeBluffDisguiseCard(0, "JOKER", "BJ")];
      return [makeBluffDisguiseCard(0, "S", rankOf(mainRank))];
    }
    case "pair": {
      const r = rankOf(mainRank);
      return [makeBluffDisguiseCard(0, "S", r), makeBluffDisguiseCard(1, "H", r)];
    }
    case "rocket":
      return [makeBluffDisguiseCard(0, "JOKER", "RJ"), makeBluffDisguiseCard(1, "JOKER", "BJ")];
    case "triple": {
      const r = rankOf(mainRank);
      return [
        makeBluffDisguiseCard(0, "S", r),
        makeBluffDisguiseCard(1, "H", r),
        makeBluffDisguiseCard(2, "D", r),
      ];
    }
    case "triple_one": {
      const r = rankOf(mainRank);
      const kicker = rankOf(mainRank === 3 ? 4 : 3);
      return [
        makeBluffDisguiseCard(0, "S", r),
        makeBluffDisguiseCard(1, "H", r),
        makeBluffDisguiseCard(2, "D", r),
        makeBluffDisguiseCard(3, "C", kicker),
      ];
    }
    case "bomb": {
      const r = rankOf(mainRank);
      return [
        makeBluffDisguiseCard(0, "S", r),
        makeBluffDisguiseCard(1, "H", r),
        makeBluffDisguiseCard(2, "D", r),
        makeBluffDisguiseCard(3, "C", r),
      ];
    }
    case "triple_pair": {
      const r = rankOf(mainRank);
      const kicker = rankOf(mainRank === 3 ? 4 : 3);
      return [
        makeBluffDisguiseCard(0, "S", r),
        makeBluffDisguiseCard(1, "H", r),
        makeBluffDisguiseCard(2, "D", r),
        makeBluffDisguiseCard(3, "C", kicker),
        makeBluffDisguiseCard(4, "H", kicker),
      ];
    }
    case "straight": {
      const len = Math.max(1, Math.min(5, claimedCombo.length));
      const suits: readonly Exclude<Suit, "JOKER">[] = ["S", "H", "D", "C", "S"];
      const cards: Card[] = [];
      for (let i = 0; i < len; i += 1) {
        const rv = mainRank - i;
        cards.push(makeBluffDisguiseCard(i, suits[i % suits.length]!, rankOf(rv)));
      }
      return cards;
    }
    default: {
      const len = Math.max(1, Math.min(5, claimedCombo.length));
      const r = rankOf(Math.max(3, Math.min(15, mainRank)));
      return Array.from({ length: len }, (_, i) =>
        makeBluffDisguiseCard(i, SUITS[i % SUITS.length]!, r),
      );
    }
  }
}

export function createMaskedBluffCard(index: number): Card {
  return Object.freeze({
    id: `BLUFF-MASK-${index}`,
    suit: "JOKER",
    rank: "BJ",
    rankValue: 16,
    isRed: false,
    label: "暗牌",
    isBluffDisguise: true,
  });
}

export function createWildDisguisedCard(source: Card, asRank: NormalCardRank): Card {
  const suitSymbol = source.suit === "JOKER" ? "" : SUIT_SYMBOL[source.suit];
  return Object.freeze({
    id: source.id,
    suit: source.suit,
    rank: asRank,
    rankValue: RANK_VALUE_MAP[asRank],
    isRed: source.isRed,
    label: `${suitSymbol}${asRank}`,
    ...(source.isGenerated ? { isGenerated: true } : {}),
    wildFromRank: source.rank,
  });
}

export function restoreRealCard(card: Card): Card {
  if (!card.wildFromRank) return card;
  return getCardById(card.id) ?? card;
}

export function createStandardDeck(): Card[] {
  return [...STANDARD_DECK];
}

export function getCardById(id: CardId): Card | undefined {
  const standard = CARD_BY_ID.get(id);
  if (standard) return standard;
  const uno = UNO_CARD_BY_ID.get(id);
  if (uno) return uno;
  const match = GENERATED_CARD_ID_REGEX.exec(id);
  if (!match) return undefined;
  if (match[5]) {
    const jokerRank = match[5] as "BJ" | "RJ";
    const isRed = jokerRank === "RJ";
    return Object.freeze({
      id,
      suit: "JOKER",
      rank: jokerRank,
      rankValue: RANK_VALUE_MAP[jokerRank],
      isRed,
      label: isRed ? "大王" : "小王",
      isGenerated: true,
    });
  }
  const suit = match[3] as Exclude<Suit, "JOKER">;
  const rank = match[4] as Exclude<CardRank, "BJ" | "RJ">;
  return Object.freeze({
    id,
    suit,
    rank,
    rankValue: RANK_VALUE_MAP[rank],
    isRed: suit === "H" || suit === "D",
    label: `${SUIT_SYMBOL[suit]}${rank}`,
    isGenerated: true,
  });
}

/** Sort cards descending by rankValue (UNO Actions -> Big Joker -> 3), then by suit order S/H/D/C. */
export function sortCardsDesc(cards: readonly Card[]): Card[] {
  return cards.slice().sort((a, b) => {
    if (b.rankValue !== a.rankValue) return b.rankValue - a.rankValue;
    if (SUIT_ORDER[a.suit] !== SUIT_ORDER[b.suit]) return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    const aUno = a.isUno ? 1 : 0;
    const bUno = b.isUno ? 1 : 0;
    if (aUno !== bUno) return aUno - bUno;
    return a.id.localeCompare(b.id);
  });
}

/** Sort cards ascending by rankValue (3 -> Big Joker), then by suit order S/H/D/C. */
export function sortCardsAsc(cards: readonly Card[]): Card[] {
  return cards.slice().sort((a, b) => {
    if (a.rankValue !== b.rankValue) return a.rankValue - b.rankValue;
    return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
  });
}

/** Deterministic Mulberry32 PRNG returning [nextRngState, floatIn[0,1)]. */
export function nextRandom(rngState: number): readonly [number, number] {
  const next = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [next >>> 0, value] as const;
}

export function shuffleCards(cards: readonly Card[], seed: number): { deck: Card[]; nextRngState: number } {
  const deck = cards.slice();
  let state = seed >>> 0;
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const [nextState, r] = nextRandom(state);
    state = nextState;
    const j = Math.floor(r * (i + 1));
    const current = deck[i];
    const swap = deck[j];
    if (current !== undefined && swap !== undefined) {
      deck[i] = swap;
      deck[j] = current;
    }
  }
  return { deck, nextRngState: state };
}

export function nextSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 1) % 3) as SeatIndex;
}

export function prevSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 2) % 3) as SeatIndex;
}

export function stepSeat(seat: SeatIndex, direction: 1 | -1 = 1): SeatIndex {
  return direction === 1 ? nextSeat(seat) : prevSeat(seat);
}

export function getRelativeSeats(viewerSeat: SeatIndex): {
  readonly self: SeatIndex;
  readonly right: SeatIndex;
  readonly left: SeatIndex;
} {
  return {
    self: viewerSeat,
    right: nextSeat(viewerSeat),
    left: prevSeat(viewerSeat),
  };
}
