import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../lib/cn";

/** MATCH 워드마크 (포스터 로고: 넓은 자간 세리프 + A 위의 점) */
export function Logo({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const text = { sm: "text-xl", md: "text-4xl", lg: "text-6xl" }[size];
  return (
    <div className={cn("font-display font-medium tracking-poster text-gold-gradient select-none", text)} aria-label="MATCH">
      M<span className="relative">
        <span className="absolute top-[0.02em] left-[0.33em] h-[0.1em] w-[0.1em] -translate-x-1/2 rounded-full bg-gold-300" />A
      </span>
      TCH
    </div>
  );
}

/** 가운데 마름모가 있는 얇은 골드 구분선 */
export function DiamondDivider({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-3", className)} aria-hidden>
      <span className="h-px flex-1 bg-gradient-to-r from-transparent to-gold-500" />
      <span className="size-1.5 rotate-45 bg-gold-300" />
      <span className="h-px flex-1 bg-gradient-to-l from-transparent to-gold-500" />
    </div>
  );
}

/** ── GRAND OPENING ── 형식의 소제목 */
export function LinedTitle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-4 text-gold-300", className)}>
      <span className="h-px flex-1 bg-gold-500/60" />
      <span className="font-display text-sm uppercase tracking-poster">{children}</span>
      <span className="h-px flex-1 bg-gold-500/60" />
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-gold-300 text-ink-950 font-semibold hover:bg-gold-400 disabled:bg-ink-700 disabled:text-fg-muted",
  secondary: "border border-gold-500 text-gold-300 hover:bg-gold-300/10 disabled:opacity-40",
  danger: "border border-danger/70 text-danger hover:bg-danger/10 disabled:opacity-40",
  ghost: "text-fg-muted hover:text-fg disabled:opacity-40",
};

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm transition-colors disabled:cursor-not-allowed",
        VARIANTS[variant],
        className,
      )}
    />
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-line bg-ink-800/70 p-5 backdrop-blur-sm", className)}>
      {children}
    </section>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  );
}

export function Spinner({ label = "불러오는 중" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-10 text-fg-muted" role="status">
      <span className="size-4 animate-spin rounded-full border-2 border-gold-500 border-t-transparent" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

/** 화면 가운데 정렬 레이아웃 (손님 화면, 잠금 화면) */
export function CenteredPage({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-8 px-6 py-12 text-center">
      {children}
    </main>
  );
}
