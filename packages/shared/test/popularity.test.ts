import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { calculatePopularity, POPULARITY_AWARD_COUNT } from "../src";
import { arbEvent, ballot, ids } from "./helpers";

const byId = (entries: ReturnType<typeof calculatePopularity>) =>
  new Map(entries.map((e) => [e.participantId, e]));

describe("인기투표 점수", () => {
  // 받은 표 (maxRank 3)
  //   2번: 1순위 ×3              = 9점
  //   3번: 1순위 ×1, 2순위 ×2    = 3 + 4 = 7점
  //   1번: 2순위 ×2, 3순위 ×1    = 4 + 1 = 5점
  //   4번: 3순위 ×3              = 3점
  const votes = [
    ...ballot(1, 2, 3, 4),
    ...ballot(2, 3, 1, 4),
    ...ballot(3, 2, 1, 4),
    ...ballot(4, 2, 3, 1),
  ];
  const result = calculatePopularity({ maxRank: 3, activeParticipantIds: ids(4), votes });
  const map = byId(result);

  it("순위별 득표수·가중치 점수·총점", () => {
    expect(map.get(3)).toMatchObject({
      rankCounts: [1, 2, 0],
      weightedScores: [3, 4, 0],
      totalVotes: 3,
      totalScore: 7,
    });
    expect(map.get(2)!.totalScore).toBe(9);
    expect(map.get(1)!.totalScore).toBe(5);
    expect(map.get(4)!.totalScore).toBe(3);
  });

  it("총점 순으로 최종 순위, TOP 3 수상", () => {
    expect(result.map((e) => [e.participantId, e.finalRank, e.isAwarded])).toEqual([
      [2, 1, true],
      [3, 2, true],
      [1, 3, true],
      [4, 4, false],
    ]);
  });

  it.each([1, 2, 3, 5, 7, 19])("maxRank %i: 순위별 득표 배열 길이 = maxRank", (maxRank) => {
    const entries = calculatePopularity({ maxRank, activeParticipantIds: ids(maxRank + 1), votes: [] });
    expect(entries.every((e) => e.rankCounts.length === maxRank)).toBe(true);
  });
});

describe("동점 처리", () => {
  it("총점이 같으면 1순위 득표가 많은 쪽이 위", () => {
    // 3번 → 1번 1순위(3점), 2번 2순위(2점)
    // 4번 → 2번 2순위(2점), 1번 3순위(1점)
    // 1번: 3 + 1 = 4점 [1,0,1] / 2번: 2 + 2 = 4점 [0,2,0]
    const votes = [...ballot(3, 1, 2), ...ballot(4, 5, 2, 1)];
    const map = byId(calculatePopularity({ maxRank: 3, activeParticipantIds: ids(5), votes }));
    expect(map.get(1)).toMatchObject({ totalScore: 4, rankCounts: [1, 0, 1] });
    expect(map.get(2)).toMatchObject({ totalScore: 4, rankCounts: [0, 2, 0] });
    expect(map.get(1)!.finalRank).toBeLessThan(map.get(2)!.finalRank);
  });

  it("1순위 득표도 같으면 2순위 득표로 비교 (maxRank 5)", () => {
    // 1번: 2순위 + 5순위 = 4 + 1 = 5 [0,1,0,0,1]
    // 2번: 3순위 + 4순위 = 3 + 2 = 5 [0,0,1,1,0]
    const votes = [...ballot(3, 4, 1, 2, 5, 6), ...ballot(4, 3, 5, 6, 2, 1)];
    const map = byId(calculatePopularity({ maxRank: 5, activeParticipantIds: ids(6), votes }));
    expect(map.get(1)).toMatchObject({ totalScore: 5, rankCounts: [0, 1, 0, 0, 1] });
    expect(map.get(2)).toMatchObject({ totalScore: 5, rankCounts: [0, 0, 1, 1, 0] });
    expect(map.get(1)!.finalRank).toBeLessThan(map.get(2)!.finalRank);
  });

  it("모든 조건이 같으면 공동 순위 (1, 1, 3)", () => {
    // 1번, 2번: 각각 1순위 1표 / 3번: 2순위 1표
    const votes = [...ballot(4, 1, 3), ...ballot(5, 2)];
    const entries = calculatePopularity({ maxRank: 2, activeParticipantIds: ids(5), votes });
    const map = byId(entries);
    expect(map.get(1)!.finalRank).toBe(1);
    expect(map.get(2)!.finalRank).toBe(1);
    expect(map.get(3)!.finalRank).toBe(3);
  });

  it("공동 3위가 있으면 수상자가 3명을 넘을 수 있다", () => {
    // 1번 3표, 2번 2표, 3번·4번 1표 (모두 1순위, maxRank 1)
    const votes = [
      ...ballot(5, 1), ...ballot(6, 1), ...ballot(7, 1),
      ...ballot(8, 2), ...ballot(9, 2),
      ...ballot(10, 3), ...ballot(11, 4),
    ];
    const entries = calculatePopularity({ maxRank: 1, activeParticipantIds: ids(11), votes });
    const awarded = entries.filter((e) => e.isAwarded).map((e) => [e.participantId, e.finalRank]);
    expect(awarded).toEqual([[1, 1], [2, 2], [3, 3], [4, 3]]);
  });

  it("0점인 참여자는 수상하지 않는다", () => {
    const votes = ballot(1, 2);
    const map = byId(calculatePopularity({ maxRank: 1, activeParticipantIds: ids(3), votes }));
    expect(map.get(2)!.isAwarded).toBe(true);
    expect(map.get(1)!.isAwarded).toBe(false); // 0점, 공동 2위
    expect(map.get(3)!.isAwarded).toBe(false);
  });
});

