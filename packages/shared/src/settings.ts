import {
  DEFAULT_MAX_SELECTION_RANK,
  MAX_PARTICIPANTS_LIMIT,
  MIN_PARTICIPANTS,
} from "./constants";

/** 최대 참여 인원에 맞춘 기본 선택 순위: min(3, maxParticipants - 1) */
export function defaultMaxSelectionRank(maxParticipants: number): number {
  return Math.min(DEFAULT_MAX_SELECTION_RANK, maxParticipants - 1);
}

/** 선택 순위로 허용되는 최대값 = 인원 - 1 (자기 자신은 고를 수 없으므로) */
export function maxAllowedSelectionRank(participantCount: number): number {
  return participantCount - 1;
}

export type SettingsErrorCode =
  | "INVALID_MAX_PARTICIPANTS"
  | "INVALID_MAX_SELECTION_RANK"
  | "MAX_PARTICIPANTS_BELOW_REGISTERED";

export interface SettingsInput {
  maxParticipants: number;
  maxSelectionRank: number;
  /**
   * 이미 등록된 참여 번호 중 가장 큰 번호 (없으면 0).
   * 번호는 1~정원 범위라서, 정원을 이보다 작게 줄이면 그 번호가 범위를 벗어난다.
   */
  highestRegisteredNumber: number;
}

/**
 * 설정 저장 시점 검증. 설정된 정원(maxParticipants) 기준.
 * maxRank가 범위를 벗어나도 자동 보정하지 않고 오류를 돌려준다.
 */
export function validateSettings(input: SettingsInput): SettingsErrorCode[] {
  const errors: SettingsErrorCode[] = [];
  const { maxParticipants, maxSelectionRank, highestRegisteredNumber } = input;

  const participantsValid =
    Number.isInteger(maxParticipants) &&
    maxParticipants >= MIN_PARTICIPANTS &&
    maxParticipants <= MAX_PARTICIPANTS_LIMIT;

  if (!participantsValid) {
    errors.push("INVALID_MAX_PARTICIPANTS");
  } else if (maxParticipants < highestRegisteredNumber) {
    errors.push("MAX_PARTICIPANTS_BELOW_REGISTERED");
  }

  // 정원 값이 잘못됐으면 상한을 정할 수 없으므로 절대 상한(19)으로만 본다.
  const rankUpper = participantsValid
    ? maxAllowedSelectionRank(maxParticipants)
    : MAX_PARTICIPANTS_LIMIT - 1;

  if (
    !Number.isInteger(maxSelectionRank) ||
    maxSelectionRank < 1 ||
    maxSelectionRank > rankUpper
  ) {
    errors.push("INVALID_MAX_SELECTION_RANK");
  }

  return errors;
}

export type StartVotingErrorCode =
  | "NOT_ENOUGH_ACTIVE_PARTICIPANTS"
  | "MAX_RANK_EXCEEDS_ACTIVE";

/**
 * 투표 시작 시점 검증. 실제 활성 참여자 수 기준.
 * 예: 정원 10 / maxRank 5로 저장했어도 활성 4명이면 시작 불가.
 */
export function validateStartVoting(
  maxSelectionRank: number,
  activeCount: number,
): StartVotingErrorCode | null {
  if (activeCount < MIN_PARTICIPANTS) return "NOT_ENOUGH_ACTIVE_PARTICIPANTS";
  if (maxSelectionRank > maxAllowedSelectionRank(activeCount)) {
    return "MAX_RANK_EXCEEDS_ACTIVE";
  }
  return null;
}
