import type { CookieOptions, RequestHandler, Response } from "express";
import type { AppConfig } from "../config";
import { AppError } from "../errors";
import type { GuestContext, ParticipantService } from "../services/participantService";

export const GUEST_COOKIE = "match_guest";
/** 공용 기기라 짧게: 한 손님이 투표하는 동안만 유지 */
const GUEST_TTL_MS = 60 * 60 * 1000;

export function guestCookieOptions(config: AppConfig): CookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: config.secureCookies,
    path: "/api",
    maxAge: GUEST_TTL_MS,
  };
}

/** 쿠키의 손님 토큰을 확인하고 res.locals.guest 에 넣는다 */
export function requireGuest(participants: ParticipantService): RequestHandler {
  return async (req, res, next) => {
    const token: unknown = req.cookies?.[GUEST_COOKIE];
    const guest = typeof token === "string" ? await participants.findGuestByToken(token) : null;
    if (!guest) throw new AppError(401, "GUEST_UNAUTHORIZED");
    res.locals.guest = guest;
    next();
  };
}

export function getGuest(res: Response): GuestContext {
  return res.locals.guest as GuestContext;
}
