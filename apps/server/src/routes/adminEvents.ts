import { Router } from "express";
import { z } from "zod";
import type { EventService } from "../services/eventService";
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

export function adminEventsRouter(service: EventService): Router {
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

  return router;
}
