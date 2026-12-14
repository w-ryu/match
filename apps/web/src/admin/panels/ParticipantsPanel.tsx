import { useState, type FormEvent } from "react";
import {
  useParticipants,
  useRegisterNumbers,
  useReleaseParticipant,
  useRemoveParticipant,
  useToggleParticipant,
} from "../../api/admin";
import type { EventDto, ParticipantDto } from "../../api/types";
import { Button, Card, ErrorText, Spinner } from "../../components/ui";
import { cn } from "../../lib/cn";
import { errorMessage } from "../../lib/errors";
import { formatTime, range } from "../../lib/format";

/**
 * 번호 관리. 손님 화면(번호판)에는 여기서 등록한 활성 번호만 나온다.
 *  - 등록: 매장에서 나눠 준 번호표 번호
 *  - 해제: 손님이 번호를 잘못 눌렀거나 다시 투표해야 할 때
 *  - 비활성: 퇴장한 손님 (결과 계산에서 제외)
 *  - 삭제: 투표 시작 전, 잘못 등록한 번호
 *
 * 화면 폭: 휴대폰은 카드 목록, 태블릿 이상(sm)은 표.
 */
export function ParticipantsPanel({ event }: { event: EventDto }) {
  const participants = useParticipants(event.id);
  const register = useRegisterNumbers(event.id);
  const release = useReleaseParticipant(event.id);
  const remove = useRemoveParticipant(event.id);
  const toggle = useToggleParticipant(event.id);

  const resultLocked = event.status === "CLOSED" || event.status === "PUBLISHED";
  const removable = event.status === "DRAFT" || event.status === "OPEN";
  const busy = register.isPending || release.isPending || remove.isPending || toggle.isPending;
  const lastError = [register, release, remove, toggle].find((m) => m.isError)?.error;

  const actions: RowActions = {
    busy,
    canRelease: (p) => !!p.claimedAt && !resultLocked,
    canToggle: () => !resultLocked,
    canRemove: (p) => removable && !p.claimedAt,
    release: (p) =>
      confirmThen(`${p.number}번을 해제할까요?\n다시 번호판에서 고를 수 있게 돼요. 이미 한 투표는 유지돼요.`, () =>
        release.mutate(p.id),
      ),
    toggle: (p) =>
      confirmThen(`${p.number}번을 ${p.isActive ? "비활성으로" : "다시 활성으로"} 바꿀까요?`, () =>
        toggle.mutate({ participantId: p.id, isActive: !p.isActive }),
      ),
    remove: (p) => confirmThen(`${p.number}번을 삭제할까요?`, () => remove.mutate(p.id)),
  };

  return (
    // min-w-0: 그리드 칸이 내용(표)의 최소 너비보다 좁아질 수 있게 → 표만 가로 스크롤, 페이지는 넘치지 않음
    <div className="grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
      {!resultLocked && (
        <div className="min-w-0">
          <RegisterCard event={event} registered={participants.data ?? []} register={register} />
        </div>
      )}

      <div className="min-w-0 space-y-3 lg:col-start-2">
        <ErrorText>{lastError ? errorMessage(lastError) : null}</ErrorText>
        {event.status === "VOTING" && (
          <p className="text-sm text-fg-muted">투표 중에 비활성으로 바꾸면 그 번호의 투표와 받은 표는 결과에서 빠져요.</p>
        )}
        {participants.isPending && <Spinner />}
        <ErrorText>{participants.isError && errorMessage(participants.error)}</ErrorText>
        {participants.data?.length === 0 && (
          <p className="py-10 text-center text-fg-muted">등록된 번호가 없어요. 번호를 먼저 등록해 주세요.</p>
        )}

        {participants.data && participants.data.length > 0 && (
          <>
            {/* 휴대폰: 카드 목록 */}
            <ul className="space-y-2 sm:hidden">
              {participants.data.map((p) => (
                <li
                  key={p.id}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border border-line bg-ink-900 px-3 py-2.5",
                    !p.isActive && "text-fg-muted",
                  )}
                >
                  <span className="w-9 shrink-0 text-center font-display text-2xl italic leading-none text-gold-300">
                    {p.number}
                  </span>
                  <div className="min-w-0 flex-1 text-xs leading-5">
                    <p>
                      {p.isActive ? "활성" : "비활성"}
                      {p.claimedAt && <span className="text-fg-muted"> · 선택 {formatTime(p.claimedAt)}</span>}
                    </p>
                    <p className={p.submittedAt ? "text-gold-300" : "text-fg-muted"}>
                      {p.submittedAt ? `투표 완료 ${formatTime(p.submittedAt)}` : "미투표"}
                    </p>
                  </div>
                  <ActionButtons p={p} actions={actions} className="shrink-0 justify-end" />
                </li>
              ))}
            </ul>

            {/* 태블릿 이상: 표 */}
            <div className="hidden overflow-x-auto rounded-2xl border border-line sm:block">
              <table className="w-full bg-ink-900 text-sm">
                <thead className="bg-ink-800 text-left text-xs text-fg-muted">
                  <tr>
                    <th className="px-4 py-3">번호</th>
                    <th className="px-4 py-3">손님 선택</th>
                    <th className="px-4 py-3">투표</th>
                    <th className="px-4 py-3">상태</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {participants.data.map((p) => (
                    <tr key={p.id} className={cn("border-t border-line", !p.isActive && "text-fg-muted")}>
                      <td className="px-4 py-3 font-display text-xl italic text-gold-300">{p.number}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {p.claimedAt ? formatTime(p.claimedAt) : <span className="text-fg-muted">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {p.submittedAt ? (
                          <span className="text-gold-300">완료 {formatTime(p.submittedAt)}</span>
                        ) : (
                          <span className="text-fg-muted">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{p.isActive ? "활성" : "비활성"}</td>
                      <td className="px-4 py-3">
                        <ActionButtons p={p} actions={actions} className="justify-end" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

interface RowActions {
  busy: boolean;
  canRelease: (p: ParticipantDto) => boolean;
  canToggle: (p: ParticipantDto) => boolean;
  canRemove: (p: ParticipantDto) => boolean;
  release: (p: ParticipantDto) => void;
  toggle: (p: ParticipantDto) => void;
  remove: (p: ParticipantDto) => void;
}

/** 해제 / 비활성·활성 / 삭제 — 카드와 표에서 같이 쓴다 */
function ActionButtons({ p, actions, className }: { p: ParticipantDto; actions: RowActions; className?: string }) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {actions.canRelease(p) && (
        <RowButton disabled={actions.busy} onClick={() => actions.release(p)}>
          해제
        </RowButton>
      )}
      {actions.canToggle(p) && (
        <RowButton variant={p.isActive ? "danger" : "secondary"} disabled={actions.busy} onClick={() => actions.toggle(p)}>
          {p.isActive ? "비활성" : "활성"}
        </RowButton>
      )}
      {actions.canRemove(p) && (
        <RowButton variant="ghost" disabled={actions.busy} onClick={() => actions.remove(p)}>
          삭제
        </RowButton>
      )}
    </div>
  );
}

function RegisterCard({
  event,
  registered,
  register,
}: {
  event: EventDto;
  registered: ParticipantDto[];
  register: ReturnType<typeof useRegisterNumbers>;
}) {
  const [input, setInput] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const taken = new Set(registered.map((p) => p.number));
  const missing = range(event.maxParticipants).filter((n) => !taken.has(n));

  const submit = (numbers: number[]) => {
    setMessage(null);
    register.mutate(numbers, {
      onSuccess: ({ added, skipped }) => {
        setInput("");
        setMessage(
          [added.length > 0 && `${added.join(", ")}번 등록`, skipped.length > 0 && `${skipped.join(", ")}번은 이미 있어요`]
            .filter(Boolean)
            .join(" · "),
        );
      },
    });
  };

  /** "3, 5, 7-9" → [3, 5, 7, 8, 9] */
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const numbers = input
      .split(/[\s,]+/)
      .filter(Boolean)
      .flatMap((part) => {
        const [from, to] = part.split("-").map(Number);
        return to === undefined ? [from!] : range(to - from! + 1, from);
      });
    if (numbers.length > 0 && numbers.every(Number.isInteger)) submit(numbers);
    else setMessage("숫자로 입력해 주세요. 예: 3, 5, 7-9");
  };

  return (
    <Card className="h-fit space-y-4">
      <h2 className="font-display text-xl text-cream-100">번호 등록</h2>
      <p className="text-sm text-fg-muted">매장에서 나눠 준 번호표 번호를 등록하세요. 1~{event.maxParticipants}번까지 가능해요.</p>
      <form onSubmit={onSubmit} className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          inputMode="numeric"
          placeholder="예: 3, 5, 7-9"
          className="min-w-0 flex-1 rounded-xl border border-line bg-ink-900 px-4 py-2.5 focus:border-gold-300 focus:outline-none"
        />
        <Button type="submit" className="min-h-10 shrink-0 px-4" disabled={!input.trim() || register.isPending}>
          등록
        </Button>
      </form>
      <Button
        variant="secondary"
        className="w-full"
        disabled={missing.length === 0 || register.isPending}
        onClick={() => submit(missing)}
      >
        {missing.length === 0 ? `1~${event.maxParticipants}번 모두 등록됨` : `1~${event.maxParticipants}번 한 번에 등록 (${missing.length}개)`}
      </Button>
      {message && <p className="break-keep text-sm text-gold-300">{message}</p>}
    </Card>
  );
}

function RowButton({
  children,
  onClick,
  disabled,
  variant = "secondary",
}: {
  children: string;
  onClick: () => void;
  disabled: boolean;
  variant?: "secondary" | "danger" | "ghost";
}) {
  return (
    <Button variant={variant} className="min-h-9 px-3.5 text-xs" disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}

function confirmThen(message: string, action: () => void) {
  if (window.confirm(message)) action();
}
