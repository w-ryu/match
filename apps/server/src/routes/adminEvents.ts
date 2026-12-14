import { Router } from "express";
import { z } from "zod";
import type { BallotService } from "../services/ballotService";
import type { EventService } from "../services/eventService";
import type { ParticipantService } from "../services/participantService";
import { toEventDto } from "./dto";

const idParams = z.object({ id: z.coerce.number().int().positive() });

// 범위(2~20, 1~n-1)는 여기서 막지 않는다.
// shared의 validateSettings가 도메인 오류 코드(INVALID_MAX_SELECTION_RANK 등)를 돌려주도록.
const createBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    maxParticipants: z.number().int().optional(),
    maxSelectionRank: z.number().int().optional(),
  })
  .strict();

const settingsBody = z
  .object({
    maxParticipants: z.number().int().optional(),
    maxSelectionRank: z.number().int().optional(),
  })
  .strict()
  .refine((b) => b.maxParticipants !== undefined || b.maxSelectionRank !== undefined, {
    message: "변경할 값이 없습니다",
  });

const participantParams = idParams.extend({ participantId: z.coerce.number().int().positive() });
const activeBody = z.object({ isActive: z.boolean() }).strict();
const registerBody = z.object({ numbers: z.array(z.number().int()).min(1).max(20) }).strict();

export interface AdminEventsDeps {
  events: EventService;
  participants: ParticipantService;
  ballots: BallotService;
}

export function adminEventsRouter({ events: service, participants, ballots }: AdminEventsDeps): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json({ events: (await service.list()).map(toEventDto) });
  });

  router.post("/", async (req, res) => {
    const detail = await service.create(createBody.parse(req.body));
    res.status(201).json({ event: toEventDto(detail) });
  });

  router.get("/:id", async (req, res) => {
    const { id } = idParams.parse(req.params);
    res.json({ event: toEventDto(await service.get(id)) });
  });

  router.patch("/:id/settings", async (req, res) => {
    const { id } = idParams.parse(req.params);
    res.json({ event: toEventDto(await service.updateSettings(id, settingsBody.parse(req.body))) });
  });

  router.post("/:id/open", async (req, res) => {
    const { id } = idParams.parse(req.params);
    res.json({ event: toEventDto(await service.open(id)) });
  });

  router.post("/:id/voting/start", async (req, res) => {
    const { id } = idParams.parse(req.params);
    res.json({ event: toEventDto(await service.startVoting(id)) });
  });

  router.get("/:id/audit-logs", async (req, res) => {
    const { id } = idParams.parse(req.params);
    const logs = await service.auditLogs(id);
    res.json({
      logs: logs.map((l) => ({
        id: l.id,
        action: l.action,
        actor: l.actor,
        before: l.before,
        after: l.after,
        createdAt: l.created_at,
      })),
    });
  });

  // ── 참여자 ──────────────────────────────────────────────

  router.get("/:id/participants", async (req, res) => {
    const { id } = idParams.parse(req.params);
    res.json({ participants: await participants.listForAdmin(id) });
  });

  /** 번호 등록: { numbers: [1, 2, 3] } — 이미 있는 번호는 skipped */
  router.post("/:id/participants", async (req, res) => {
    const { id } = idParams.parse(req.params);
    const { numbers } = registerBody.parse(req.body);
    res.status(201).json(await participants.register(id, numbers));
  });

  router.delete("/:id/participants/:participantId", async (req, res) => {
    const { id, participantId } = participantParams.parse(req.params);
    res.json({ participant: await participants.remove(id, participantId) });
  });

  /** 번호 해제: 잘못 고른 번호·다시 투표해야 하는 번호를 다시 고를 수 있게 */
  router.post("/:id/participants/:participantId/release", async (req, res) => {
    const { id, participantId } = participantParams.parse(req.params);
    res.json({ participant: await participants.release(id, participantId) });
  });

  router.patch("/:id/participants/:participantId", async (req, res) => {
    const { id, participantId } = participantParams.parse(req.params);
    const { isActive } = activeBody.parse(req.body);
    res.json({ participant: await participants.setActive(id, participantId, isActive) });
  });

  // ── 투표 현황 (순위 컬럼 수 = maxSelectionRank) ─────────

  router.get("/:id/votes", async (req, res) => {
    const { id } = idParams.parse(req.params);
    res.json(await ballots.adminStatus(id));
  });

  return router;
}
