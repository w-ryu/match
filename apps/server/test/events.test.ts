import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addParticipants, createEvent, createTestContext, registerNumbers, type TestContext } from "./context";

let ctx: TestContext;
beforeAll(async () => (ctx = await createTestContext()));
afterAll(() => ctx.close());

const settings = (id: number, body: object) => ctx.admin.patch(`/api/admin/events/${id}/settings`).send(body);
const open = (id: number) => ctx.admin.post(`/api/admin/events/${id}/open`);
const startVoting = (id: number) => ctx.admin.post(`/api/admin/events/${id}/voting/start`);

describe("이벤트 생성", () => {
  it("기본값: 정원 20, 최대 선택 순위 3", async () => {
    const event = await createEvent(ctx);
    expect(event).toMatchObject({
      status: "DRAFT",
      maxParticipants: 20,
      maxSelectionRank: 3,
      settingsEditable: true,
      limits: { maxSelectionRankBySettings: 19, maxSelectionRankByActive: 0 },
    });
  });

  it.each([
    [3, 2],
    [2, 1],
  ])("정원 %i명이면 기본 순위는 가능한 최대값 %i", async (maxParticipants, expected) => {
    const event = await createEvent(ctx, { maxParticipants });
    expect(event.maxSelectionRank).toBe(expected);
  });

  it("참여 인원 이상의 선택 순위로는 만들 수 없다", async () => {
    const res = await ctx.admin
      .post("/api/admin/events")
      .send({ name: "x", maxParticipants: 5, maxSelectionRank: 5 })
      .expect(422);
    expect(res.body.error).toEqual({
      code: "INVALID_SETTINGS",
      details: { errors: ["INVALID_MAX_SELECTION_RANK"] },
    });
  });

  it("random_seed는 응답에 노출되지 않는다", async () => {
    const event = await createEvent(ctx);
    const res = await ctx.admin.get(`/api/admin/events/${event.id}`).expect(200);
    expect(JSON.stringify(res.body)).not.toMatch(/seed/i);
  });

  it("없는 이벤트 → 404", async () => {
    const res = await ctx.admin.get("/api/admin/events/999999").expect(404);
    expect(res.body.error.code).toBe("EVENT_NOT_FOUND");
  });
});

