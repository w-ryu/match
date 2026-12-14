import { Kysely, PostgresDialect, sql, type RawBuilder } from "kysely";
import pg from "pg";
import type { Database } from "./schema";

/**
 * 앱이 쓰는 DB 핸들.
 * - db         : 일반 쿼리·트랜잭션 (Kysely)
 * - execScript : 여러 문장이 든 SQL 파일 실행 (마이그레이션 전용)
 */
export interface DatabaseHandle {
  db: Kysely<Database>;
  execScript(script: string): Promise<void>;
  close(): Promise<void>;
}

/** 운영: Railway PostgreSQL */
export function createPgDatabase(connectionString: string, ssl: boolean): DatabaseHandle {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    ...(ssl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
  const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });

  return {
    db,
    // 파라미터 없는 query는 simple query protocol → 여러 문장이 하나의 암묵적 트랜잭션으로 실행됨
    execScript: async (script) => {
      await pool.query(script);
    },
    close: () => db.destroy(), // pool.end() 포함
  };
}

/**
 * 로컬 개발·테스트: PGlite (WASM으로 돌아가는 실제 PostgreSQL)
 *
 * PGlite는 연결이 하나뿐이라, Kysely가 기대하는 pg.Pool 모양으로 감싸고
 * connect() ~ release() 구간을 한 번에 하나씩만 허용한다(크기 1인 풀).
 * 그래야 트랜잭션 두 개가 같은 연결에서 섞이지 않는다.
 */
export async function createPgliteDatabase(dataDir?: string): Promise<DatabaseHandle> {
  const { PGlite } = await import("@electric-sql/pglite"); // 운영에서는 로드하지 않음
  const lite = dataDir ? new PGlite(dataDir) : new PGlite();
  await lite.waitReady;

  let tail: Promise<void> = Promise.resolve();
  async function acquire(): Promise<() => void> {
    let release!: () => void;
    const previous = tail;
    tail = new Promise<void>((resolve) => (release = resolve));
    await previous;
    return release;
  }

  const pool = {
    options: {},
    async connect() {
      const release = await acquire();
      return {
        async query(text: string, parameters: ReadonlyArray<unknown>) {
          const result = await lite.query(text, [...parameters]);
          return {
            rows: result.rows,
            rowCount: result.affectedRows ?? 0,
            command: commandOf(text),
          };
        },
        release,
      };
    },
    async end() {
      await lite.close();
    },
  };

  const db = new Kysely<Database>({
    // pool 객체는 pg.Pool의 일부 메서드만 흉내 내므로 타입을 맞춰 준다
    dialect: new PostgresDialect({ pool: pool as unknown as pg.Pool }),
  });

  return {
    db,
    execScript: async (script) => {
      const release = await acquire();
      try {
        await lite.exec(script);
      } finally {
        release();
      }
    },
    close: () => db.destroy(),
  };
}

/** Kysely가 numAffectedRows 계산에 쓰는 명령 태그 (INSERT/UPDATE/DELETE …) */
function commandOf(text: string): string {
  return /^\s*(\w+)/.exec(text)?.[1]?.toUpperCase() ?? "";
}

/**
 * JSONB 값 쓰기. 문자열을 text로 보낸 뒤 DB에서 jsonb로 변환한다.
 * (드라이버마다 jsonb 파라미터 직렬화 방식이 달라서 이렇게 통일)
 */
export function jsonb(value: unknown): RawBuilder<unknown> {
  return value === null || value === undefined
    ? sql`NULL`
    : sql`cast(${JSON.stringify(value)} as text)::jsonb`;
}
