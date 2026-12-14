import { Router } from "express";
import { MAX_PARTICIPANTS_LIMIT, RANK_HARD_LIMIT } from "@match/shared";
import { z } from "zod";
import { GUEST_COOKIE, getGuest, guestCookieOptions, requireGuest } from "../auth/guestAuth";
import type { AppConfig } from "../config";
import type { BallotService } from "../services/ballotService";
import type { GuestContext, ParticipantService } from "../services/participantService";
import type { ResultService } from "../services/resultService";

const eventParams = z.object({ id: z.coerce.number().int().positive() });
const claimBody = z.object({ number: z.number().int().min(1).max(MAX_PARTICIPANTS_LIMIT) }).strict();
const ballotBody = z
  .object({ targetNumbers: z.array(z.number().int()).max(RANK_HARD_LIMIT + 1) })
  .strict();

function toGuestDto(guest: GuestContext) {
  return {
    event: { id: guest.eventId, name: guest.eventName, status: guest.eventStatus, maxSelectionRank: guest.maxSelectionRank },
    me: { number: guest.number, nickname: guest.nickname, isActive: guest.isActive },
  };
}

/** /api — 로그인 없이 접근 (매장 공용 기기의 첫 화면) */
export function publicGuestRouter(participants: ParticipantService, results: ResultService, config: AppConfig): Router {
  const router = Router();

  /** 현재 이벤트와 번호판. 결과 발표 후에는 커플·인기 TOP 3도 함께 */
  router.get("/current", async (_req, res) => {
    const board = await participants.currentBoard();
    const published = board.event?.status === "PUBLISHED";
    res.json({ ...board, results: published ? await results.publicResults(board.event!.id) : null });
  });

  /** 내 번호 고르기 → 이 기기에 손님 쿠키 발급 (기기에 이전 손님 쿠키가 있으면 덮어씀) */
  router.post("/events/:id/claim", async (req, res) => {
    const { id } = eventParams.parse(req.params);
    const { number } = claimBody.parse(req.body);
    const { token, guest } = await participants.claim(id, number);
    res.cookie(GUEST_COOKIE, token, guestCookieOptions(config));
    res.status(201).json(toGuestDto(guest));
  });

  /** 다음 손님에게 넘기기: 이 기기의 쿠키만 지운다 (번호는 계속 "선택됨") */
  router.post("/guest/leave", (_req, res) => {
    const { maxAge: _ignored, ...options } = guestCookieOptions(config);
    res.clearCookie(GUEST_COOKIE, options);
    res.json({ ok: true });
  });

  return router;
}

/** /api/guest — 번호를 고른 손님 전용 */
export function guestRouter(participants: ParticipantService, ballots: BallotService): Router {
  const router = Router();
  router.use(requireGuest(participants));

  /** 투표 화면 데이터: 설정된 순위 수, 고를 수 있는 번호, 내 투표 */
  router.get("/me", async (_req, res) => {
    const guest = getGuest(res);
    const [candidates, ballot] = await Promise.all([participants.candidateNumbers(guest), ballots.getMine(guest)]);
    res.json({ ...toGuestDto(guest), candidates, ballot });
  });

  router.get("/ballot", async (_req, res) => {
    res.json({ ballot: await ballots.getMine(getGuest(res)) });
  });

  router.put("/ballot", async (req, res) => {
    const { targetNumbers } = ballotBody.parse(req.body);
    res.json({ ballot: await ballots.submit(getGuest(res), targetNumbers) });
  });

  return router;
}
