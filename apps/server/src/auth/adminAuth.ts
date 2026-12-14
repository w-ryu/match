import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import type { AppConfig } from "../config";
import { AppError } from "../errors";

/**
 * 관리자 인증: 환경변수 비밀번호 1개 + 서명된 쿠키.
 *
 * 토큰 = base64url(JSON {role, exp}) + "." + HMAC-SHA256 서명
 * 서버에 세션 저장소가 없어도 위조·만료를 검증할 수 있다.
 */
export const ADMIN_COOKIE = "match_admin";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12시간 (하루 영업)

function sign(payload: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(payload).digest();
}

export function createAdminToken(secret: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ role: "admin", exp: now + SESSION_TTL_MS })).toString("base64url");
  return `${payload}.${sign(payload, secret).toString("base64url")}`;
}

export function verifyAdminToken(token: string, secret: string, now = Date.now()): boolean {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;

  const expected = sign(payload, secret);
  const actual = Buffer.from(signature, "base64url");
  // 길이가 다르면 timingSafeEqual이 예외를 던지므로 먼저 비교
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;

  try {
    const { role, exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return role === "admin" && typeof exp === "number" && exp > now;
  } catch {
    return false;
  }
}

/** 길이와 관계없이 비교 시간이 같도록 해시끼리 비교 */
function passwordMatches(input: string, expected: string): boolean {
  const a = createHash("sha256").update(input).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export function requireAdmin(config: AppConfig): RequestHandler {
  return (req, _res, next) => {
    const token: unknown = req.cookies?.[ADMIN_COOKIE];
    if (typeof token === "string" && verifyAdminToken(token, config.sessionSecret)) {
      next();
      return;
    }
    next(new AppError(401, "UNAUTHORIZED"));
  };
}

const loginBody = z.object({ password: z.string() });

export function adminAuthRouter(config: AppConfig): Router {
  const router = Router();
  const cookieOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.secureCookies,
    path: "/api",
  };

  router.post("/login", (req, res) => {
    const { password } = loginBody.parse(req.body);
    if (!passwordMatches(password, config.adminPassword)) {
      throw new AppError(401, "INVALID_PASSWORD");
    }
    res.cookie(ADMIN_COOKIE, createAdminToken(config.sessionSecret), {
      ...cookieOptions,
      maxAge: SESSION_TTL_MS,
    });
    res.json({ ok: true });
  });

  router.post("/logout", (_req, res) => {
    res.clearCookie(ADMIN_COOKIE, cookieOptions);
    res.json({ ok: true });
  });

  router.get("/me", requireAdmin(config), (_req, res) => {
    res.json({ role: "admin" });
  });

  return router;
}
