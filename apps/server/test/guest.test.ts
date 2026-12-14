import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  claim,
  createEvent,
  createTestContext,
  participantId,
  registerNumbers,
  setupEvent,
  type TestContext,
} from "./context";

let ctx: TestContext;
beforeAll(async () => (ctx = await createTestContext()));
afterAll(() => ctx.close());

const vote = (agent: request.Agent, targetNumbers: number[]) => agent.put("/api/guest/ballot").send({ targetNumbers });
const open = (id: number) => ctx.admin.post(`/api/admin/events/${id}/open`).expect(200);
const start = (id: number) => ctx.admin.post(`/api/admin/events/${id}/voting/start`).expect(200);
const board = async () => (await request(ctx.app).get("/api/current").expect(200)).body;

describe("관리자: 번호 등록·삭제", () => {
  it("여러 번호를 한 번에 등록, 이미 있는 번호는 건너뜀", async () => {
    const event = await createEvent(ctx, { maxParticipants: 10 });
    const first = await registerNumbers(ctx, event.id, [3, 1, 2]);
    expect(first.body).toEqual({ added: [1, 2, 3], skipped: [] });
    const second = await registerNumbers(ctx, event.id, [2, 4]);
    expect(second.body).toEqual({ added: [4], skipped: [2] });
  });

  it("1 ~ 정원 밖의 번호는 등록 불가", async () => {
    const event = await createEvent(ctx, { maxParticipants: 10 });
    const res = await ctx.admin.post(`/api/admin/events/${event.id}/participants`).send({ numbers: [0, 5, 11] }).expect(422);
    expect(res.body.error).toEqual({ code: "INVALID_NUMBER", details: { numbers: [0, 11], maxParticipants: 10 } });
  });

  it("투표 중에도 늦게 온 손님 번호를 추가할 수 있다", async () => {
    const { eventId } = await setupEvent(ctx, { people: 3, maxSelectionRank: 2 });
    await registerNumbers(ctx, eventId, [4]);
    await claim(ctx, eventId, 4);
  });

  it("삭제는 투표 시작 전에만", async () => {
    const event = await createEvent(ctx, { maxSelectionRank: 1 });
    await registerNumbers(ctx, event.id, [1, 2, 3]);
    await ctx.admin.delete(`/api/admin/events/${event.id}/participants/${await participantId(ctx, event.id, 3)}`).expect(200);
    await open(event.id);
    await start(event.id);
    const res = await ctx.admin
      .delete(`/api/admin/events/${event.id}/participants/${await participantId(ctx, event.id, 1)}`)
      .expect(409);
    expect(res.body.error.code).toBe("REMOVE_NOT_ALLOWED");
  });

  it("기기가 고른 번호는 삭제 불가", async () => {
    const event = await createEvent(ctx);
    await registerNumbers(ctx, event.id, [1, 2]);
    const pid = await participantId(ctx, event.id, 1);
    await ctx.db.updateTable("participants").set({ token_hash: "x" }).where("id", "=", pid).execute();
    const res = await ctx.admin.delete(`/api/admin/events/${event.id}/participants/${pid}`).expect(409);
    expect(res.body.error.code).toBe("PARTICIPANT_CLAIMED");
  });
});

describe("손님 첫 화면 (번호판)", () => {
  it("준비(DRAFT) 이벤트는 보이지 않고, 가장 최근에 연 이벤트가 보인다", async () => {
    const older = await createEvent(ctx, { name: "어제" });
    await open(older.id);
    const newer = await createEvent(ctx, { name: "오늘" });
    expect((await board()).event.name).toBe("어제"); // 오늘 이벤트는 아직 준비 중
    await open(newer.id);
    expect((await board()).event.name).toBe("오늘");
  });

  it("관리자가 등록한 활성 번호만, 선택 여부와 함께 보여 준다", async () => {
    const event = await createEvent(ctx, { name: "번호판", maxSelectionRank: 2 });
    await registerNumbers(ctx, event.id, [1, 2, 3, 5]);
    await ctx.admin
      .patch(`/api/admin/events/${event.id}/participants/${await participantId(ctx, event.id, 3)}`)
      .send({ isActive: false })
      .expect(200);
    await open(event.id);
    await start(event.id);
    await claim(ctx, event.id, 2);

    expect(await board()).toEqual({
      event: { id: event.id, name: "번호판", status: "VOTING", maxSelectionRank: 2 },
      numbers: [
        { number: 1, claimed: false },
        { number: 2, claimed: true },
        { number: 5, claimed: false },
      ],
      results: null, // 결과 발표 전
    });
  });
});

