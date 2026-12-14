import { calculatePopularity, runGreedyMatching } from "@match/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claim, createTestContext, participantId, setupEvent, type TestContext } from "./context";

let ctx: TestContext;
beforeAll(async () => (ctx = await createTestContext()));
afterAll(() => ctx.close());

const vote = (agent: request.Agent, targetNumbers: number[]) => agent.put("/api/guest/ballot").send({ targetNumbers }).expect(200);
const close = (id: number) => ctx.admin.post(`/api/admin/events/${id}/voting/close`);
const publish = (id: number) => ctx.admin.post(`/api/admin/events/${id}/results/publish`);
const reset = (id: number, body: object = { confirm: true }) => ctx.admin.post(`/api/admin/events/${id}/voting/reset`).send(body);
const results = (id: number) => ctx.admin.get(`/api/admin/events/${id}/results`);

/**
 * 시나리오 (maxRank 3, 6명)
 *  1 → [2, 3]    2 → [1, 4]    3 → [1, 4]
 *  4 → [3, 2]    5 → [6]       6 → [5, 1]
 * 상호 선택: (1,2)=3+3=6, (1,3)=2+3=5, (2,4)=2+2=4, (3,4)=2+3=5, (5,6)=3+3=6
 * Greedy: 점수 6인 (1,2)와 (5,6) 확정 → (1,3),(2,4) 제외 → (3,4)=5 확정
 */
async function scenario() {
  const { eventId, guests } = await setupEvent(ctx, { people: 6, maxSelectionRank: 3 });
  const g = (n: number) => guests[n - 1]!.agent;
  await vote(g(1), [2, 3]);
  await vote(g(2), [1, 4]);
  await vote(g(3), [1, 4]);
  await vote(g(4), [3, 2]);
  await vote(g(5), [6]);
  await vote(g(6), [5, 1]);
  return { eventId, guests };
}

