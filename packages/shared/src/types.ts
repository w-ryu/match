/** 참여자 ID (DB participants.id) */
export type ParticipantId = number;

/** votes 테이블 한 행 */
export interface VoteRow {
  voterId: ParticipantId;
  targetId: ParticipantId;
  /** 1 = 1순위 */
  rank: number;
}

export type EventStatus = "DRAFT" | "OPEN" | "VOTING" | "CLOSED" | "PUBLISHED";