describe("번호 고르기 (claim)", () => {
  it("투표 시작 전에는 고를 수 없다", async () => {
    const event = await createEvent(ctx);
    await registerNumbers(ctx, event.id, [1, 2]);
    await open(event.id);
    const res = await request(ctx.app).post(`/api/events/${event.id}/claim`).send({ number: 1 }).expect(409);
    expect(res.body.error).toEqual({ code: "CLAIM_CLOSED", details: { status: "OPEN" } });
  });

  it("고르면 손님 쿠키가 발급되고 투표 화면 데이터를 받는다", async () => {
    const event = await createEvent(ctx, { maxSelectionRank: 2 });
    await registerNumbers(ctx, event.id, [1, 2, 3]);
    await open(event.id);
    await start(event.id);

    const device = request.agent(ctx.app);
    const res = await device.post(`/api/events/${event.id}/claim`).send({ number: 2 }).expect(201);
    expect(res.body.me).toEqual({ number: 2, nickname: null, isActive: true });
    expect(String(res.headers["set-cookie"])).toMatch(/match_guest=.+HttpOnly/i);

    const me = await device.get("/api/guest/me").expect(200);
    expect(me.body).toMatchObject({ event: { maxSelectionRank: 2 }, candidates: [1, 3], ballot: { targetNumbers: [] } });
  });

  it("이미 선택된 번호·없는 번호·비활성 번호는 고를 수 없다", async () => {
    const { eventId } = await setupEvent(ctx, { people: 3, maxSelectionRank: 2 });
    const taken = await request(ctx.app).post(`/api/events/${eventId}/claim`).send({ number: 1 }).expect(409);
    expect(taken.body.error.code).toBe("NUMBER_TAKEN");
    const missing = await request(ctx.app).post(`/api/events/${eventId}/claim`).send({ number: 9 }).expect(404);
    expect(missing.body.error.code).toBe("NUMBER_NOT_AVAILABLE");
  });

  it("두 기기에서 같은 번호를 동시에 눌러도 한 쪽만 성공", async () => {
    const event = await createEvent(ctx, { maxSelectionRank: 1 });
    await registerNumbers(ctx, event.id, [1, 2]);
    await open(event.id);
    await start(event.id);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => request(ctx.app).post(`/api/events/${event.id}/claim`).send({ number: 1 })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
  });

  it("손님 쿠키 없이 손님 API → 401", async () => {
    const res = await request(ctx.app).get("/api/guest/me").expect(401);
    expect(res.body.error.code).toBe("GUEST_UNAUTHORIZED");
  });
});

