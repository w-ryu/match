import type { EventStatus } from "@match/shared";

export type { EventStatus };

export interface EventDto {
  id: number;
  name: string;
  entryCode: string;
  status: EventStatus;
  maxParticipants: number;
  maxSelectionRank: number;
  joinedCount: number;
  activeCount: number;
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
  joinedAt: string;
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
  action: "EVENT_CREATED" | "SETTINGS_CHANGED" | "STATUS_CHANGED" | "VOTING_RESET" | "PARTICIPANT_TOGGLED";
  actor: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
}

export interface PublicEventDto {
  name: string;
  status: EventStatus;
  joinable: boolean;
}

export interface GuestInfo {
  event: { name: string; status: EventStatus; entryCode: string; maxSelectionRank: number };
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