describe("투표 마감", () => {
  it("마감하면 결과를 계산·저장하고 상태가 CLOSED", async () => {
    const { eventId } = await scenario();
    const res = await close(eventId).expect(200);
    expect(res.body.event.status).toBe("CLOSED");
    expect(res.body.summary).toEqual({ matchCount: 3, voterCount: 6, activeCount: 6 });

    const r = (await results(eventId).expect(200)).body;
    expect(r.maxRankUsed).toBe(3);
    // 점수 6 동점 두 쌍은 순위 조합까지 같아서 시드로 순서가 정해진다 → 순서 무관하게 비교
    expect(r.matches.slice(0, 2).map((m: { numberA: number; numberB: number }) => [m.numberA, m.numberB]).sort()).toEqual([
      [1, 2],
      [5, 6],
    ]);
    expect(r.matches[2]).toMatchObject({ order: 3, numberA: 3, numberB: 4, matchScore: 5 });
  });

  it("저장된 결과가 shared 계산 결과와 같다", async () => {
    const { eventId } = await scenario();
    await close(eventId).expect(200);
    const r = (await results(eventId)).body;

    // DB에서 원본을 읽어 같은 함수로 다시 계산
    const event = await ctx.db.selectFrom("events").select(["random_seed", "max_selection_rank"]).where("id", "=", eventId).executeTakeFirstOrThrow();
    const people = await ctx.db.selectFrom("participants").select(["id", "number"]).where("event_id", "=", eventId).execute();
    const votes = (await ctx.db.selectFrom("votes").select(["voter_id", "target_id", "rank"]).where("event_id", "=", eventId).execute()).map(
      (v) => ({ voterId: v.voter_id, targetId: v.target_id, rank: v.rank }),
    );
    const num = new Map(people.map((p) => [p.id, p.number]));
    const ids = people.map((p) => p.id);
    const expected = runGreedyMatching({ maxRank: event.max_selection_rank, activeParticipantIds: ids, votes, randomSeed: event.random_seed });
    expect(r.matches.map((m: { numberA: number; numberB: number }) => [m.numberA, m.numberB])).toEqual(
      expected.map((m) => [num.get(m.a), num.get(m.b)]),
    );

    const pop = calculatePopularity({ maxRank: 3, activeParticipantIds: ids, votes });
    const byNumber = new Map(pop.map((p) => [num.get(p.participantId), p]));
    for (const row of r.popularity) {
      const e = byNumber.get(row.number)!;
      expect(row).toMatchObject({ totalScore: e.totalScore, totalVotes: e.totalVotes, finalRank: e.finalRank, isAwarded: e.isAwarded, rankCounts: e.rankCounts });
    }
  });

  it("인기투표 순위별 득표 열 수 = 최대 선택 순위, 수상은 TOP 3", async () => {
    const { eventId } = await scenario();
    await close(eventId).expect(200);
    const r = (await results(eventId)).body;
    // 1번: 2→1순위(3) + 3→1순위(3) + 6→2순위(2) = 8점
    expect(r.popularity[0]).toMatchObject({ number: 1, totalScore: 8, rankCounts: [2, 1, 0], finalRank: 1, isAwarded: true });
    expect(r.popularity.every((p: { rankCounts: number[] }) => p.rankCounts.length === 3)).toBe(true);
    expect(r.popularity.filter((p: { isAwarded: boolean; finalRank: number }) => p.isAwarded).every((p: { finalRank: number }) => p.finalRank <= 3)).toBe(true);
  });

  it("마감 시점에 비활성인 번호는 결과에서 빠진다", async () => {
    const { eventId } = await scenario();
    await ctx.admin
      .patch(`/api/admin/events/${eventId}/participants/${await participantId(ctx, eventId, 5)}`)
      .send({ isActive: false })
      .expect(200);
    const res = await close(eventId).expect(200);
    expect(res.body.summary).toMatchObject({ activeCount: 5, voterCount: 5 });
    const r = (await results(eventId)).body;
    const pairs = r.matches.map((m: { numberA: number; numberB: number }) => [m.numberA, m.numberB]);
    expect(pairs.flat()).not.toContain(5);
    expect(r.popularity.map((p: { number: number }) => p.number)).not.toContain(5);
  });

  it("마감 후에는 투표 제출·번호 선택 불가", async () => {
    const { eventId, guests } = await scenario();
    await close(eventId).expect(200);
    await guests[0]!.agent.put("/api/guest/ballot").send({ targetNumbers: [3] }).expect(409);
    await request(ctx.app).post(`/api/events/${eventId}/claim`).send({ number: 1 }).expect(409);
  });

  it("투표 중이 아니면 마감할 수 없다", async () => {
    const { eventId } = await scenario();
    await close(eventId).expect(200);
    const res = await close(eventId).expect(409);
    expect(res.body.error).toEqual({ code: "INVALID_TRANSITION", details: { from: "CLOSED", to: "CLOSED" } });
  });

  it("마감 전에는 결과 조회 불가", async () => {
    const { eventId } = await scenario();
    expect((await results(eventId).expect(409)).body.error.code).toBe("RESULTS_NOT_READY");
  });

  it("아무도 투표하지 않아도 마감된다 (빈 결과)", async () => {
    const { eventId } = await setupEvent(ctx, { people: 3, maxSelectionRank: 2 });
    await close(eventId).expect(200);
    const r = (await results(eventId)).body;
    expect(r.matches).toEqual([]);
    expect(r.popularity.every((p: { isAwarded: boolean }) => !p.isAwarded)).toBe(true);
  });

  it.each([1, 2, 3, 5, 7, 19])("최대 선택 순위 %i에서도 마감·결과 계산", async (maxRank) => {
    const { eventId, guests } = await setupEvent(ctx, { people: maxRank + 1, maxSelectionRank: maxRank });
    for (const g of guests) {
      await vote(g.agent, guests.filter((o) => o.number !== g.number).map((o) => o.number).slice(0, maxRank));
    }
    await close(eventId).expect(200);
    const r = (await results(eventId)).body;
    expect(r.maxRankUsed).toBe(maxRank);
    expect(r.popularity[0].rankCounts).toHaveLength(maxRank);
    const matched = r.matches.flatMap((m: { numberA: number; numberB: number }) => [m.numberA, m.numberB]);
    expect(new Set(matched).size).toBe(matched.length);
  });
});

