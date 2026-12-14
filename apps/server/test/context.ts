import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Kysely } from "kysely";
import request from "supertest";
import { createApp } from "../src/app";
import type { AppConfig } from "../src/config";
import { createPgliteDatabase } from "../src/db/connection";
import { migrate } from "../src/db/migrate";
import type { Database } from "../src/db/schema";

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../migrations");

export const TEST_CONFIG: AppConfig = {
  nodeEnv: "test",
  port: 0,
  databaseUrl: null,
  databaseSsl: false,
  adminPin: "4826",
  sessionSecret: "test-session-secret-0123456789abcdef",
  migrationsDir: MIGRATIONS_DIR,
  pgliteDir: "",
  trustProxy: 1,
  secureCookies: false,
};

/** 테스트 파일마다 새 메모리 DB + 앱 + 잠금 해제된 관리자 클라이언트 */
export async function createTestContext() {
  const database = await createPgliteDatabase();
  await migrate(database, MIGRATIONS_DIR);
  const app = createApp({ db: database.db, config: TEST_CONFIG });

  // 관리자: PIN으로 잠금 해제 → 받은 토큰을 모든 요청의 Authorization 헤더에 붙인다
  const unlock = await request(app).post("/api/admin/unlock").send({ pin: TEST_CONFIG.adminPin }).expect(200);
  const admin = request.agent(app).set("Authorization", `Bearer ${unlock.body.token}`);

  return { app, db: database.db, admin, database, close: () => database.close() };
}

export type TestContext = Awaited<ReturnType<typeof createTestContext>>;

/**
 * 참여자 직접 추가 (API를 거치지 않는 DB 테스트용).
 * inactive: 뒤에서부터 몇 명을 비활성으로 만들지
 */
export async function addParticipants(db: Kysely<Database>, eventId: number, count: number, inactive = 0) {
  if (count === 0) return [];
  const rows = Array.from({ length: count }, (_, i) => ({
    event_id: eventId,
    number: i + 1,
    is_active: i < count - inactive,
    token_hash: null,
  }));
  return db.insertInto("participants").values(rows).returning(["id", "number"]).execute();
}

export async function createEvent(
  ctx: TestContext,
  body: { name?: string; maxParticipants?: number; maxSelectionRank?: number } = {},
) {
  const res = await ctx.admin
    .post("/api/admin/events")
    .send({ name: "테스트 이벤트", ...body })
    .expect(201);
  return res.body.event as { id: number; [key: string]: unknown };
}

/** 관리자 API로 번호 등록 */
export async function registerNumbers(ctx: TestContext, eventId: number, numbers: number[]) {
  return ctx.admin.post(`/api/admin/events/${eventId}/participants`).send({ numbers }).expect(201);
}

/** 공용 기기에서 번호 고르기 → 쿠키를 가진 agent (투표 중이어야 함) */
export async function claim(ctx: TestContext, eventId: number, number: number) {
  const agent = request.agent(ctx.app);
  await agent.post(`/api/events/${eventId}/claim`).send({ number }).expect(201);
  return agent;
}

/** 이벤트 생성 → 1~people번 등록 → 대기 → 투표 시작 → 각 번호 선택 */
export async function setupEvent(
  ctx: TestContext,
  opts: { people: number; maxSelectionRank: number; maxParticipants?: number },
) {
  const event = await createEvent(ctx, {
    maxParticipants: opts.maxParticipants ?? 20,
    maxSelectionRank: opts.maxSelectionRank,
  });
  const numbers = Array.from({ length: opts.people }, (_, i) => i + 1);
  await registerNumbers(ctx, event.id, numbers);
  await ctx.admin.post(`/api/admin/events/${event.id}/open`).expect(200);
  await ctx.admin.post(`/api/admin/events/${event.id}/voting/start`).expect(200);

  const guests = [];
  for (const number of numbers) guests.push({ number, agent: await claim(ctx, event.id, number) });
  return { eventId: event.id, guests };
}

export async function participantId(ctx: TestContext, eventId: number, number: number): Promise<number> {
  const res = await ctx.admin.get(`/api/admin/events/${eventId}/participants`).expect(200);
  return res.body.participants.find((p: { number: number }) => p.number === number).id;
}