describe("설정 변경", () => {
  it("준비(DRAFT)·입장 대기(OPEN) 상태에서는 자유롭게 변경", async () => {
    const event = await createEvent(ctx);
    await settings(event.id, { maxSelectionRank: 5 }).expect(200);
    await open(event.id).expect(200);
    const res = await settings(event.id, { maxParticipants: 10, maxSelectionRank: 7 }).expect(200);
    expect(res.body.event).toMatchObject({ maxParticipants: 10, maxSelectionRank: 7 });
  });

  it("정원을 줄여서 순위가 범위를 넘으면 자동 보정 없이 거부", async () => {
    const event = await createEvent(ctx, { maxParticipants: 10, maxSelectionRank: 7 });
    const res = await settings(event.id, { maxParticipants: 5 }).expect(422);
    expect(res.body.error.details.errors).toEqual(["INVALID_MAX_SELECTION_RANK"]);
    const after = await ctx.admin.get(`/api/admin/events/${event.id}`);
    expect(after.body.event).toMatchObject({ maxParticipants: 10, maxSelectionRank: 7 });
  });

  it("정원을 줄이면 범위 밖 번호 등록이 함께 삭제된다 (이력에 기록)", async () => {
    const event = await createEvent(ctx);
    await registerNumbers(ctx, event.id, Array.from({ length: 20 }, (_, i) => i + 1));
    const res = await settings(event.id, { maxParticipants: 10 }).expect(200);
    expect(res.body.event).toMatchObject({ maxParticipants: 10, registeredCount: 10, highestNumber: 10 });

    const logs = (await ctx.admin.get(`/api/admin/events/${event.id}/audit-logs`)).body.logs;
    expect(logs[0]).toMatchObject({
      action: "SETTINGS_CHANGED",
      before: { maxParticipants: 20 },
      after: { maxParticipants: 10, removedNumbers: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20] },
    });
  });

  it("정원을 줄일 때 순위가 범위를 넘으면 번호도 지우지 않고 거부", async () => {
    const event = await createEvent(ctx, { maxSelectionRank: 7 });
    await registerNumbers(ctx, event.id, [1, 2, 9]);
    const res = await settings(event.id, { maxParticipants: 5 }).expect(422);
    expect(res.body.error.details.errors).toEqual(["INVALID_MAX_SELECTION_RANK"]);
    const after = await ctx.admin.get(`/api/admin/events/${event.id}`);
    expect(after.body.event).toMatchObject({ maxParticipants: 20, registeredCount: 3 });
  });

  it("기기가 고른 번호가 범위 밖이면 정원을 줄일 수 없다", async () => {
    const event = await createEvent(ctx);
    await registerNumbers(ctx, event.id, [1, 2, 8]);
    await ctx.db.updateTable("participants").set({ token_hash: "x" }).where("event_id", "=", event.id).where("number", "=", 8).execute();
    const res = await settings(event.id, { maxParticipants: 6 }).expect(422);
    expect(res.body.error.details).toMatchObject({ errors: ["MAX_PARTICIPANTS_BELOW_REGISTERED"], highestRegisteredNumber: 8 });
  });

  it("빈 요청·알 수 없는 필드는 400", async () => {
    const event = await createEvent(ctx);
    await settings(event.id, {}).expect(400);
    await settings(event.id, { maxSelectionRank: 3, foo: 1 }).expect(400);
  });

  it("투표 시작 이후에는 변경 차단", async () => {
    const event = await createEvent(ctx, { maxSelectionRank: 3 });
    await addParticipants(ctx.db, event.id, 4);
    await open(event.id).expect(200);
    await startVoting(event.id).expect(200);

    const res = await settings(event.id, { maxSelectionRank: 2 }).expect(409);
    expect(res.body.error).toEqual({ code: "SETTINGS_LOCKED", details: { status: "VOTING" } });

    // 다른 상태 값으로 바꾼 것처럼 보이지 않는지 DB에서 직접 확인
    const row = await ctx.db.selectFrom("events").select("max_selection_rank").where("id", "=", event.id).executeTakeFirstOrThrow();
    expect(row.max_selection_rank).toBe(3);
  });
});

describe("투표 시작 (실제 활성 인원 검증)", () => {
  it("정원 10 / 순위 5로 설정했어도 활성 4명이면 시작 불가", async () => {
    const event = await createEvent(ctx, { maxParticipants: 10, maxSelectionRank: 5 });
    await addParticipants(ctx.db, event.id, 4);
    await open(event.id).expect(200);
    const res = await startVoting(event.id).expect(422);
    expect(res.body.error).toEqual({
      code: "MAX_RANK_EXCEEDS_ACTIVE",
      details: { activeCount: 4, maxSelectionRank: 5, allowedMaxSelectionRank: 3 },
    });
    const after = await ctx.admin.get(`/api/admin/events/${event.id}`);
    expect(after.body.event.status).toBe("OPEN"); // 상태 그대로
  });

  it("입장 인원이 충분해도 비활성 인원은 세지 않는다", async () => {
    const event = await createEvent(ctx, { maxParticipants: 10, maxSelectionRank: 5 });
    await addParticipants(ctx.db, event.id, 6, 2); // 6명 중 2명 비활성 → 활성 4명
    await open(event.id).expect(200);
    const res = await startVoting(event.id).expect(422);
    expect(res.body.error.details.activeCount).toBe(4);
  });

  it("활성 1명이면 시작 불가", async () => {
    const event = await createEvent(ctx, { maxParticipants: 5, maxSelectionRank: 1 });
    await addParticipants(ctx.db, event.id, 1);
    await open(event.id).expect(200);
    const res = await startVoting(event.id).expect(422);
    expect(res.body.error.code).toBe("NOT_ENOUGH_ACTIVE_PARTICIPANTS");
  });

  it.each([1, 2, 3, 5, 7, 19])("최대 선택 순위 %i: 활성 (순위+1)명이면 시작", async (rank) => {
    const event = await createEvent(ctx, { maxParticipants: 20, maxSelectionRank: rank });
    await addParticipants(ctx.db, event.id, rank + 1);
    await open(event.id).expect(200);
    const res = await startVoting(event.id).expect(200);
    expect(res.body.event).toMatchObject({ status: "VOTING", maxSelectionRank: rank, settingsEditable: false });
  });

  it("상태 순서를 건너뛸 수 없다 (DRAFT → VOTING 불가)", async () => {
    const event = await createEvent(ctx);
    const res = await startVoting(event.id).expect(409);
    expect(res.body.error).toEqual({ code: "INVALID_TRANSITION", details: { from: "DRAFT", to: "VOTING" } });
  });
});