describe("공용 기기: 다음 손님에게 넘기기·관리자 해제", () => {
  it("넘기면 기기의 쿠키만 지워지고 번호는 계속 선택된 상태", async () => {
    const { eventId, guests } = await setupEvent(ctx, { people: 3, maxSelectionRank: 2 });
    const device = guests[0]!.agent;
    await vote(device, [2]).expect(200);
    await device.post("/api/guest/leave").expect(200);
    await device.get("/api/guest/me").expect(401);
    const res = await request(ctx.app).post(`/api/events/${eventId}/claim`).send({ number: 1 }).expect(409);
    expect(res.body.error.code).toBe("NUMBER_TAKEN");
  });

  it("같은 기기에서 다음 손님이 다른 번호를 고를 수 있다", async () => {
    const event = await createEvent(ctx);
    await registerNumbers(ctx, event.id, [1, 2, 3, 4]);
    await open(event.id);
    await start(event.id);
    const tablet = request.agent(ctx.app);
    await tablet.post(`/api/events/${event.id}/claim`).send({ number: 1 }).expect(201);
    await vote(tablet, [3]).expect(200);
    await tablet.post("/api/guest/leave").expect(200);
    await tablet.post(`/api/events/${event.id}/claim`).send({ number: 2 }).expect(201);
    const me = await tablet.get("/api/guest/me").expect(200);
    expect(me.body.me.number).toBe(2);
    expect(me.body.ballot.targetNumbers).toEqual([]); // 앞 손님 선택이 보이지 않음
  });

  it("관리자가 해제하면 다시 고를 수 있고, 이전 투표는 유지된다", async () => {
    const { eventId, guests } = await setupEvent(ctx, { people: 4, maxSelectionRank: 3 });
    await vote(guests[0]!.agent, [3, 2]).expect(200);

    await ctx.admin.post(`/api/admin/events/${eventId}/participants/${await participantId(ctx, eventId, 1)}/release`).expect(200);
    await guests[0]!.agent.get("/api/guest/me").expect(401); // 예전 기기의 쿠키는 무효

    const again = await claim(ctx, eventId, 1);
    const me = await again.get("/api/guest/me").expect(200);
    expect(me.body.ballot.targetNumbers).toEqual([3, 2]);

    const logs = await ctx.admin.get(`/api/admin/events/${eventId}/audit-logs`);
    expect(logs.body.logs.some((l: { action: string }) => l.action === "PARTICIPANT_RELEASED")).toBe(true);
  });
});

describe("투표 제출", () => {
  it("1명부터 최대 순위까지 제출, 다시 제출하면 덮어쓴다", async () => {
    const { eventId, guests } = await setupEvent(ctx, { people: 5, maxSelectionRank: 3 });
    const me = guests[0]!.agent;
    await vote(me, [3, 5, 2]).expect(200);
    expect((await me.get("/api/guest/ballot")).body.ballot.targetNumbers).toEqual([3, 5, 2]);
    const res = await vote(me, [5]).expect(200);
    expect(res.body.ballot.targetNumbers).toEqual([5]);
    const rows = await ctx.db.selectFrom("votes").select("rank").where("event_id", "=", eventId).execute();
    expect(rows).toEqual([{ rank: 1 }]);
  });

  it.each([
    ["빈 투표", [], "EMPTY_BALLOT"],
    ["최대 순위 초과", [2, 3, 4, 5], "RANK_EXCEEDS_MAX"],
    ["같은 번호 중복", [2, 2], "DUPLICATE_TARGET"],
    ["자기 번호", [1, 2], "SELF_VOTE"],
    ["없는 번호", [2, 99], "INACTIVE_TARGET"],
  ])("%s → 422 %s", async (_label, targets, code) => {
    const { guests } = await setupEvent(ctx, { people: 5, maxSelectionRank: 3 });
    const res = await vote(guests[0]!.agent, targets as number[]).expect(422);
    expect(res.body.error).toEqual({ code, details: { maxSelectionRank: 3 } });
  });

  it("비활성 번호는 선택할 수 없고, 비활성 본인은 투표할 수 없다", async () => {
    const { eventId, guests } = await setupEvent(ctx, { people: 5, maxSelectionRank: 3 });
    await ctx.admin
      .patch(`/api/admin/events/${eventId}/participants/${await participantId(ctx, eventId, 2)}`)
      .send({ isActive: false })
      .expect(200);
    expect((await vote(guests[0]!.agent, [2]).expect(422)).body.error.code).toBe("INACTIVE_TARGET");
    expect((await vote(guests[1]!.agent, [1]).expect(403)).body.error.code).toBe("VOTER_INACTIVE");
  });

  it("투표 중이 아니면 제출 불가", async () => {
    const { eventId, guests } = await setupEvent(ctx, { people: 3, maxSelectionRank: 2 });
    await ctx.db.updateTable("events").set({ status: "CLOSED" }).where("id", "=", eventId).execute(); // 마감 API는 4단계
    expect((await vote(guests[0]!.agent, [2]).expect(409)).body.error.code).toBe("VOTING_NOT_OPEN");
  });

  it.each([1, 2, 3, 5, 7, 19])("최대 선택 순위 %i: 꽉 채워 제출 가능, 하나 더는 불가", async (maxRank) => {
    const { guests } = await setupEvent(ctx, { people: maxRank + 1, maxSelectionRank: maxRank });
    const others = guests.slice(1).map((g) => g.number);
    await vote(guests[0]!.agent, others).expect(200);
    expect((await vote(guests[0]!.agent, [...others, 1]).expect(422)).body.error.code).toBe("RANK_EXCEEDS_MAX");
  });
});

