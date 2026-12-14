import type { CookieOptions, RequestHandler, Response } from "express";
import type { AppConfig } from "../config";
import { AppError } from "../errors";
import type { GuestContext, ParticipantService } from "../services/participantService";

export const GUEST_COOKIE = "match_guest";
const GUEST_TTL_MS = 24 * 60 * 60 * 1000;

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

/** 쿠키가 있으면 손님을 찾고, 없거나 틀려도 오류 없이 null */
export async function optionalGuest(
  participants: ParticipantService,
  token: unknown,
): Promise<GuestContext | null> {
  return typeof token === "string" ? participants.findGuestByToken(token) : null;
}

export function getGuest(res: Response): GuestContext {
  return res.locals.guest as GuestContext;
}