describe("변경 이력", () => {
  it("생성·설정 변경(번호 자동 등록)·상태 전이가 순서대로 기록된다", async () => {
    const event = await createEvent(ctx, { maxParticipants: 10 });
    await settings(event.id, { maxSelectionRank: 4 }).expect(200); // 1~10번 자동 등록
    await settings(event.id, { maxSelectionRank: 4 }).expect(200); // 변경도, 빠진 번호도 없음 → 기록 안 함
    await open(event.id).expect(200);
    await startVoting(event.id).expect(200);
    await settings(event.id, { maxSelectionRank: 2 }).expect(409); // 실패 → 기록 안 함

    const res = await ctx.admin.get(`/api/admin/events/${event.id}/audit-logs`).expect(200);
    const logs = (res.body.logs as { action: string; before: unknown; after: unknown }[]).reverse();
    expect(logs.map((l) => l.action)).toEqual([
      "EVENT_CREATED",
      "SETTINGS_CHANGED",
      "PARTICIPANTS_REGISTERED",
      "STATUS_CHANGED",
      "STATUS_CHANGED",
    ]);
    expect(logs[1]).toMatchObject({
      before: { maxParticipants: 10, maxSelectionRank: 3 },
      after: { maxParticipants: 10, maxSelectionRank: 4 },
    });
    expect(logs[2]).toMatchObject({ after: { numbers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], via: "settings" } });
    expect(logs[4]).toMatchObject({ before: { status: "OPEN" }, after: { status: "VOTING", activeCount: 10 } });
  });
});

describe("설정 저장 = 번호 등록", () => {
  it("저장하면 1~정원 번호가 등록되고, 이미 있는 번호·상태는 그대로", async () => {
    const event = await createEvent(ctx, { maxParticipants: 8 });
    await registerNumbers(ctx, event.id, [3]);
    await ctx.admin
      .patch(`/api/admin/events/${event.id}/participants/${(await ctx.db.selectFrom("participants").select("id").where("event_id", "=", event.id).executeTakeFirstOrThrow()).id}`)
      .send({ isActive: false })
      .expect(200);

    const res = await settings(event.id, { maxParticipants: 8 }).expect(200); // 설정은 그대로, 빠진 번호만 채움
    expect(res.body.event).toMatchObject({ registeredCount: 8, activeCount: 7, highestNumber: 8 });
  });

  it("정원을 늘리면 늘어난 번호까지 등록", async () => {
    const event = await createEvent(ctx, { maxParticipants: 5 });
    await settings(event.id, { maxParticipants: 5 }).expect(200);
    const res = await settings(event.id, { maxParticipants: 9 }).expect(200);
    expect(res.body.event).toMatchObject({ maxParticipants: 9, registeredCount: 9 });
  });
});
