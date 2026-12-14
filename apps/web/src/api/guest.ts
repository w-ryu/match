import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useNavigate } from "react-router";
import { api } from "./client";
import type { BallotDto, BoardDto, GuestInfo, GuestMeDto } from "./types";

export const guestKeys = {
  all: ["guest"] as const,
  board: ["guest", "board"] as const,
  me: ["guest", "me"] as const,
};

/** 첫 화면 번호판. 다른 기기에서 번호를 고르면 바로 "선택됨"으로 바뀌도록 자주 갱신 */
export function useBoard() {
  return useQuery({
    queryKey: guestKeys.board,
    queryFn: () => api<BoardDto>("/current"),
    refetchInterval: 3_000,
  });
}

export function claimNumber(eventId: number, number: number) {
  return api<GuestInfo>(`/events/${eventId}/claim`, { method: "POST", body: { number } });
}

/** 투표 화면 데이터. 마감 등 상태 변화를 따라가려고 주기적으로 다시 불러온다 */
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

/**
 * 공용 기기를 다음 손님에게 넘긴다: 쿠키 삭제 → 캐시 비우기 → 번호판으로.
 * 앞 손님의 선택이 화면·캐시에 남지 않게 하는 것이 목적.
 */
export function useLeaveDevice() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useCallback(async () => {
    await api("/guest/leave", { method: "POST" }).catch(() => undefined);
    queryClient.removeQueries({ queryKey: guestKeys.all });
    navigate("/", { replace: true });
  }, [queryClient, navigate]);
}
