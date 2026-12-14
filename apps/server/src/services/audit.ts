import type { Kysely, Transaction } from "kysely";
import { jsonb } from "../db/connection";
import type { Database } from "../db/schema";

export type AuditAction =
  | "EVENT_CREATED"
  | "SETTINGS_CHANGED"
  | "STATUS_CHANGED"
  | "VOTING_RESET"
  | "PARTICIPANT_TOGGLED"
  | "PARTICIPANTS_REGISTERED"
  | "PARTICIPANT_REMOVED"
  | "PARTICIPANT_RELEASED";

export interface AuditEntry {
  eventId: number;
  action: AuditAction;
  actor: string;
  before: unknown;
  after: unknown;
}

/** 변경과 같은 트랜잭션에서 호출해야 한다 (변경이 롤백되면 이력도 롤백) */
export async function writeAudit(
  db: Kysely<Database> | Transaction<Database>,
  entry: AuditEntry,
): Promise<void> {
  await db
    .insertInto("event_audit_logs")
    .values({
      event_id: entry.eventId,
      action: entry.action,
      actor: entry.actor,
      before: jsonb(entry.before),
      after: jsonb(entry.after),
    })
    .execute();
}
