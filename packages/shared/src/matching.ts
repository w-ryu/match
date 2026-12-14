import { calculateRankScore } from "./scoring";
import { cyrb53 } from "./hash";
import type { ParticipantId, VoteRow } from "./types";

/**
 * 커플 매칭 — Greedy 방식.
 *
 * 전체 점수 합이나 커플 수를 최대화하지 않는다.
 * "개별 커플의 점수가 높은 순서대로" 확정하고, 확정된 사람이 포함된 후보는 버린다.
 */

export interface MatchInput {
  maxRank: number;
  /** 결과 계산에 포함할 활성 참여자 */
  activeParticipantIds: readonly ParticipantId[];
  votes: readonly VoteRow[];
  /** 이벤트별 고정 시드 (events.random_seed) */
  randomSeed: string;
}

export interface MatchCandidate {
  /** 항상 a < b 로 정규화 */
  a: ParticipantId;
  b: ParticipantId;
  rankAToB: number;
  rankBToA: number;
  /** score(rankAToB) + score(rankBToA) */
  matchScore: number;
  /** min(rankAToB, rankBToA). 작을수록 높은 순위 */
  bestRank: number;
  /** 완전 동점일 때 쓰는 고정 랜덤 값 */
  tieKey: number;
}

export interface MatchResult extends MatchCandidate {
  /** 확정 순서 (1부터) */
  order: number;
}

/** 참여자 쌍마다 고정된 동점 처리 값. 후보 목록 순서와 무관하다. */
export function pairTieKey(
  randomSeed: string,
  a: ParticipantId,
  b: ParticipantId,
): number {
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return cyrb53(`${randomSeed}:${lo}:${hi}`);
}

/**
 * 투표 행을 "투표자 → (대상 → 순위)" 맵으로 만든다.
 * 활성 참여자끼리의 투표만 남기고, 잘못된 데이터는 예외로 알린다.
 */
function indexVotes(
  votes: readonly VoteRow[],
  active: ReadonlySet<ParticipantId>,
  maxRank: number,
): Map<ParticipantId, Map<ParticipantId, number>> {
  const byVoter = new Map<ParticipantId, Map<ParticipantId, number>>();

  for (const vote of votes) {
    if (!active.has(vote.voterId) || !active.has(vote.targetId)) continue;
    if (vote.voterId === vote.targetId) throw new Error("Self vote in data");
    calculateRankScore(vote.rank, maxRank); // 범위 검증 (잘못되면 throw)

    let targets = byVoter.get(vote.voterId);
    if (!targets) {
      targets = new Map();
      byVoter.set(vote.voterId, targets);
    }
    if (targets.has(vote.targetId)) throw new Error("Duplicate vote in data");
    targets.set(vote.targetId, vote.rank);
  }
  return byVoter;
}

/** 1단계: 상호 선택한 쌍만 후보로 만든다. */
export function buildCandidates(input: MatchInput): MatchCandidate[] {
  const { maxRank, randomSeed } = input;
  const active = new Set(input.activeParticipantIds);
  const byVoter = indexVotes(input.votes, active, maxRank);
  const candidates: MatchCandidate[] = [];

  for (const [voter, targets] of byVoter) {
    for (const [target, rankVoterToTarget] of targets) {
      if (voter > target) continue; // 쌍마다 한 번만 (a < b 쪽에서 처리)
      const rankBack = byVoter.get(target)?.get(voter);
      if (rankBack === undefined) continue; // 상호 선택 아님

      const a = voter;
      const b = target;
      candidates.push({
        a,
        b,
        rankAToB: rankVoterToTarget,
        rankBToA: rankBack,
        matchScore:
          calculateRankScore(rankVoterToTarget, maxRank) +
          calculateRankScore(rankBack, maxRank),
        bestRank: Math.min(rankVoterToTarget, rankBack),
        tieKey: pairTieKey(randomSeed, a, b),
      });
    }
  }
  return candidates;
}

/**
 * 후보 우선순위 비교 (음수면 x가 먼저).
 * 1) 합산 점수 높은 순
 * 2) 두 순위 중 더 높은 순위(작은 숫자)가 있는 쪽
 * 3) 고정 랜덤 값
 * 4) (해시 충돌 대비) 참여자 ID
 */
export function compareCandidates(x: MatchCandidate, y: MatchCandidate): number {
  return (
    y.matchScore - x.matchScore ||
    x.bestRank - y.bestRank ||
    x.tieKey - y.tieKey ||
    x.a - y.a ||
    x.b - y.b
  );
}

/**
 * 2단계: 우선순위대로 훑으면서 두 사람 모두 미매칭이면 확정.
 *
 * "최상위 후보 확정 → 관련 후보 제거 → 반복"을 정렬 한 번 + 순회 한 번으로 구현했다.
 * 정렬된 목록에서 앞의 후보가 확정되면 그 사람이 포함된 뒤쪽 후보는
 * 순회 중에 건너뛰어지므로 결과가 같다.
 */
export function runGreedyMatching(input: MatchInput): MatchResult[] {
  const sorted = buildCandidates(input).sort(compareCandidates);
  const matched = new Set<ParticipantId>();
  const results: MatchResult[] = [];

  for (const candidate of sorted) {
    if (matched.has(candidate.a) || matched.has(candidate.b)) continue;
    matched.add(candidate.a);
    matched.add(candidate.b);
    results.push({ ...candidate, order: results.length + 1 });
  }
  return results;
}
