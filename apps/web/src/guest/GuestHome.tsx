import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { claimNumber, guestKeys, useBoard } from "../api/guest";
import type { BoardDto, PublicResultsDto } from "../api/types";
import { Button, CenteredPage, DiamondDivider, ErrorText, LinedTitle, Logo, Spinner } from "../components/ui";
import { cn } from "../lib/cn";
import { errorMessage } from "../lib/errors";

/**
 * / — 매장 공용 폰·태블릿의 첫 화면.
 * 투표 중이면 번호판을 보여 주고, 손님이 자기 번호를 눌러 투표 화면으로 들어간다.
 */
export function GuestHome() {
  const board = useBoard();

  if (board.isPending) {
    return (
      <CenteredPage>
        <Spinner />
      </CenteredPage>
    );
  }
  if (board.isError) {
    return (
      <CenteredPage>
        <Logo size="lg" />
        <ErrorText>{errorMessage(board.error)}</ErrorText>
      </CenteredPage>
    );
  }

  const { event, numbers, results } = board.data;
  if (!event) return <Message title="어서 오세요" body="지금 진행 중인 이벤트가 없어요." />;

  switch (event.status) {
    case "OPEN":
      return <Message title="곧 투표가 시작돼요" body={event.name} />;
    case "VOTING":
      return <NumberBoard event={event} numbers={numbers} />;
    case "CLOSED":
      return <Message title="투표가 마감됐어요" body="결과 발표를 기다려 주세요." />;
    case "PUBLISHED":
      return <ResultsBoard eventName={event.name} results={results} />;
    default:
      return <Message title="어서 오세요" body="지금 진행 중인 이벤트가 없어요." />;
  }
}

function Message({ title, body }: { title: string; body: string }) {
  return (
    <CenteredPage>
      <Logo size="lg" />
      <p className="font-script text-5xl text-gold-300">{title}</p>
      <DiamondDivider className="w-48" />
      <p className="text-fg-muted">{body}</p>
    </CenteredPage>
  );
}

function NumberBoard({
  event,
  numbers,
}: {
  event: NonNullable<BoardDto["event"]>;
  numbers: BoardDto["numbers"];
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<number | null>(null);

  const claim = useMutation({
    mutationFn: (number: number) => claimNumber(event.id, number),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: guestKeys.me }); // 앞 손님 데이터가 남지 않게
      navigate("/vote");
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: guestKeys.board }),
  });

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col items-center gap-8 px-6 py-10 text-center">
      <Logo size="md" />
      <div className="space-y-2">
        <p className="font-script text-5xl text-gold-300">내 번호를 눌러 주세요</p>
        <p className="text-sm text-fg-muted">{event.name}</p>
      </div>
      <DiamondDivider className="w-full max-w-sm" />

      {numbers.length === 0 ? (
        <p className="text-fg-muted">아직 등록된 번호가 없어요. 직원에게 문의해 주세요.</p>
      ) : (
        <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-3">
          {numbers.map(({ number, claimed }) => (
            <button
              key={number}
              type="button"
              disabled={claimed}
              onClick={() => {
                claim.reset();
                setPicked(number);
              }}
              aria-label={claimed ? `${number}번 (선택됨)` : `${number}번`}
              className={cn(
                "relative flex aspect-square flex-col items-center justify-center rounded-3xl border font-display text-4xl transition",
                claimed
                  ? "border-line/50 text-fg-muted/40"
                  : "border-line bg-ink-800 text-cream-100 hover:border-gold-300 active:bg-gold-300 active:text-ink-950",
              )}
            >
              {number}
              {claimed && <span className="mt-1 font-sans text-[11px]">선택됨</span>}
            </button>
          ))}
        </div>
      )}

      <p className="text-xs text-fg-muted">번호를 잘못 눌렀다면 직원에게 알려 주세요.</p>

      {picked !== null && (
        <ConfirmSheet
          number={picked}
          pending={claim.isPending}
          error={claim.isError ? errorMessage(claim.error) : null}
          onConfirm={() => claim.mutate(picked)}
          onCancel={() => setPicked(null)}
        />
      )}
    </main>
  );
}

/** "N번이 맞나요?" — 다른 사람 번호로 잘못 들어가는 것을 막는 확인 단계 */
function ConfirmSheet({
  number,
  pending,
  error,
  onConfirm,
  onCancel,
}: {
  number: number;
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/80 backdrop-blur-sm sm:items-center" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-sm space-y-6 rounded-t-3xl border border-line bg-ink-800 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-8 text-center sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm uppercase tracking-poster text-fg-muted">your number</p>
        <p className="font-display text-8xl italic leading-none text-gold-gradient">{number}</p>
        <p className="text-fg">{number}번이 맞나요?</p>
        <p className="text-xs text-fg-muted">한 번 고른 번호는 직원만 해제할 수 있어요.</p>
        <ErrorText>{error}</ErrorText>
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" onClick={onCancel} disabled={pending}>
            아니에요
          </Button>
          <Button onClick={onConfirm} disabled={pending || error !== null}>
            맞아요
          </Button>
        </div>
      </div>
    </div>
  );
}

/** 결과 발표 화면 (포스터의 아치 모티프 + 손글씨 문구) */
function ResultsBoard({ eventName, results }: { eventName: string; results: PublicResultsDto | null }) {
  const couples = results?.couples ?? [];
  const popular = results?.popular ?? [];

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col items-center gap-8 px-6 py-10 text-center">
      <Logo size="md" />

      {/* 아치 카드 */}
      <section className="w-full rounded-t-[10rem] border border-gold-500/60 bg-gradient-to-b from-gold-300/10 to-transparent px-6 pb-8 pt-14">
        <p className="font-script text-5xl text-gold-300">매치로 가까워졌어요</p>
        <p className="mt-2 text-sm text-fg-muted">{eventName}</p>
        <DiamondDivider className="mx-auto my-6 w-48" />
        {couples.length === 0 ? (
          <p className="text-fg-muted">이번에는 서로 선택한 커플이 없었어요.</p>
        ) : (
          <ul className="flex flex-wrap justify-center gap-3">
            {couples.map((c) => (
              <li
                key={`${c.a}-${c.b}`}
                className="glow flex items-center gap-3 rounded-full border border-gold-300/70 bg-ink-900 px-6 py-3 font-display text-4xl italic text-cream-100"
              >
                {c.a}
                <span className="font-sans text-lg not-italic text-gold-300">♥</span>
                {c.b}
              </li>
            ))}
          </ul>
        )}
      </section>

      {popular.length > 0 && (
        <section className="w-full space-y-5">
          <LinedTitle>popular top 3</LinedTitle>
          <ol className="flex flex-wrap justify-center gap-x-12 gap-y-4">
            {popular.map((p) => (
              <li key={p.number} className="flex flex-col items-center">
                <span className="text-xs uppercase tracking-poster text-fg-muted">{p.rank}위</span>
                <span className="font-display text-6xl italic text-gold-gradient">{p.number}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
