import path from "node:path";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { createPgDatabase, createPgliteDatabase, type DatabaseHandle } from "./db/connection";
import { migrate } from "./db/migrate";

// 로컬에서는 .env 파일을 읽는다 (Node 20.12+ 내장 기능, dotenv 불필요)
if (process.env.NODE_ENV !== "production") {
  try {
    process.loadEnvFile();
  } catch {
    // .env 가 없으면 무시
  }
}

const config = loadConfig(process.env);

const database: DatabaseHandle = config.databaseUrl
  ? createPgDatabase(config.databaseUrl, config.databaseSsl)
  : await createPgliteDatabase(path.resolve(config.pgliteDir));

const applied = await migrate(database, path.resolve(config.migrationsDir));
if (applied.length > 0) console.log(`[db] migrations applied: ${applied.join(", ")}`);
console.log(`[db] ${config.databaseUrl ? "PostgreSQL" : `PGlite (${config.pgliteDir})`}`);

const server = createApp({ db: database.db, config }).listen(config.port, () => {
  console.log(`[server] http://localhost:${config.port}`);
});

// Railway 재배포 시 SIGTERM → 진행 중인 요청을 마치고 DB 연결 정리
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    server.close(() => {
      void database.close().then(() => process.exit(0));
    });
  });
}
