import { useParticipants, useToggleParticipant } from "../../api/admin";
import type { EventDto } from "../../api/types";
import { Button, ErrorText, Spinner } from "../../components/ui";
import { cn } from "../../lib/cn";
import { errorMessage } from "../../lib/errors";
import { formatTime } from "../../lib/format";

export function ParticipantsPanel({ event }: { event: EventDto }) {
  const participants = useParticipants(event.id);
  const toggle = useToggleParticipant(event.id);
  const locked = event.status === "CLOSED" || event.status === "PUBLISHED";

  if (participants.isPending) return <Spinner />;
  if (participants.isError) return <ErrorText>{errorMessage(participants.error)}</ErrorText>;
  if (participants.data.length === 0) {
    return <p className="py-10 text-center text-fg-muted">아직 입장한 손님이 없어요.</p>;
  }

  return (
    <div className="space-y-3">
      <ErrorText>{toggle.isError && errorMessage(toggle.error)}</ErrorText>
      {event.status === "VOTING" && (
        <p className="text-sm text-fg-muted">투표 중에 비활성화하면 그 손님의 투표와 받은 표는 결과에서 빠져요.</p>
      )}
      <div className="overflow-x-auto rounded-2xl border border-line">
        <table className="w-full min-w-[32rem] text-sm">
          <thead className="bg-ink-800 text-left text-xs uppercase tracking-wider text-fg-muted">
            <tr>
              <th className="px-4 py-3">번호</th>
              <th className="px-4 py-3">닉네임</th>
              <th className="px-4 py-3">입장</th>
              <th className="px-4 py-3">상태</th>
              <th className="px-4 py-3 text-right" />
            </tr>
          </thead>
          <tbody>
            {participants.data.map((p) => (
              <tr key={p.id} className={cn("border-t border-line", !p.isActive && "text-fg-muted")}>
                <td className="px-4 py-3 font-display text-xl italic text-gold-300">{p.number}</td>
                <td className="px-4 py-3">{p.nickname ?? "—"}</td>
                <td className="px-4 py-3">{formatTime(p.joinedAt)}</td>
                <td className="px-4 py-3">{p.isActive ? "활성" : "비활성"}</td>
                <td className="px-4 py-3 text-right">
                  <Button
                    variant={p.isActive ? "danger" : "secondary"}
                    className="min-h-9 px-4"
                    disabled={locked || toggle.isPending}
                    onClick={() => {
                      const verb = p.isActive ? "비활성화" : "다시 활성화";
                      if (window.confirm(`${p.number}번을 ${verb}할까요?`)) {
                        toggle.mutate({ participantId: p.id, isActive: !p.isActive });
                      }
                    }}
                  >
                    {p.isActive ? "비활성" : "활성"}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
