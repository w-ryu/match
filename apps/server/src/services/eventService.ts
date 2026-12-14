import { randomBytes } from "node:crypto";
import { sql, type Kysely, type Transaction } from "kysely";
import {
  DEFAULT_MAX_PARTICIPANTS,
  canTransition,
  defaultMaxSelectionRank,
  isSettingsEditable,
  validateSettings,
  validateStartVoting,
  type EventStatus,
} from "@match/shared";
import type { Database } from "../db/schema";
import { AppError } from "../errors";
import { writeAudit } from "./audit";
import { lockEvent, type EventRow } from "./locks";

export type { EventRow };
type Db = Kysely<Database> | Transaction<Database>;

export interface EventCounts {
  /** 관리자가 등록한 번호 수 */
  registeredCount: number;
  /** 활성 번호 수 (투표 시작 검증 기준) */
  activeCount: number;
  /** 손님이 기기에서 고른 번호 수 */
  claimedCount: number;
  /** 등록된 가장 큰 번호 (정원 변경 검증용) */
  highestNumber: number;
}

export interface EventDetail {
  event: EventRow;
  counts: EventCounts;
}

export interface CreateEventInput {
  name: string;
  maxParticipants?: number | undefined;
  maxSelectionRank?: number | undefined;
}

export interface SettingsPatch {
  maxParticipants?: number | undefined;
  maxSelectionRank?: number | undefined;
}

function settingsSnapshot(e: EventRow) {
  return { maxParticipants: e.max_participants, maxSelectionRank: e.max_selection_rank };
}

export const EMPTY_COUNTS: EventCounts = { registeredCount: 0, activeCount: 0, claimedCount: 0, highestNumber: 0 };

/**
 * 이벤트 생성 / 설정 변경 / 상태 전이.
 *
 * 변경 작업은 모두 같은 패턴:
 *   트랜잭션 시작 → 이벤트 행 FOR UPDATE 잠금 → 상태·설정 검증 → 변경 → 이력 기록
 * 잠금 덕분에 "투표 시작"과 "설정 변경"이 동시에 들어와도 순서대로 처리된다.
 */
export class EventService {
  constructor(
    private readonly db: Kysely<Database>,
    private readonly actor = "admin",
  ) {}

  // ── 조회 ────────────────────────────────────────────────

  async list(): Promise<EventDetail[]> {
    const events = await this.db.selectFrom("events").selectAll().orderBy("id", "desc").execute();
    const counts = await countsByEvent(
      this.db,
      events.map((e) => e.id),
    );
    return events.map((event) => ({ event, counts: counts.get(event.id) ?? EMPTY_COUNTS }));
  }

  async get(id: number): Promise<EventDetail> {
    const event = await this.db.selectFrom("events").selectAll().where("id", "=", id).executeTakeFirst();
    if (!event) throw AppError.notFound("EVENT_NOT_FOUND");
    return { event, counts: await eventCounts(this.db, id) };
  }

  async auditLogs(id: number) {
    await this.get(id); // 존재 확인
    return this.db
      .selectFrom("event_audit_logs")
      .select(["id", "action", "actor", "before", "after", "created_at"])
      .where("event_id", "=", id)
      .orderBy("id", "desc")
      .execute();
  }

  // ── 생성 ────────────────────────────────────────────────

  async create(input: CreateEventInput): Promise<EventDetail> {
    const maxParticipants = input.maxParticipants ?? DEFAULT_MAX_PARTICIPANTS;
    // 순위를 안 주면 기본 3, 정원이 4명 미만이면 가능한 최대값
    const maxSelectionRank = input.maxSelectionRank ?? defaultMaxSelectionRank(maxParticipants);

    const errors = validateSettings({ maxParticipants, maxSelectionRank, highestRegisteredNumber: 0 });
    if (errors.length > 0) throw new AppError(422, "INVALID_SETTINGS", { errors });

    const event = await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .insertInto("events")
        .values({
          name: input.name,
          max_participants: maxParticipants,
          max_selection_rank: maxSelectionRank,
          random_seed: randomBytes(16).toString("hex"),
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      await writeAudit(trx, {
        eventId: row.id,
        action: "EVENT_CREATED",
        actor: this.actor,
        before: null,
        after: { name: row.name, ...settingsSnapshot(row) },
      });
      return row;
    });
    return { event, counts: EMPTY_COUNTS };
  }

  // ── 설정 변경 ───────────────────────────────────────────

