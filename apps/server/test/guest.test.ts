import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEvent, createTestContext, joinGuests, setupEvent, type TestContext } from "./context";

let ctx: TestContext;
beforeAll(async () => (ctx = await createTestContext()));
afterAll(() => ctx.close());

const vote = (agent: request.Agent, targetNumbers: number[]) =>
  agent.put("/api/guest/ballot").send({ targetNumbers });

describe("입장", () => {
  it("없는 입장 코드 → 404", async () => {
    await request(ctx.app).get("/api/events/NOPE99").expect(404);
    await request(ctx.app).post("/api/events/NOPE99/join").send({}).expect(404);
  });

  it("준비(DRAFT) 상태에서는 입장 불가", async () => {
    const event = await createEvent(ctx);
    const res = await request(ctx.app).post(`/api/events/${event.entryCode}/join`).send({}).expect(409);
    expect(res.body.error).toEqual({ code: "ENTRY_CLOSED", details: { status: "DRAFT" } });
  });

  it("입장하면 1번부터 차례로 번호를 받고 손님 쿠키가 발급된다", async () => {
    const event = await createEvent(ctx);
    await ctx.admin.post(`/api/admin/events/${event.id}/open`).expect(200);

    const first = request.agent(ctx.app);
    const res = await first.post(`/api/events/${event.entryCode}/join`).send({ nickname: "  하늘 " }).expect(201);
    expect(res.body).toMatchObject({
      me: { number: 1, nickname: "하늘", isActive: true },
      event: { status: "OPEN", maxSelectionRank: 3 },
      rejoined: false,
    });
    expect(String(res.headers["set-cookie"])).toMatch(/match_guest=.+HttpOnly/i);

    const [second] = await joinGuests(ctx, event.entryCode as string, 1);
    expect(second!.number).toBe(2);
  });

  it("같은 브라우저가 다시 입장하면 번호가 늘지 않는다", async () => {
    const event = await createEvent(ctx);
    await ctx.admin.post(`/api/admin/events/${event.id}/open`).expect(200);
    const [guest] = await joinGuests(ctx, event.entryCode as string, 1);
    const again = await guest!.agent.post(`/api/events/${event.entryCode}/join`).send({}).expect(200);
    expect(again.body).toMatchObject({ me: { number: guest!.number }, rejoined: true });
    const list = await ctx.admin.get(`/api/admin/events/${event.id}/participants`);
    expect(list.body.participants).toHaveLength(1);
  });

  it("입장 코드는 소문자로 입력해도 된다", async () => {
    const event = await createEvent(ctx);
    await ctx.admin.post(`/api/admin/events/${event.id}/open`).expect(200);
    await request(ctx.app).post(`/api/events/${String(event.entryCode).toLowerCase()}/join`).send({}).expect(201);
  });

  it("정원이 차면 EVENT_FULL", async () => {
    const event = await createEvent(ctx, { maxParticipants: 2 });
    await ctx.admin.post(`/api/admin/events/${event.id}/open`).expect(200);
    await joinGuests(ctx, event.entryCode as string, 2);
    const res = await request(ctx.app).post(`/api/events/${event.entryCode}/join`).send({}).expect(409);
    expect(res.body.error.code).toBe("EVENT_FULL");
    const info = await request(ctx.app).get(`/api/events/${event.entryCode}`).expect(200);
    expect(info.body.event).toEqual({ name: "테스트 이벤트", status: "OPEN", joinable: false });
  });

  it("동시에 10명이 입장해도 번호가 겹치지 않는다", async () => {
    const event = await createEvent(ctx);
    await ctx.admin.post(`/api/admin/events/${event.id}/open`).expect(200);
    const results = await Promise.all(
      Array.from({ length: 10 }, () => request(ctx.app).post(`/api/events/${event.entryCode}/join`).send({})),
    );
    const numbers = results.map((r) => r.body.me.number).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("손님 쿠키 없이 손님 API → 401", async () => {
    const res = await request(ctx.app).get("/api/guest/me").expect(401);
    expect(res.body.error.code).toBe("GUEST_UNAUTHORIZED");
  });
});

describe("투표 화면 데이터", () => {
  it("설정된 순위 수와, 자신·비활성 참여자를 뺀 선택 가능 번호를 준다", async () => {
    const { eventId, guests } = await setupEvent(ctx, { people: 5, maxSelectionRank: 3, startVoting: false });
    const list = await ctx.admin.get(`/api/admin/events/${eventId}/participants`);
    const fourth = list.body.participants.find((p: { number: number }) => p.number === 4);
    await ctx.admin.patch(`/api/admin/events/${eventId}/participants/${fourth.id}`).send({ isActive: false }).expect(200);

    const res = await guests[0]!.agent.get("/api/guest/me").expect(200);
    expect(res.body).toMatchObject({
      event: { maxSelectionRank: 3 },
      me: { number: 1 },
      candidates: [2, 3, 5],
      ballot: { targetNumbers: [], submittedAt: null },
    });
  });
});

describe("투표 제출", () => {
  it("투표 시작 전에는 제출 불가", async () => {
    const { guests } = await setupEvent(ctx, { people: 4, maxSelectionRank: 3, startVoting: false });
    const res = await vote(guests[0]!.agent, [2]).expect(409);
    expect(res.body.error.code).toBe("VOTING_NOT_OPEN");
  });

  it("1명부터 최대 순위까지 제출, 다시 제출하면 덮어쓴다", async () => {
    const { eventId, guests } = await setupEvent(ctx, { people: 5, maxSelectionRank: 3 });
    const me = guests[0]!.agent;

    await vote(me, [3, 5, 2]).expect(200);
    expect((await me.get("/api/guest/ballot")).body.ballot.targetNumbers).toEqual([3, 5, 2]);

    // 선택 취소·순위 변경 후 재제출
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

  it("비활성 참여자는 선택할 수 없다", async () => {
    const { eventId, guests } = await setupEvent(ctx, { people: 5, maxSelectionRank: 3 });
    const list = await ctx.admin.get(`/api/admin/events/${eventId}/participants`);
    const second = list.body.participants.find((p: { number: number }) => p.number === 2);
    await ctx.admin.patch(`/api/admin/events/${eventId}/participants/${second.id}`).send({ isActive: false }).expect(200);

    const res = await vote(guests[0]!.agent, [2]).expect(422);
    expect(res.body.error.code).toBe("INACTIVE_TARGET");
    // 비활성 본인은 투표 불가
    const own = await vote(guests[1]!.agent, [1]).expect(403);
    expect(own.body.error.code).toBe("VOTER_INACTIVE");
  });

  it("다른 이벤트 참여자 번호는 그 이벤트 기준으로 해석된다", async () => {
    const a = await setupEvent(ctx, { people: 3, maxSelectionRank: 2 });
    await setupEvent(ctx, { people: 6, maxSelectionRank: 2 });
    // a 이벤트에는 5번이 없다
    const res = await vote(a.guests[0]!.agent, [5]).expect(422);
    expect(res.body.error.code).toBe("INACTIVE_TARGET");
  });

  it.each([1, 2, 3, 5, 7, 19])("최대 선택 순위 %i: 꽉 채워 제출 가능, 하나 더는 불가", async (maxRank) => {
    const { guests } = await setupEvent(ctx, { people: maxRank + 1, maxSelectionRank: maxRank });
    const others = guests.slice(1).map((g) => g.number); // maxRank명
    const me = guests[0]!.agent;
    await vote(me, others).expect(200);
    const res = await vote(me, [...others, 1]).expect(422);
    expect(res.body.error.code).toBe("RANK_EXCEEDS_MAX");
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
    expect(res.body.rows.slice(0, 3).map((r: { number: number; ranks: unknown; status: string }) => [r.number, r.ranks, r.status])).toEqual([
      [1, [3, 2, null, null, null], "SUBMITTED"],
      [2, [1, 3, 4, 5, 6], "SUBMITTED"],
      [3, [null, null, null, null, null], "NOT_SUBMITTED"],
    ]);
  });

  it("최대 2순위면 컬럼 2개", async () => {
    const { eventId } = await setupEvent(ctx, { people: 3, maxSelectionRank: 2 });
    const res = await ctx.admin.get(`/api/admin/events/${eventId}/votes`).expect(200);
    expect(res.body.rows.every((r: { ranks: unknown[] }) => r.ranks.length === 2)).toBe(true);
  });

  it("활성 변경은 이력에 남고, 같은 값이면 기록하지 않는다", async () => {
    const { eventId } = await setupEvent(ctx, { people: 3, maxSelectionRank: 2 });
    const list = await ctx.admin.get(`/api/admin/events/${eventId}/participants`);
    const target = list.body.participants[2];
    const patch = (isActive: boolean) =>
      ctx.admin.patch(`/api/admin/events/${eventId}/participants/${target.id}`).send({ isActive });

    await patch(false).expect(200);
    await patch(false).expect(200);
    const status = await ctx.admin.get(`/api/admin/events/${eventId}/votes`);
    expect(status.body.rows[2].status).toBe("INACTIVE");

    const logs = await ctx.admin.get(`/api/admin/events/${eventId}/audit-logs`);
    const toggles = logs.body.logs.filter((l: { action: string }) => l.action === "PARTICIPANT_TOGGLED");
    expect(toggles).toHaveLength(1);
    expect(toggles[0]).toMatchObject({ before: { number: 3, isActive: true }, after: { number: 3, isActive: false, status: "VOTING" } });
  });

  it("마감 이후에는 참여자 활성 변경 불가", async () => {
    const { eventId } = await setupEvent(ctx, { people: 3, maxSelectionRank: 2 });
    await ctx.db.updateTable("events").set({ status: "CLOSED" }).where("id", "=", eventId).execute(); // 마감 API는 4단계
    const list = await ctx.admin.get(`/api/admin/events/${eventId}/participants`);
    const res = await ctx.admin
      .patch(`/api/admin/events/${eventId}/participants/${list.body.participants[0].id}`)
      .send({ isActive: false })
      .expect(409);
    expect(res.body.error.code).toBe("PARTICIPANTS_LOCKED");
  });

  it("다른 이벤트의 참여자 ID로는 변경 불가", async () => {
    const a = await setupEvent(ctx, { people: 2, maxSelectionRank: 1 });
    const b = await setupEvent(ctx, { people: 2, maxSelectionRank: 1 });
    const bList = await ctx.admin.get(`/api/admin/events/${b.eventId}/participants`);
    const res = await ctx.admin
      .patch(`/api/admin/events/${a.eventId}/participants/${bList.body.participants[0].id}`)
      .send({ isActive: false })
      .expect(404);
    expect(res.body.error.code).toBe("PARTICIPANT_NOT_FOUND");
  });
});
