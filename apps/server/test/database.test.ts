import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addParticipants, createEvent, createTestContext, type TestContext } from "./context";

/**
 * 서버 검증을 거치지 않고 DB에 직접 써서, DB 방어선(제약조건·트리거)이 동작하는지 확인.
 */
let ctx: TestContext;
beforeAll(async () => (ctx = await createTestContext()));
afterAll(() => ctx.close());

async function votingEvent(maxSelectionRank: number, people: number) {
  const event = await createEvent(ctx, { maxParticipants: 20, maxSelectionRank });
  const participants = await addParticipants(ctx.db, event.id, people);
  await ctx.admin.post(`/api/admin/events/${event.id}/open`).expect(200);
  await ctx.admin.post(`/api/admin/events/${event.id}/voting/start`).expect(200);
  return { eventId: event.id, ids: participants.map((p) => p.id) };
}

const insertVote = (eventId: number, voterId: number, targetId: number, rank: number) =>
  ctx.db.insertInto("votes").values({ event_id: eventId, voter_id: voterId, target_id: targetId, rank }).execute();

describe("events 제약조건", () => {
  it("최대 선택 순위는 정원-1을 넘을 수 없다 (CHECK)", async () => {
    const event = await createEvent(ctx, { maxParticipants: 5 });
    await expect(
      ctx.db.updateTable("events").set({ max_selection_rank: 5 }).where("id", "=", event.id).execute(),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("votes 트리거·제약조건", () => {
  it("설정된 최대 순위 이하는 저장된다", async () => {
    const { eventId, ids } = await votingEvent(3, 5);
    await insertVote(eventId, ids[0]!, ids[1]!, 3);
  });

  it("이벤트별 최대 순위를 넘으면 거부 (트리거)", async () => {
    const { eventId, ids } = await votingEvent(3, 5);
    await expect(insertVote(eventId, ids[0]!, ids[1]!, 4)).rejects.toThrow("RANK_EXCEEDS_MAX");
  });

  it("투표 중이 아니면 거부 (트리거)", async () => {
    const event = await createEvent(ctx);
    const [a, b] = await addParticipants(ctx.db, event.id, 2);
    await expect(insertVote(event.id, a!.id, b!.id, 1)).rejects.toThrow("VOTING_NOT_OPEN");
  });

  it("1~19 범위: 0은 CHECK, 20은 (트리거가 먼저 실행되므로) 트리거에서 거부", async () => {
    const { eventId, ids } = await votingEvent(19, 20);
    await insertVote(eventId, ids[0]!, ids[1]!, 19);
    await expect(insertVote(eventId, ids[0]!, ids[2]!, 20)).rejects.toThrow("RANK_EXCEEDS_MAX");
    await expect(insertVote(eventId, ids[0]!, ids[3]!, 0)).rejects.toMatchObject({ code: "23514" });
  });

  it("트리거가 없어도 CHECK가 1~19 범위를 지킨다", async () => {
    const { eventId, ids } = await votingEvent(19, 20);
    await sql`ALTER TABLE votes DISABLE TRIGGER trg_votes_check_event`.execute(ctx.db);
    try {
      await expect(insertVote(eventId, ids[0]!, ids[1]!, 20)).rejects.toMatchObject({ code: "23514" });
    } finally {
      await sql`ALTER TABLE votes ENABLE TRIGGER trg_votes_check_event`.execute(ctx.db);
    }
  });

  it("자기 자신·같은 순위 중복·같은 대상 중복 거부", async () => {
    const { eventId, ids } = await votingEvent(3, 5);
    const [a, b, c] = ids as [number, number, number];
    await expect(insertVote(eventId, a, a, 1)).rejects.toMatchObject({ code: "23514" });
    await insertVote(eventId, a, b, 1);
    await expect(insertVote(eventId, a, c, 1)).rejects.toMatchObject({ code: "23505" });
    await expect(insertVote(eventId, a, b, 2)).rejects.toMatchObject({ code: "23505" });
  });

  it("다른 이벤트의 참여자는 선택할 수 없다 (복합 FK)", async () => {
    const first = await votingEvent(3, 4);
    const second = await votingEvent(3, 4);
    await expect(insertVote(first.eventId, first.ids[0]!, second.ids[0]!, 1)).rejects.toMatchObject({
      code: "23503",
    });
  });
});

describe("마이그레이션", () => {
  it("적용 기록이 남고, 다시 실행해도 중복 적용하지 않는다", async () => {
    const { migrate } = await import("../src/db/migrate");
    const { TEST_CONFIG } = await import("./context");
    expect(await migrate(ctx.database, TEST_CONFIG.migrationsDir)).toEqual([]);
    const rows = await sql<{ name: string }>`select name from schema_migrations`.execute(ctx.db);
    expect(rows.rows.map((r) => r.name)).toEqual(["001_init.sql", "002_number_claim.sql"]);
  });
});
