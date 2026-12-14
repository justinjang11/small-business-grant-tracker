import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useListReviews, getListReviewsQueryKey } from "@workspace/api-client-react";
import type { ListReviewsParams } from "@workspace/api-client-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader, EmptyState, ErrorState, RowsSkeleton, selectCls } from "@/components/bits";
import { Pill, ReviewPill, REVIEW_LABEL } from "@/components/status";
import { ReviewActions } from "@/components/review-actions";
import { fmtDate } from "@/lib/format";
import { ExternalLink } from "lucide-react";

export default function ReviewsPage() {
  const [tab, setTab] = useState("mine");
  const [status, setStatus] = useState("");
  const params = useMemo<ListReviewsParams>(() => ({ mine: tab === "mine", ...(status ? { status } : {}) }), [tab, status]);
  const { data, isLoading, isError, refetch } = useListReviews(params, { query: { queryKey: getListReviewsQueryKey(params) } });

  return (
    <div>
      <PageHeader eyebrow="Consulting collaboration" title="Review" italic="queue" sub="Structured draft review rounds. Reviewers leave feedback here; the workspace owner resolves or opens a new round." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="bg-muted">
            <TabsTrigger value="mine" data-testid="tab-mine">Assigned to me</TabsTrigger>
            <TabsTrigger value="all" data-testid="tab-all">All reviews</TabsTrigger>
          </TabsList>
        </Tabs>
        <select aria-label="Status" className={`${selectCls} w-[200px]`} value={status} onChange={(e) => setStatus(e.target.value)} data-testid="select-review-status">
          <option value="">All statuses</option>
          {Object.entries(REVIEW_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {isLoading && <RowsSkeleton />}
      {isError && <ErrorState onRetry={() => refetch()} />}
      {data && !data.length && <EmptyState title={tab === "mine" ? "Nothing on your desk" : "No review rounds yet"} body="Review requests appear here when feedback is requested on a draft." />}
      <div className="space-y-3">
        {data?.map((r) => (
          <article key={r.id} className="rounded-xl border border-card-border bg-card p-4" data-testid={`card-review-${r.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <ReviewPill status={r.status} />
                  <span className="text-xs text-muted-foreground">Round {r.roundNumber}</span>
                  {r.targetDocumentChanged && <Pill tone="warn">Draft changed since request</Pill>}
                  {r.afterFunderDeadline && <Pill tone="danger">Due after funder deadline</Pill>}
                </div>
                <Link href={`/applications/${r.applicationId}`} className="mt-1 block font-serif text-[18px] text-teal hover:underline">{r.applicationTitle ?? `Application #${r.applicationId}`}</Link>
                <div className="text-xs text-muted-foreground">{r.funder ?? ""} · Requested by {r.requesterName} for {r.reviewerName}</div>
              </div>
              <div className="text-right text-xs tabular">
                <div className="text-muted-foreground">Return by</div>
                <div className="font-medium">{fmtDate(r.dueDate)}</div>
              </div>
            </div>
            <p className="mt-3 whitespace-pre-wrap rounded-lg bg-background px-3 py-2 text-[13.5px]">{r.requestNote}</p>
            {r.responseNote && <p className="mt-2 whitespace-pre-wrap border-l-2 border-rose pl-3 text-[13.5px]"><span className="font-medium">{r.reviewerName}:</span> {r.responseNote}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Link href={`/applications/${r.applicationId}`} className="text-sm text-teal underline">Open record</Link>
              {r.targetDocumentUrl && (
                <a href={r.targetDocumentUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-teal underline">
                  Open draft{r.documentTitle && `: ${r.documentTitle}`} <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            <div className="mt-3"><ReviewActions review={r} /></div>
          </article>
        ))}
      </div>
    </div>
  );
}
