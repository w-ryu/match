import type { ReactNode } from "react";
import { ApiError } from "../api/client";
import { useGuestMe } from "../api/guest";
import type { GuestMeDto } from "../api/types";
import { CenteredPage, DiamondDivider, ErrorText, Logo, Spinner } from "../components/ui";
import { errorMessage } from "../lib/errors";
import { VotingPanel } from "./VotingPanel";

/** /vote — 손님 화면. 이벤트 상태에 따라 대기·투표·마감 화면을 보여 준다 */
export function VotePage() {
  const me = useGuestMe();

  if (me.isPending) {
    return (
      <CenteredPage>
        <Spinner />
      </CenteredPage>
    );
  }

  if (me.isError) {
    const needsJoin = me.error instanceof ApiError && me.error.code === "GUEST_UNAUTHORIZED";
    return (
      <CenteredPage>
        <Logo />
        <p className="text-fg-muted">
          {needsJoin ? "입장 정보가 없어요. 매장에 있는 QR 코드로 다시 들어와 주세요." : errorMessage(me.error)}
        </p>
      </CenteredPage>
    );
  }

  const data = me.data;
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-28 pt-6 md:max-w-4xl">
      <header className="mb-6 flex items-center justify-between">
        <Logo size="sm" />
        <div className="text-right">
          <p className="text-xs text-fg-muted">내 번호</p>
          <p className="font-display text-3xl italic leading-none text-gold-300">{data.me.number}</p>
        </div>
      </header>
      <StatusBody data={data} />
    </div>
  );
}

function StatusBody({ data }: { data: GuestMeDto }) {
  const { status } = data.event;

  if (!data.me.isActive) {
    return <Notice title="잠시만요" body="지금은 투표에 참여할 수 없는 상태예요. 직원에게 문의해 주세요." />;
  }

  switch (status) {
    case "DRAFT":
      return <Notice title="준비 중이에요" body="곧 다시 시작돼요. 이 화면을 켜 두세요." />;
    case "OPEN":
      return (
        <Notice title="곧 투표가 시작돼요" body="투표가 시작되면 이 화면이 자동으로 바뀌어요.">
          <BigNumber number={data.me.number} />
        </Notice>
      );
    case "VOTING":
      return (
        <VotingPanel
          myNumber={data.me.number}
          maxRank={data.event.maxSelectionRank}
          candidates={data.candidates}
          savedBallot={data.ballot.targetNumbers}
        />
      );
    case "CLOSED":
      return (
        <Notice title="투표가 마감됐어요" body="결과 발표를 기다려 주세요.">
          <SubmittedSummary numbers={data.ballot.targetNumbers} />
        </Notice>
      );
    case "PUBLISHED":
      return <Notice title="결과가 발표됐어요" body="결과 화면은 준비 중이에요." />;
  }
}

function Notice({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
      <p className="font-script text-5xl text-gold-300">{title}</p>
      <DiamondDivider className="w-40" />
      <p className="text-fg-muted">{body}</p>
      {children}
    </section>
  );
}

function BigNumber({ number }: { number: number }) {
  return (
    <div className="mt-4">
      <p className="text-xs uppercase tracking-poster text-fg-muted">your number</p>
      <p className="font-display text-8xl italic text-gold-gradient">{number}</p>
    </div>
  );
}

function SubmittedSummary({ numbers }: { numbers: number[] }) {
  if (numbers.length === 0) return <ErrorText>제출한 투표가 없어요.</ErrorText>;
  return (
    <ol className="flex flex-wrap justify-center gap-2">
      {numbers.map((n, i) => (
        <li key={n} className="rounded-full border border-line px-3 py-1 text-sm">
          <span className="text-fg-muted">{i + 1}순위</span> <span className="font-display text-lg italic text-gold-300">{n}</span>
        </li>
      ))}
    </ol>
  );
}
