import { DEFAULT_MAX_PARTICIPANTS, MAX_PARTICIPANTS_LIMIT, MIN_PARTICIPANTS, defaultMaxSelectionRank } from "@match/shared";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useCreateEvent, useEvents } from "../api/admin";
import { Button, Card, ErrorText, LinedTitle, Spinner } from "../components/ui";
import { errorMessage } from "../lib/errors";
import { formatDateTime, range } from "../lib/format";
import { SelectField } from "./fields";
import { StatusBadge } from "./StatusBadge";

export function EventListPage() {
  const events = useEvents();

  return (
    <div className="grid gap-8 lg:grid-cols-[22rem_1fr]">
      <CreateEventCard />

      <section className="space-y-4">
        <LinedTitle>events</LinedTitle>
        {events.isPending && <Spinner />}
        <ErrorText>{events.isError && errorMessage(events.error)}</ErrorText>
        {events.data?.length === 0 && <p className="py-10 text-center text-fg-muted">아직 만든 이벤트가 없어요.</p>}
        <ul className="space-y-3">
          {events.data?.map((e) => (
            <li key={e.id}>
              <Link
                to={`/admin/events/${e.id}`}
                className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-ink-800/60 px-5 py-4 transition hover:border-gold-500"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-cream-100">{e.name}</span>
                    <StatusBadge status={e.status} />
                  </div>
                  <p className="mt-1 text-xs text-fg-muted">
                    {formatDateTime(e.createdAt)} · 입장 코드 <span className="font-mono text-fg">{e.entryCode}</span>
                  </p>
                </div>
                <div className="shrink-0 text-right text-sm">
                  <p>
                    <span className="font-display text-2xl italic text-gold-300">{e.activeCount}</span>
                    <span className="text-fg-muted"> / {e.maxParticipants}명</span>
                  </p>
                  <p className="text-xs text-fg-muted">최대 {e.maxSelectionRank}순위</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function CreateEventCard() {
  const navigate = useNavigate();
  const create = useCreateEvent();
  const [name, setName] = useState("");
  const [maxParticipants, setMaxParticipants] = useState(DEFAULT_MAX_PARTICIPANTS);
  const [maxSelectionRank, setMaxSelectionRank] = useState(defaultMaxSelectionRank(DEFAULT_MAX_PARTICIPANTS));

  const onParticipantsChange = (value: number) => {
    setMaxParticipants(value);
    // 정원을 줄여서 순위가 범위를 넘으면, 생성 폼에서는 가능한 최대값으로 맞춰 준다
    setMaxSelectionRank((rank) => Math.min(rank, value - 1));
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      { name: name.trim(), maxParticipants, maxSelectionRank },
      { onSuccess: (event) => navigate(`/admin/events/${event.id}`) },
    );
  };

  return (
    <Card className="h-fit">
      <form onSubmit={onSubmit} className="space-y-5">
        <h2 className="font-display text-xl text-cream-100">새 이벤트</h2>
        <label className="block">
          <span className="mb-2 block text-sm text-fg-muted">이름</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={100}
            placeholder="예: 금요일 밤 매칭"
            className="w-full rounded-xl border border-line bg-ink-900 px-4 py-3 focus:border-gold-300 focus:outline-none"
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label="최대 참여 인원"
            value={maxParticipants}
            options={range(MAX_PARTICIPANTS_LIMIT - MIN_PARTICIPANTS + 1, MIN_PARTICIPANTS)}
            suffix="명"
            onChange={onParticipantsChange}
          />
          <SelectField
            label="최대 선택 순위"
            value={maxSelectionRank}
            options={range(maxParticipants - 1)}
            suffix="순위"
            onChange={setMaxSelectionRank}
          />
        </div>
        <ErrorText>{create.isError && errorMessage(create.error)}</ErrorText>
        <Button type="submit" className="w-full" disabled={!name.trim() || create.isPending}>
          만들기
        </Button>
      </form>
    </Card>
  );
}
