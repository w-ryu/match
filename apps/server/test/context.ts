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
  adminPassword: "test-admin-password",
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

  const admin = request.agent(app); // 쿠키 유지
  await admin.post("/api/admin/login").send({ password: TEST_CONFIG.adminPassword }).expect(200);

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
