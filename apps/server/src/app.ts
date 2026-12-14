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
  app.set("trust proxy", 1); // Railway / Vercel 프록시 뒤에서 실행
  app.use(express.json({ limit: "32kb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  const events = new EventService(db);
  const participants = new ParticipantService(db);
  const ballots = new BallotService(db);

  // 관리자
  app.use("/api/admin", adminAuthRouter(config, loginThrottle));
  app.use("/api/admin/events", requireAdmin(config), adminEventsRouter({ events, participants, ballots }));

  // 손님
  app.use("/api", publicGuestRouter(participants, config)); // /current, /events/:id/claim, /guest/leave
  app.use("/api/guest", guestRouter(participants, ballots));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
