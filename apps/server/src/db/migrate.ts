import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { DatabaseHandle } from "./connection";

const FILE_PATTERN = /^\d{3}_[a-z0-9_]+\.sql$/;

/**
 * migrations/ 폴더의 SQL 파일을 이름 순서로 한 번씩 적용한다.
 * 파일 내용과 "적용 기록 INSERT"를 한 스크립트로 보내서,
 * 중간에 실패하면 둘 다 롤백된다(simple query protocol의 암묵적 트랜잭션).
 */
export async function migrate(handle: DatabaseHandle, dir: string): Promise<string[]> {
  await handle.execScript(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );`);

  const applied = new Set(
    (await handle.db.selectFrom("schema_migrations").select("name").execute()).map((r) => r.name),
  );

  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (!FILE_PATTERN.test(file)) throw new Error(`Invalid migration file name: ${file}`);
    if (applied.has(file)) continue;

    const body = await readFile(path.join(dir, file), "utf8");
    // 파일 이름은 정규식으로 검증했으므로 문자열에 넣어도 안전
    await handle.execScript(`${body}\n;INSERT INTO schema_migrations (name) VALUES ('${file}');`);
    newlyApplied.push(file);
  }
  return newlyApplied;
}
