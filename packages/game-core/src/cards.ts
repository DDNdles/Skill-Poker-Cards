import type { Card, CardId, CardRank, NormalCardRank, SeatIndex, Suit } from "./types.js";

export const SUITS: readonly Exclude<Suit, "JOKER">[] = ["S", "H", "D", "C"] as const;

export const SUIT_SYMBOL: Record<Exclude<Suit, "JOKER">, string> = {
  S: "♠",
  H: "♥",
  D: "♦",
  C: "♣",
};

export const NORMAL_RANKS: readonly Exclude<CardRank, "BJ" | "RJ">[] = [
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

export const LETTER_RANKS: ReadonlySet<CardRank> = new Set<CardRank>(["J", "Q", "K", "A"]);

export const GENERATED_CARD_ID_REGEX =
  /^GEN-([0-9]+)-([0-9]+)-(?:(S|H|D|C)-(3|4|5|6|7|8|9|10|J|Q|K|A|2)|JOKER-(BJ|RJ))$/;

export function isLetterCard(card: Card): boolean {
  return LETTER_RANKS.has(card.rank);
}

export function isGeneratedCardId(id: CardId): boolean {
  return GENERATED_CARD_ID_REGEX.test(id);
}

export function isValidCardId(id: CardId): boolean {
  return CARD_BY_ID.has(id) || isGeneratedCardId(id);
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

export function createMaskedBluffCard(index: number): Card {
  return Object.freeze({
    id: `BLUFF-MASK-${index}`,
    suit: "JOKER",
    rank: "BJ",
    rankValue: 16,
    isRed: false,
    label: "暗牌",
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

/** Sort cards descending by rankValue (Big Joker -> 3), then by suit order S/H/D/C. */
export function sortCardsDesc(cards: readonly Card[]): Card[] {
  return cards.slice().sort((a, b) => {
    if (b.rankValue !== a.rankValue) return b.rankValue - a.rankValue;
    return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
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
