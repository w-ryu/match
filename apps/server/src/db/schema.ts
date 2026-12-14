import type { ColumnType, Generated } from "kysely";
import type { EventStatus } from "@match/shared";

/**
 * Kysely 테이블 타입. migrations/*.sql 과 1:1로 맞춘다.
 * Generated<T>  : DB 기본값이 있어서 INSERT 때 생략 가능
 * ColumnType<S, I, U> : 조회(Select) / 삽입(Insert) / 수정(Update) 타입이 다를 때
 */

type CreatedAt = Generated<Date>;
type UpdatedAt = ColumnType<Date, Date | undefined, Date>;
/** JSONB: 조회 시 파싱된 값, 쓰기는 jsonb() 헬퍼로 만든 SQL 표현식 */
type Jsonb = ColumnType<unknown, unknown, unknown>;

export interface EventsTable {
  id: Generated<number>;
  name: string;
  status: Generated<EventStatus>;
  max_participants: number;
  max_selection_rank: number;
  random_seed: string;
  created_at: CreatedAt;
  updated_at: UpdatedAt;
}

export interface ParticipantsTable {
  id: Generated<number>;
  event_id: number;
  number: number;
  nickname: string | null;
  is_active: Generated<boolean>;
  /** 손님 기기의 토큰 해시. 번호를 아직 아무도 고르지 않았으면 null */
  token_hash: string | null;
  /** 손님이 번호를 고른 시각. 관리자가 해제하면 null */
  claimed_at: Date | null;
  /** 관리자가 번호를 등록한 시각 */
  joined_at: CreatedAt;
}

export interface VotesTable {
  id: Generated<number>;
  event_id: number;
  voter_id: number;
  target_id: number;
  rank: number;
  created_at: CreatedAt;
}

export interface BallotsTable {
  event_id: number;
  voter_id: number;
  submitted_at: UpdatedAt;
}

export interface MatchResultsTable {
  id: Generated<number>;
  event_id: number;
  participant_a: number;
  participant_b: number;
  rank_a_to_b: number;
  rank_b_to_a: number;
  match_score: number;
  match_order: number;
  max_rank_used: number;
}

export interface PopularityResultsTable {
  event_id: number;
  participant_id: number;
  total_votes: number;
  total_score: number;
  final_rank: number;
  is_awarded: boolean;
  max_rank_used: number;
}

export interface PopularityRankCountsTable {
  event_id: number;
  participant_id: number;
  rank: number;
  vote_count: number;
  weighted_score: number;
}

export interface EventAuditLogsTable {
  id: Generated<number>;
  event_id: number;
  action: string;
  actor: string;
  before: Jsonb;
  after: Jsonb;
  created_at: CreatedAt;
}

export interface SchemaMigrationsTable {
  name: string;
  applied_at: CreatedAt;
}

export interface Database {
  events: EventsTable;
  participants: ParticipantsTable;
  votes: VotesTable;
  ballots: BallotsTable;
  match_results: MatchResultsTable;
  popularity_results: PopularityResultsTable;
  popularity_rank_counts: PopularityRankCountsTable;
  event_audit_logs: EventAuditLogsTable;
  schema_migrations: SchemaMigrationsTable;
}
