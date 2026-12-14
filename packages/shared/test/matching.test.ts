import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  buildCandidates,
  calculateRankScore,
  pairTieKey,
  runGreedyMatching,
  type MatchInput,
} from "../src";
import { arbEvent, ballot, ids } from "./helpers";

const SEED = "test-seed";

function input(maxRank: number, n: number, votes: MatchInput["votes"]): MatchInput {
  return { maxRank, activeParticipantIds: ids(n), votes, randomSeed: SEED };
}

const pairs = (results: ReturnType<typeof runGreedyMatching>) =>
  results.map((r) => [r.a, r.b]);

describe("매칭 후보", () => {
  it("상호 선택한 쌍만 후보가 된다", () => {
    const votes = [...ballot(1, 2), ...ballot(2, 3), ...ballot(3, 2)];
    expect(buildCandidates(input(3, 3, votes)).map((c) => [c.a, c.b])).toEqual([[2, 3]]);
  });

  it("매칭 점수 = 양쪽 순위 점수의 합 (maxRank 3: 1순위 3점 + 2순위 2점 = 5)", () => {
    const votes = [...ballot(1, 2), ...ballot(2, 3, 1)];
    const [candidate] = buildCandidates(input(3, 3, votes));
    expect(candidate).toMatchObject({ a: 1, b: 2, rankAToB: 1, rankBToA: 2, matchScore: 5, bestRank: 1 });
  });

  it.each([1, 2, 3, 5, 7, 19])("maxRank %i에서도 같은 공식으로 계산된다", (maxRank) => {
    // 1 → 2를 마지막 순위, 2 → 1을 1순위
    const others = ids(maxRank + 1).filter((id) => id !== 1 && id !== 2);
    const votes = [...ballot(1, ...others.slice(0, maxRank - 1), 2), ...ballot(2, 1)];
    const [candidate] = buildCandidates(input(maxRank, maxRank + 1, votes));
    expect(candidate!.matchScore).toBe(
      calculateRankScore(maxRank, maxRank) + calculateRankScore(1, maxRank),
    );
    expect(candidate!.matchScore).toBe(maxRank + 1);
  });

  it("비활성 참여자의 투표·받은 표는 제외된다", () => {
    const votes = [...ballot(1, 2), ...ballot(2, 1)];
    const result = runGreedyMatching({ ...input(3, 3, votes), activeParticipantIds: [1, 3] });
    expect(result).toEqual([]);
  });

  it("범위를 벗어난 순위 데이터는 예외", () => {
    const votes = [{ voterId: 1, targetId: 2, rank: 4 }];
    expect(() => buildCandidates(input(3, 3, votes))).toThrow("Invalid rank");
  });
});

describe("Greedy 매칭", () => {
  it("점수가 높은 커플부터 확정한다 (커플 수 최대화가 아님)", () => {
    // (1,2) = 3+3 = 6, (1,3) = 2+3 = 5, (2,4) = 2+3 = 5
    // 커플 수를 최대화하면 (1,3)+(2,4) 두 쌍이지만, Greedy는 (1,2) 한 쌍
    const votes = [...ballot(1, 2, 3), ...ballot(2, 1, 4), ...ballot(3, 1), ...ballot(4, 2)];
    const result = runGreedyMatching(input(3, 4, votes));
    expect(pairs(result)).toEqual([[1, 2]]);
    expect(result[0]!.matchScore).toBe(6);
  });

  it("확정된 참여자가 포함된 후보는 제외하고 남은 후보로 반복한다", () => {
    // (1,2)=6 확정 → (1,3),(2,4) 제외 → (3,4) 확정
    const votes = [
      ...ballot(1, 2, 3), ...ballot(2, 1, 4),
      ...ballot(3, 1, 4), ...ballot(4, 2, 3),
    ];
    const result = runGreedyMatching(input(3, 4, votes));
    expect(pairs(result)).toEqual([[1, 2], [3, 4]]);
    expect(result.map((r) => r.order)).toEqual([1, 2]);
  });

  it("합산 점수가 같으면 더 높은 순위가 포함된 커플을 우선한다", () => {
    // (1,2): 1순위+3순위 = 3+1 = 4, bestRank 1
    // (1,3): 2순위+2순위 = 2+2 = 4, bestRank 2
    const votes = [...ballot(1, 2, 3), ...ballot(2, 4, 5, 1), ...ballot(3, 4, 1)];
    const result = runGreedyMatching(input(3, 5, votes));
    expect(pairs(result)).toEqual([[1, 2]]);
  });

  describe("순위 조합까지 같으면 이벤트 고정 시드로 결정", () => {
    // 1 → 2 1순위, 1 → 3 2순위 / 2 → 1 2순위 / 3 → 1 1순위
    // (1,2) = 3 + 2 = 5, (1,3) = 2 + 3 = 5, 두 쪽 모두 순위 조합 {1, 2} → 완전 동점
    const votes = [...ballot(1, 2, 3), ...ballot(2, 4, 1), ...ballot(3, 1)];

    it("두 후보가 정말 완전 동점인지 확인", () => {
      const [x, y] = buildCandidates(input(3, 4, votes));
      expect([x!.matchScore, x!.bestRank]).toEqual([y!.matchScore, y!.bestRank]);
    });

    it("시드 값이 작은 쪽이 선택된다", () => {
      const expected =
        pairTieKey(SEED, 1, 2) < pairTieKey(SEED, 1, 3) ? [[1, 2]] : [[1, 3]];
      expect(pairs(runGreedyMatching(input(3, 4, votes)))).toEqual(expected);
    });

    it("같은 시드면 몇 번을 돌려도 같은 결과", () => {
      const first = runGreedyMatching(input(3, 4, votes));
      for (let i = 0; i < 20; i++) {
        expect(runGreedyMatching(input(3, 4, votes))).toEqual(first);
      }
    });

    it("시드에 따라 양쪽 결과가 모두 나올 수 있다 (한쪽으로 치우치지 않음)", () => {
      const outcomes = new Set<string>();
      for (let s = 0; s < 50; s++) {
        const result = runGreedyMatching({ ...input(3, 4, votes), randomSeed: `seed-${s}` });
        outcomes.add(JSON.stringify(pairs(result)));
      }
      expect(outcomes).toEqual(new Set(["[[1,2]]", "[[1,3]]"]));
    });
  });

  it("maxRank 1: 서로 1순위로 고른 사람끼리만 매칭", () => {
    const votes = [...ballot(1, 2), ...ballot(2, 1), ...ballot(3, 1), ...ballot(4, 3)];
    const result = runGreedyMatching(input(1, 4, votes));
    expect(pairs(result)).toEqual([[1, 2]]);
    expect(result[0]!.matchScore).toBe(2);
  });

  it("maxRank 19: 20명 전원이 19순위까지 투표해도 정상 동작", () => {
    const all = ids(20);
    // 각자 자기 다음 번호부터 순서대로 투표 → i와 i+1은 서로 1순위/19순위
    const votes = all.flatMap((voter) =>
      ballot(voter, ...all.map((_, k) => ((voter - 1 + k + 1) % 20) + 1).slice(0, 19)),
    );
    const result = runGreedyMatching(input(19, 20, votes));
    const matched = result.flatMap((r) => [r.a, r.b]);
    expect(new Set(matched).size).toBe(matched.length);
    expect(result.every((r) => r.matchScore >= 2 && r.matchScore <= 38)).toBe(true);
  });
});

