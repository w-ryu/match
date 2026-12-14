import { createHash, randomBytes } from "node:crypto";
import type { Kysely } from "kysely";
import type { EventStatus } from "@match/shared";
import type { Database } from "../db/schema";
import { AppError } from "../errors";
import { writeAudit } from "./audit";
import { lockEvent } from "./locks";

/**
 * 참여 번호 관리.
 *
 * 흐름 (매장 공용 폰·태블릿 기준)
 *  1. 관리자가 번호를 등록한다 (1 ~ 정원 범위, 아직 아무 기기도 쓰지 않음)
 *  2. 투표가 시작되면 손님이 공용 기기에서 자기 번호를 누른다 (claim)
 *     → 그 기기에 손님 토큰 쿠키가 생기고, 번호는 "선택됨"으로 잠긴다
 *  3. 투표를 마치면 기기는 쿠키를 지우고 번호판으로 돌아간다 (leave) — 번호는 계속 잠김
 *  4. 잘못 골랐거나 다시 투표해야 하면 관리자가 번호를 해제(release)한다
 */

/** 손님 토큰은 원문을 저장하지 않고 SHA-256 해시만 저장한다 (DB가 유출돼도 쿠키 재사용 불가) */
export function hashGuestToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** 인증된 손님 정보 (요청마다 토큰으로 조회) */
export interface GuestContext {
  participantId: number;
  number: number;
  nickname: string | null;
  isActive: boolean;
  eventId: number;
  eventName: string;
  eventStatus: EventStatus;
  maxSelectionRank: number;
}

/** 손님 첫 화면에 보여 줄 "현재 이벤트": 준비(DRAFT)가 아닌 가장 최근 이벤트 */
const VISIBLE_TO_GUESTS: readonly EventStatus[] = ["OPEN", "VOTING", "CLOSED", "PUBLISHED"];

/** 결과가 계산된 뒤에는 참여자를 바꿀 수 없음 */
const RESULT_LOCKED: readonly EventStatus[] = ["CLOSED", "PUBLISHED"];

/** 번호 삭제는 투표 시작 전에만 (투표 중 삭제하면 다른 사람의 투표가 함께 사라짐) */
const REMOVABLE: readonly EventStatus[] = ["DRAFT", "OPEN"];

export class ParticipantService {
  constructor(
    private readonly db: Kysely<Database>,
    private readonly actor = "admin",
  ) {}

  // ── 손님 ────────────────────────────────────────────────

  /** 손님 첫 화면: 현재 이벤트와 번호판 (활성 번호만, 선택 여부 포함) */
  async currentBoard() {
    const event = await this.db
      .selectFrom("events")
      .select(["id", "name", "status", "max_selection_rank"])
      .where("status", "in", VISIBLE_TO_GUESTS)
      .orderBy("id", "desc")
      .executeTakeFirst();
    if (!event) return { event: null, numbers: [] };

    const numbers = await this.db
      .selectFrom("participants")
      .select(["number", "token_hash"])
      .where("event_id", "=", event.id)
      .where("is_active", "=", true)
      .orderBy("number")
      .execute();

    return {
      event: {
        id: event.id,
        name: event.name,
        status: event.status,
        maxSelectionRank: event.max_selection_rank,
      },
      numbers: numbers.map((n) => ({ number: n.number, claimed: n.token_hash !== null })),
    };
  }

  /**
   * 손님이 자기 번호를 고른다. 투표 중에만 가능하고, 이미 선택된 번호는 고를 수 없다.
   * 이벤트 행을 FOR UPDATE로 잠그므로 두 기기에서 같은 번호를 동시에 눌러도 한 쪽만 성공한다.
   */
  async claim(eventId: number, number: number): Promise<{ token: string; guest: GuestContext }> {
    const token = randomBytes(32).toString("base64url");

    const participantId = await this.db.transaction().execute(async (trx) => {
      const event = await lockEvent(trx, eventId, "update");
      if (event.status !== "VOTING") {
        throw new AppError(409, "CLAIM_CLOSED", { status: event.status });
      }

      const participant = await trx
        .selectFrom("participants")
        .select(["id", "is_active", "token_hash"])
        .where("event_id", "=", eventId)
        .where("number", "=", number)
        .executeTakeFirst();
      if (!participant || !participant.is_active) throw new AppError(404, "NUMBER_NOT_AVAILABLE");
      if (participant.token_hash !== null) throw new AppError(409, "NUMBER_TAKEN");

      await trx
        .updateTable("participants")
        .set({ token_hash: hashGuestToken(token), claimed_at: new Date() })
        .where("id", "=", participant.id)
        .execute();
      return participant.id;
    });

    const guest = await this.findGuest("id", participantId);
    return { token, guest: guest! };
  }

