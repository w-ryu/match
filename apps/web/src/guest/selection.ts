/**
 * 손님 투표 화면의 선택 상태 계산.
 *
 * 상태는 number[] 하나 — 배열 순서가 곧 순위다. (selected[0] = 1순위)
 * 그래서 중간에 하나를 빼면 뒤 순위가 자동으로 한 칸씩 당겨지고,
 * "2순위가 비어 있는데 3순위가 있는" 상태는 만들 수 없다.
 */

export type ToggleResult =
  | { selected: number[]; outcome: "added" | "removed" }
  | { selected: number[]; outcome: "full" };

/** 번호를 누를 때: 없으면 다음 순위에 추가, 있으면 빼기, 꽉 찼으면 그대로 */
export function toggleNumber(selected: readonly number[], n: number, maxRank: number): ToggleResult {
  if (selected.includes(n)) return { selected: selected.filter((x) => x !== n), outcome: "removed" };
  if (selected.length >= maxRank) return { selected: [...selected], outcome: "full" };
  return { selected: [...selected, n], outcome: "added" };
}

/** 순위 이동 (index 위치를 delta만큼: -1 = 한 칸 위로) */
export function moveRank(selected: readonly number[], index: number, delta: -1 | 1): number[] {
  const target = index + delta;
  if (index < 0 || index >= selected.length || target < 0 || target >= selected.length) return [...selected];
  const next = [...selected];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

/** 선택할 수 없게 된 번호(퇴장 등)를 빼고, 뺀 번호를 알려 준다 */
export function pruneUnavailable(
  selected: readonly number[],
  available: ReadonlySet<number>,
): { selected: number[]; removed: number[] } {
  const removed = selected.filter((n) => !available.has(n));
  return removed.length === 0
    ? { selected: [...selected], removed }
    : { selected: selected.filter((n) => available.has(n)), removed };
}

export function sameOrder(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((n, i) => n === b[i]);
}
