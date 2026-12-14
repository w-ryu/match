import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { createPgDatabase, createPgliteDatabase, type DatabaseHandle } from "./db/connection";
import { migrate } from "./db/migrate";

/**
 * 로컬에서는 apps/server/.env 를 읽는다.
 * Node 20.12+ 의 process.loadEnvFile 을 쓰고, 그보다 낮은 버전이면 직접 읽는다.
 * (이미 설정된 환경변수는 덮어쓰지 않음 → Railway 환경변수가 우선)
 */
function loadDotEnv(file: string): void {
  if (!existsSync(file)) {
    console.warn(`[env] ${file} 없음 — 환경변수만 사용`);
    return;
  }
  if (typeof process.loadEnvFile === "function") {
    process.loadEnvFile(file);
  } else {
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (match && process.env[match[1]!] === undefined) {
        process.env[match[1]!] = match[2]!.replace(/^(['"])(.*)\1$/, "$2");
      }
    }
  }
  console.log(`[env] ${file} 읽음`);
}

if (process.env.NODE_ENV !== "production") loadDotEnv(path.resolve(".env"));

const config = loadConfig(process.env);

/** 접속 주소에서 비밀번호를 뺀 "호스트:포트/DB" (로그용) */
function describeDatabase(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || 5432}${u.pathname}`;
  } catch {
    return "(주소 형식 확인 필요)";
  }
}

const database: DatabaseHandle = config.databaseUrl
  ? createPgDatabase(config.databaseUrl, config.databaseSsl)
  : await createPgliteDatabase(path.resolve(config.pgliteDir));

const applied = await migrate(database, path.resolve(config.migrationsDir));
if (applied.length > 0) console.log(`[db] migrations applied: ${applied.join(", ")}`);
console.log(`[db] ${config.databaseUrl ? `PostgreSQL ${describeDatabase(config.databaseUrl)}` : `PGlite (${config.pgliteDir})`}`);
if (config.databaseUrl && config.nodeEnv !== "production" && !/localhost|127\.0\.0\.1/.test(config.databaseUrl)) {
  console.warn("[db] ⚠ 원격 DB에 연결됨 — 로컬에서 만든 이벤트·투표·초기화가 운영 데이터에 그대로 반영돼요");
}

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