  /** 쿠키 토큰 → 손님. 없거나 틀리면(해제된 경우 포함) null */
  findGuestByToken(token: string): Promise<GuestContext | null> {
    return this.findGuest("token", hashGuestToken(token));
  }

  private async findGuest(by: "token" | "id", value: string | number): Promise<GuestContext | null> {
    const query = this.db
      .selectFrom("participants as p")
      .innerJoin("events as e", "e.id", "p.event_id")
      .select([
        "p.id as participantId",
        "p.number",
        "p.nickname",
        "p.is_active as isActive",
        "e.id as eventId",
        "e.name as eventName",
        "e.status as eventStatus",
        "e.max_selection_rank as maxSelectionRank",
      ]);
    const row = await (by === "token"
      ? query.where("p.token_hash", "=", value as string)
      : query.where("p.id", "=", value as number)
    ).executeTakeFirst();
    return row ?? null;
  }

  /** 투표 화면에서 고를 수 있는 번호: 같은 이벤트의 활성 번호 중 본인 제외 */
  async candidateNumbers(guest: GuestContext): Promise<number[]> {
    const rows = await this.db
      .selectFrom("participants")
      .select("number")
      .where("event_id", "=", guest.eventId)
      .where("is_active", "=", true)
      .where("id", "!=", guest.participantId)
      .orderBy("number")
      .execute();
    return rows.map((r) => r.number);
  }

  // ── 관리자 ──────────────────────────────────────────────

  async listForAdmin(eventId: number) {
    await this.assertEventExists(eventId);
    const rows = await this.db
      .selectFrom("participants as p")
      .leftJoin("ballots as b", (join) =>
        join.onRef("b.event_id", "=", "p.event_id").onRef("b.voter_id", "=", "p.id"),
      )
      .select([
        "p.id",
        "p.number",
        "p.nickname",
        "p.is_active as isActive",
        "p.joined_at as registeredAt",
        "p.claimed_at as claimedAt",
        "b.submitted_at as submittedAt",
      ])
      .where("p.event_id", "=", eventId)
      .orderBy("p.number")
      .execute();
    return rows;
  }

  /**
   * 번호 등록 (여러 개 한 번에). 이미 등록된 번호는 건너뛴다.
   * 결과 계산 전(DRAFT/OPEN/VOTING)까지 가능 — 늦게 온 손님도 투표 중에 추가할 수 있다.
   */
  async register(eventId: number, numbers: number[]) {
    return this.db.transaction().execute(async (trx) => {
      const event = await lockEvent(trx, eventId, "update");
      if (RESULT_LOCKED.includes(event.status)) {
        throw new AppError(409, "PARTICIPANTS_LOCKED", { status: event.status });
      }

      const invalid = numbers.filter((n) => !Number.isInteger(n) || n < 1 || n > event.max_participants);
      if (invalid.length > 0) {
        throw new AppError(422, "INVALID_NUMBER", { numbers: invalid, maxParticipants: event.max_participants });
      }

      const existing = new Set(
        (await trx.selectFrom("participants").select("number").where("event_id", "=", eventId).execute()).map(
          (p) => p.number,
        ),
      );
      const added = [...new Set(numbers)].filter((n) => !existing.has(n)).sort((a, b) => a - b);
      const skipped = [...new Set(numbers)].filter((n) => existing.has(n)).sort((a, b) => a - b);

      if (added.length > 0) {
        await trx
          .insertInto("participants")
          .values(added.map((number) => ({ event_id: eventId, number, token_hash: null })))
          .execute();
        await writeAudit(trx, {
          eventId,
          action: "PARTICIPANTS_REGISTERED",
          actor: this.actor,
          before: null,
          after: { numbers: added, status: event.status },
        });
      }
      return { added, skipped };
    });
  }

