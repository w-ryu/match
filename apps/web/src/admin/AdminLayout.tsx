import { Link, Outlet, useLocation } from "react-router";
import { adminSession, useAdminToken } from "../api/client";
import { Button, Logo } from "../components/ui";
import { cn } from "../lib/cn";
import { LockScreen } from "./LockScreen";

/**
 * /admin 아래 모든 화면의 입구. 토큰(메모리)이 없으면 잠금 화면.
 * 페이지를 새로 열면 메모리가 비워지므로 매번 PIN을 입력하게 된다.
 */
export function AdminLayout() {
  const token = useAdminToken();
  const { pathname } = useLocation();
  if (!token) return <LockScreen />;

  const onList = pathname === "/admin" || pathname === "/admin/";

  return (
    <div className="mx-auto min-h-dvh w-full max-w-6xl px-5 py-6">
      <header className="mb-8 flex items-center justify-between gap-4">
        <Link to="/admin" className="flex items-baseline gap-3">
          <Logo size="sm" />
          <span className="hidden text-xs uppercase tracking-poster text-fg-muted sm:inline">admin</span>
        </Link>
        <nav className="flex items-center gap-1">
          <Link
            to="/admin"
            aria-current={onList ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-full px-4 text-sm transition-colors",
              onList ? "text-gold-300" : "text-fg-muted hover:text-fg",
            )}
          >
            이벤트 목록
          </Link>
          <Button variant="ghost" onClick={() => adminSession.clear()}>
            잠그기
          </Button>
        </nav>
      </header>
      <Outlet />
    </div>
  );
}
