import { isResettable, isSettingsEditable, maxAllowedSelectionRank } from "@match/shared";
import type { EventDetail } from "../services/eventService";

/**
 * API 응답용 이벤트 모양. DB 컬럼(snake_case)을 그대로 내보내지 않고,
 * random_seed처럼 외부에 보이면 안 되는 값은 빠진다.
 */
export function toEventDto({ event, counts }: EventDetail) {
  return {
    id: event.id,
    name: event.name,
    status: event.status,
    maxParticipants: event.max_participants,
    maxSelectionRank: event.max_selection_rank,
    registeredCount: counts.registeredCount,
    activeCount: counts.activeCount,
    claimedCount: counts.claimedCount,
    highestNumber: counts.highestNumber,
    settingsEditable: isSettingsEditable(event.status),
    resettable: isResettable(event.status),
    limits: {
      /** 설정 화면에서 고를 수 있는 최대 순위 (정원 기준) */
      maxSelectionRankBySettings: maxAllowedSelectionRank(event.max_participants),
      /** 지금 투표를 시작하면 허용되는 최대 순위 (활성 번호 기준) */
      maxSelectionRankByActive: Math.max(maxAllowedSelectionRank(counts.activeCount), 0),
    },
    createdAt: event.created_at,
    updatedAt: event.updated_at,
  };
}

export type EventDto = ReturnType<typeof toEventDto>;
