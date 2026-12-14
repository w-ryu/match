import { ApiError } from "../api/client";

/** 서버 오류 코드 → 화면 문구. 코드는 서버 응답 { error: { code } } 의 값 */
const MESSAGES: Record<string, string> = {
  NETWORK_ERROR: "서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.",
  SERVER_UNREACHABLE: "API 서버에 연결할 수 없어요. 서버가 실행 중인지 확인해 주세요.",
  UNKNOWN_ERROR: "알 수 없는 오류가 발생했어요.",
  INTERNAL_ERROR: "서버 오류가 발생했어요.",

  UNAUTHORIZED: "다시 잠금 해제가 필요해요.",
  INVALID_PIN: "PIN이 맞지 않아요.",
  LOGIN_LOCKED: "시도 횟수를 넘었어요. 잠시 후 다시 시도해 주세요.",

  EVENT_NOT_FOUND: "이벤트를 찾을 수 없어요.",
  GUEST_UNAUTHORIZED: "처음 화면에서 내 번호를 다시 골라 주세요.",
  CLAIM_CLOSED: "지금은 번호를 고를 수 없어요.",
  NUMBER_TAKEN: "이미 선택된 번호예요. 직원에게 문의해 주세요.",
  NUMBER_NOT_AVAILABLE: "선택할 수 없는 번호예요.",
  INVALID_NUMBER: "번호는 1부터 최대 참여 인원까지 등록할 수 있어요.",
  REMOVE_NOT_ALLOWED: "투표가 시작된 뒤에는 번호를 삭제할 수 없어요. 비활성으로 바꿔 주세요.",
  PARTICIPANT_CLAIMED: "손님이 이미 고른 번호라 삭제할 수 없어요.",

  VOTING_NOT_OPEN: "지금은 투표 시간이 아니에요.",
  VOTER_INACTIVE: "지금은 투표할 수 없는 상태예요. 직원에게 문의해 주세요.",
  EMPTY_BALLOT: "한 명 이상 선택해 주세요.",
  RANK_EXCEEDS_MAX: "선택할 수 있는 인원을 넘었어요.",
  DUPLICATE_TARGET: "같은 번호를 두 번 고를 수 없어요.",
  SELF_VOTE: "자기 번호는 고를 수 없어요.",
  INACTIVE_TARGET: "선택한 번호 중 퇴장한 분이 있어요. 다시 골라 주세요.",

  INVALID_SETTINGS: "설정 값을 확인해 주세요.",
  SETTINGS_LOCKED: "투표가 시작된 뒤에는 설정을 바꿀 수 없어요.",
  INVALID_TRANSITION: "지금 상태에서는 할 수 없는 작업이에요.",
  NOT_ENOUGH_ACTIVE_PARTICIPANTS: "활성 번호가 2개 이상이어야 투표를 시작할 수 있어요.",
  PARTICIPANTS_LOCKED: "마감된 뒤에는 참여자 상태를 바꿀 수 없어요.",
  PARTICIPANT_NOT_FOUND: "참여자를 찾을 수 없어요.",
  RESULTS_NOT_READY: "투표를 마감해야 결과를 볼 수 있어요.",
  RESET_NOT_ALLOWED: "투표가 시작된 뒤에만 초기화할 수 있어요.",
  CONFIRM_REQUIRED: "초기화 확인이 필요해요.",
};

const SETTINGS_ERRORS: Record<string, string> = {
  INVALID_MAX_PARTICIPANTS: "최대 참여 인원은 2~20명이에요.",
  INVALID_MAX_SELECTION_RANK: "최대 선택 순위는 1 ~ (참여 인원 − 1)이에요.",
};

export function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return MESSAGES.UNKNOWN_ERROR!;
  const d = error.details;

  switch (error.code) {
    case "INVALID_PIN":
      return `PIN이 맞지 않아요. (남은 시도 ${d.remainingAttempts}회)`;
    case "LOGIN_LOCKED":
      return `시도 횟수를 넘었어요. ${formatDuration(Number(d.retryAfterSec))} 뒤에 다시 시도해 주세요.`;
    case "INVALID_NUMBER":
      return `${(d.numbers as number[]).join(", ")}번은 등록할 수 없어요. 1~${d.maxParticipants}번까지 가능해요.`;
    case "MAX_RANK_EXCEEDS_ACTIVE":
      return `활성 번호가 ${d.activeCount}개라 최대 ${d.allowedMaxSelectionRank}순위까지만 가능해요. (현재 설정 ${d.maxSelectionRank}순위)`;
    case "INVALID_SETTINGS": {
      const lines = ((d.errors as string[] | undefined) ?? []).map((code) =>
        code === "MAX_PARTICIPANTS_BELOW_REGISTERED"
          ? `${d.highestRegisteredNumber}번까지 등록돼 있어서 그보다 줄일 수 없어요.`
          : (SETTINGS_ERRORS[code] ?? code),
      );
      return lines.join(" ") || MESSAGES.INVALID_SETTINGS!;
    }
    default:
      return MESSAGES[error.code] ?? `${MESSAGES.UNKNOWN_ERROR} (${error.code})`;
  }
}

export function formatDuration(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}분${s > 0 ? ` ${s}초` : ""}` : `${s}초`;
}
