import type { EventStatus } from "@match/shared";

export type { EventStatus };

export interface EventDto {
  id: number;
  name: string;
  status: EventStatus;
  maxParticipants: number;
  maxSelectionRank: number;
  /** 관리자가 등록한 번호 수 */
  registeredCount: number;
  activeCount: number;
  /** 손님이 기기에서 고른 번호 수 */
  claimedCount: number;
  /** 등록된 가장 큰 번호 (정원을 이보다 줄일 수 없음) */
  highestNumber: number;
  settingsEditable: boolean;
  resettable: boolean;
  limits: { maxSelectionRankBySettings: number; maxSelectionRankByActive: number };
  createdAt: string;
  updatedAt: string;
}

export interface ParticipantDto {
  id: number;
  number: number;
  nickname: string | null;
  isActive: boolean;
  registeredAt: string;
  /** 손님이 기기에서 이 번호를 고른 시각. null이면 아직 아무도 안 고름 */
  claimedAt: string | null;
  submittedAt: string | null;
}

export type VoteStatus = "SUBMITTED" | "NOT_SUBMITTED" | "INACTIVE";

export interface VotesStatusDto {
  status: EventStatus;
  maxSelectionRank: number;
  summary: { activeCount: number; submittedCount: number };
  rows: {
    participantId: number;
    number: number;
    nickname: string | null;
    isActive: boolean;
    /** 길이 = maxSelectionRank, 비어 있으면 null */
    ranks: (number | null)[];
    status: VoteStatus;
    submittedAt: string | null;
  }[];
}

export interface AuditLogDto {
  id: number;
  action:
    | "EVENT_CREATED"
    | "SETTINGS_CHANGED"
    | "STATUS_CHANGED"
    | "VOTING_RESET"
    | "PARTICIPANT_TOGGLED"
    | "PARTICIPANTS_REGISTERED"
    | "PARTICIPANT_REMOVED"
    | "PARTICIPANT_RELEASED";
  actor: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
}

/** 손님 첫 화면 번호판 (결과 발표 후에는 results 포함) */
export interface BoardDto {
  event: { id: number; name: string; status: EventStatus; maxSelectionRank: number } | null;
  numbers: { number: number; claimed: boolean }[];
  results: PublicResultsDto | null;
}

/** 손님에게 공개하는 결과: 커플 번호, 인기투표 수상 번호 */
export interface PublicResultsDto {
  couples: { a: number; b: number }[];
  popular: { number: number; rank: number }[];
}

/** 관리자 결과 화면 */
export interface ResultsDto {
  status: EventStatus;
  /** 계산 당시 최대 선택 순위 (순위별 득표 열 수) */
  maxRankUsed: number;
  matches: {
    order: number;
    numberA: number;
    numberB: number;
    rankAToB: number;
    rankBToA: number;
    matchScore: number;
  }[];
  popularity: {
    number: number;
    totalVotes: number;
    totalScore: number;
    finalRank: number;
    isAwarded: boolean;
    /** 길이 = maxRankUsed */
    rankCounts: number[];
  }[];
}

export interface GuestInfo {
  event: { id: number; name: string; status: EventStatus; maxSelectionRank: number };
  me: { number: number; nickname: string | null; isActive: boolean };
}

export interface BallotDto {
  targetNumbers: number[];
  submittedAt: string | null;
}

export interface GuestMeDto extends GuestInfo {
  /** 고를 수 있는 번호 (활성, 본인 제외) */
  candidates: number[];
  ballot: BallotDto;
}
