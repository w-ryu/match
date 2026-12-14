/**
 * 이벤트 설정 관련 상수.
 *
 * 호감도 선택 순위(maxSelectionRank)는 이벤트별 설정값이고,
 * 인기투표 수상 인원(POPULARITY_AWARD_COUNT)은 그와 무관한 고정값이다.
 * 두 값을 섞어 쓰지 않도록 이름을 분명히 구분한다.
 */

/** 이벤트 최소 참여 인원 */
export const MIN_PARTICIPANTS = 2;

/** 이벤트 최대 참여 인원 상한 */
export const MAX_PARTICIPANTS_LIMIT = 20;

/** 최대 참여 인원 기본값 */
export const DEFAULT_MAX_PARTICIPANTS = 20;

/** 최대 호감도 선택 순위 기본값 (참여 인원이 부족하면 가능한 최대값으로 낮춘다) */
export const DEFAULT_MAX_SELECTION_RANK = 3;

/** 순위의 절대 상한 = 최대 참여 인원 상한 - 1 (DB CHECK 제약과 같은 값) */
export const RANK_HARD_LIMIT = MAX_PARTICIPANTS_LIMIT - 1;

/** 인기투표 수상 기준 순위. 호감도 선택 순위 설정과 관계없이 TOP 3 유지 */
export const POPULARITY_AWARD_COUNT = 3;
