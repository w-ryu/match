import { useState } from "react";
import { useParams } from "react-router";
import { useEvent, useTransition, type TransitionAction } from "../api/admin";
import type { EventDto } from "../api/types";
import { Button, Card, ErrorText, Spinner } from "../components/ui";
import { cn } from "../lib/cn";
import { errorMessage } from "../lib/errors";
import { AuditPanel } from "./panels/AuditPanel";
import { ParticipantsPanel } from "./panels/ParticipantsPanel";
import { SettingsPanel } from "./panels/SettingsPanel";
import { VotesPanel } from "./panels/VotesPanel";
import { StatusBadge } from "./StatusBadge";

const TABS = [
  { key: "participants", label: "번호" },
  { key: "settings", label: "설정" },
  { key: "votes", label: "투표 현황" },
  { key: "audit", label: "이력" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export function EventDetailPage() {
  const id = Number(useParams().id);
  const event = useEvent(id);
  const [tab, setTab] = useState<TabKey>("participants");

  if (event.isPending) return <Spinner />;
  if (event.isError) return <ErrorText>{errorMessage(event.error)}</ErrorText>;
  const e = event.data;

  return (
    <div className="space-y-6">
      <EventHeader event={e} onStarted={() => setTab("votes")} />

      <nav className="flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-4 py-3 text-sm transition",
              tab === t.key ? "border-gold-300 text-gold-300" : "border-transparent text-fg-muted hover:text-fg",
            )}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === "settings" && <SettingsPanel event={e} />}
      {tab === "participants" && <ParticipantsPanel event={e} />}
      {tab === "votes" && <VotesPanel event={e} />}
      {tab === "audit" && <AuditPanel eventId={e.id} />}
    </div>
  );
}

/** 상태별 다음 단계 버튼 */
const NEXT_ACTION: Partial<Record<EventDto["status"], { action: TransitionAction; label: string }>> = {
  DRAFT: { action: "open", label: "대기 화면 열기" },
  OPEN: { action: "voting/start", label: "투표 시작" },
};

function EventHeader({ event, onStarted }: { event: EventDto; onStarted: () => void }) {
  const transition = useTransition(event.id);
  const [copied, setCopied] = useState(false);
  const guestUrl = window.location.origin;
  const next = NEXT_ACTION[event.status];

  const run = () => {
    if (!next) return;
    if (next.action === "voting/start") {
      const ok = window.confirm(
        `투표를 시작할까요?\n\n활성 번호 ${event.activeCount}개 · 최대 ${event.maxSelectionRank}순위\n시작하면 설정을 바꿀 수 없어요.`,
      );
      if (!ok) return;
    }
    transition.mutate(next.action, { onSuccess: () => next.action === "voting/start" && onStarted() });
  };

  const copy = async () => {
    await navigator.clipboard.writeText(guestUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-3xl text-cream-100">{event.name}</h1>
            <StatusBadge status={event.status} />
          </div>
          <p className="text-sm text-fg-muted">
            등록 <span className="text-fg">{event.registeredCount}</span> · 활성 <span className="text-fg">{event.activeCount}</span> · 손님 선택{" "}
            <span className="text-fg">{event.claimedCount}</span> / 정원 {event.maxParticipants}명 · 최대{" "}
            <span className="text-fg">{event.maxSelectionRank}</span>순위
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          {next ? (
            <Button onClick={run} disabled={transition.isPending}>
              {next.label}
            </Button>
          ) : (
            event.status === "VOTING" && (
              <Button disabled title="다음 단계에서 제공됩니다">
                투표 마감 (준비 중)
              </Button>
            )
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

      <ErrorText>{transition.isError && errorMessage(transition.error)}</ErrorText>
    </Card>
  );
}
