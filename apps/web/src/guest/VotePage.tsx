import { useEffect, useState } from "react";
import { ApiError } from "../api/client";
import { useGuestMe, useLeaveDevice } from "../api/guest";
import type { GuestMeDto } from "../api/types";
import { Button, CenteredPage, DiamondDivider, Logo, Spinner } from "../components/ui";
import { errorMessage } from "../lib/errors";
import { useIdle } from "../lib/useIdle";
import { VotingPanel } from "./VotingPanel";

/** 투표 화면을 아무도 만지지 않으면 번호판으로 돌아가는 시간 */
const IDLE_MS = 90_000;
/** 제출 완료 화면이 떠 있는 시간 */
const DONE_SECONDS = 8;

/** /vote — 번호를 고른 손님의 화면 (공용 기기) */
export function VotePage() {
  const me = useGuestMe();
  const leave = useLeaveDevice();
  const [done, setDone] = useState(false);

  useIdle(IDLE_MS, () => void leave(), !done);

  // 관리자가 번호를 해제했거나 쿠키가 없으면 번호판으로
  const unauthorized = me.error instanceof ApiError && me.error.code === "GUEST_UNAUTHORIZED";
  useEffect(() => {
    if (unauthorized) void leave();
  }, [unauthorized, leave]);

  if (done) return <DoneScreen onLeave={leave} />;

  if (me.isPending || unauthorized) {
    return (
      <CenteredPage>
        <Spinner />
      </CenteredPage>
    );
  }
  if (me.isError) {
    return (
      <CenteredPage>
        <Logo />
        <p className="text-fg-muted">{errorMessage(me.error)}</p>
        <Button variant="secondary" onClick={() => void leave()}>
          처음 화면으로
        </Button>
      </CenteredPage>
    );
  }

  const data = me.data;
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-32 pt-6 md:max-w-4xl">
      <header className="mb-6 flex items-center justify-between gap-4">
        <Logo size="sm" />
        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="text-xs text-fg-muted">내 번호</p>
            <p className="font-display text-3xl italic leading-none text-gold-300">{data.me.number}</p>
          </div>
          <Button variant="ghost" className="min-h-9 border border-line px-3" onClick={() => void leave()}>
            나가기
          </Button>
        </div>
      </header>
      <StatusBody data={data} onSubmitted={() => setDone(true)} />
    </div>
  );
}

function StatusBody({ data, onSubmitted }: { data: GuestMeDto; onSubmitted: () => void }) {
  if (!data.me.isActive) {
    return <Notice title="잠시만요" body="지금은 투표에 참여할 수 없는 상태예요. 직원에게 문의해 주세요." />;
  }
  if (data.event.status !== "VOTING") {
    return <Notice title="투표 시간이 아니에요" body="처음 화면으로 돌아가 주세요." />;
  }
  return (
    <VotingPanel
      myNumber={data.me.number}
      maxRank={data.event.maxSelectionRank}
      candidates={data.candidates}
      savedBallot={data.ballot.targetNumbers}
      onSubmitted={onSubmitted}
    />
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
      <p className="font-script text-5xl text-gold-300">{title}</p>
      <DiamondDivider className="w-40" />
      <p className="text-fg-muted">{body}</p>
    </section>
  );
}

/** 제출 완료 → 몇 초 뒤 자동으로 번호판 (다음 손님에게 앞 사람 선택이 보이지 않게) */
function DoneScreen({ onLeave }: { onLeave: () => Promise<void> }) {
  const [left, setLeft] = useState(DONE_SECONDS);

  useEffect(() => {
    if (left <= 0) {
      void onLeave();
      return;
    }
    const timer = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [left, onLeave]);

  return (
    <CenteredPage>
      <Logo size="lg" />
      <p className="font-script text-5xl text-gold-300">투표했어요</p>
      <DiamondDivider className="w-48" />
      <p className="text-fg-muted">
        결과 발표를 기다려 주세요.
        <br />
        다음 손님에게 기기를 넘겨 주세요.
      </p>
      <Button onClick={() => void onLeave()}>처음 화면으로 ({left})</Button>
    </CenteredPage>
  );
}