describe("결과 발표", () => {
  it("발표 전에는 손님 화면에 결과가 없고, 발표 후에는 커플·인기 TOP 3만 공개", async () => {
    const { eventId } = await scenario();
    await close(eventId).expect(200);
    expect((await request(ctx.app).get("/api/current")).body.results).toBeNull();

    await publish(eventId).expect(200);
    const board = (await request(ctx.app).get("/api/current")).body;
    expect(board.event.status).toBe("PUBLISHED");
    expect(board.results.couples).toEqual([
      { a: 1, b: 2 },
      { a: 3, b: 4 },
      { a: 5, b: 6 },
    ]);
    expect(board.results.popular[0]).toEqual({ number: 1, rank: 1 });
    // 점수·순위별 득표 같은 상세 값은 공개하지 않음
    expect(JSON.stringify(board.results)).not.toMatch(/score|rankCounts/i);
  });

  it("마감 전에는 발표할 수 없다", async () => {
    const { eventId } = await scenario();
    await publish(eventId).expect(409);
  });
});

describe("투표 초기화", () => {
  it("confirm 없이는 거부", async () => {
    const { eventId } = await scenario();
    expect((await reset(eventId, {}).expect(400)).body.error.code).toBe("CONFIRM_REQUIRED");
  });

  it("준비·대기 상태에서는 초기화할 수 없다", async () => {
    const { eventId } = await scenario();
    await reset(eventId).expect(200); // VOTING → DRAFT
    expect((await reset(eventId).expect(409)).body.error.code).toBe("RESET_NOT_ALLOWED");
  });

  it("투표·결과를 지우고 번호 선택을 해제한 뒤 준비 상태로 — 번호 등록은 유지", async () => {
    const { eventId, guests } = await scenario();
    await close(eventId).expect(200);
    await publish(eventId).expect(200);

    const res = await reset(eventId).expect(200);
    expect(res.body.event).toMatchObject({ status: "DRAFT", settingsEditable: true, registeredCount: 6, claimedCount: 0 });
    expect(res.body.summary).toMatchObject({ votes: 11, ballots: 6, matches: 3, popularity: 6, released: 6 });

    for (const table of ["votes", "ballots", "match_results", "popularity_results", "popularity_rank_counts"] as const) {
      const rows = await ctx.db.selectFrom(table).select("event_id").where("event_id", "=", eventId).execute();
      expect(rows, table).toHaveLength(0);
    }
    await guests[0]!.agent.get("/api/guest/me").expect(401); // 이전 기기 쿠키 무효
  });

  it("초기화 후에는 설정을 바꾸고 다시 진행할 수 있다", async () => {
    const { eventId } = await scenario();
    await close(eventId).expect(200);
    await reset(eventId).expect(200);

    await ctx.admin.patch(`/api/admin/events/${eventId}/settings`).send({ maxSelectionRank: 5 }).expect(200);
    await ctx.admin.post(`/api/admin/events/${eventId}/open`).expect(200);
    await ctx.admin.post(`/api/admin/events/${eventId}/voting/start`).expect(200);
    const device = await claim(ctx, eventId, 1);
    const me = await device.get("/api/guest/me").expect(200);
    expect(me.body).toMatchObject({ event: { maxSelectionRank: 5 }, ballot: { targetNumbers: [] } });
  });

  it("초기화 이력이 남는다", async () => {
    const { eventId } = await scenario();
    await close(eventId).expect(200);
    await reset(eventId).expect(200);
    const logs = (await ctx.admin.get(`/api/admin/events/${eventId}/audit-logs`)).body.logs;
    expect(logs[0]).toMatchObject({
      action: "VOTING_RESET",
      before: { status: "CLOSED", votes: 11, matches: 3 },
      after: { status: "DRAFT" },
    });
  });
});
