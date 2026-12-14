import { useResults } from "../../api/admin";
import type { EventDto } from "../../api/types";
import { Card, ErrorText, Spinner } from "../../components/ui";
import { cn } from "../../lib/cn";
import { errorMessage } from "../../lib/errors";
import { range } from "../../lib/format";

/**
 * 결과 (마감 후). 매칭은 확정 순서대로, 인기투표는 최종 순위대로.
 * 순위별 득표 열 수 = 계산 당시 최대 선택 순위(maxRankUsed).
 */
export function ResultsPanel({ event }: { event: EventDto }) {
  const results = useResults(event.id, event.status === "CLOSED" || event.status === "PUBLISHED");

  if (results.isPending) return <Spinner />;
  if (results.isError) return <ErrorText>{errorMessage(results.error)}</ErrorText>;
  const { matches, popularity, maxRankUsed, status } = results.data;
  const score = (rank: number) => maxRankUsed - rank + 1;

  return (
    <div className="space-y-6">
      <p className="text-sm text-fg-muted">
        {status === "CLOSED"
          ? "마감됨 · 아직 손님 화면에는 공개되지 않았어요. 위의 \"결과 발표\"를 누르면 공개돼요."
          : "발표됨 · 손님 화면에 커플 번호와 인기투표 TOP 3가 표시되고 있어요."}
      </p>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card className="min-w-0 space-y-4">
          <h2 className="font-display text-xl text-cream-100">
            커플 매칭 <span className="font-sans text-sm text-fg-muted">{matches.length}쌍</span>
          </h2>
          {matches.length === 0 ? (
            <p className="py-6 text-center text-fg-muted">서로 선택한 커플이 없어요.</p>
          ) : (
            <ol className="space-y-2">
              {matches.map((m) => (
                <li key={m.order} className="flex items-center gap-4 rounded-xl border border-line bg-ink-900 px-4 py-3">
                  <span className="w-6 text-xs text-fg-muted">{m.order}</span>
                  <span className="font-display text-2xl italic text-gold-300">
                    {m.numberA} <span className="text-base not-italic text-fg-muted">♥</span> {m.numberB}
                  </span>
                  <span className="ml-auto text-right text-xs leading-5 text-fg-muted">
                    {m.numberA}→{m.numberB} {m.rankAToB}순위 · {m.numberB}→{m.numberA} {m.rankBToA}순위
                    <br />
                    <span className="text-fg">
                      {score(m.rankAToB)} + {score(m.rankBToA)} = {m.matchScore}점
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          )}
          <p className="text-xs text-fg-muted">점수가 높은 커플부터 확정했어요. 동점이면 더 높은 순위가 포함된 커플, 그래도 같으면 이벤트 고정 시드 순서예요.</p>
        </Card>

        <Card className="min-w-0 space-y-4">
          <h2 className="font-display text-xl text-cream-100">
            인기투표 <span className="font-sans text-sm text-fg-muted">TOP 3 수상</span>
          </h2>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full bg-ink-900 text-sm">
              <thead className="bg-ink-800 text-xs text-fg-muted">
                <tr>
                  <th className="sticky left-0 z-10 bg-ink-800 px-3 py-2 text-left">순위</th>
                  <th className="px-3 py-2 text-left">번호</th>
                  <th className="px-3 py-2 text-right">총점</th>
                  <th className="px-3 py-2 text-right">득표</th>
                  {range(maxRankUsed).map((r) => (
                    <th key={r} className="whitespace-nowrap px-3 py-2 text-right">
                      {r}순위<span className="ml-0.5 text-[10px]">({score(r)}점)</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {popularity.map((p) => (
                  <tr key={p.number} className={cn("border-t border-line", p.isAwarded && "bg-gold-300/5")}>
                    <td className="sticky left-0 z-10 bg-ink-900 px-3 py-2">
                      <span className={cn("font-display text-lg italic", p.isAwarded ? "text-gold-300" : "text-fg-muted")}>
                        {p.finalRank}
                      </span>
                      {p.isAwarded && <span className="ml-1 text-[10px] text-gold-300">수상</span>}
                    </td>
                    <td className="px-3 py-2 font-display text-lg italic">{p.number}</td>
                    <td className="px-3 py-2 text-right font-semibold">{p.totalScore}</td>
                    <td className="px-3 py-2 text-right text-fg-muted">{p.totalVotes}</td>
                    {p.rankCounts.map((c, i) => (
                      <td key={i} className="px-3 py-2 text-right text-fg-muted">
                        {c || "·"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-fg-muted">총점 = 순위별 득표 × 순위 점수의 합. 같으면 1순위 득표부터 차례로 비교하고, 모두 같으면 공동 순위예요.</p>
        </Card>
      </div>
    </div>
  );
}
