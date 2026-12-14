import type { ParticipantId, VoteRow } from "./types";

export type BallotErrorCode =
  | "EMPTY_BALLOT"
  | "RANK_EXCEEDS_MAX"
  | "DUPLICATE_TARGET"
  | "SELF_VOTE"
  | "INACTIVE_TARGET";

export interface BallotInput {
  voterId: ParticipantId;
  /** 순서 = 순위. targetIds[0]이 1순위 */
  targetIds: readonly ParticipantId[];
  maxRank: number;
  /** 같은 이벤트의 활성 참여자 ID */
  activeParticipantIds: ReadonlySet<ParticipantId>;
}

/**
 * 투표지 검증. 순위는 배열 위치로 정해지므로 "중간 순위가 빈" 투표지는
 * 구조적으로 만들 수 없다.
 */
export function validateBallot(input: BallotInput): BallotErrorCode | null {
  const { voterId, targetIds, maxRank, activeParticipantIds } = input;

  if (targetIds.length === 0) return "EMPTY_BALLOT";
  if (targetIds.length > maxRank) return "RANK_EXCEEDS_MAX";
  if (new Set(targetIds).size !== targetIds.length) return "DUPLICATE_TARGET";
  if (targetIds.includes(voterId)) return "SELF_VOTE";
  if (targetIds.some((id) => !activeParticipantIds.has(id))) {
    return "INACTIVE_TARGET";
  }
  return null;
}

/** 검증된 투표지를 votes 행으로 변환 (rank = index + 1) */
export function ballotToVoteRows(
  voterId: ParticipantId,
  targetIds: readonly ParticipantId[],
): VoteRow[] {
  return targetIds.map((targetId, index) => ({
    voterId,
    targetId,
    rank: index + 1,
  }));
}
