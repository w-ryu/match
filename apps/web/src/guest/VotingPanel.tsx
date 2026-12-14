import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { guestKeys, submitBallot } from "../api/guest";
import { Button, ErrorText } from "../components/ui";
import { cn } from "../lib/cn";
import { errorMessage } from "../lib/errors";
import { range } from "../lib/format";
import { moveRank, pruneUnavailable, sameOrder, toggleNumber } from "./selection";

interface Props {
  myNumber: number;
  /** 이벤트의 최대 선택 순위 — 슬롯 수는 이 값으로만 정해진다 (하드코딩 없음) */
  maxRank: number;
  /** 고를 수 있는 번호 (활성, 본인 제외) */
  candidates: number[];
  savedBallot: number[];
}

export function VotingPanel({ myNumber, maxRank, candidates, savedBallot }: Props) {
  const queryClient = useQueryClient();
  // 처음 한 번만 서버 값으로 시작. 이후 4초마다 오는 데이터가 손님의 선택을 덮어쓰지 않게 한다.
  const [selected, setSelected] = useState<number[]>(() => savedBallot);
  const [saved, setSaved] = useState<number[]>(savedBallot);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flash = (message: string) => {
    setNotice(message);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 2500);
  };
  useEffect(() => () => clearTimeout(noticeTimer.current), []);

  // 투표 도중 누군가 퇴장(비활성)하면 선택에서 빼고 알린다
  const available = useMemo(() => new Set(candidates), [candidates]);
  useEffect(() => {
    setSelected((current) => {
      const { selected: next, removed } = pruneUnavailable(current, available);
      if (removed.length > 0) flash(`${removed.join(", ")}번은 퇴장해서 선택에서 빠졌어요.`);
      return removed.length > 0 ? next : current;
    });
  }, [available]);

  const submit = useMutation({
    mutationFn: () => submitBallot(selected),
    onSuccess: (ballot) => {
      setSaved(ballot.targetNumbers);
      flash("제출했어요. 마감 전까지는 수정할 수 있어요.");
      void queryClient.invalidateQueries({ queryKey: guestKeys.me });
    },
  });

  const onPick = (n: number) => {
    const result = toggleNumber(selected, n, maxRank);
    if (result.outcome === "full") flash(`최대 ${maxRank}명까지 선택할 수 있어요. 다른 번호를 빼고 골라 주세요.`);
    setSelected(result.selected);
  };

  const allNumbers = useMemo(() => [...candidates, myNumber].sort((a, b) => a - b), [candidates, myNumber]);
  const dirty = !sameOrder(selected, saved);
  const hasSaved = saved.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end justify-between">
        <div>
          <p className="font-script text-3xl text-gold-300">마음에 드는 분을 골라 주세요</p>
          <p className="text-sm text-fg-muted">누른 순서대로 1순위부터 채워져요.</p>
        </div>
        <p className="shrink-0 text-right" aria-live="polite">
          <span className="font-display text-3xl italic text-gold-300">{selected.length}</span>
          <span className="text-fg-muted"> / {maxRank}</span>
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2 md:items-start">
        {/* 번호 칩: 화면 너비에 맞춰 자동 줄바꿈 */}
        <section aria-label="번호 선택" className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-2.5">
          {allNumbers.map((n) => {
            const rank = selected.indexOf(n);
            const isMe = n === myNumber;
            return (
              <button
                key={n}
                type="button"
                disabled={isMe}
                onClick={() => onPick(n)}
                aria-pressed={rank >= 0}
                aria-label={isMe ? `${n}번 (나)` : rank >= 0 ? `${n}번, ${rank + 1}순위 선택됨` : `${n}번`}
                className={cn(
                  "relative flex aspect-square items-center justify-center rounded-2xl border font-display text-2xl transition",
                  isMe && "border-line/50 text-fg-muted/40",
                  !isMe && rank < 0 && "border-line bg-ink-800 text-fg hover:border-gold-500",
                  rank >= 0 && "glow border-gold-300 bg-gold-300 text-ink-950",
                )}
              >
                {n}
                {isMe && <span className="absolute bottom-1 text-[10px] font-sans">나</span>}
                {rank >= 0 && (
                  <span className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full bg-ink-950 font-sans text-[10px] text-gold-300">
                    {rank + 1}
                  </span>
                )}
              </button>
            );
          })}
        </section>

        {/* 순위 슬롯: maxRank 개를 세로로. 순위가 많아도 가로로 넘치지 않는다 */}
        <ol aria-label="선택 순위" className="flex flex-col gap-2">
          {range(maxRank).map((rank) => {
            const n = selected[rank - 1];
            return (
              <li
                key={rank}
                className={cn(
                  "flex h-12 items-center gap-3 rounded-xl px-3",
                  n !== undefined ? "border border-gold-300/70 bg-ink-800" : "border border-dashed border-line",
                )}
              >
                <span className="w-12 shrink-0 font-display text-lg italic text-gold-500">
                  {rank}
                  <span className="ml-0.5 font-sans text-xs not-italic">순위</span>
                </span>
                {n === undefined ? (
                  <span className="text-sm text-fg-muted/60">비어 있음</span>
                ) : (
                  <>
                    <span className="flex-1 font-display text-2xl italic text-gold-300">{n}</span>
                    <SlotButton label="위로" disabled={rank === 1} onClick={() => setSelected(moveRank(selected, rank - 1, -1))}>
                      ↑
                    </SlotButton>
                    <SlotButton label="아래로" disabled={rank === selected.length} onClick={() => setSelected(moveRank(selected, rank - 1, 1))}>
                      ↓
                    </SlotButton>
                    <SlotButton label="빼기" onClick={() => onPick(n)}>
                      ✕
                    </SlotButton>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {/* 하단 고정 제출 바 */}
      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-ink-950/90 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto flex max-w-md flex-col gap-2 md:max-w-4xl">
          <p className="min-h-5 text-center text-sm text-gold-300" aria-live="polite">
            {notice ?? (submit.isError ? "" : dirty && hasSaved ? "제출하지 않은 변경이 있어요." : "")}
          </p>
          <ErrorText>{submit.isError && errorMessage(submit.error)}</ErrorText>
          <Button
            className="w-full"
            disabled={selected.length === 0 || !dirty || submit.isPending}
            onClick={() => submit.mutate()}
          >
            {submit.isPending ? "제출 중…" : !dirty && hasSaved ? "제출 완료" : hasSaved ? "수정해서 제출" : "투표 제출"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function SlotButton({
  label,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex size-9 items-center justify-center rounded-lg text-fg-muted hover:bg-ink-700 hover:text-fg disabled:opacity-25"
    >
      {children}
    </button>
  );
}
