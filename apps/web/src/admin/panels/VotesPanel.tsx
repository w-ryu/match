import { useState } from "react";
import { useVotes } from "../../api/admin";
import type { EventDto, VotesStatusDto } from "../../api/types";
import { ErrorText, Spinner } from "../../components/ui";
import { cn } from "../../lib/cn";
import { errorMessage } from "../../lib/errors";
import { range } from "../../lib/format";

const STATUS_TEXT = { SUBMITTED: "투표 완료", NOT_SUBMITTED: "미투표", INACTIVE: "비활성" } as const;

/**
 * 투표 현황표. "n순위" 컬럼 수 = 이벤트의 최대 선택 순위 (응답의 maxSelectionRank).
 * 컬럼이 많으면 가로 스크롤 + 번호 열 고정. 좁은 화면에서는 행을 눌러 상세 보기.
 */
export function VotesPanel({ event }: { event: EventDto }) {
  const votes = useVotes(event.id, event.status === "VOTING");
  const [detail, setDetail] = useState<VotesStatusDto["rows"][number] | null>(null);

  if (votes.isPending) return <Spinner />;
  if (votes.isError) return <ErrorText>{errorMessage(votes.error)}</ErrorText>;
  const { rows, maxSelectionRank, summary } = votes.data;

  if (rows.length === 0) return <p className="py-10 text-center text-fg-muted">아직 입장한 손님이 없어요.</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-baseline gap-3">
        <span className="font-display text-4xl italic text-gold-300">{summary.submittedCount}</span>
        <span className="text-fg-muted">/ 활성 {summary.activeCount}명 투표 완료</span>
        {event.status === "VOTING" && <span className="ml-auto text-xs text-fg-muted">3초마다 갱신</span>}
      </div>

      <div className="overflow-x-auto rounded-2xl border border-line">
        <table className="w-full bg-ink-900 text-sm">
          <thead className="bg-ink-800 text-xs text-fg-muted">
            <tr>
              <th className="sticky left-0 z-10 bg-ink-800 px-4 py-3 text-left">참여 번호</th>
              {range(maxSelectionRank).map((r) => (
                <th key={r} className="min-w-16 px-3 py-3 text-center">
                  {r}순위
                </th>
              ))}
              <th className="px-4 py-3 text-left">투표 상태</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.participantId}
                onClick={() => setDetail(row)}
                className={cn("cursor-pointer border-t border-line hover:bg-ink-800/60", !row.isActive && "text-fg-muted")}
              >
                <td className="sticky left-0 z-10 bg-ink-900 px-4 py-3 font-display text-xl italic text-gold-300">{row.number}</td>
                {row.ranks.map((n, i) => (
                  <td key={i} className="px-3 py-3 text-center font-display text-lg">
                    {n ?? <span className="text-fg-muted/40">·</span>}
                  </td>
                ))}
                <td className={cn("whitespace-nowrap px-4 py-3", row.status === "SUBMITTED" && "text-gold-300")}>
                  {STATUS_TEXT[row.status]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {detail && <RowDetail row={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}

/** 상세 보기 (태블릿 세로·휴대폰에서 순위가 많을 때) */
function RowDetail({ row, onClose }: { row: VotesStatusDto["rows"][number]; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/70 sm:items-center" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-t-3xl border border-line bg-ink-800 p-6 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-baseline justify-between">
          <p>
            <span className="font-display text-4xl italic text-gold-300">{row.number}</span>
            <span className="ml-2 text-fg-muted">{row.nickname ?? ""}</span>
          </p>
          <span className="text-sm text-fg-muted">{STATUS_TEXT[row.status]}</span>
        </div>
        <ol className="grid grid-cols-2 gap-2">
          {row.ranks.map((n, i) => (
            <li key={i} className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
              <span className="text-xs text-fg-muted">{i + 1}순위</span>
              <span className="font-display text-xl italic">{n ?? "—"}</span>
            </li>
          ))}
        </ol>
        <button type="button" onClick={onClose} className="mt-5 w-full text-sm text-fg-muted">
          닫기
        </button>
      </div>
    </div>
  );
}
