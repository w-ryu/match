/**
 * PIN 로그인 시도 제한 (메모리 기반, 서버 1대 기준).
 *
 * 4자리 PIN은 경우의 수가 1만 개뿐이라 제한이 없으면 몇 분 안에 다 시도해 볼 수 있다.
 *  - IP별: 최근 10분 안에 5번 틀리면 5분 잠금
 *  - 전체: 최근 10분 안에 20번 틀리면 5분 잠금 (IP를 바꿔 가며 시도하는 경우 대비)
 * 성공하면 그 IP의 실패 횟수는 초기화된다.
 *
 * 서버를 여러 대로 늘리면 Redis 같은 공유 저장소로 옮겨야 한다.
 */
export interface ThrottleOptions {
  ipMaxFailures: number;
  globalMaxFailures: number;
  windowMs: number;
  lockMs: number;
}

export const DEFAULT_THROTTLE: ThrottleOptions = {
  ipMaxFailures: 5,
  globalMaxFailures: 20,
  windowMs: 10 * 60_000,
  lockMs: 5 * 60_000,
};

interface Counter {
  failures: number[]; // 실패 시각들 (window 안의 것만 유지)
  lockedUntil: number;
}

export type ThrottleState =
  | { locked: false; remainingAttempts: number }
  | { locked: true; retryAfterSec: number };

export class LoginThrottle {
  private readonly perIp = new Map<string, Counter>();
  private readonly global: Counter = { failures: [], lockedUntil: 0 };

  constructor(
    private readonly options: ThrottleOptions = DEFAULT_THROTTLE,
    private readonly now: () => number = Date.now,
  ) {}

  check(ip: string): ThrottleState {
    const t = this.now();
    const lockedUntil = Math.max(this.global.lockedUntil, this.perIp.get(ip)?.lockedUntil ?? 0);
    if (lockedUntil > t) return { locked: true, retryAfterSec: Math.ceil((lockedUntil - t) / 1000) };
    const used = this.recent(this.perIp.get(ip), t).length;
    return { locked: false, remainingAttempts: this.options.ipMaxFailures - used };
  }

  recordFailure(ip: string): ThrottleState {
    const t = this.now();
    const counter = this.perIp.get(ip) ?? { failures: [], lockedUntil: 0 };
    this.perIp.set(ip, counter);

    for (const [c, max] of [
      [counter, this.options.ipMaxFailures],
      [this.global, this.options.globalMaxFailures],
    ] as const) {
      c.failures = [...this.recent(c, t), t];
      if (c.failures.length >= max) {
        c.lockedUntil = t + this.options.lockMs;
        c.failures = [];
      }
    }
    return this.check(ip);
  }

  recordSuccess(ip: string): void {
    this.perIp.delete(ip);
  }

  private recent(counter: Counter | undefined, t: number): number[] {
    return (counter?.failures ?? []).filter((at) => t - at < this.options.windowMs);
  }
}
