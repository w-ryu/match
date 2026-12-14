import { POPULARITY_AWARD_COUNT } from "./constants";
import { calculateRankScore } from "./scoring";
import type { ParticipantId, VoteRow } from "./types";

/**
 * 인기투표 — 받은 표를 순위별 점수로 환산해 순위를 매긴다.
 * 순위별 득표수는 고정 길이가 아니라 maxRank 길이의 배열이다.
 */

export interface PopularityInput {
  maxRank: number;
  activeParticipantIds: readonly ParticipantId[];
  votes: readonly VoteRow[];
  /** 수상 기준 순위. 기본 3, maxRank와 무관 */
  awardCount?: number;
}

export interface PopularityEntry {
  participantId: ParticipantId;
  /** rankCounts[i] = (i + 1)순위로 받은 표 수. 길이 = maxRank */
  rankCounts: number[];
  /** weightedScores[i] = rankCounts[i] × score(i + 1) */
  weightedScores: number[];
  totalVotes: number;
  totalScore: number;
  /** 공동 순위 허용 (1, 1, 3 …) */
  finalRank: number;
  isAwarded: boolean;
}

/**
 * 순위 비교 (음수면 x가 높음).
 * 총점 → 1순위 득표 → 2순위 득표 → … → maxRank순위 득표.
 * 0을 돌려주면 완전 동점 = 공동 순위.
 */
export function comparePopularity(
  x: Pick<PopularityEntry, "totalScore" | "rankCounts">,
  y: Pick<PopularityEntry, "totalScore" | "rankCounts">,
): number {
  if (x.totalScore !== y.totalScore) return y.totalScore - x.totalScore;
  const length = Math.max(x.rankCounts.length, y.rankCounts.length);
  for (let i = 0; i < length; i++) {
    const diff = (y.rankCounts[i] ?? 0) - (x.rankCounts[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function calculatePopularity(input: PopularityInput): PopularityEntry[] {
  const { maxRank, votes } = input;
  const awardCount = input.awardCount ?? POPULARITY_AWARD_COUNT;
  if (!Number.isInteger(maxRank) || maxRank < 1) throw new Error("Invalid rank");

  const active = new Set(input.activeParticipantIds);
  const counts = new Map<ParticipantId, number[]>();
  for (const id of active) counts.set(id, new Array<number>(maxRank).fill(0));

  for (const vote of votes) {
    if (!active.has(vote.voterId) || !active.has(vote.targetId)) continue;
    calculateRankScore(vote.rank, maxRank); // 범위 검증
    const row = counts.get(vote.targetId)!;
    row[vote.rank - 1]! += 1;
  }

  const entries = [...counts].map(([participantId, rankCounts]): PopularityEntry => {
    const weightedScores = rankCounts.map(
      (count, i) => count * calculateRankScore(i + 1, maxRank),
    );
    return {
      participantId,
      rankCounts,
      weightedScores,
      totalVotes: rankCounts.reduce((sum, n) => sum + n, 0),
      totalScore: weightedScores.reduce((sum, n) => sum + n, 0),
      finalRank: 0,
      isAwarded: false,
    };
  });

  // 동점이면 화면 표시 순서만 참여자 ID로 고정 (순위에는 영향 없음)
  entries.sort((x, y) => comparePopularity(x, y) || x.participantId - y.participantId);

  // 표준 경쟁 순위: 앞 사람과 완전 동점이면 같은 순위, 아니면 (위치 + 1)
  entries.forEach((entry, index) => {
    const prev = entries[index - 1];
    entry.finalRank =
      prev && comparePopularity(prev, entry) === 0 ? prev.finalRank : index + 1;
    entry.isAwarded = entry.finalRank <= awardCount && entry.totalScore > 0;
  });

  return entries;
}
