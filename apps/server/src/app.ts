import cookieParser from "cookie-parser";
import express, { type Express } from "express";
import type { Kysely } from "kysely";
import { adminAuthRouter, requireAdmin } from "./auth/adminAuth";
import { LoginThrottle } from "./auth/loginThrottle";
import type { AppConfig } from "./config";
import type { Database } from "./db/schema";
import { errorHandler, notFoundHandler } from "./errors";
import { adminEventsRouter } from "./routes/adminEvents";
import { guestRouter, publicGuestRouter } from "./routes/guest";
import { BallotService } from "./services/ballotService";
import { EventService } from "./services/eventService";
import { ParticipantService } from "./services/participantService";
import { ResultService } from "./services/resultService";

export interface AppDeps {
  db: Kysely<Database>;
  config: AppConfig;
  /** 테스트에서 시계를 조작하려고 주입 가능 */
  loginThrottle?: LoginThrottle;
}

/**
 * Express 앱 조립. DB와 설정을 밖에서 받아서(의존성 주입)
 * 테스트에서는 PGlite, 운영에서는 Railway PostgreSQL을 넣는다.
 */
export function createApp({ db, config, loginThrottle = new LoginThrottle() }: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  // 프록시 몇 단계 뒤에서 실행되는지 (로컬 1, Vercel → Railway 2). 로그인 시도 제한의 IP 판별에 쓰인다
  app.set("trust proxy", config.trustProxy);
  app.use(express.json({ limit: "32kb" }));

  // API 응답은 절대 캐시하지 않는다.
  // Vercel은 외부 rewrite 응답을 Cache-Control 헤더대로 CDN에 캐시할 수 있어서,
  // 이 헤더가 없으면 번호판·투표 현황이 갱신되지 않거나 다른 손님 응답이 섞일 수 있다.
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  const events = new EventService(db);
  const participants = new ParticipantService(db);
  const ballots = new BallotService(db);
  const results = new ResultService(db);

  // 관리자
  app.use("/api/admin", adminAuthRouter(config, loginThrottle));
  app.use("/api/admin/events", requireAdmin(config), adminEventsRouter({ events, participants, ballots, results }));

  // 손님
  app.use("/api", publicGuestRouter(participants, results, config)); // /current, /events/:id/claim, /guest/leave
  app.use("/api/guest", guestRouter(participants, ballots));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
