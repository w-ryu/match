import type { EventStatus } from "./types";

/**
 * 이벤트 상태 전이 규칙.
 *
 *  DRAFT → OPEN → VOTING → CLOSED → PUBLISHED
 *  (VOTING / CLOSED / PUBLISHED 에서 초기화하면 DRAFT 로)
 */
const NEXT: Record<EventStatus, readonly EventStatus[]> = {
  DRAFT: ["OPEN"],
  OPEN: ["VOTING"],
  VOTING: ["CLOSED"],
  CLOSED: ["PUBLISHED"],
  PUBLISHED: [],
};

export function canTransition(from: EventStatus, to: EventStatus): boolean {
  return NEXT[from].includes(to);
}

/** 설정(정원·최대 선택 순위) 변경이 가능한 상태 */
export function isSettingsEditable(status: EventStatus): boolean {
  return status === "DRAFT" || status === "OPEN";
}

/** 투표 초기화(→ DRAFT)가 가능한 상태 */
export function isResettable(status: EventStatus): boolean {
  return status === "VOTING" || status === "CLOSED" || status === "PUBLISHED";
}
