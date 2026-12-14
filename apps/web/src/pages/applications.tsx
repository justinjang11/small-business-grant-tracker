import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useListApplications, getListApplicationsQueryKey, useListMembers, getListMembersQueryKey } from "@workspace/api-client-react";
import type { ListApplicationsParams } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, EmptyState, ErrorState, RowsSkeleton, selectCls } from "@/components/bits";
import { Pill, PriorityPill, StagePill, STAGES, REVIEW_LABEL } from "@/components/status";
import { QuickAddDialog, UploadExistingDialog } from "@/components/app-dialogs";
import { fmtDate, fmtMoney, humanize, parseDate } from "@/lib/format";
import { FileUp, Plus, Search } from "lucide-react";

export default function ApplicationsPage() {
  const [search, setSearch] = useState("");
  const [stage, setStage] = useState("");
  const [priority, setPriority] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [reviewState, setReviewState] = useState("");
  const [deadlineType, setDeadlineType] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [sortBy, setSortBy] = useState<"next_deadline" | "updated_at">("next_deadline");
  const [quick, setQuick] = useState(false);
  const [up, setUp] = useState(false);

  const params = useMemo<ListApplicationsParams>(() => {
    const p: ListApplicationsParams = { sortBy, includeArchived };
    if (search.trim()) p.search = search.trim();
    if (stage) p.stage = stage;
    if (priority) p.priority = priority;
    if (ownerId) p.ownerId = Number(ownerId);
    if (reviewState) p.reviewState = reviewState;
    if (deadlineType) p.deadlineType = deadlineType;
    return p;
  }, [search, stage, priority, ownerId, reviewState, deadlineType, includeArchived, sortBy]);

  const { data, isLoading, isError, refetch } = useListApplications(params, { query: { queryKey: getListApplicationsQueryKey(params) } });
  const { data: members } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return (
    <div>
      <PageHeader eyebrow="Grant register" title="Applications" sub={data ? `${data.length} shown` : undefined}>
        <Button variant="outline" onClick={() => setQuick(true)} data-testid="button-quick-add"><Plus className="mr-1 h-4 w-4" /> Quick add</Button>
        <Button onClick={() => setUp(true)} data-testid="button-upload-existing"><FileUp className="mr-1 h-4 w-4" /> Upload existing application</Button>
      </PageHeader>

      <div className="mb-4 grid gap-2 rounded-xl border border-card-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-[2fr_repeat(5,1fr)_auto]">
        <label className="relative">
          <span className="sr-only">Search</span>
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, funder, program" className="pl-8" data-testid="input-search" />
        </label>
        <select aria-label="Stage" className={selectCls} value={stage} onChange={(e) => setStage(e.target.value)} data-testid="select-stage">
          <option value="">All stages</option>
          {STAGES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </select>
        <select aria-label="Priority" className={selectCls} value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">Any priority</option>
          <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
        </select>
        <select aria-label="Owner" className={selectCls} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
          <option value="">Any lead</option>
          {members?.filter((m) => m.status === "active").map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select aria-label="Review state" className={selectCls} value={reviewState} onChange={(e) => setReviewState(e.target.value)}>
          <option value="">Any review state</option>
          <option value="none">No review</option>
          {Object.entries(REVIEW_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select aria-label="Deadline type" className={selectCls} value={deadlineType} onChange={(e) => setDeadlineType(e.target.value)}>
          <option value="">Any deadline</option>
          <option value="fixed">Fixed</option><option value="rolling">Rolling</option><option value="unknown">Unknown</option>
        </select>
        <div className="flex items-center gap-3">
          <select aria-label="Sort" className={selectCls} value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} data-testid="select-sort">
            <option value="next_deadline">Next deadline</option>
            <option value="updated_at">Last update</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-[13px] text-muted-foreground sm:col-span-2 lg:col-span-7">
          <input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} className="h-4 w-4 accent-[#2C5B61]" data-testid="checkbox-archived" />
          Include archived
        </label>
      </div>

      {isLoading && <RowsSkeleton rows={8} />}
      {isError && <ErrorState onRetry={() => refetch()} />}
      {data && data.length === 0 && <EmptyState title="No applications match" body="Loosen a filter or add a new grant." action={<Button onClick={() => setQuick(true)}>Quick add</Button>} />}
      {data && data.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-card-border bg-card">
          <table className="w-full min-w-[880px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-2.5 font-medium">Application</th>
                <th className="px-3 py-2.5 font-medium">Stage</th>
                <th className="px-3 py-2.5 font-medium">Deadline</th>
                <th className="px-3 py-2.5 font-medium">Lead · next action</th>
                <th className="px-3 py-2.5 font-medium">Review</th>
                <th className="px-4 py-2.5 text-right font-medium">Requested</th>
              </tr>
            </thead>
            <tbody>
              {data.map((a) => {
                const d = parseDate(a.deadlineDate);
                const overdue = a.deadlineType === "fixed" && d && d < today && ["considering", "preparing"].includes(a.stage);
                return (
                  <tr key={a.id} className="border-b border-border/50 align-top last:border-0 hover:bg-muted/40" data-testid={`row-application-${a.id}`}>
                    <td className="max-w-[320px] px-4 py-3">
                      <Link href={`/applications/${a.id}`} className="font-medium text-teal hover:underline">{a.title}</Link>
                      <div className="truncate text-xs text-muted-foreground">{a.funder ?? "Funder not set"}{a.cycleYear && ` · ${a.cycleYear}`}</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <PriorityPill priority={a.priority} />
                        {a.isIncomplete && <Pill tone="warn">Incomplete</Pill>}
                        {a.isArchived && <Pill>Archived</Pill>}
                      </div>
                    </td>
                    <td className="px-3 py-3"><StagePill stage={a.stage} /></td>
                    <td className="px-3 py-3 tabular">
                      {a.deadlineType === "fixed" ? (
                        <>
                          <div className={overdue ? "font-medium text-danger" : ""}>{fmtDate(a.deadlineDate)}</div>
                          {a.deadlineTime && <div className="text-xs text-muted-foreground">{a.deadlineTime} {a.deadlineTimezone ?? ""}</div>}
                          {overdue && <Pill tone="danger" className="mt-1">Overdue</Pill>}
                          {a.deadlineTimezoneMissing && <Pill tone="warn" className="mt-1">No timezone</Pill>}
                        </>
                      ) : (
                        <Pill tone={a.deadlineType === "rolling" ? "teal" : "warn"}>{a.deadlineType === "rolling" ? "Rolling" : "Unknown"}</Pill>
                      )}
                    </td>
                    <td className="max-w-[260px] px-3 py-3">
                      <div className="text-[13px]">{a.leadMemberName ?? "Unassigned"}</div>
                      {a.nextAction && <div className="line-clamp-2 text-xs text-muted-foreground">{a.nextAction}{a.nextActionAssigneeName && ` (${a.nextActionAssigneeName})`}</div>}
                      {a.nextCheckpointDate && <div className="text-xs text-muted-foreground tabular">Checkpoint {fmtDate(a.nextCheckpointDate, "MMM d")}</div>}
                    </td>
                    <td className="px-3 py-3">{a.reviewState ? <Pill tone="teal">{REVIEW_LABEL[a.reviewState] ?? humanize(a.reviewState)}</Pill> : <span className="text-xs text-muted-foreground">—</span>}</td>
                    <td className="px-4 py-3 text-right tabular">{fmtMoney(a.amountRequested, a.currency)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <QuickAddDialog open={quick} onOpenChange={setQuick} />
      <UploadExistingDialog open={up} onOpenChange={setUp} />
    </div>
  );
}
