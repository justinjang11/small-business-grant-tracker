import { useState } from "react";
import { Link } from "wouter";
import { useGetDashboard, getGetDashboardQueryKey } from "@workspace/api-client-react";
import type { DashboardQueueItem, ApplicationSummary } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState, ErrorState, RowsSkeleton } from "@/components/bits";
import { Pill, OverduePill, StagePill } from "@/components/status";
import { QuickAddDialog, UploadExistingDialog } from "@/components/app-dialogs";
import { useMe } from "@/lib/workspace";
import { fmtDate, fmtMoney, humanize } from "@/lib/format";
import { FileSpreadsheet, FileUp, Plus, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

const typeLabel: Record<string, string> = { funder_deadline: "Funder deadline", checkpoint: "Checkpoint", review: "Review round", question: "Question" };

function QueueRow({ item }: { item: DashboardQueueItem }) {
  return (
    <li>
      <Link
        href={item.linkPath || `/applications/${item.applicationId}`}
        className="group grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 rounded-md px-2 py-2.5 hover:bg-muted/70"
        data-testid={`row-queue-${item.id}`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-mist">{typeLabel[item.itemType] ?? item.itemType}</span>
            {item.isOverdue && <OverduePill />}
            {item.statusLabel && !item.isOverdue && <Pill tone="teal">{item.statusLabel}</Pill>}
          </div>
          <div className="mt-0.5 break-words text-[13.5px] font-medium group-hover:text-teal">{item.title}</div>
          <div className="truncate text-xs text-muted-foreground">
            {item.applicationTitle}
            {item.funder && ` · ${item.funder}`}
            {item.assigneeName && ` · ${item.assigneeName}`}
          </div>
        </div>
        <div className="text-right text-xs tabular">
          <div className={cn("font-medium", item.isOverdue ? "text-danger" : "text-foreground")}>{item.dueDate ? fmtDate(item.dueDate, "MMM d") : "No date"}</div>
          {item.dueTime && <div className="text-muted-foreground">{item.dueTime} {item.dueTimezone ?? ""}</div>}
        </div>
      </Link>
    </li>
  );
}

function Queue({ title, italic, items, empty, accent }: { title: string; italic?: string; items: DashboardQueueItem[]; empty: string; accent?: string }) {
  return (
    <section className="rounded-xl border border-card-border bg-card">
      <header className="flex items-center justify-between border-b border-border/60 px-4 py-3">
        <h2 className="text-[18px]">{title} {italic && <em>{italic}</em>}</h2>
        <span className={cn("rounded-full px-2 text-xs font-semibold tabular", accent ?? "bg-muted text-muted-foreground")}>{items.length}</span>
      </header>
      <div className="p-2">
        {items.length ? <ul className="divide-y divide-border/50">{items.slice(0, 8).map((i) => <QueueRow key={i.id} item={i} />)}</ul> : <p className="px-2 py-5 text-center text-[13px] text-muted-foreground">{empty}</p>}
        {items.length > 8 && <p className="px-2 pb-1 pt-2 text-xs text-muted-foreground">+ {items.length - 8} more</p>}
      </div>
    </section>
  );
}

function RollingList({ apps }: { apps: ApplicationSummary[] }) {
  return (
    <section className="rounded-xl border border-card-border bg-card">
      <header className="flex items-center justify-between border-b border-border/60 px-4 py-3">
        <h2 className="text-[18px]">Rolling & <em>unknown</em> deadlines</h2>
        <span className="rounded-full bg-muted px-2 text-xs font-semibold text-muted-foreground">{apps.length}</span>
      </header>
      <div className="p-2">
        {apps.length ? (
          <ul className="divide-y divide-border/50">
            {apps.map((a) => (
              <li key={a.id}>
                <Link href={`/applications/${a.id}`} className="flex items-center justify-between gap-3 rounded-md px-2 py-2.5 hover:bg-muted/70">
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-medium">{a.title}</div>
                    <div className="truncate text-xs text-muted-foreground">{a.funder ?? "Funder not set"}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Pill tone={a.deadlineType === "rolling" ? "teal" : "warn"}>{a.deadlineType === "rolling" ? "Rolling" : "Unknown deadline"}</Pill>
                    <StagePill stage={a.stage} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-2 py-5 text-center text-[13px] text-muted-foreground">Every application has a fixed date.</p>
        )}
      </div>
    </section>
  );
}

export default function HomePage() {
  const { me, isOwner } = useMe();
  const [quick, setQuick] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const { data, isLoading, isError, refetch } = useGetDashboard({ query: { queryKey: getGetDashboardQueryKey() } });
  const firstName = (me.member?.name ?? me.userName ?? "").split(" ")[0];

  const leaseTotals = data?.currencyTotals.find((c) => c.currency === data.leaseCurrency);
  const leaseRaised = leaseTotals?.leaseDesignatedReceived ?? 0;
  const pct = data?.leaseGoal ? Math.min(100, (leaseRaised / data.leaseGoal) * 100) : 0;

  return (
    <div>
      <PageHeader eyebrow={isOwner ? "Workspace owner" : "Consultant"} title={`Good to see you${firstName ? `, ${firstName}` : ""}.`} sub="What needs hands on it this week, and how close the expansion funding goal is to funded.">
        <Button variant="outline" onClick={() => setQuick(true)} data-testid="button-add-application"><Plus className="mr-1 h-4 w-4" /> Add application</Button>
        <Button onClick={() => setUploadOpen(true)} data-testid="button-upload-existing"><FileUp className="mr-1 h-4 w-4" /> Upload existing application</Button>
        <Link href="/import" className="inline-flex h-9 items-center rounded-md border border-input px-3 text-sm text-teal hover:bg-accent" data-testid="link-import"><FileSpreadsheet className="mr-1 h-4 w-4" /> Import workbook</Link>
      </PageHeader>

      {isLoading && <RowsSkeleton rows={8} />}
      {isError && <ErrorState onRetry={() => refetch()} />}
      {data && data.totalApplications === 0 && (
        <EmptyState
          title="No applications yet"
          body="Start with one grant, drop in a draft you already have, or bring over the Excel tracker."
          action={<div className="flex flex-wrap justify-center gap-2"><Button onClick={() => setQuick(true)}>Add application</Button><Link href="/import" className="inline-flex h-9 items-center rounded-md border border-input px-3 text-sm text-teal">Import workbook</Link></div>}
        />
      )}
      {data && data.totalApplications > 0 && (
        <div className="space-y-5">
          {/* Money band */}
          <div className="rise grid gap-4 lg:grid-cols-[1.1fr_1.4fr]">
            <section className="relative overflow-hidden rounded-xl bg-teal p-5 text-ivory">
              <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ivory/70">Lease-funding goal</div>
              {data.leaseGoal ? (
                <>
                  <div className="mt-2 flex items-baseline gap-2 font-serif">
                    <span className="text-[38px] leading-none tabular" data-testid="text-lease-raised">{fmtMoney(leaseRaised, data.leaseCurrency)}</span>
                    <span className="text-ivory/75">of {fmtMoney(data.leaseGoal, data.leaseCurrency)}</span>
                  </div>
                  <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-ivory/20" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Lease goal progress">
                    <div className="h-full origin-left rounded-full bg-[#E8C9D5] transition-transform duration-700" style={{ transform: `scaleX(${pct / 100})` }} />
                  </div>
                  <p className="mt-2 text-xs text-ivory/80">{pct.toFixed(1)}% covered by received funds designated toward the lease. Awards aren't counted until money arrives.</p>
                </>
              ) : (
                <p className="mt-3 text-sm text-ivory/85">No goal set yet. {isOwner ? <Link href="/team" className="underline">Set one in Team & settings.</Link> : "The workspace owner can set one in settings."}</p>
              )}
            </section>
            <section className="overflow-x-auto rounded-xl border border-card-border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-2.5 font-medium">Currency</th>
                    <th className="px-4 py-2.5 text-right font-medium">Requested</th>
                    <th className="px-4 py-2.5 text-right font-medium">Awarded</th>
                    <th className="px-4 py-2.5 text-right font-medium">Received</th>
                  </tr>
                </thead>
                <tbody>
                  {data.currencyTotals.map((c) => (
                    <tr key={c.currency} className="border-b border-border/50 last:border-0">
                      <td className="px-4 py-3 font-medium">{c.currency}</td>
                      <td className="px-4 py-3 text-right tabular">{fmtMoney(c.requested, c.currency)}</td>
                      <td className="px-4 py-3 text-right tabular">{fmtMoney(c.awarded, c.currency)}</td>
                      <td className="px-4 py-3 text-right tabular font-medium text-ok">{fmtMoney(c.received, c.currency)}</td>
                    </tr>
                  ))}
                  {!data.currencyTotals.length && <tr><td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">No amounts recorded yet.</td></tr>}
                </tbody>
              </table>
              <div className="flex flex-wrap gap-1.5 border-t border-border/60 px-4 py-2.5">
                {data.stageCounts.map((s) => <Pill key={s.stage}>{humanize(s.stage)} · {s.count}</Pill>)}
                {data.incompleteCount > 0 && <Pill tone="warn">{data.incompleteCount} incomplete</Pill>}
              </div>
            </section>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Queue title="My next" italic="actions" items={data.myNextActions} empty="Nothing assigned to you. Enjoy the wheel." accent="bg-[#E3ECEC] text-teal-deep" />
            <Queue title="Overdue" items={data.overdue} empty="Nothing overdue." accent="bg-[#F6E1DF] text-danger" />
            <Queue title="Due in the next" italic="7 days" items={data.dueNext7Days} empty="A clear week ahead." accent="bg-[#F6EBD6] text-warn" />
            <Queue title="Waiting on reviewers" items={data.waitingOnReviewers} empty="No open review requests." />
            <Queue title="Feedback for" italic="owner" items={data.feedbackForOwner} empty="No feedback waiting." accent="bg-[#F3E7EC] text-rose-deep" />
            <RollingList apps={data.rollingOrUnknown} />
          </div>
          <div className="text-right">
            <Link href="/applications" className="inline-flex items-center text-sm text-teal underline">All applications <ArrowUpRight className="ml-0.5 h-3.5 w-3.5" /></Link>
          </div>
        </div>
      )}
      <QuickAddDialog open={quick} onOpenChange={setQuick} />
      <UploadExistingDialog open={uploadOpen} onOpenChange={setUploadOpen} />
    </div>
  );
}
