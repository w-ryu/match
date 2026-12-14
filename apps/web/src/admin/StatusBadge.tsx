import type { EventStatus } from "../api/types";
import { cn } from "../lib/cn";

export const STATUS_LABEL: Record<EventStatus, string> = {
  DRAFT: "준비",
  OPEN: "입장 대기",
  VOTING: "투표 중",
  CLOSED: "마감",
  PUBLISHED: "결과 발표",
};

export function StatusBadge({ status }: { status: EventStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs",
        status === "VOTING" ? "border-gold-300 text-gold-300" : "border-line text-fg-muted",
      )}
    >
      {status === "VOTING" && <span className="size-1.5 animate-pulse rounded-full bg-gold-300" />}
      {STATUS_LABEL[status]}
    </span>
  );
}