describe("속성 기반 테스트 (무작위 이벤트)", () => {
  it("한 참여자는 최대 한 명과만 매칭된다", () => {
    fc.assert(
      fc.property(arbEvent, fc.string(), ({ maxRank, participants, votes }, seed) => {
        const result = runGreedyMatching({ maxRank, activeParticipantIds: participants, votes, randomSeed: seed });
        const matched = result.flatMap((r) => [r.a, r.b]);
        expect(new Set(matched).size).toBe(matched.length);
      }),
    );
  });

  it("모든 매칭은 상호 선택이고, 점수는 공식과 일치한다", () => {
    fc.assert(
      fc.property(arbEvent, ({ maxRank, participants, votes }) => {
        const rankOf = (a: number, b: number) =>
          votes.find((v) => v.voterId === a && v.targetId === b)?.rank;
        for (const r of runGreedyMatching({ maxRank, activeParticipantIds: participants, votes, randomSeed: "s" })) {
          expect(rankOf(r.a, r.b)).toBe(r.rankAToB);
          expect(rankOf(r.b, r.a)).toBe(r.rankBToA);
          expect(r.matchScore).toBe(
            calculateRankScore(r.rankAToB, maxRank) + calculateRankScore(r.rankBToA, maxRank),
          );
        }
      }),
    );
  });

  it("확정 순서대로 점수가 내려간다 (높은 점수부터 매칭)", () => {
    fc.assert(
      fc.property(arbEvent, ({ maxRank, participants, votes }) => {
        const result = runGreedyMatching({ maxRank, activeParticipantIds: participants, votes, randomSeed: "s" });
        for (let i = 1; i < result.length; i++) {
          expect(result[i]!.matchScore).toBeLessThanOrEqual(result[i - 1]!.matchScore);
        }
      }),
    );
  });

  it("남은 후보 중 매칭 가능한 쌍이 없을 때까지 확정한다", () => {
    fc.assert(
      fc.property(arbEvent, ({ maxRank, participants, votes }) => {
        const inp = { maxRank, activeParticipantIds: participants, votes, randomSeed: "s" };
        const matched = new Set(runGreedyMatching(inp).flatMap((r) => [r.a, r.b]));
        for (const c of buildCandidates(inp)) {
          expect(matched.has(c.a) || matched.has(c.b)).toBe(true);
        }
      }),
    );
  });

  it("투표 데이터 순서가 바뀌어도 결과가 같다", () => {
    fc.assert(
      fc.property(arbEvent, fc.integer(), ({ maxRank, participants, votes }, salt) => {
        const shuffled = [...votes].sort(
          (x, y) => ((x.voterId * 31 + x.targetId + salt) % 7) - ((y.voterId * 31 + y.targetId + salt) % 7),
        );
        const a = runGreedyMatching({ maxRank, activeParticipantIds: participants, votes, randomSeed: "s" });
        const b = runGreedyMatching({ maxRank, activeParticipantIds: [...participants].reverse(), votes: shuffled, randomSeed: "s" });
        expect(b).toEqual(a);
      }),
    );
  });
});
