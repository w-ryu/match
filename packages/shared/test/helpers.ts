import fc from "fast-check";
import type { VoteRow } from "../src";

/** ballot(1, 5, 2) → 1번이 5번을 1순위, 2번을 2순위로 투표 */
export function ballot(voterId: number, ...targetIds: number[]): VoteRow[] {
  return targetIds.map((targetId, i) => ({ voterId, targetId, rank: i + 1 }));
}

export function ids(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i + 1);
}

/** 무작위 이벤트: 참여자 2~20명, maxRank 1~(n-1), 각자 0~maxRank명 투표 */
export const arbEvent = fc
  .integer({ min: 2, max: 20 })
  .chain((n) =>
    fc.integer({ min: 1, max: n - 1 }).chain((maxRank) =>
      fc
        .tuple(
          ...ids(n).map((voter) =>
            fc.shuffledSubarray(
              ids(n).filter((id) => id !== voter),
              { minLength: 0, maxLength: maxRank },
            ),
          ),
        )
        .map((ballots) => ({
          n,
          maxRank,
          participants: ids(n),
          votes: ballots.flatMap((targets, i) => ballot(i + 1, ...targets)),
        })),
    ),
  );
