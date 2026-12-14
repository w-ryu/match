import { describe, expect, it } from "vitest";
import {
  defaultMaxSelectionRank,
  validateSettings,
  validateStartVoting,
} from "../src";

describe("defaultMaxSelectionRank", () => {
  it.each([
    [20, 3],
    [4, 3],
    [3, 2],
    [2, 1],
  ])("정원 %i → 기본 %i", (participants, expected) => {
    expect(defaultMaxSelectionRank(participants)).toBe(expected);
  });
});

describe("validateSettings (설정 저장 시점)", () => {
  const ok = { maxParticipants: 10, maxSelectionRank: 5, highestRegisteredNumber: 0 };

  it("정상 설정", () => {
    expect(validateSettings(ok)).toEqual([]);
    expect(validateSettings({ ...ok, maxParticipants: 20, maxSelectionRank: 19 })).toEqual([]);
    expect(validateSettings({ ...ok, maxParticipants: 2, maxSelectionRank: 1 })).toEqual([]);
  });

  it("참여 인원보다 많거나 같은 선택 순위는 설정할 수 없다", () => {
    expect(validateSettings({ ...ok, maxParticipants: 5, maxSelectionRank: 5 }))
      .toContain("INVALID_MAX_SELECTION_RANK");
    expect(validateSettings({ ...ok, maxParticipants: 5, maxSelectionRank: 6 }))
      .toContain("INVALID_MAX_SELECTION_RANK");
  });

  it("선택 순위 0 또는 소수는 불가", () => {
    expect(validateSettings({ ...ok, maxSelectionRank: 0 })).toContain("INVALID_MAX_SELECTION_RANK");
    expect(validateSettings({ ...ok, maxSelectionRank: 2.5 })).toContain("INVALID_MAX_SELECTION_RANK");
  });

  it("정원 범위 2~20", () => {
    expect(validateSettings({ ...ok, maxParticipants: 1, maxSelectionRank: 1 }))
      .toContain("INVALID_MAX_PARTICIPANTS");
    expect(validateSettings({ ...ok, maxParticipants: 21 }))
      .toContain("INVALID_MAX_PARTICIPANTS");
  });

  it("이미 등록된 가장 큰 번호보다 정원을 낮출 수 없다", () => {
    expect(validateSettings({ ...ok, maxParticipants: 6, highestRegisteredNumber: 8 }))
      .toContain("MAX_PARTICIPANTS_BELOW_REGISTERED");
    expect(validateSettings({ ...ok, maxParticipants: 8, highestRegisteredNumber: 8 })).toEqual([]);
  });
});

describe("validateStartVoting (투표 시작 시점, 실제 활성 인원 기준)", () => {
  it("정원 10/maxRank 5여도 활성 4명이면 시작 불가", () => {
    expect(validateStartVoting(5, 4)).toBe("MAX_RANK_EXCEEDS_ACTIVE");
  });

  it("활성 6명이면 maxRank 5로 시작 가능", () => {
    expect(validateStartVoting(5, 6)).toBeNull();
  });

  it("활성 1명 이하면 시작 불가", () => {
    expect(validateStartVoting(1, 1)).toBe("NOT_ENOUGH_ACTIVE_PARTICIPANTS");
    expect(validateStartVoting(1, 0)).toBe("NOT_ENOUGH_ACTIVE_PARTICIPANTS");
  });

  it.each([1, 2, 3, 5, 7, 19])("maxRank %i는 활성 maxRank+1명부터 시작 가능", (maxRank) => {
    expect(validateStartVoting(maxRank, maxRank)).toBe(
      maxRank === 1 ? "NOT_ENOUGH_ACTIVE_PARTICIPANTS" : "MAX_RANK_EXCEEDS_ACTIVE",
    );
    expect(validateStartVoting(maxRank, maxRank + 1)).toBeNull();
  });
});
