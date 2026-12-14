import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { RefreshCw } from "lucide-react";

export function PageHeader({ eyebrow, title, italic, children, sub }: { eyebrow?: string; title: string; italic?: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 border-b border-border/70 pb-5 md:flex-row md:items-end md:justify-between rise">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-mist">{eyebrow}</div>}
        <h1 className="text-[28px] leading-tight md:text-[34px]">
          {title} {italic && <em className="italic">{italic}</em>}
        </h1>
        {sub && <div className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{sub}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Section({ title, italic, action, children, className, id, description }: { title: string; italic?: string; action?: ReactNode; children: ReactNode; className?: string; id?: string; description?: ReactNode }) {
  return (
    <section id={id} className={cn("rounded-xl border border-card-border bg-card", className)}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 px-4 py-3 md:px-5">
        <div className="min-w-0">
          <h2 className="text-[19px] leading-snug">
            {title} {italic && <em>{italic}</em>}
          </h2>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
      </header>
      <div className="p-4 md:p-5">{children}</div>
    </section>
  );
}

export function EmptyState({ title, body, action, compact }: { title: string; body?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-background/60 text-center", compact ? "px-4 py-6" : "px-6 py-12")}>
      <svg width="44" height="36" viewBox="0 0 44 36" aria-hidden className="mb-3 text-mist/60">
        <path d="M4 10 h36 q-3 22 -18 22 q-15 0 -18 -22z" fill="currentColor" />
        <ellipse cx="22" cy="10" rx="18" ry="3" fill="#F6F4EF" stroke="currentColor" strokeWidth="1.5" />
      </svg>
      <p className="font-serif text-[17px] text-teal">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-[#E7BDB9] bg-[#F6E1DF]/60 px-5 py-6 text-sm">
      <p className="font-medium text-danger">Couldn't load this.</p>
      <p className="mt-1 text-muted-foreground">{message ?? "The server didn't respond as expected."}</p>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry} data-testid="button-retry">
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Try again
        </Button>
      )}
    </div>
  );
}

export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-11 w-full bg-muted" />
      ))}
    </div>
  );
}

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="text-[12px] font-medium text-foreground/80">{label}</div>
      {children}
      {hint && <div className="text-[11.5px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

export function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{value ?? "—"}</dd>
    </div>
  );
}

export const selectCls =
  "h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-teal";
