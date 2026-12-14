import { cn } from "@/lib/utils";

export function Wordmark({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "inline-flex items-baseline gap-1.5 font-serif text-[22px] font-semibold tracking-tight text-teal select-none",
        className,
      )}
    >
      <span>Juniper</span>
      <span className="font-normal italic text-rose-deep">Goods</span>
    </div>
  );
}

export function ProductLabel({ className }: { className?: string }) {
  return (
    <span className={cn("text-[10.5px] font-semibold uppercase tracking-[0.22em] text-rose-deep", className)}>
      Grant tracker
    </span>
  );
}

/** Subtle geometric field background for authentication and invitation stages. */
export function VesselField({ className }: { className?: string }) {
  const fills = ["#7E9A8C", "#9AAEB0", "#B28877", "#8FA6A0", "#A6B8B5", "#7F9A9C"];
  return (
    <svg className={cn("pointer-events-none absolute inset-0 h-full w-full", className)} viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <g opacity="0.45">
        <rect x="60" y="90" width="160" height="160" rx="28" fill={fills[0]} />
        <circle cx="250" cy="340" r="72" fill={fills[1]} />
        <rect x="960" y="100" width="140" height="200" rx="70" fill={fills[1]} />
        <circle cx="1040" cy="540" r="95" fill={fills[2]} />
        <rect x="80" y="510" width="180" height="140" rx="24" fill={fills[3]} />
        <circle cx="900" cy="90" r="48" fill={fills[4]} />
        <rect x="950" y="650" width="180" height="72" rx="36" fill={fills[5]} opacity="0.7" />
        <circle cx="320" cy="690" r="36" fill={fills[4]} opacity="0.55" />
      </g>
    </svg>
  );
}
