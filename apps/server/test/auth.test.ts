import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { createAdminToken, verifyAdminToken } from "../src/auth/adminAuth";
import { LoginThrottle } from "../src/auth/loginThrottle";
import { loadConfig } from "../src/config";
import { createTestContext, TEST_CONFIG, type TestContext } from "./context";

let ctx: TestContext;
beforeAll(async () => (ctx = await createTestContext()));
afterAll(() => ctx.close());

/** 시계를 직접 움직일 수 있는 앱 */
function appWithClock() {
  let now = 1_000_000;
  const throttle = new LoginThrottle(undefined, () => now);
  const app = createApp({ db: ctx.db, config: TEST_CONFIG, loginThrottle: throttle });
  return {
    app,
    advance: (ms: number) => (now += ms),
    unlock: (pin: string, ip = "1.1.1.1") =>
      request(app).post("/api/admin/unlock").set("X-Forwarded-For", ip).send({ pin }),
  };
}

describe("관리자 PIN 잠금", () => {
  it("토큰 없이 관리자 API → 401", async () => {
    const res = await request(ctx.app).get("/api/admin/events").expect(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("올바른 PIN이면 토큰을 주고, 그 토큰을 헤더로 보내야 통과한다", async () => {
    const res = await request(ctx.app).post("/api/admin/unlock").send({ pin: TEST_CONFIG.adminPin }).expect(200);
    expect(res.headers["set-cookie"]).toBeUndefined(); // 쿠키를 쓰지 않음 → 새로고침하면 다시 잠김
    await request(ctx.app).get("/api/admin/me").set("Authorization", `Bearer ${res.body.token}`).expect(200);
    await request(ctx.app).get("/api/admin/me").expect(401);
  });

  it("틀리면 남은 시도 횟수를 알려 준다", async () => {
    const { unlock } = appWithClock();
    const res = await unlock("0000").expect(401);
    expect(res.body.error).toEqual({ code: "INVALID_PIN", details: { remainingAttempts: 4 } });
  });

  it("같은 IP에서 5번 틀리면 5분 잠금 — 그동안은 맞는 PIN도 거부", async () => {
    const { unlock, advance } = appWithClock();
    for (let i = 0; i < 4; i++) await unlock("0000").expect(401);
    const fifth = await unlock("0000").expect(429);
    expect(fifth.body.error).toEqual({ code: "LOGIN_LOCKED", details: { retryAfterSec: 300 } });
    expect(fifth.headers["retry-after"]).toBe("300");

    await unlock(TEST_CONFIG.adminPin).expect(429);
    await unlock(TEST_CONFIG.adminPin, "2.2.2.2").expect(200); // 다른 IP는 영향 없음

    advance(5 * 60_000);
    await unlock(TEST_CONFIG.adminPin).expect(200);
  });

  it("IP를 바꿔 가며 시도해도 전체 20번 실패면 모두 잠금", async () => {
    const { unlock } = appWithClock();
    for (let i = 0; i < 19; i++) await unlock("0000", `10.0.0.${i}`).expect(401);
    await unlock("0000", "10.0.1.1").expect(429);
    await unlock(TEST_CONFIG.adminPin, "10.0.1.2").expect(429);
  });

  it("성공하면 그 IP의 실패 횟수가 초기화된다", async () => {
    const { unlock } = appWithClock();
    for (let i = 0; i < 4; i++) await unlock("0000").expect(401);
    await unlock(TEST_CONFIG.adminPin).expect(200);
    const res = await unlock("0000").expect(401);
    expect(res.body.error.details.remainingAttempts).toBe(4);
  });

  it("형식이 틀린 입력(문자·자릿수)도 실패로 센다", async () => {
    const { unlock } = appWithClock();
    const res = await unlock("12a4").expect(401);
    expect(res.body.error.details.remainingAttempts).toBe(4);
    await unlock("12345").expect(401);
  });

  it("서명이 바뀐 토큰·만료된 토큰은 거부", () => {
    const secret = TEST_CONFIG.sessionSecret;
    const token = createAdminToken(secret, 1_000);
    expect(verifyAdminToken(token, secret, 2_000)).toBe(true);
    expect(verifyAdminToken(token, secret, 1_000 + 13 * 3600_000)).toBe(false);
    expect(verifyAdminToken(`${token}x`, secret, 2_000)).toBe(false);
    expect(verifyAdminToken(token, "another-secret-0123456789abcdefgh", 2_000)).toBe(false);
  });

  it("ADMIN_PIN 환경변수는 숫자 4자리만 허용", () => {
    const base = { SESSION_SECRET: TEST_CONFIG.sessionSecret };
    expect(() => loadConfig({ ...base, ADMIN_PIN: "123" })).toThrow("ADMIN_PIN");
    expect(() => loadConfig({ ...base, ADMIN_PIN: "abcd" })).toThrow("ADMIN_PIN");
    expect(loadConfig({ ...base, ADMIN_PIN: "0427" }).adminPin).toBe("0427");
  });
});

describe("응답 캐시", () => {
  it("모든 API 응답에 Cache-Control: no-store (Vercel CDN 캐시 방지)", async () => {
    const health = await request(ctx.app).get("/api/health").expect(200);
    expect(health.headers["cache-control"]).toBe("no-store");
    const board = await request(ctx.app).get("/api/current").expect(200);
    expect(board.headers["cache-control"]).toBe("no-store");
  });
});
