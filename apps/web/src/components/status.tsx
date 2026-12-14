import { cn } from "@/lib/utils";
import { humanize } from "@/lib/format";
import { AlertTriangle, Check, Circle, Clock, X } from "lucide-react";

type Tone = "teal" | "rose" | "ok" | "warn" | "danger" | "neutral" | "clay";

const toneCls: Record<Tone, string> = {
  teal: "bg-[#E3ECEC] text-teal-deep border-[#BFD2D3]",
  rose: "bg-[#F3E7EC] text-rose-deep border-[#DFC6D1]",
  ok: "bg-[#E4EFE7] text-ok border-[#C1D8C8]",
  warn: "bg-[#F6EBD6] text-warn border-[#E5CFA3]",
  danger: "bg-[#F6E1DF] text-danger border-[#E7BDB9]",
  neutral: "bg-muted text-muted-foreground border-border",
  clay: "bg-[#F2E6DC] text-clay border-[#E0CBB9]",
};

export function Pill({ tone = "neutral", children, className, icon }: { tone?: Tone; children: React.ReactNode; className?: string; icon?: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11.5px] font-medium leading-5", toneCls[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

const stageTone: Record<string, Tone> = {
  considering: "neutral",
  preparing: "teal",
  submitted: "rose",
  awarded: "ok",
  declined: "danger",
  withdrawn: "neutral",
  closed_without_applying: "neutral",
};

export const STAGES = ["considering", "preparing", "submitted", "awarded", "declined", "withdrawn", "closed_without_applying"] as const;
export const PRIORITIES = ["high", "medium", "low"] as const;

export function StagePill({ stage }: { stage: string }) {
  return <Pill tone={stageTone[stage] ?? "neutral"} data-testid={`status-stage-${stage}`}>{humanize(stage)}</Pill>;
}

export function PriorityPill({ priority }: { priority: string }) {
  const tone: Tone = priority === "high" ? "rose" : priority === "medium" ? "clay" : "neutral";
  return <Pill tone={tone}>{humanize(priority)} priority</Pill>;
}

export const REVIEW_LABEL: Record<string, string> = {
  requested: "Requested",
  in_progress: "In progress",
  changes_suggested: "Changes suggested",
  ready: "Ready from my side",
  resolved: "Resolved",
  cancelled: "Cancelled",
};

export function ReviewPill({ status }: { status: string }) {
  const tone: Tone =
    status === "requested" ? "rose" : status === "in_progress" ? "teal" : status === "changes_suggested" ? "warn" : status === "ready" ? "ok" : "neutral";
  const icon =
    status === "ready" || status === "resolved" ? <Check className="h-3 w-3" /> : status === "cancelled" ? <X className="h-3 w-3" /> : status === "changes_suggested" ? <AlertTriangle className="h-3 w-3" /> : <Circle className="h-2.5 w-2.5" />;
  return <Pill tone={tone} icon={icon}>{REVIEW_LABEL[status] ?? humanize(status)}</Pill>;
}

export function EligibilityPill({ status }: { status: string }) {
  const map: Record<string, [Tone, string]> = {
    unchecked: ["neutral", "Not yet checked"],
    likely_eligible: ["teal", "Likely eligible"],
    confirmed: ["ok", "Eligibility confirmed"],
    ineligible: ["danger", "Ineligible"],
  };
  const [t, l] = map[status] ?? ["neutral", humanize(status)];
  return <Pill tone={t}>{l}</Pill>;
}

export function OverduePill() {
  return <Pill tone="danger" icon={<AlertTriangle className="h-3 w-3" />}>Overdue</Pill>;
}

export function DuePill({ label }: { label: string }) {
  return <Pill tone="warn" icon={<Clock className="h-3 w-3" />}>{label}</Pill>;
}
