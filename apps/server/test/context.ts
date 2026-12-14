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
  secureCookies: false,
};

/** 테스트 파일마다 새 메모리 DB + 앱 + 로그인된 관리자 클라이언트 */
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
 * 참여자 직접 추가 (입장 API는 3단계에서 구현).
 * inactive: 뒤에서부터 몇 명을 비활성으로 만들지
 */
export async function addParticipants(
  db: Kysely<Database>,
  eventId: number,
  count: number,
  inactive = 0,
) {
  if (count === 0) return [];
  const rows = Array.from({ length: count }, (_, i) => ({
    event_id: eventId,
    number: i + 1,
    is_active: i < count - inactive,
    token_hash: `test-${eventId}-${i + 1}`,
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

/** 손님 n명 입장 (각자 쿠키를 가진 agent). 이벤트는 OPEN 상태여야 한다 */
export async function joinGuests(ctx: TestContext, entryCode: string, count: number) {
  const guests = [];
  for (let i = 0; i < count; i++) {
    const agent = request.agent(ctx.app);
    const res = await agent.post(`/api/events/${entryCode}/join`).send({}).expect(201);
    guests.push({ agent, number: res.body.me.number as number });
  }
  return guests;
}

/** 이벤트 생성 → 입장 시작 → 손님 n명 입장 → (선택) 투표 시작 */
export async function setupEvent(
  ctx: TestContext,
  opts: { people: number; maxSelectionRank: number; maxParticipants?: number; startVoting?: boolean },
) {
  const event = await createEvent(ctx, {
    maxParticipants: opts.maxParticipants ?? 20,
    maxSelectionRank: opts.maxSelectionRank,
  });
  await ctx.admin.post(`/api/admin/events/${event.id}/open`).expect(200);
  const guests = await joinGuests(ctx, event.entryCode as string, opts.people);
  if (opts.startVoting ?? true) {
    await ctx.admin.post(`/api/admin/events/${event.id}/voting/start`).expect(200);
  }
  return { eventId: event.id, entryCode: event.entryCode as string, guests };
}
