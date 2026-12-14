/**
 * 순위 → 점수 변환. 서비스 전체에서 이 함수 하나만 사용한다.
 *
 * score = maxRank - rank + 1
 *   maxRank 3 → 1순위 3점, 2순위 2점, 3순위 1점
 *   maxRank 5 → 5, 4, 3, 2, 1점
 *
 * 순위별 점수표를 따로 두지 않기 때문에 maxRank가 바뀌어도 코드 변경이 없다.
 */
export function calculateRankScore(rank: number, maxRank: number): number {
  if (
    !Number.isInteger(rank) ||
    !Number.isInteger(maxRank) ||
    maxRank < 1 ||
    rank < 1 ||
    rank > maxRank
  ) {
    throw new Error("Invalid rank");
  }
  return maxRank - rank + 1;
}

/** 선택하지 않은 경우(rank === null) 0점 */
export function scoreOrZero(rank: number | null, maxRank: number): number {
  return rank === null ? 0 : calculateRankScore(rank, maxRank);
}
