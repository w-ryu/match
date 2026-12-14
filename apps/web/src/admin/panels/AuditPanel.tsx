import { useAuditLogs } from "../../api/admin";
import type { AuditLogDto, EventStatus } from "../../api/types";
import { ErrorText, Spinner } from "../../components/ui";
import { errorMessage } from "../../lib/errors";
import { formatDateTime } from "../../lib/format";
import { STATUS_LABEL } from "../StatusBadge";

const ACTION_LABEL: Record<AuditLogDto["action"], string> = {
  EVENT_CREATED: "이벤트 생성",
  SETTINGS_CHANGED: "설정 변경",
  STATUS_CHANGED: "상태 변경",
  VOTING_RESET: "투표 초기화",
  PARTICIPANT_TOGGLED: "번호 활성 변경",
  PARTICIPANTS_REGISTERED: "번호 등록",
  PARTICIPANT_REMOVED: "번호 삭제",
  PARTICIPANT_RELEASED: "번호 해제",
};

function describe(log: AuditLogDto): string {
  const b = log.before ?? {};
  const a = log.after ?? {};
  switch (log.action) {
    case "EVENT_CREATED":
      return `정원 ${a.maxParticipants}명 · 최대 ${a.maxSelectionRank}순위`;
    case "SETTINGS_CHANGED":
      return (
        `정원 ${b.maxParticipants} → ${a.maxParticipants}명 · 순위 ${b.maxSelectionRank} → ${a.maxSelectionRank}` +
        (Array.isArray(a.removedNumbers) ? ` (${(a.removedNumbers as number[]).join(", ")}번 등록 삭제)` : "")
      );
    case "STATUS_CHANGED":
      return `${STATUS_LABEL[b.status as EventStatus]} → ${STATUS_LABEL[a.status as EventStatus]}` +
        (a.matchCount !== undefined
          ? ` (투표 ${a.voterCount}명 · 커플 ${a.matchCount}쌍)`
          : a.activeCount !== undefined
            ? ` (활성 ${a.activeCount}명)`
            : "");
    case "PARTICIPANT_TOGGLED":
      return `${a.number}번 ${a.isActive ? "활성" : "비활성"}`;
    case "PARTICIPANTS_REGISTERED":
      return `${(a.numbers as number[]).join(", ")}번`;
    case "PARTICIPANT_REMOVED":
      return `${b.number}번`;
    case "PARTICIPANT_RELEASED":
      return `${a.number}번 — 다시 고를 수 있음`;
    case "VOTING_RESET":
      return `${STATUS_LABEL[b.status as EventStatus]} → 준비 (투표 ${b.votes ?? 0}건·커플 ${b.matches ?? 0}쌍 삭제, 번호 선택 ${b.claimedNumbers ?? 0}개 해제)`;
  }
}

export function AuditPanel({ eventId }: { eventId: number }) {
  const logs = useAuditLogs(eventId);
  if (logs.isPending) return <Spinner />;
  if (logs.isError) return <ErrorText>{errorMessage(logs.error)}</ErrorText>;

  return (
    <ol className="space-y-2">
      {logs.data.map((log) => (
        <li key={log.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-xl border border-line px-4 py-3 text-sm">
          <span className="w-28 shrink-0 text-xs text-fg-muted">{formatDateTime(log.createdAt)}</span>
          <span className="w-32 shrink-0 text-gold-300">{ACTION_LABEL[log.action]}</span>
          <span className="text-fg">{describe(log)}</span>
        </li>
      ))}
    </ol>
  );
}
