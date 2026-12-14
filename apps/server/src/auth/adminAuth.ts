import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import type { AppConfig } from "../config";
import { AppError } from "../errors";
import { LoginThrottle } from "./loginThrottle";

/**
 * 관리자 인증: 4자리 PIN + 서명된 토큰(Bearer).
 *
 * "관리자 화면을 열 때마다 잠금"을 위해 토큰을 쿠키에 두지 않는다.
 * 브라우저는 토큰을 메모리(React state)에만 들고 있다가 Authorization 헤더로 보낸다.
 * → 새로고침·새 탭에서는 토큰이 없으니 다시 PIN을 입력해야 한다.
 *
 * 토큰 = base64url(JSON {role, exp}) + "." + HMAC-SHA256 서명
 */
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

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
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;

  try {
    const { role, exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return role === "admin" && typeof exp === "number" && exp > now;
  } catch {
    return false;
  }
}

/** 비교 시간이 입력과 무관하도록 해시끼리 비교 */
function pinMatches(input: string, expected: string): boolean {
  const a = createHash("sha256").update(input).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  return match?.[1] ?? null;
}

export function requireAdmin(config: AppConfig): RequestHandler {
  return (req, _res, next) => {
    const token = bearerToken(req.headers.authorization);
    if (token && verifyAdminToken(token, config.sessionSecret)) {
      next();
      return;
    }
    next(new AppError(401, "UNAUTHORIZED"));
  };
}

const unlockBody = z.object({ pin: z.string().regex(/^\d{4}$/, "PIN은 숫자 4자리") });

export function adminAuthRouter(config: AppConfig, throttle = new LoginThrottle()): Router {
  const router = Router();

  router.post("/unlock", (req, res) => {
    const ip = req.ip ?? "unknown";

    const state = throttle.check(ip);
    if ("retryAfterSec" in state) {
      res.setHeader("Retry-After", String(state.retryAfterSec));
      throw new AppError(429, "LOGIN_LOCKED", { retryAfterSec: state.retryAfterSec });
    }

    // 형식이 틀린 입력도 실패 횟수에 넣는다 (형식 오류로 시도 횟수를 우회하지 못하게)
    const parsed = unlockBody.safeParse(req.body);
    if (!parsed.success || !pinMatches(parsed.data.pin, config.adminPin)) {
      const after = throttle.recordFailure(ip);
      // 판별 유니언을 "in"으로 좁힌다 (strict 설정이 다른 빌드 도구에서도 타입 오류가 나지 않게)
      if ("retryAfterSec" in after) {
        res.setHeader("Retry-After", String(after.retryAfterSec));
        throw new AppError(429, "LOGIN_LOCKED", { retryAfterSec: after.retryAfterSec });
      }
      throw new AppError(401, "INVALID_PIN", { remainingAttempts: after.remainingAttempts });
    }

    throttle.recordSuccess(ip);
    res.json({ token: createAdminToken(config.sessionSecret), expiresInSec: SESSION_TTL_MS / 1000 });
  });

  router.get("/me", requireAdmin(config), (_req, res) => {
    res.json({ role: "admin" });
  });

  return router;
}
