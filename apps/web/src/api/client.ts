import { useSyncExternalStore } from "react";

/** 서버 오류 응답 { error: { code, details } } 을 담는 예외 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/**
 * 관리자 토큰 — 메모리에만 저장한다.
 * localStorage·쿠키에 두지 않기 때문에 새로고침·새 탭에서는 사라지고,
 * 그래서 관리자 화면을 열 때마다 PIN 잠금 화면이 나온다.
 */
let adminToken: string | null = null;
const listeners = new Set<() => void>();

export const adminSession = {
  get token() {
    return adminToken;
  },
  set(token: string) {
    adminToken = token;
    listeners.forEach((l) => l());
  },
  clear() {
    adminToken = null;
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function useAdminToken(): string | null {
  return useSyncExternalStore(adminSession.subscribe, () => adminSession.token);
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** true면 관리자 토큰을 Authorization 헤더로 보낸다 */
  admin?: boolean;
}

export async function api<T>(path: string, { method = "GET", body, admin = false }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (admin && adminToken) headers.Authorization = `Bearer ${adminToken}`;

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      credentials: "same-origin", // 손님 쿠키
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR");
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // 서버 오류 형식({ error: { code } })이 아닌 5xx = 개발 프록시·배포 프록시가 API 서버에 닿지 못한 경우
    const code: string = data?.error?.code ?? (res.status >= 500 ? "SERVER_UNREACHABLE" : "UNKNOWN_ERROR");
    const error = new ApiError(res.status, code, data?.error?.details ?? {});
    // 토큰 만료·서버 재시작 등 → 다시 잠금 화면
    if (admin && res.status === 401) adminSession.clear();
    throw error;
  }
  return data as T;
}
