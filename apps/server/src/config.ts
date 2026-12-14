import { z } from "zod";

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().optional(),
    DATABASE_SSL: z.enum(["true", "false"]).default("false"),
    ADMIN_PASSWORD: z.string().min(8, "ADMIN_PASSWORD는 8자 이상"),
    SESSION_SECRET: z.string().min(32, "SESSION_SECRET은 32자 이상"),
    MIGRATIONS_DIR: z.string().default("migrations"),
    PGLITE_DIR: z.string().default(".pglite"),
  })
  .refine((env) => env.NODE_ENV !== "production" || !!env.DATABASE_URL, {
    message: "운영 환경에서는 DATABASE_URL이 필요합니다",
    path: ["DATABASE_URL"],
  });

export interface AppConfig {
  nodeEnv: "development" | "production" | "test";
  port: number;
  /** 없으면 PGlite 사용 (로컬 개발) */
  databaseUrl: string | null;
  databaseSsl: boolean;
  adminPassword: string;
  sessionSecret: string;
  migrationsDir: string;
  pgliteDir: string;
  /** 운영(HTTPS)에서만 Secure 쿠키 */
  secureCookies: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
    throw new Error(`환경변수 오류\n${lines.join("\n")}`);
  }
  const e = parsed.data;
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    databaseUrl: e.DATABASE_URL || null,
    databaseSsl: e.DATABASE_SSL === "true",
    adminPassword: e.ADMIN_PASSWORD,
    sessionSecret: e.SESSION_SECRET,
    migrationsDir: e.MIGRATIONS_DIR,
    pgliteDir: e.PGLITE_DIR,
    secureCookies: e.NODE_ENV === "production",
  };
}
