import { describe, expect, it } from "vitest";
import { analyzeCombo, canBeat, generateLegalMoves, getCardById, hasAnyBeatingMove } from "../src/index.js";
import type { Card } from "../src/index.js";

function cards(...ids: string[]): Card[] {
  return ids.map((id) => {
    const c = getCardById(id);
    if (!c) throw new Error(`Unknown test card id: ${id}`);
    return c;
  });
}

describe("Dou Dizhu 14-combo rules engine", () => {
  it("recognizes all 14 valid combo kinds deterministically", () => {
    expect(analyzeCombo(cards("S-3"))).toEqual({
      kind: "single",
      mainRank: 3,
      length: 1,
      chainLength: 1,
      bombTier: 0,
    });
    expect(analyzeCombo(cards("S-7", "H-7"))).toEqual({
      kind: "pair",
      mainRank: 7,
      length: 2,
      chainLength: 1,
      bombTier: 0,
    });
    expect(analyzeCombo(cards("S-9", "H-9", "D-9"))).toEqual({
      kind: "triple",
      mainRank: 9,
      length: 3,
      chainLength: 1,
      bombTier: 0,
    });
    expect(analyzeCombo(cards("S-9", "H-9", "D-9", "C-3"))).toEqual({
      kind: "triple_one",
      mainRank: 9,
      length: 4,
      chainLength: 1,
      bombTier: 0,
    });
    expect(analyzeCombo(cards("S-9", "H-9", "D-9", "C-4", "S-4"))).toEqual({
      kind: "triple_pair",
      mainRank: 9,
      length: 5,
      chainLength: 1,
      bombTier: 0,
    });
    expect(analyzeCombo(cards("S-3", "H-4", "D-5", "C-6", "S-7"))).toEqual({
      kind: "straight",
      mainRank: 7,
      length: 5,
      chainLength: 5,
      bombTier: 0,
    });
    expect(
      analyzeCombo(
        cards("S-3", "H-4", "D-5", "C-6", "S-7", "H-8", "D-9", "C-10", "S-J", "H-Q", "D-K", "C-A"),
      ),
    ).toEqual({
      kind: "straight",
      mainRank: 14,
      length: 12,
      chainLength: 12,
      bombTier: 0,
    });
    expect(analyzeCombo(cards("S-5", "H-5", "S-6", "H-6", "S-7", "H-7"))).toEqual({
      kind: "double_straight",
      mainRank: 7,
      length: 6,
      chainLength: 3,
      bombTier: 0,
    });
    expect(analyzeCombo(cards("S-5", "H-5", "D-5", "S-6", "H-6", "D-6"))).toEqual({
      kind: "airplane",
      mainRank: 6,
      length: 6,
      chainLength: 2,
      bombTier: 0,
    });
    expect(analyzeCombo(cards("S-5", "H-5", "D-5", "S-6", "H-6", "D-6", "C-3", "C-9"))).toEqual({
      kind: "airplane_single",
      mainRank: 6,
      length: 8,
      chainLength: 2,
      bombTier: 0,
    });
    expect(
      analyzeCombo(cards("S-5", "H-5", "D-5", "S-6", "H-6", "D-6", "C-3", "H-3", "C-9", "H-9")),
    ).toEqual({
      kind: "airplane_pair",
      mainRank: 6,
      length: 10,
      chainLength: 2,
      bombTier: 0,
    });
    expect(analyzeCombo(cards("S-8", "H-8", "D-8", "C-8", "S-3", "H-9"))).toEqual({
      kind: "four_two_singles",
      mainRank: 8,
      length: 6,
      chainLength: 1,
      bombTier: 0,
    });
    expect(analyzeCombo(cards("S-8", "H-8", "D-8", "C-8", "S-3", "H-3", "S-9", "H-9"))).toEqual({
      kind: "four_two_pairs",
      mainRank: 8,
      length: 8,
      chainLength: 1,
      bombTier: 0,
    });
    expect(analyzeCombo(cards("S-K", "H-K", "D-K", "C-K"))).toEqual({
      kind: "bomb",
      mainRank: 13,
      length: 4,
      chainLength: 1,
      bombTier: 1,
    });
    expect(analyzeCombo(cards("JOKER-BLACK", "JOKER-RED"))).toEqual({
      kind: "rocket",
      mainRank: 17,
      length: 2,
      chainLength: 1,
      bombTier: 2,
    });
  });

  it("enforces strict hard boundaries and rejects illegal edge cases", () => {
    // 2 and jokers cannot enter straight, double_straight, or airplane
    expect(analyzeCombo(cards("S-10", "H-J", "D-Q", "C-K", "S-A", "H-2"))).toBeNull();
    expect(analyzeCombo(cards("S-J", "H-Q", "D-K", "C-A", "S-2"))).toBeNull();
    expect(analyzeCombo(cards("S-K", "H-K", "S-A", "H-A", "S-2", "H-2"))).toBeNull();
    expect(analyzeCombo(cards("S-A", "H-A", "D-A", "S-2", "H-2", "D-2"))).toBeNull();

    // Four-with-one is strictly forbidden
    expect(analyzeCombo(cards("S-8", "H-8", "D-8", "C-8", "S-3"))).toBeNull();

    // Pair of jokers cannot be carried as wings in four_two_singles or airplane_single
    expect(analyzeCombo(cards("S-8", "H-8", "D-8", "C-8", "JOKER-BLACK", "JOKER-RED"))).toBeNull();
    expect(
      analyzeCombo(cards("S-5", "H-5", "D-5", "S-6", "H-6", "D-6", "JOKER-BLACK", "JOKER-RED")),
    ).toBeNull();

    // Airplane wings cannot mix single + pair
    expect(
      analyzeCombo(cards("S-5", "H-5", "D-5", "S-6", "H-6", "D-6", "S-7", "H-7", "S-8", "S-9")),
    ).toBeNull();

    // Airplane single wings cannot contain 4 of a kind (ambiguity prevention)
    expect(
      analyzeCombo(
        cards(
          "S-3", "H-3", "D-3",
          "S-4", "H-4", "D-4",
          "S-5", "H-5", "D-5",
          "S-6", "H-6", "D-6",
          "S-9", "H-9", "D-9", "C-9",
        ),
      ),
    ).toBeNull();

    // 4 consecutive triples (12 cards) deterministically resolves to pure airplane (chainLength 4)
    expect(
      analyzeCombo(
        cards(
          "S-3", "H-3", "D-3",
          "S-4", "H-4", "D-4",
          "S-5", "H-5", "D-5",
          "S-6", "H-6", "D-6",
        ),
      ),
    ).toEqual({
      kind: "airplane",
      mainRank: 6,
      length: 12,
      chainLength: 4,
      bombTier: 0,
    });

    // Duplicate card ID rejected
    expect(analyzeCombo(cards("S-5", "S-5"))).toBeNull();
  });

  it("compares combos accurately including bomb/rocket hierarchy and non-bomb four_two_*", () => {
    const pair8 = analyzeCombo(cards("S-8", "H-8"))!;
    const triple9 = analyzeCombo(cards("S-9", "H-9", "D-9"))!;
    const tripleOne9 = analyzeCombo(cards("S-9", "H-9", "D-9", "C-3"))!;
    const fourTwoSingles = analyzeCombo(cards("S-K", "H-K", "D-K", "C-K", "S-3", "H-4"))!;
    const fourTwoPairs = analyzeCombo(cards("S-K", "H-K", "D-K", "C-K", "S-3", "H-3", "S-4", "H-4"))!;
    const bomb3 = analyzeCombo(cards("S-3", "H-3", "D-3", "C-3"))!;
    const bombA = analyzeCombo(cards("S-A", "H-A", "D-A", "C-A"))!;
    const rocket = analyzeCombo(cards("JOKER-BLACK", "JOKER-RED"))!;
    const straight5 = analyzeCombo(cards("S-3", "H-4", "D-5", "C-6", "S-7"))!;
    const straight6 = analyzeCombo(cards("S-4", "H-5", "D-6", "C-7", "S-8", "H-9"))!;

    // triple_one cannot beat triple
    expect(canBeat(tripleOne9, triple9)).toBe(false);
    // four_two_* is NOT a bomb and cannot beat pair or triple
    expect(canBeat(fourTwoSingles, pair8)).toBe(false);
    expect(canBeat(fourTwoPairs, triple9)).toBe(false);
    // Different length straight cannot beat
    expect(canBeat(straight6, straight5)).toBe(false);
    // Bomb beats non-bombs including four_two_*
    expect(canBeat(bomb3, fourTwoSingles)).toBe(true);
    expect(canBeat(bomb3, fourTwoPairs)).toBe(true);
    expect(canBeat(bombA, bomb3)).toBe(true);
    expect(canBeat(bomb3, bombA)).toBe(false);
    // Rocket beats everything, nothing beats rocket
    expect(canBeat(rocket, bombA)).toBe(true);
    expect(canBeat(bombA, rocket)).toBe(false);
  });

  it("generates legal moves and accurately detects beating moves", () => {
    const hand = cards("S-4", "H-4", "D-4", "C-4", "S-6", "H-7", "D-8", "C-9", "S-10", "S-A", "H-A");
    const straight5 = analyzeCombo(cards("S-3", "H-4", "D-5", "C-6", "S-7"))!;
    expect(hasAnyBeatingMove(hand, straight5)).toBe(true);

    const moves = generateLegalMoves(hand, straight5);
    expect(moves.length).toBeGreaterThanOrEqual(2); // straight 6-10 and bomb 4444
    for (const move of moves) {
      const c = analyzeCombo(move);
      expect(c).not.toBeNull();
      expect(canBeat(c!, straight5)).toBe(true);
    }
  });
});
