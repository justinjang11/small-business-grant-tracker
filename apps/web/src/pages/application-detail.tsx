import { useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetApplication, getGetApplicationQueryKey, useRecordSubmission, useArchiveApplication,
  useListMembers, getListMembersQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErrorState, RowsSkeleton, Field, selectCls, EmptyState } from "@/components/bits";
import { Pill, StagePill, PriorityPill, STAGES } from "@/components/status";
import { DetailProvider, useDetail } from "@/components/detail/ctx";
import { GrantFacts, FitSection, TeamNotes, DeadlineSection, MoneySection } from "@/components/detail/fields";
import { Checkpoints } from "@/components/detail/checkpoints";
import { Documents } from "@/components/detail/documents";
import { ReviewsSection, RequestReviewDialog, Discussion, LibraryAttachments, ImportedDetails, ActivityTimeline } from "@/components/detail/collab";
import { useToast } from "@/hooks/use-toast";
import { useMe, useRefreshApp } from "@/lib/workspace";
import { errMsg, fmtAgo, fmtDate, fmtMoney, humanize, numOrNull, strOrNull } from "@/lib/format";
import { AlertTriangle, ArchiveRestore, Archive, ChevronLeft, Pencil } from "lucide-react";

function ConflictBanner() {
  const { conflict, resolveConflict } = useDetail();
  if (!conflict) return null;
  const l = conflict.latest;
  return (
    <div role="alert" className="mb-5 rounded-xl border border-[#E5CFA3] bg-[#F6EBD6] p-4">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-warn">Someone else saved this record while you were editing.</p>
          <p className="mt-1 text-sm">Latest server version (v{l.version}, {fmtAgo(l.updatedAt)}): <strong>{l.title}</strong> · {humanize(l.stage)} · {humanize(l.priority)} priority · deadline {l.deadlineType === "fixed" ? fmtDate(l.deadlineDate) : humanize(l.deadlineType)} · requested {fmtMoney(l.amountRequested, l.currency)}</p>
          <p className="mt-1 text-xs text-muted-foreground">Your unsaved change: {Object.keys(conflict.pending).map(humanize).join(", ")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => resolveConflict("discard")} data-testid="button-conflict-load-latest">Load latest, drop my change</Button>
            <Button size="sm" onClick={() => resolveConflict("overwrite")} data-testid="button-conflict-overwrite">Overwrite with my change</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SubmissionDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { app } = useDetail();
  const qc = useQueryClient();
  const refresh = useRefreshApp();
  const { toast } = useToast();
  const rec = useRecordSubmission();
  const finalDoc = app.documents.find((d) => d.isFinalVersion);
  const [f, setF] = useState({ submittedAt: new Date().toISOString().slice(0, 10), confirmationNumber: "", receiptUrl: "", amountRequested: app.amountRequested?.toString() ?? "", followUpDate: "", followUpNote: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-ivory">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-normal text-teal">Record <em>submission</em></DialogTitle>
          <DialogDescription>Moves the application to Submitted and freezes the final version as the submitted copy.</DialogDescription>
        </DialogHeader>
        {finalDoc ? <p className="rounded-md bg-[#F3E7EC] px-3 py-2 text-xs text-rose-deep">Final version: <span className="break-all font-medium">{finalDoc.title}</span>{finalDoc.updatedSinceReview && " — updated since review; reconfirm first if needed."}</p>
          : <p className="rounded-md bg-[#F6EBD6] px-3 py-2 text-xs text-warn">No document is marked final. You can still record the submission.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Submitted on *"><Input type="date" value={f.submittedAt} onChange={set("submittedAt")} /></Field>
          <Field label="Confirmation #"><Input value={f.confirmationNumber} onChange={set("confirmationNumber")} /></Field>
          <Field label="Receipt URL" className="sm:col-span-2"><Input value={f.receiptUrl} onChange={set("receiptUrl")} placeholder="https://" /></Field>
          <Field label={`Amount requested (${app.currency})`}><Input inputMode="decimal" className="text-right tabular" value={f.amountRequested} onChange={set("amountRequested")} placeholder="Unknown" /></Field>
          <Field label="Follow-up date"><Input type="date" value={f.followUpDate} onChange={set("followUpDate")} /></Field>
          <Field label="Follow-up note" className="sm:col-span-2"><Textarea rows={2} value={f.followUpNote} onChange={set("followUpNote")} /></Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!f.submittedAt || rec.isPending} onClick={() => rec.mutate(
            { id: app.id, data: { submittedAt: f.submittedAt, confirmationNumber: strOrNull(f.confirmationNumber), receiptUrl: strOrNull(f.receiptUrl), amountRequested: numOrNull(f.amountRequested), followUpDate: strOrNull(f.followUpDate), followUpNote: strOrNull(f.followUpNote) } },
            { onSuccess: (a) => { qc.setQueryData(getGetApplicationQueryKey(app.id), a); refresh(app.id); toast({ title: "Submission recorded" }); onOpenChange(false); }, onError: (e) => toast({ title: "Couldn't record submission", description: errMsg(e), variant: "destructive" }) },
          )} data-testid="button-confirm-submission">{rec.isPending ? "Saving…" : "Record submission"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Header({ onSubmission, onRequestReview }: { onSubmission: () => void; onRequestReview: () => void }) {
  const { app, save, saving } = useDetail();
  const { isOwner } = useMe();
  const qc = useQueryClient();
  const refresh = useRefreshApp();
  const { toast } = useToast();
  const archive = useArchiveApplication();
  const { data: members } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const [pendingStage, setPendingStage] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [editTitle, setEditTitle] = useState(false);
  const [title, setTitle] = useState(app.title);
  const [funder, setFunder] = useState(app.funder ?? "");

  return (
    <div className="rise mb-6 border-b border-border/70 pb-5">
      <Link href="/applications" className="mb-2 inline-flex items-center text-xs text-teal underline"><ChevronLeft className="h-3.5 w-3.5" /> Applications</Link>
      {app.isArchived && <div className="mb-3 rounded-md bg-muted px-3 py-2 text-sm">This application is archived. {isOwner && "Restore it to edit freely."}</div>}
      {app.isIncomplete && <div className="mb-3 rounded-md border border-[#E5CFA3] bg-[#F6EBD6] px-3 py-2 text-sm text-warn">Incomplete record: {!app.funder && "add a funder"}{!app.funder && app.deadlineType === "fixed" && !app.deadlineDate && " and "}{app.deadlineType === "fixed" && !app.deadlineDate && "set a deadline date"}{app.funder && !(app.deadlineType === "fixed" && !app.deadlineDate) && "check funder and deadline"}.</div>}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          {!editTitle ? (
            <>
              <h1 className="break-words text-[28px] leading-tight md:text-[34px]" data-testid="text-application-title">{app.title}
                <button className="ml-2 align-middle text-mist hover:text-teal" aria-label="Edit title and funder" onClick={() => { setTitle(app.title); setFunder(app.funder ?? ""); setEditTitle(true); }}><Pencil className="inline h-4 w-4" /></button>
              </h1>
              <p className="mt-1 font-serif text-[16px] italic text-foreground/75">{app.funder ?? "Funder not set"}{app.programName && ` · ${app.programName}`}</p>
            </>
          ) : (
            <div className="grid max-w-xl gap-2">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Title" className="text-lg" />
              <Input value={funder} onChange={(e) => setFunder(e.target.value)} aria-label="Funder" placeholder="Funder" />
              <div className="flex gap-2"><Button size="sm" disabled={!title.trim() || saving} onClick={async () => { if (await save({ title: title.trim(), funder: strOrNull(funder) }, "Saved")) setEditTitle(false); }}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEditTitle(false)}>Cancel</Button></div>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <StagePill stage={app.stage} /><PriorityPill priority={app.priority} />
            {app.submittedAt && <Pill tone="rose">Submitted {fmtDate(app.submittedAt)}</Pill>}
            <span className="text-xs text-muted-foreground">v{app.version} · updated {fmtAgo(app.updatedAt)}{app.createdByName && ` · added by ${app.createdByName}`}</span>
          </div>
        </div>
        <div className="flex flex-col gap-2 lg:items-end">
          <div className="flex flex-wrap gap-2">
            <Button onClick={onRequestReview} data-testid="button-header-request-review">Request review</Button>
            {isOwner && <Button variant="outline" onClick={onSubmission}>Record submission</Button>}
            {isOwner && (
              <Button variant="ghost" disabled={archive.isPending} onClick={() => archive.mutate({ id: app.id, data: { archived: !app.isArchived } }, {
                onSuccess: (a) => { qc.setQueryData(getGetApplicationQueryKey(app.id), a); refresh(app.id); toast({ title: a.isArchived ? "Archived" : "Restored" }); },
                onError: (e) => toast({ title: "Couldn't change archive state", description: errMsg(e), variant: "destructive" }),
              })} data-testid="button-archive">
                {app.isArchived ? <><ArchiveRestore className="mr-1 h-4 w-4" /> Restore</> : <><Archive className="mr-1 h-4 w-4" /> Archive</>}
              </Button>
            )}
          </div>
          <div className="grid w-full grid-cols-3 gap-2 lg:w-[460px]">
            <label className="text-[11px] text-muted-foreground">Stage
              <select className={selectCls} value={app.stage} onChange={(e) => { setPendingStage(e.target.value); setReason(""); }} data-testid="select-stage">
                {STAGES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
              </select>
            </label>
            <label className="text-[11px] text-muted-foreground">Priority
              <select className={selectCls} value={app.priority} onChange={(e) => save({ priority: e.target.value as typeof app.priority }, "Priority updated")} data-testid="select-priority">
                <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
              </select>
            </label>
            <label className="text-[11px] text-muted-foreground">Lead
              <select className={selectCls} value={app.leadMemberId ?? ""} onChange={(e) => save({ leadMemberId: e.target.value ? Number(e.target.value) : null }, "Lead updated")}>
                <option value="">Unassigned</option>
                {members?.filter((m) => m.status === "active" || m.id === app.leadMemberId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
          </div>
          {pendingStage && pendingStage !== app.stage && (
            <div className="w-full rounded-lg border border-border bg-card p-3 lg:w-[460px]">
              <p className="text-sm">Move to <strong>{humanize(pendingStage)}</strong>?</p>
              <Input className="mt-2" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Correction reason (optional)" aria-label="Correction reason" data-testid="input-stage-reason" />
              <div className="mt-2 flex gap-2">
                <Button size="sm" disabled={saving} onClick={async () => { if (await save({ stage: pendingStage as typeof app.stage, correctionReason: strOrNull(reason) }, "Stage updated")) setPendingStage(null); }} data-testid="button-confirm-stage">Change stage</Button>
                <Button size="sm" variant="ghost" onClick={() => setPendingStage(null)}>Cancel</Button>
              </div>
            </div>
          )}
        </div>
      </div>
      <NextAction />
    </div>
  );
}

function NextAction() {
  const { app, save, saving } = useDetail();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(app.nextAction ?? "");
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-[#E3ECEC]/70 px-3 py-2 text-sm">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-teal">Next action</span>
      {!edit ? (
        <>
          <span className="min-w-0 flex-1 break-words">{app.nextAction ?? <span className="text-muted-foreground">None set</span>}</span>
          <button className="text-xs text-teal underline" onClick={() => { setV(app.nextAction ?? ""); setEdit(true); }}>Edit</button>
        </>
      ) : (
        <form className="flex min-w-0 flex-1 gap-2" onSubmit={async (e) => { e.preventDefault(); if (await save({ nextAction: strOrNull(v) }, "Next action saved")) setEdit(false); }}>
          <Input autoFocus value={v} onChange={(e) => setV(e.target.value)} className="h-8 bg-card" aria-label="Next action" />
          <Button size="sm" type="submit" disabled={saving}>Save</Button>
        </form>
      )}
    </div>
  );
}

export default function ApplicationDetailPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const search = useSearch();
  const fromUpload = new URLSearchParams(search).get("review") === "1";
  const { data: app, isLoading, isError, error, refetch } = useGetApplication(id, { query: { enabled: !!id, queryKey: getGetApplicationQueryKey(id) } });
  const [subOpen, setSubOpen] = useState(false);
  const [revOpen, setRevOpen] = useState(false);

  if (isLoading) return <RowsSkeleton rows={10} />;
  if (isError) {
    const status = (error as { status?: number } | null)?.status;
    if (status === 404) return <EmptyState title="Application not found" body="It may have been removed, or the link is wrong." action={<Link href="/applications" className="text-teal underline">Back to applications</Link>} />;
    return <ErrorState message={errMsg(error)} onRetry={() => refetch()} />;
  }
  if (!app) return null;

  return (
    <DetailProvider app={app}>
      <ConflictBanner />
      <Header onSubmission={() => setSubOpen(true)} onRequestReview={() => setRevOpen(true)} />
      {fromUpload && !app.reviews.length && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFC6D1] bg-[#F3E7EC] px-4 py-3">
          <p className="text-sm text-rose-deep">Your draft is in. Ready for reviewer feedback?</p>
          <Button size="sm" onClick={() => setRevOpen(true)}>Request review</Button>
        </div>
      )}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Documents autoFocusDraft={fromUpload} />
          <ReviewsSection onRequest={() => setRevOpen(true)} />
          <Checkpoints />
          <Discussion />
        </div>
        <div className="space-y-5">
          <DeadlineSection />
          <MoneySection onRecordSubmission={() => setSubOpen(true)} />
          <FitSection />
          <GrantFacts />
          <TeamNotes />
          <LibraryAttachments />
          <ImportedDetails />
          <ActivityTimeline />
        </div>
      </div>
      <SubmissionDialog open={subOpen} onOpenChange={setSubOpen} />
      <RequestReviewDialog open={revOpen} onOpenChange={setRevOpen} />
    </DetailProvider>
  );
}