describe("수상 인원은 선택 순위와 관계없이 TOP 3", () => {
  it("수상 기준 상수는 3", () => {
    expect(POPULARITY_AWARD_COUNT).toBe(3);
  });

  it.each([3, 5, 7, 19])("maxRank %i: 동점이 없으면 정확히 3명 수상", (maxRank) => {
    // 각자 자기를 뺀 번호를 오름차순으로 투표 → 번호가 작을수록 총점이 높고 모두 다름
    const people = ids(maxRank + 1);
    const votes = people.flatMap((v) => ballot(v, ...people.filter((t) => t !== v)));
    const entries = calculatePopularity({ maxRank, activeParticipantIds: people, votes });
    const scores = entries.map((e) => e.totalScore);
    expect(new Set(scores).size).toBe(scores.length);
    expect(entries.filter((e) => e.isAwarded).map((e) => e.participantId)).toEqual([1, 2, 3]);
  });

  it("무작위 이벤트에서도 수상 = (최종 순위 ≤ 3 이고 점수 > 0)", () => {
    fc.assert(
      fc.property(arbEvent, ({ maxRank, participants, votes }) => {
        for (const e of calculatePopularity({ maxRank, activeParticipantIds: participants, votes })) {
          expect(e.isAwarded).toBe(e.finalRank <= 3 && e.totalScore > 0);
        }
      }),
    );
  });
});

describe("속성 기반 테스트", () => {
  it("총점 = Σ(순위별 득표 × 순위 점수), 전체 득표 합 = 투표 행 수", () => {
    fc.assert(
      fc.property(arbEvent, ({ maxRank, participants, votes }) => {
        const entries = calculatePopularity({ maxRank, activeParticipantIds: participants, votes });
        for (const e of entries) {
          const expected = e.rankCounts.reduce((sum, c, i) => sum + c * (maxRank - i), 0);
          expect(e.totalScore).toBe(expected);
        }
        expect(entries.reduce((s, e) => s + e.totalVotes, 0)).toBe(votes.length);
      }),
    );
  });

  it("순위는 정렬 순서와 일치하고 공동 순위 뒤는 건너뛴다", () => {
    fc.assert(
      fc.property(arbEvent, ({ maxRank, participants, votes }) => {
        const entries = calculatePopularity({ maxRank, activeParticipantIds: participants, votes });
        entries.forEach((e, i) => {
          expect(e.finalRank).toBeLessThanOrEqual(i + 1);
          if (i > 0) expect(e.finalRank).toBeGreaterThanOrEqual(entries[i - 1]!.finalRank);
        });
      }),
    );
  });
});
