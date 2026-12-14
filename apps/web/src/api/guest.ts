import { useQuery } from "@tanstack/react-query";
import { api } from "./client";
import type { BallotDto, GuestInfo, GuestMeDto, PublicEventDto } from "./types";

export const guestKeys = {
  me: ["guest", "me"] as const,
  event: (code: string) => ["guest", "event", code] as const,
};

export function usePublicEvent(entryCode: string) {
  return useQuery({
    queryKey: guestKeys.event(entryCode),
    queryFn: () => api<{ event: PublicEventDto }>(`/events/${entryCode}`).then((r) => r.event),
    refetchInterval: 5_000, // 입장이 열리면 자동으로 버튼 활성화
  });
}

export function joinEvent(entryCode: string, nickname: string) {
  return api<GuestInfo & { rejoined: boolean }>(`/events/${entryCode}/join`, {
    method: "POST",
    body: nickname ? { nickname } : {},
  });
}

/** 투표 화면 데이터. 상태 변화(투표 시작·마감)를 따라가려고 주기적으로 다시 불러온다 */
export function useGuestMe() {
  return useQuery({
    queryKey: guestKeys.me,
    queryFn: () => api<GuestMeDto>("/guest/me"),
    refetchInterval: 4_000,
  });
}

export function submitBallot(targetNumbers: number[]) {
  return api<{ ballot: BallotDto }>("/guest/ballot", { method: "PUT", body: { targetNumbers } }).then((r) => r.ballot);
}
