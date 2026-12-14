import { describe, expect, it } from "vitest";
import { calculateRankScore, scoreOrZero } from "../src";

describe("calculateRankScore", () => {
  it.each([
    [2, [2, 1]],
    [3, [3, 2, 1]],
    [5, [5, 4, 3, 2, 1]],
    [7, [7, 6, 5, 4, 3, 2, 1]],
  ])("maxRank %i → %j", (maxRank, expected) => {
    const scores = expected.map((_, i) => calculateRankScore(i + 1, maxRank));
    expect(scores).toEqual(expected);
  });

  it.each([1, 2, 3, 5, 7, 19])("maxRank %i: 1순위 = maxRank점, 마지막 순위 = 1점", (maxRank) => {
    expect(calculateRankScore(1, maxRank)).toBe(maxRank);
    expect(calculateRankScore(maxRank, maxRank)).toBe(1);
  });

  it.each([
    [0, 3],
    [4, 3],
    [-1, 3],
    [1.5, 3],
    [1, 0],
    [1, 2.5],
    [Number.NaN, 3],
  ])("잘못된 입력 rank=%s, maxRank=%s → 예외", (rank, maxRank) => {
    expect(() => calculateRankScore(rank, maxRank)).toThrow("Invalid rank");
  });

  it("선택하지 않은 참여자는 0점", () => {
    expect(scoreOrZero(null, 5)).toBe(0);
    expect(scoreOrZero(2, 5)).toBe(4);
  });
});
