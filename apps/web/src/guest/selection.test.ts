import { describe, expect, it } from "vitest";
import { moveRank, pruneUnavailable, sameOrder, toggleNumber } from "./selection";

describe("toggleNumber", () => {
  it("다음 빈 순위에 추가", () => {
    expect(toggleNumber([5], 3, 3)).toEqual({ selected: [5, 3], outcome: "added" });
  });

  it("이미 고른 번호를 누르면 빠지고 뒤 순위가 당겨진다 (중간 순위가 비지 않음)", () => {
    expect(toggleNumber([5, 3, 8], 3, 3)).toEqual({ selected: [5, 8], outcome: "removed" });
  });

  it.each([1, 2, 3, 5, 7, 19])("최대 %i명까지만", (maxRank) => {
    const full = Array.from({ length: maxRank }, (_, i) => i + 1);
    expect(toggleNumber(full, 99, maxRank)).toEqual({ selected: full, outcome: "full" });
    expect(toggleNumber(full.slice(1), 99, maxRank).outcome).toBe("added");
  });
});

describe("moveRank", () => {
  it("위·아래로 순위 교환", () => {
    expect(moveRank([1, 2, 3], 2, -1)).toEqual([1, 3, 2]);
    expect(moveRank([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
  });

  it("범위를 벗어나면 그대로", () => {
    expect(moveRank([1, 2], 0, -1)).toEqual([1, 2]);
    expect(moveRank([1, 2], 1, 1)).toEqual([1, 2]);
  });
});

describe("pruneUnavailable", () => {
  it("퇴장한 번호를 빼고 순위를 당긴다", () => {
    expect(pruneUnavailable([4, 2, 7], new Set([4, 7]))).toEqual({ selected: [4, 7], removed: [2] });
  });
});

describe("sameOrder", () => {
  it("순서까지 같아야 같은 투표", () => {
    expect(sameOrder([1, 2], [1, 2])).toBe(true);
    expect(sameOrder([1, 2], [2, 1])).toBe(false);
  });
});