  async updateSettings(id: number, patch: SettingsPatch): Promise<EventDetail> {
    return this.db.transaction().execute(async (trx) => {
      const event = await lockEvent(trx, id, "update");

      if (!isSettingsEditable(event.status)) {
        throw new AppError(409, "SETTINGS_LOCKED", { status: event.status });
      }

      const next = {
        maxParticipants: patch.maxParticipants ?? event.max_participants,
        maxSelectionRank: patch.maxSelectionRank ?? event.max_selection_rank,
      };

      /*
       * 정원을 줄이면 범위 밖(새 정원보다 큰) 번호 등록을 함께 삭제한다.
       * 설정을 바꿀 수 있는 준비·대기 상태에서는 손님이 번호를 고르거나 투표할 수 없어서
       * (초기화하면 선택도 모두 해제됨) 지워도 잃는 데이터가 없다.
       * 그래도 혹시 기기가 고른 번호가 있으면 지우지 않고 거부한다.
       */
      const outOfRange = await trx
        .selectFrom("participants")
        .select(["id", "number", "token_hash"])
        .where("event_id", "=", id)
        .where("number", ">", next.maxParticipants)
        .orderBy("number")
        .execute();
      const lockedHighest = Math.max(0, ...outOfRange.filter((p) => p.token_hash !== null).map((p) => p.number));

      // 순위는 자동 보정하지 않는다: 정원을 줄여서 순위가 범위를 넘으면 거부
      const errors = validateSettings({ ...next, highestRegisteredNumber: lockedHighest });
      if (errors.length > 0) {
        throw new AppError(422, "INVALID_SETTINGS", { errors, highestRegisteredNumber: lockedHighest });
      }

      // 저장하면 1 ~ 정원 번호를 모두 등록한다 (이미 있는 번호는 그대로)
      const registered = new Set(
        (await trx.selectFrom("participants").select("number").where("event_id", "=", id).execute()).map((p) => p.number),
      );
      const missingNumbers = Array.from({ length: next.maxParticipants }, (_, i) => i + 1).filter((n) => !registered.has(n));

      const unchanged =
        next.maxParticipants === event.max_participants &&
        next.maxSelectionRank === event.max_selection_rank;
      if (unchanged) {
        await this.registerNumbers(trx, id, missingNumbers, event.status);
        return { event, counts: await eventCounts(trx, id) };
      }

      const removedNumbers = outOfRange.map((p) => p.number);
      if (removedNumbers.length > 0) {
        await trx
          .deleteFrom("participants")
          .where(
            "id",
            "in",
            outOfRange.map((p) => p.id),
          )
          .execute();
      }

      const updated = await trx
        .updateTable("events")
        .set({
          max_participants: next.maxParticipants,
          max_selection_rank: next.maxSelectionRank,
          updated_at: new Date(),
        })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();

      await writeAudit(trx, {
        eventId: id,
        action: "SETTINGS_CHANGED",
        actor: this.actor,
        before: settingsSnapshot(event),
        after: { ...settingsSnapshot(updated), ...(removedNumbers.length > 0 ? { removedNumbers } : {}) },
      });
      await this.registerNumbers(trx, id, missingNumbers, event.status);
      return { event: updated, counts: await eventCounts(trx, id) };
    });
  }

  /** 빠진 번호 등록 + 이력 (설정 저장 시) */
  private async registerNumbers(trx: Transaction<Database>, eventId: number, numbers: number[], status: EventStatus) {
    if (numbers.length === 0) return;
    await trx
      .insertInto("participants")
      .values(numbers.map((number) => ({ event_id: eventId, number, token_hash: null })))
      .onConflict((oc) => oc.columns(["event_id", "number"]).doNothing())
      .execute();
    await writeAudit(trx, {
      eventId,
      action: "PARTICIPANTS_REGISTERED",
      actor: this.actor,
      before: null,
      after: { numbers, status, via: "settings" },
    });
  }

  // ── 상태 전이 ───────────────────────────────────────────

  /** DRAFT → OPEN (손님 화면에 "곧 투표가 시작돼요" 표시) */
  open(id: number): Promise<EventDetail> {
    return this.transition(id, "OPEN");
  }

  /** OPEN → VOTING. 실제 활성 번호 수로 최대 선택 순위를 다시 검증 */
  startVoting(id: number): Promise<EventDetail> {
    return this.transition(id, "VOTING", (event, counts) => {
      const error = validateStartVoting(event.max_selection_rank, counts.activeCount);
      if (error) {
        throw new AppError(422, error, {
          activeCount: counts.activeCount,
          maxSelectionRank: event.max_selection_rank,
          allowedMaxSelectionRank: Math.max(counts.activeCount - 1, 0),
        });
      }
    });
  }

  /** CLOSED → PUBLISHED (손님 화면에 결과 공개) */
  publish(id: number): Promise<EventDetail> {
    return this.transition(id, "PUBLISHED");
  }

  private async transition(
    id: number,
    to: EventStatus,
    guard?: (event: EventRow, counts: EventCounts) => void,
  ): Promise<EventDetail> {
    return this.db.transaction().execute(async (trx) => {
      const event = await lockEvent(trx, id, "update");
      if (!canTransition(event.status, to)) {
        throw new AppError(409, "INVALID_TRANSITION", { from: event.status, to });
      }

      const counts = await eventCounts(trx, id);
      guard?.(event, counts);

      const updated = await trx
        .updateTable("events")
        .set({ status: to, updated_at: new Date() })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();

      await writeAudit(trx, {
        eventId: id,
        action: "STATUS_CHANGED",
        actor: this.actor,
        before: { status: event.status },
        after: { status: to, activeCount: counts.activeCount, ...settingsSnapshot(updated) },
      });
      return { event: updated, counts };
    });
  }
}

// ── 집계 (다른 서비스에서도 사용) ─────────────────────────

export async function eventCounts(db: Db, eventId: number): Promise<EventCounts> {
  return (await countsByEvent(db, [eventId])).get(eventId) ?? EMPTY_COUNTS;
}

async function countsByEvent(db: Db, eventIds: number[]): Promise<Map<number, EventCounts>> {
  if (eventIds.length === 0) return new Map();
  const rows = await db
    .selectFrom("participants")
    .select([
      "event_id",
      sql<number>`count(*)::int`.as("registered"),
      sql<number>`(count(*) FILTER (WHERE is_active))::int`.as("active"),
      sql<number>`(count(*) FILTER (WHERE token_hash IS NOT NULL))::int`.as("claimed"),
      sql<number>`max(number)::int`.as("highest"),
    ])
    .where("event_id", "in", eventIds)
    .groupBy("event_id")
    .execute();
  return new Map(
    rows.map((r) => [
      r.event_id,
      { registeredCount: r.registered, activeCount: r.active, claimedCount: r.claimed, highestNumber: r.highest },
    ]),
  );
}
