import { describe, expect, it } from "vitest";
import { ballotToVoteRows, validateBallot } from "../src";

const active = new Set([1, 2, 3, 4, 5, 6]);
const base = { voterId: 1, maxRank: 3, activeParticipantIds: active };

describe("validateBallot", () => {
  it("정상 투표지 (1명 ~ maxRank명)", () => {
    expect(validateBallot({ ...base, targetIds: [2] })).toBeNull();
    expect(validateBallot({ ...base, targetIds: [2, 3, 4] })).toBeNull();
  });

  it("빈 투표지 불가", () => {
    expect(validateBallot({ ...base, targetIds: [] })).toBe("EMPTY_BALLOT");
  });

  it("설정된 최대 순위를 넘는 투표 불가", () => {
    expect(validateBallot({ ...base, targetIds: [2, 3, 4, 5] })).toBe("RANK_EXCEEDS_MAX");
  });

  it("같은 번호 중복 선택 불가", () => {
    expect(validateBallot({ ...base, targetIds: [2, 2] })).toBe("DUPLICATE_TARGET");
  });

  it("자기 자신 선택 불가", () => {
    expect(validateBallot({ ...base, targetIds: [2, 1] })).toBe("SELF_VOTE");
  });

  it("비활성·다른 이벤트 참여자 선택 불가", () => {
    expect(validateBallot({ ...base, targetIds: [2, 99] })).toBe("INACTIVE_TARGET");
  });
});

describe("ballotToVoteRows", () => {
  it("배열 순서대로 1순위부터 붙는다 (중간 순위가 빌 수 없음)", () => {
    expect(ballotToVoteRows(1, [5, 2, 4])).toEqual([
      { voterId: 1, targetId: 5, rank: 1 },
      { voterId: 1, targetId: 2, rank: 2 },
      { voterId: 1, targetId: 4, rank: 3 },
    ]);
  });
});
