import { z } from "zod";

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().optional(),
    DATABASE_SSL: z.enum(["true", "false"]).default("false"),
    ADMIN_PIN: z.string().regex(/^\d{4}$/, "ADMIN_PIN은 숫자 4자리"),
    SESSION_SECRET: z.string().min(32, "SESSION_SECRET은 32자 이상"),
    MIGRATIONS_DIR: z.string().default("migrations"),
    PGLITE_DIR: z.string().default(".pglite"),
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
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
  /** 관리자 화면 잠금 해제 PIN (숫자 4자리) */
  adminPin: string;
  sessionSecret: string;
  migrationsDir: string;
  pgliteDir: string;
  /** Express trust proxy 단계 수 (로컬 1, Vercel → Railway 2) */
  trustProxy: number;
  /** 운영(HTTPS)에서만 Secure 쿠키 (손님 쿠키) */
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
    adminPin: e.ADMIN_PIN,
    sessionSecret: e.SESSION_SECRET,
    migrationsDir: e.MIGRATIONS_DIR,
    pgliteDir: e.PGLITE_DIR,
    trustProxy: e.TRUST_PROXY,
    secureCookies: e.NODE_ENV === "production",
  };
}
