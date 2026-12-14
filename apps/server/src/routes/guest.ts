import { Router } from "express";
import { RANK_HARD_LIMIT } from "@match/shared";
import { z } from "zod";
import { GUEST_COOKIE, getGuest, guestCookieOptions, optionalGuest, requireGuest } from "../auth/guestAuth";
import type { AppConfig } from "../config";
import type { BallotService } from "../services/ballotService";
import type { GuestContext, ParticipantService } from "../services/participantService";

const entryParams = z.object({ entryCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,12}$/) });

const joinBody = z
  .object({ nickname: z.string().trim().max(20).optional() })
  .strict();

const ballotBody = z
  .object({ targetNumbers: z.array(z.number().int()).max(RANK_HARD_LIMIT + 1) })
  .strict();

function toGuestDto(guest: GuestContext) {
  return {
    event: {
      name: guest.eventName,
      status: guest.eventStatus,
      entryCode: guest.entryCode,
      maxSelectionRank: guest.maxSelectionRank,
    },
    me: { number: guest.number, nickname: guest.nickname, isActive: guest.isActive },
  };
}

/** /api/events — 로그인 없이 접근 (입장 링크·QR) */
export function publicEventsRouter(participants: ParticipantService, config: AppConfig): Router {
  const router = Router();

  router.get("/:entryCode", async (req, res) => {
    const { entryCode } = entryParams.parse(req.params);
    res.json({ event: await participants.publicInfo(entryCode) });
  });

  /**
   * 입장. 같은 브라우저가 같은 이벤트에 다시 들어오면 기존 번호를 그대로 돌려준다
   * (새로고침·QR 재스캔으로 번호가 늘어나지 않도록).
   */
  router.post("/:entryCode/join", async (req, res) => {
    const { entryCode } = entryParams.parse(req.params);
    const { nickname } = joinBody.parse(req.body ?? {});

    const existing = await optionalGuest(participants, req.cookies?.[GUEST_COOKIE]);
    if (existing && existing.entryCode === entryCode) {
      res.json({ ...toGuestDto(existing), rejoined: true });
      return;
    }

    const { token, guest } = await participants.join(entryCode, nickname || null);
    res.cookie(GUEST_COOKIE, token, guestCookieOptions(config));
    res.status(201).json({ ...toGuestDto(guest), rejoined: false });
  });

  return router;
}

/** /api/guest — 입장한 손님 전용 */
export function guestRouter(participants: ParticipantService, ballots: BallotService): Router {
  const router = Router();
  router.use(requireGuest(participants));

  /** 투표 화면 초기 데이터: 설정된 순위 수, 고를 수 있는 번호, 내 투표 */
  router.get("/me", async (_req, res) => {
    const guest = getGuest(res);
    const [candidates, ballot] = await Promise.all([
      participants.candidateNumbers(guest),
      ballots.getMine(guest),
    ]);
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
