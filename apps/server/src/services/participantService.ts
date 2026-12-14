import { createHash, randomBytes } from "node:crypto";
import type { Kysely } from "kysely";
import type { EventStatus } from "@match/shared";
import type { Database } from "../db/schema";
import { AppError } from "../errors";
import { writeAudit } from "./audit";
import { lockEvent } from "./locks";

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
  entryCode: string;
  maxSelectionRank: number;
}

/** 참여자 활성/비활성을 바꿀 수 없는 상태 (결과가 이미 계산됨) */
const PARTICIPANTS_LOCKED: readonly EventStatus[] = ["CLOSED", "PUBLISHED"];

export class ParticipantService {
  constructor(
    private readonly db: Kysely<Database>,
    private readonly actor = "admin",
  ) {}

  // ── 손님 ────────────────────────────────────────────────

  /** 입장 전 화면용 공개 정보 */
  async publicInfo(entryCode: string) {
    const event = await this.db
      .selectFrom("events")
      .select(["id", "name", "status", "max_participants"])
      .where("entry_code", "=", entryCode)
      .executeTakeFirst();
    if (!event) throw AppError.notFound("EVENT_NOT_FOUND");

    const { count } = await this.db
      .selectFrom("participants")
      .select((eb) => eb.fn.countAll<number>().as("count"))
      .where("event_id", "=", event.id)
      .executeTakeFirstOrThrow();

    return {
      name: event.name,
      status: event.status,
      joinable: event.status === "OPEN" && Number(count) < event.max_participants,
    };
  }

  /**
   * 입장: 비어 있는 가장 작은 번호를 부여하고 손님 토큰(원문)을 돌려준다.
   * 이벤트 행을 FOR UPDATE로 잠그므로 동시에 여러 명이 들어와도 번호가 겹치지 않는다.
   * (participants의 UNIQUE(event_id, number)가 마지막 방어선)
   */
  async join(entryCode: string, nickname: string | null): Promise<{ token: string; guest: GuestContext }> {
    const token = randomBytes(32).toString("base64url");

    const participantId = await this.db.transaction().execute(async (trx) => {
      const found = await trx
        .selectFrom("events")
        .select("id")
        .where("entry_code", "=", entryCode)
        .executeTakeFirst();
      if (!found) throw AppError.notFound("EVENT_NOT_FOUND");

      const event = await lockEvent(trx, found.id, "update");
      if (event.status !== "OPEN") {
        throw new AppError(409, "ENTRY_CLOSED", { status: event.status });
      }

      const taken = new Set(
        (
          await trx.selectFrom("participants").select("number").where("event_id", "=", event.id).execute()
        ).map((p) => p.number),
      );
      const number = firstFreeNumber(taken, event.max_participants);
      if (number === null) throw new AppError(409, "EVENT_FULL");

      const row = await trx
        .insertInto("participants")
        .values({ event_id: event.id, number, nickname, token_hash: hashGuestToken(token) })
        .returning("id")
        .executeTakeFirstOrThrow();
      return row.id;
    });

    const guest = await this.findGuestById(participantId);
    return { token, guest: guest! };
  }

  /** 쿠키 토큰 → 손님. 없거나 틀리면 null */
  findGuestByToken(token: string): Promise<GuestContext | null> {
    return this.findGuest("token", hashGuestToken(token));
  }

  private findGuestById(participantId: number): Promise<GuestContext | null> {
    return this.findGuest("id", participantId);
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
        "e.entry_code as entryCode",
        "e.max_selection_rank as maxSelectionRank",
      ]);
    const row = await (by === "token"
      ? query.where("p.token_hash", "=", value as string)
      : query.where("p.id", "=", value as number)
    ).executeTakeFirst();
    return row ?? null;
  }

  /** 손님 화면에서 고를 수 있는 번호: 같은 이벤트의 활성 참여자 중 본인 제외 */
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
    return this.db
      .selectFrom("participants as p")
      .leftJoin("ballots as b", (join) =>
        join.onRef("b.event_id", "=", "p.event_id").onRef("b.voter_id", "=", "p.id"),
      )
      .select([
        "p.id",
        "p.number",
        "p.nickname",
        "p.is_active as isActive",
        "p.joined_at as joinedAt",
        "b.submitted_at as submittedAt",
      ])
      .where("p.event_id", "=", eventId)
      .orderBy("p.number")
      .execute();
  }

  /**
   * 참여자 활성/비활성. 투표 중 비활성화하면 그 사람의 투표와 받은 표는
   * 결과 계산에서 제외된다 (DB에는 남겨 둠 → 다시 활성화하면 복구).
   */
  async setActive(eventId: number, participantId: number, isActive: boolean) {
    return this.db.transaction().execute(async (trx) => {
      const event = await lockEvent(trx, eventId, "update");
      if (PARTICIPANTS_LOCKED.includes(event.status)) {
        throw new AppError(409, "PARTICIPANTS_LOCKED", { status: event.status });
      }

      const participant = await trx
        .selectFrom("participants")
        .select(["id", "number", "is_active"])
        .where("id", "=", participantId)
        .where("event_id", "=", eventId)
        .executeTakeFirst();
      if (!participant) throw AppError.notFound("PARTICIPANT_NOT_FOUND");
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

  private async assertEventExists(eventId: number): Promise<void> {
    const event = await this.db.selectFrom("events").select("id").where("id", "=", eventId).executeTakeFirst();
    if (!event) throw AppError.notFound("EVENT_NOT_FOUND");
  }
}

/** 1번부터 차례로 비어 있는 번호. 모두 찼으면 null */
export function firstFreeNumber(taken: ReadonlySet<number>, maxParticipants: number): number | null {
  for (let n = 1; n <= maxParticipants; n++) {
    if (!taken.has(n)) return n;
  }
  return null;
}
