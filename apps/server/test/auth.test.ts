import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAdminToken, verifyAdminToken } from "../src/auth/adminAuth";
import { createTestContext, TEST_CONFIG, type TestContext } from "./context";

let ctx: TestContext;
beforeAll(async () => (ctx = await createTestContext()));
afterAll(() => ctx.close());

describe("관리자 인증", () => {
  it("로그인 없이 관리자 API 호출 → 401", async () => {
    const res = await request(ctx.app).get("/api/admin/events").expect(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("비밀번호가 틀리면 401", async () => {
    const res = await request(ctx.app).post("/api/admin/login").send({ password: "wrong" }).expect(401);
    expect(res.body.error.code).toBe("INVALID_PASSWORD");
  });

  it("로그인하면 httpOnly 쿠키가 발급되고 관리자 API 사용 가능", async () => {
    const agent = request.agent(ctx.app);
    const login = await agent.post("/api/admin/login").send({ password: TEST_CONFIG.adminPassword }).expect(200);
    expect(String(login.headers["set-cookie"])).toMatch(/match_admin=.+HttpOnly/i);
    await agent.get("/api/admin/me").expect(200);
    await agent.post("/api/admin/logout").expect(200);
    await agent.get("/api/admin/me").expect(401);
  });

  it("서명이 바뀐 토큰·만료된 토큰은 거부", () => {
    const secret = TEST_CONFIG.sessionSecret;
    const token = createAdminToken(secret, 1_000);
    expect(verifyAdminToken(token, secret, 2_000)).toBe(true);
    expect(verifyAdminToken(token, secret, 1_000 + 13 * 3600_000)).toBe(false); // 12시간 지남
    expect(verifyAdminToken(`${token}x`, secret, 2_000)).toBe(false);
    expect(verifyAdminToken(token, "another-secret-0123456789abcdefgh", 2_000)).toBe(false);
  });
});
