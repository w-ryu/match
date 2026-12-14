import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import type { AuditLogDto, EventDto, ParticipantDto, ResultsDto, VotesStatusDto } from "./types";

const admin = { admin: true } as const;

export const adminKeys = {
  all: ["admin"] as const,
  events: ["admin", "events"] as const,
  event: (id: number) => ["admin", "event", id] as const,
};

export function unlock(pin: string) {
  return api<{ token: string }>("/admin/unlock", { method: "POST", body: { pin } });
}

// ── 조회 ──────────────────────────────────────────────────

export function useEvents() {
  return useQuery({
    queryKey: adminKeys.events,
    queryFn: () => api<{ events: EventDto[] }>("/admin/events", admin).then((r) => r.events),
  });
}

export function useEvent(id: number) {
  return useQuery({
    queryKey: [...adminKeys.event(id), "detail"],
    queryFn: () => api<{ event: EventDto }>(`/admin/events/${id}`, admin).then((r) => r.event),
    refetchInterval: 5_000, // 입장 인원 갱신
  });
}

export function useParticipants(id: number) {
  return useQuery({
    queryKey: [...adminKeys.event(id), "participants"],
    queryFn: () => api<{ participants: ParticipantDto[] }>(`/admin/events/${id}/participants`, admin).then((r) => r.participants),
    refetchInterval: 5_000,
  });
}

export function useVotes(id: number, live: boolean) {
  return useQuery({
    queryKey: [...adminKeys.event(id), "votes"],
    queryFn: () => api<VotesStatusDto>(`/admin/events/${id}/votes`, admin),
    refetchInterval: live ? 3_000 : false,
  });
}

export function useResults(id: number, enabled: boolean) {
  return useQuery({
    queryKey: [...adminKeys.event(id), "results"],
    queryFn: () => api<ResultsDto>(`/admin/events/${id}/results`, admin),
    enabled,
  });
}

export function useAuditLogs(id: number) {
  return useQuery({
    queryKey: [...adminKeys.event(id), "audit"],
    queryFn: () => api<{ logs: AuditLogDto[] }>(`/admin/events/${id}/audit-logs`, admin).then((r) => r.logs),
  });
}

// ── 변경 ──────────────────────────────────────────────────
// 성공하면 관리자 데이터 전체를 다시 불러온다 (이벤트 수가 적어서 충분)

function useAdminMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: adminKeys.all }),
  });
}

export function useCreateEvent() {
  return useAdminMutation((body: { name: string; maxParticipants: number; maxSelectionRank: number }) =>
    api<{ event: EventDto }>("/admin/events", { ...admin, method: "POST", body }).then((r) => r.event),
  );
}

export function useUpdateSettings(id: number) {
  return useAdminMutation((body: { maxParticipants: number; maxSelectionRank: number }) =>
    api<{ event: EventDto }>(`/admin/events/${id}/settings`, { ...admin, method: "PATCH", body }),
  );
}

/** 상태 전이 API 경로 (DRAFT→OPEN→VOTING→CLOSED→PUBLISHED) */
export type TransitionAction = "open" | "voting/start" | "voting/close" | "results/publish";

export function useTransition(id: number) {
  return useAdminMutation((action: TransitionAction) =>
    api<{ event: EventDto }>(`/admin/events/${id}/${action}`, { ...admin, method: "POST" }),
  );
}

/** 투표 초기화: 투표·결과 삭제, 번호 선택 해제, 준비 상태로 */
export function useResetVoting(id: number) {
  return useAdminMutation(() =>
    api<{ event: EventDto; summary: Record<string, number> }>(`/admin/events/${id}/voting/reset`, {
      ...admin,
      method: "POST",
      body: { confirm: true },
    }),
  );
}

export function useRegisterNumbers(id: number) {
  return useAdminMutation((numbers: number[]) =>
    api<{ added: number[]; skipped: number[] }>(`/admin/events/${id}/participants`, {
      ...admin,
      method: "POST",
      body: { numbers },
    }),
  );
}

export function useRemoveParticipant(id: number) {
  return useAdminMutation((participantId: number) =>
    api(`/admin/events/${id}/participants/${participantId}`, { ...admin, method: "DELETE" }),
  );
}

/** 번호 해제: 그 번호를 다시 고를 수 있게 (이전 투표는 유지) */
export function useReleaseParticipant(id: number) {
  return useAdminMutation((participantId: number) =>
    api(`/admin/events/${id}/participants/${participantId}/release`, { ...admin, method: "POST" }),
  );
}

export function useToggleParticipant(id: number) {
  return useAdminMutation(({ participantId, isActive }: { participantId: number; isActive: boolean }) =>
    api(`/admin/events/${id}/participants/${participantId}`, { ...admin, method: "PATCH", body: { isActive } }),
  );
}
