import { useState } from "react";
import { useParams } from "react-router";
import { useEvent, useResetVoting, useTransition, type TransitionAction } from "../api/admin";
import type { EventDto } from "../api/types";
import { Button, Card, ErrorText, Spinner } from "../components/ui";
import { cn } from "../lib/cn";
import { errorMessage } from "../lib/errors";
import { AuditPanel } from "./panels/AuditPanel";
import { ParticipantsPanel } from "./panels/ParticipantsPanel";
import { ResultsPanel } from "./panels/ResultsPanel";
import { SettingsPanel } from "./panels/SettingsPanel";
import { VotesPanel } from "./panels/VotesPanel";
import { StatusBadge } from "./StatusBadge";

type TabKey = "participants" | "settings" | "votes" | "results" | "audit";

function tabsFor(event: EventDto): { key: TabKey; label: string }[] {
  const hasResults = event.status === "CLOSED" || event.status === "PUBLISHED";
  return [
    { key: "participants", label: "번호" },
    { key: "settings", label: "설정" },
    { key: "votes", label: "투표 현황" },
    ...(hasResults ? [{ key: "results" as const, label: "결과" }] : []),
    { key: "audit", label: "이력" },
  ];
}

export function EventDetailPage() {
  const id = Number(useParams().id);
  const event = useEvent(id);
  const [tab, setTab] = useState<TabKey>("participants");

  if (event.isPending) return <Spinner />;
  if (event.isError) return <ErrorText>{errorMessage(event.error)}</ErrorText>;
  const e = event.data;
  const tabs = tabsFor(e);
  // 초기화 등으로 결과 탭이 사라지면 번호 탭으로
  const current = tabs.some((t) => t.key === tab) ? tab : "participants";

  return (
    <div className="space-y-6">
      <EventHeader event={e} onChangeTab={setTab} />

      <nav className="flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={current === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-4 py-3 text-sm transition",
              current === t.key ? "border-gold-300 text-gold-300" : "border-transparent text-fg-muted hover:text-fg",
            )}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {current === "participants" && <ParticipantsPanel event={e} />}
      {current === "settings" && <SettingsPanel event={e} />}
      {current === "votes" && <VotesPanel event={e} />}
      {current === "results" && <ResultsPanel event={e} />}
      {current === "audit" && <AuditPanel eventId={e.id} />}
    </div>
  );
}

/** 상태별 다음 단계 버튼: 확인 문구와 성공 후 이동할 탭 */
const NEXT_ACTION: Partial<
  Record<EventDto["status"], { action: TransitionAction; label: string; confirm?: (e: EventDto) => string; goTo?: TabKey }>
> = {
  DRAFT: { action: "open", label: "대기 화면 열기" },
  OPEN: {
    action: "voting/start",
    label: "투표 시작",
    confirm: (e) =>
      `투표를 시작할까요?\n\n활성 번호 ${e.activeCount}개 · 최대 ${e.maxSelectionRank}순위\n시작하면 설정을 바꿀 수 없어요.`,
    goTo: "votes",
  },
  VOTING: {
    action: "voting/close",
    label: "투표 마감",
    confirm: (e) =>
      `투표를 마감할까요?\n\n번호를 고른 손님 ${e.claimedCount}명 / 활성 ${e.activeCount}개\n마감하면 결과가 계산되고 더 이상 투표할 수 없어요.\n(손님 화면에는 아직 결과가 보이지 않아요)`,
    goTo: "results",
  },
  CLOSED: {
    action: "results/publish",
    label: "결과 발표",
    confirm: () => "결과를 발표할까요?\n\n매장 손님 화면에 매칭된 커플 번호와 인기투표 TOP 3가 표시돼요.",
    goTo: "results",
  },
};

function EventHeader({ event, onChangeTab }: { event: EventDto; onChangeTab: (tab: TabKey) => void }) {
  const transition = useTransition(event.id);
  const reset = useResetVoting(event.id);
  const [copied, setCopied] = useState(false);
  const guestUrl = window.location.origin;
  const next = NEXT_ACTION[event.status];

  const run = () => {
    if (!next) return;
    if (next.confirm && !window.confirm(next.confirm(event))) return;
    transition.mutate(next.action, { onSuccess: () => next.goTo && onChangeTab(next.goTo) });
  };

  const runReset = () => {
    const ok = window.confirm(
      "투표를 초기화할까요?\n\n" +
        "· 모든 투표와 결과(매칭·인기투표)가 삭제돼요\n" +
        "· 손님이 고른 번호가 모두 해제돼요 (등록된 번호는 유지)\n" +
        "· 준비 상태로 돌아가 설정을 다시 바꿀 수 있어요\n\n" +
        "삭제된 투표와 결과는 되돌릴 수 없어요.",
    );
    if (ok) reset.mutate(undefined, { onSuccess: () => onChangeTab("settings") });
  };

  const copy = async () => {
    await navigator.clipboard.writeText(guestUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const error = transition.error ?? reset.error;

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl text-cream-100">{event.name}</h1>
            <StatusBadge status={event.status} />
          </div>
          <p className="text-sm text-fg-muted">
            등록 <span className="text-fg">{event.registeredCount}</span> · 활성 <span className="text-fg">{event.activeCount}</span> · 손님 선택{" "}
            <span className="text-fg">{event.claimedCount}</span> / 정원 {event.maxParticipants}명 · 최대{" "}
            <span className="text-fg">{event.maxSelectionRank}</span>순위
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {event.resettable && (
            <Button variant="danger" onClick={runReset} disabled={reset.isPending || transition.isPending}>
              투표 초기화
            </Button>
          )}
          {next && (
            <Button onClick={run} disabled={transition.isPending || reset.isPending}>
              {next.label}
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-ink-900/70 px-4 py-3 text-sm">
        <span className="text-fg-muted">손님 화면</span>
        <span className="min-w-0 flex-1 truncate font-mono text-gold-300">{guestUrl}</span>
        <span className="hidden text-xs text-fg-muted md:inline">공용 폰·태블릿에서 열어 두세요</span>
        <Button variant="secondary" className="min-h-9 px-4" onClick={copy}>
          {copied ? "복사됨" : "주소 복사"}
        </Button>
      </div>

      <ErrorText>{error ? errorMessage(error) : null}</ErrorText>
    </Card>
  );
}
