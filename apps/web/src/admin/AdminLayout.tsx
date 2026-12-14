import { Link, Outlet } from "react-router";
import { adminSession, useAdminToken } from "../api/client";
import { Button, Logo } from "../components/ui";
import { LockScreen } from "./LockScreen";

/**
 * /admin 아래 모든 화면의 입구. 토큰(메모리)이 없으면 잠금 화면.
 * 페이지를 새로 열면 메모리가 비워지므로 매번 PIN을 입력하게 된다.
 */
export function AdminLayout() {
  const token = useAdminToken();
  if (!token) return <LockScreen />;

  return (
    <div className="mx-auto min-h-dvh w-full max-w-6xl px-5 py-6">
      <header className="mb-8 flex items-center justify-between gap-4">
        <Link to="/admin" className="flex items-baseline gap-3">
          <Logo size="sm" />
          <span className="text-xs uppercase tracking-poster text-fg-muted">admin</span>
        </Link>
        <Button variant="ghost" onClick={() => adminSession.clear()}>
          잠그기
        </Button>
      </header>
      <Outlet />
    </div>
  );
}
