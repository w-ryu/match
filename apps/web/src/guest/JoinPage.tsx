import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { guestKeys, joinEvent, usePublicEvent } from "../api/guest";
import { Button, CenteredPage, DiamondDivider, ErrorText, Logo, Spinner } from "../components/ui";
import { errorMessage } from "../lib/errors";

/** /e/:entryCode — QR·입장 링크로 들어오는 첫 화면 */
export function JoinPage() {
  const { entryCode = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const event = usePublicEvent(entryCode);
  const [nickname, setNickname] = useState("");

  const join = useMutation({
    mutationFn: () => joinEvent(entryCode, nickname.trim()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: guestKeys.me });
      navigate("/vote", { replace: true });
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    join.mutate();
  };

  return (
    <CenteredPage>
      <Logo size="lg" />
      <p className="font-script text-4xl text-gold-300">어서 오세요</p>

      {event.isPending && <Spinner />}
      {event.isError && <ErrorText>{errorMessage(event.error)}</ErrorText>}

      {event.data && (
        <form onSubmit={onSubmit} className="flex w-full flex-col items-center gap-6">
          <div className="w-full space-y-3">
            <DiamondDivider />
            <h1 className="font-display text-2xl text-cream-100">{event.data.name}</h1>
            <DiamondDivider />
          </div>

          {event.data.joinable ? (
            <>
              <label className="w-full text-left">
                <span className="mb-2 block text-sm text-fg-muted">닉네임 (선택)</span>
                <input
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  maxLength={20}
                  placeholder="비워 두면 번호로만 표시돼요"
                  className="w-full rounded-xl border border-line bg-ink-900 px-4 py-3 text-fg placeholder:text-fg-muted/60 focus:border-gold-300 focus:outline-none"
                />
              </label>
              <Button type="submit" className="w-full" disabled={join.isPending}>
                {join.isPending ? "입장 중…" : "입장하기"}
              </Button>
            </>
          ) : (
            <p className="text-fg-muted">
              {event.data.status === "OPEN"
                ? "정원이 모두 찼어요."
                : event.data.status === "DRAFT"
                  ? "아직 입장이 열리지 않았어요. 잠시만 기다려 주세요."
                  : "입장 시간이 끝났어요."}
            </p>
          )}

          {/* 이미 입장한 손님이 링크를 다시 열었을 때 */}
          <button type="button" onClick={() => navigate("/vote")} className="text-sm text-fg-muted underline-offset-4 hover:underline">
            이미 입장했어요
          </button>
          <ErrorText>{join.isError && errorMessage(join.error)}</ErrorText>
        </form>
      )}
    </CenteredPage>
  );
}