describe("관리자: 참여자·투표 현황", () => {
  it("투표 현황 컬럼 수 = 최대 선택 순위 (5순위 예시)", async () => {
    const { eventId, guests } = await setupEvent(ctx, { people: 7, maxSelectionRank: 5 });
    await vote(guests[0]!.agent, [3, 2]).expect(200);
    await vote(guests[1]!.agent, [1, 3, 4, 5, 6]).expect(200);

    const res = await ctx.admin.get(`/api/admin/events/${eventId}/votes`).expect(200);
    expect(res.body.maxSelectionRank).toBe(5);
    expect(res.body.summary).toEqual({ activeCount: 7, submittedCount: 2 });
    expect(
      res.body.rows.slice(0, 3).map((r: { number: number; ranks: unknown; status: string }) => [r.number, r.ranks, r.status]),
    ).toEqual([
      [1, [3, 2, null, null, null], "SUBMITTED"],
      [2, [1, 3, 4, 5, 6], "SUBMITTED"],
      [3, [null, null, null, null, null], "NOT_SUBMITTED"],
    ]);
  });

  it("참여자 목록에 등록·선택·제출 시각이 나온다", async () => {
    const { eventId, guests } = await setupEvent(ctx, { people: 2, maxSelectionRank: 1 });
    await vote(guests[0]!.agent, [2]).expect(200);
    const res = await ctx.admin.get(`/api/admin/events/${eventId}/participants`).expect(200);
    expect(res.body.participants[0]).toMatchObject({ number: 1, isActive: true });
    expect(res.body.participants[0].claimedAt).not.toBeNull();
    expect(res.body.participants[0].submittedAt).not.toBeNull();
    expect(res.body.participants[1].submittedAt).toBeNull();
  });

  it("마감 이후에는 참여자 변경 불가", async () => {
    const { eventId } = await setupEvent(ctx, { people: 3, maxSelectionRank: 2 });
    await ctx.db.updateTable("events").set({ status: "CLOSED" }).where("id", "=", eventId).execute();
    const pid = await participantId(ctx, eventId, 1);
    for (const req of [
      ctx.admin.patch(`/api/admin/events/${eventId}/participants/${pid}`).send({ isActive: false }),
      ctx.admin.post(`/api/admin/events/${eventId}/participants/${pid}/release`),
      ctx.admin.post(`/api/admin/events/${eventId}/participants`).send({ numbers: [9] }),
    ]) {
      expect((await req.expect(409)).body.error.code).toBe("PARTICIPANTS_LOCKED");
    }
  });

  it("다른 이벤트의 참여자 ID로는 변경 불가", async () => {
    const a = await setupEvent(ctx, { people: 2, maxSelectionRank: 1 });
    const b = await setupEvent(ctx, { people: 2, maxSelectionRank: 1 });
    const res = await ctx.admin
      .patch(`/api/admin/events/${a.eventId}/participants/${await participantId(ctx, b.eventId, 1)}`)
      .send({ isActive: false })
      .expect(404);
    expect(res.body.error.code).toBe("PARTICIPANT_NOT_FOUND");
  });
});
