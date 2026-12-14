import { randomBytes } from "node:crypto";
import { sql, type Kysely, type Selectable, type Transaction } from "kysely";
import {
  DEFAULT_MAX_PARTICIPANTS,
  canTransition,
  defaultMaxSelectionRank,
  isSettingsEditable,
  validateSettings,
  validateStartVoting,
  type EventStatus,
} from "@match/shared";
import type { Database, EventsTable } from "../db/schema";
import { AppError } from "../errors";
import { writeAudit } from "./audit";

export type EventRow = Selectable<EventsTable>;
type Db = Kysely<Database> | Transaction<Database>;

export interface EventCounts {
  /** 입장한 전체 인원 */
  joinedCount: number;
  /** 활성 인원 (투표 시작 검증 기준) */
  activeCount: number;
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

/** 헷갈리는 글자(0/O, 1/I)를 뺀 32자. 256 % 32 === 0 이라 치우침 없음 */
const ENTRY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateEntryCode(length = 6): string {
  return [...randomBytes(length)]
    .map((byte) => ENTRY_CODE_ALPHABET[byte % ENTRY_CODE_ALPHABET.length])
    .join("");
}

function settingsSnapshot(e: EventRow) {
  return { maxParticipants: e.max_participants, maxSelectionRank: e.max_selection_rank };
}

const EMPTY_COUNTS: EventCounts = { joinedCount: 0, activeCount: 0 };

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
    const counts = await this.countsByEvent(
      this.db,
      events.map((e) => e.id),
    );
    return events.map((event) => ({ event, counts: counts.get(event.id) ?? EMPTY_COUNTS }));
  }

  async get(id: number): Promise<EventDetail> {
    const event = await this.db.selectFrom("events").selectAll().where("id", "=", id).executeTakeFirst();
    if (!event) throw AppError.notFound("EVENT_NOT_FOUND");
    return { event, counts: await this.counts(this.db, id) };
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

    const errors = validateSettings({ maxParticipants, maxSelectionRank, joinedCount: 0 });
    if (errors.length > 0) throw new AppError(422, "INVALID_SETTINGS", { errors });

    // 입장 코드가 우연히 겹치면(유니크 위반) 새 코드로 다시 시도
    for (let attempt = 1; ; attempt++) {
      try {
        const event = await this.db.transaction().execute(async (trx) => {
          const row = await trx
            .insertInto("events")
            .values({
              name: input.name,
              entry_code: generateEntryCode(),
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
      } catch (err) {
        if ((err as { code?: string }).code === "23505" && attempt < 5) continue;
        throw err;
      }
    }
  }

  // ── 설정 변경 ───────────────────────────────────────────

  async updateSettings(id: number, patch: SettingsPatch): Promise<EventDetail> {
    return this.db.transaction().execute(async (trx) => {
      const event = await this.lockEvent(trx, id);

      if (!isSettingsEditable(event.status)) {
        throw new AppError(409, "SETTINGS_LOCKED", { status: event.status });
      }

      const counts = await this.counts(trx, id);
      const next = {
        maxParticipants: patch.maxParticipants ?? event.max_participants,
        maxSelectionRank: patch.maxSelectionRank ?? event.max_selection_rank,
      };

      // 자동 보정하지 않는다: 정원을 줄여서 순위가 범위를 넘으면 거부
      const errors = validateSettings({ ...next, joinedCount: counts.joinedCount });
      if (errors.length > 0) {
        throw new AppError(422, "INVALID_SETTINGS", { errors, joinedCount: counts.joinedCount });
      }

      const unchanged =
        next.maxParticipants === event.max_participants &&
        next.maxSelectionRank === event.max_selection_rank;
      if (unchanged) return { event, counts };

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
        after: settingsSnapshot(updated),
      });
      return { event: updated, counts };
    });
  }

  // ── 상태 전이 ───────────────────────────────────────────

  /** DRAFT → OPEN (참여자 입장 시작) */
  open(id: number): Promise<EventDetail> {
    return this.transition(id, "OPEN");
  }

  /** OPEN → VOTING. 실제 활성 인원으로 최대 선택 순위를 다시 검증 */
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

  private async transition(
    id: number,
    to: EventStatus,
    guard?: (event: EventRow, counts: EventCounts) => void,
  ): Promise<EventDetail> {
    return this.db.transaction().execute(async (trx) => {
      const event = await this.lockEvent(trx, id);
      if (!canTransition(event.status, to)) {
        throw new AppError(409, "INVALID_TRANSITION", { from: event.status, to });
      }

      const counts = await this.counts(trx, id);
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

  // ── 내부 ────────────────────────────────────────────────

  /** 이벤트 행 잠금. 같은 이벤트의 다른 변경·투표 제출은 이 트랜잭션이 끝날 때까지 대기 */
  private async lockEvent(trx: Transaction<Database>, id: number): Promise<EventRow> {
    const event = await trx
      .selectFrom("events")
      .selectAll()
      .where("id", "=", id)
      .forUpdate()
      .executeTakeFirst();
    if (!event) throw AppError.notFound("EVENT_NOT_FOUND");
    return event;
  }

  private async counts(db: Db, eventId: number): Promise<EventCounts> {
    return (await this.countsByEvent(db, [eventId])).get(eventId) ?? EMPTY_COUNTS;
  }

  private async countsByEvent(db: Db, eventIds: number[]): Promise<Map<number, EventCounts>> {
    if (eventIds.length === 0) return new Map();
    const rows = await db
      .selectFrom("participants")
      .select([
        "event_id",
        sql<number>`count(*)::int`.as("joined"),
        sql<number>`(count(*) FILTER (WHERE is_active))::int`.as("active"),
      ])
      .where("event_id", "in", eventIds)
      .groupBy("event_id")
      .execute();
    return new Map(rows.map((r) => [r.event_id, { joinedCount: r.joined, activeCount: r.active }]));
  }
}
