import { useCallback, useEffect, useState } from "react";
import { unlock } from "../api/admin";
import { ApiError, adminSession } from "../api/client";
import { CenteredPage, LinedTitle, Logo } from "../components/ui";
import { cn } from "../lib/cn";
import { errorMessage, formatDuration } from "../lib/errors";

const PIN_LENGTH = 4;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"] as const;

/**
 * 관리자 잠금 화면. 관리자 페이지를 열 때마다(새로고침·새 탭 포함) 나온다.
 * 4자리를 다 누르면 자동으로 확인. 키보드 숫자·Backspace도 된다.
 */
export function LockScreen() {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const [checking, setChecking] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // 잠금 카운트다운
  useEffect(() => {
    if (!lockedUntil) return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= lockedUntil) {
        setLockedUntil(null);
        setError(null);
      }
    }, 500);
    return () => clearInterval(timer);
  }, [lockedUntil]);

  const locked = lockedUntil !== null && now < lockedUntil;

  const tryUnlock = useCallback(async (value: string) => {
    setChecking(true);
    try {
      const { token } = await unlock(value);
      adminSession.set(token); // → AdminGate가 다시 그려지며 관리자 화면으로
    } catch (err) {
      setPin("");
      setShake((s) => s + 1);
      if (err instanceof ApiError && err.code === "LOGIN_LOCKED") {
        setLockedUntil(Date.now() + Number(err.details.retryAfterSec) * 1000);
        setNow(Date.now());
      }
      setError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  }, []);

  const press = useCallback(
    (key: string) => {
      if (checking || locked) return;
      if (key === "⌫") {
        setPin((p) => p.slice(0, -1));
        return;
      }
      if (!/^\d$/.test(key) || pin.length >= PIN_LENGTH) return;
      // 업데이터 함수 안에서 요청을 보내면 StrictMode(개발)에서 두 번 실행되므로 밖에서 처리
      const next = pin + key;
      setPin(next);
      setError(null);
      if (next.length === PIN_LENGTH) void tryUnlock(next);
    },
    [checking, locked, pin, tryUnlock],
  );

  // 실제 키보드 입력 (태블릿 외장 키보드·PC)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("⌫");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press]);

  return (
    <CenteredPage>
      <Logo size="lg" />
      <LinedTitle className="w-full">admin</LinedTitle>

      <div key={shake} className={cn("flex gap-5", shake > 0 && "animate-shake")} aria-label={`PIN ${pin.length}자리 입력됨`}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <span
            key={i}
            className={cn(
              "size-4 rounded-full border border-gold-500 transition",
              i < pin.length && "glow border-gold-300 bg-gold-300",
            )}
          />
        ))}
      </div>

      <p className="min-h-10 text-sm text-danger" role="alert">
        {locked && lockedUntil
          ? `시도 횟수를 넘었어요. ${formatDuration(Math.ceil((lockedUntil - now) / 1000))} 뒤에 다시 시도해 주세요.`
          : error}
      </p>

      <div className="grid w-full max-w-72 grid-cols-3 gap-4">
        {KEYS.map((key, i) =>
          key === "" ? (
            <span key={i} />
          ) : (
            <button
              key={i}
              type="button"
              onClick={() => press(key)}
              disabled={checking || locked}
              aria-label={key === "⌫" ? "지우기" : key}
              className={cn(
                "flex aspect-square items-center justify-center rounded-full border border-line font-display text-3xl text-cream-100 transition",
                "hover:border-gold-500 active:bg-gold-300 active:text-ink-950 disabled:opacity-30",
                key === "⌫" && "border-transparent text-xl text-fg-muted",
              )}
            >
              {key}
            </button>
          ),
        )}
      </div>
    </CenteredPage>
  );
}
