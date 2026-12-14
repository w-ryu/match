import { useEffect, useRef } from "react";

const EVENTS = ["pointerdown", "keydown", "scroll", "touchstart"] as const;

/**
 * 일정 시간 아무 입력이 없으면 onIdle 실행.
 * 공용 기기에서 손님이 투표 화면을 켜 둔 채 떠났을 때, 다음 손님에게 앞 사람 화면이 보이지 않게 한다.
 */
export function useIdle(ms: number, onIdle: () => void, enabled = true) {
  const callback = useRef(onIdle);
  callback.current = onIdle;

  useEffect(() => {
    if (!enabled) return;
    let timer = setTimeout(() => callback.current(), ms);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => callback.current(), ms);
    };
    EVENTS.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      clearTimeout(timer);
      EVENTS.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [ms, enabled]);
}