  /** 번호 삭제. 투표 시작 전, 아직 아무도 고르지 않은 번호만 */
  async remove(eventId: number, participantId: number) {
    return this.db.transaction().execute(async (trx) => {
      const event = await lockEvent(trx, eventId, "update");
      if (!REMOVABLE.includes(event.status)) {
        throw new AppError(409, "REMOVE_NOT_ALLOWED", { status: event.status });
      }
      const participant = await this.findForAdmin(trx, eventId, participantId);
      if (participant.token_hash !== null) throw new AppError(409, "PARTICIPANT_CLAIMED");

      await trx.deleteFrom("participants").where("id", "=", participantId).execute();
      await writeAudit(trx, {
        eventId,
        action: "PARTICIPANT_REMOVED",
        actor: this.actor,
        before: { number: participant.number },
        after: null,
      });
      return { id: participantId, number: participant.number };
    });
  }

  /**
   * 번호 해제: 그 번호를 쓰던 기기의 토큰을 지워서 다시 고를 수 있게 한다.
   * 이미 제출한 투표는 지우지 않는다 → 같은 손님이 다시 고르면 이전 선택이 채워진 채로 수정할 수 있다.
   */
  async release(eventId: number, participantId: number) {
    return this.db.transaction().execute(async (trx) => {
      const event = await lockEvent(trx, eventId, "update");
      if (RESULT_LOCKED.includes(event.status)) {
        throw new AppError(409, "PARTICIPANTS_LOCKED", { status: event.status });
      }
      const participant = await this.findForAdmin(trx, eventId, participantId);
      if (participant.token_hash === null) return { id: participantId, number: participant.number };

      await trx
        .updateTable("participants")
        .set({ token_hash: null, claimed_at: null })
        .where("id", "=", participantId)
        .execute();
      await writeAudit(trx, {
        eventId,
        action: "PARTICIPANT_RELEASED",
        actor: this.actor,
        before: { number: participant.number },
        after: { number: participant.number, status: event.status },
      });
      return { id: participantId, number: participant.number };
    });
  }

  /**
   * 활성/비활성. 투표 중 비활성화하면 그 번호의 투표와 받은 표는
   * 결과 계산에서 제외된다 (DB에는 남겨 둠 → 다시 활성화하면 복구).
   */
  async setActive(eventId: number, participantId: number, isActive: boolean) {
    return this.db.transaction().execute(async (trx) => {
      const event = await lockEvent(trx, eventId, "update");
      if (RESULT_LOCKED.includes(event.status)) {
        throw new AppError(409, "PARTICIPANTS_LOCKED", { status: event.status });
      }
      const participant = await this.findForAdmin(trx, eventId, participantId);
      if (participant.is_active === isActive) return { id: participant.id, number: participant.number, isActive };

      await trx.updateTable("participants").set({ is_active: isActive }).where("id", "=", participantId).execute();
      await writeAudit(trx, {
        eventId,
        action: "PARTICIPANT_TOGGLED",
        actor: this.actor,
        before: { number: participant.number, isActive: participant.is_active },
        after: { number: participant.number, isActive, status: event.status },
      });
      return { id: participant.id, number: participant.number, isActive };
    });
  }

  private async findForAdmin(db: Kysely<Database>, eventId: number, participantId: number) {
    const participant = await db
      .selectFrom("participants")
      .select(["id", "number", "is_active", "token_hash"])
      .where("id", "=", participantId)
      .where("event_id", "=", eventId)
      .executeTakeFirst();
    if (!participant) throw AppError.notFound("PARTICIPANT_NOT_FOUND");
    return participant;
  }

  private async assertEventExists(eventId: number): Promise<void> {
    const event = await this.db.selectFrom("events").select("id").where("id", "=", eventId).executeTakeFirst();
    if (!event) throw AppError.notFound("EVENT_NOT_FOUND");
  }
}
