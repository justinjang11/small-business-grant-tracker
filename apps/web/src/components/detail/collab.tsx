import { useState } from "react";
import {
  useCreateReviewRequest, useCreateComment, useUpdateComment, useListMembers, getListMembersQueryKey,
  useListLibraryItems, getListLibraryItemsQueryKey, useAttachLibraryItem, useDetachLibraryItem,
} from "@workspace/api-client-react";
import type { CommentItem } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Section, EmptyState, Field, selectCls } from "@/components/bits";
import { Pill, ReviewPill } from "@/components/status";
import { ReviewActions } from "@/components/review-actions";
import { useDetail } from "@/components/detail/ctx";
import { useToast } from "@/hooks/use-toast";
import { useMe, useRefreshApp } from "@/lib/workspace";
import { errMsg, fmtAgo, fmtDate, fmtDateTime, humanize, initials, parseDate, storageUrl, uid } from "@/lib/format";
import { AlertTriangle, ExternalLink, Lock, MessageSquarePlus, Pin } from "lucide-react";

export function RequestReviewDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { app } = useDetail();
  const { member } = useMe();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const create = useCreateReviewRequest();
  const { data: members } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const reviewers = members?.filter((m) => m.status === "active" && m.id !== member?.id) ?? [];
  const draft = app.documents.find((d) => d.isWorkingDraft);
  const [reviewer, setReviewer] = useState("");
  const [note, setNote] = useState("");
  const [due, setDue] = useState("");
  const [doc, setDoc] = useState(draft ? String(draft.id) : "");
  const deadline = app.deadlineType === "fixed" ? parseDate(app.deadlineDate) : null;
  const late = !!(deadline && due && parseDate(due)! > deadline);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-ivory">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-normal text-teal">Request review</DialogTitle>
          <DialogDescription>Ask a consulting teammate for feedback on a specific document.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Reviewer *">
            <select className={selectCls} value={reviewer} onChange={(e) => setReviewer(e.target.value)} data-testid="select-reviewer">
              <option value="">Choose a teammate…</option>
              {reviewers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            {!reviewers.length && <p className="text-xs text-muted-foreground">No other active members yet. Invite consultants from Team & settings.</p>}
          </Field>
          <Field label="What feedback do you need? *">
            <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Check the budget narrative against the financial model; is the lease-deposit ask justified?" data-testid="input-review-request-note" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Return by"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
            <Field label="Document">
              <select className={selectCls} value={doc} onChange={(e) => setDoc(e.target.value)}>
                <option value="">No specific document</option>
                {app.documents.map((d) => <option key={d.id} value={d.id}>{d.title}{d.isWorkingDraft ? " (working draft)" : ""}</option>)}
              </select>
            </Field>
          </div>
          {late && <p className="flex items-center gap-1 text-xs text-warn"><AlertTriangle className="h-3.5 w-3.5" /> Return date is after the funder deadline ({fmtDate(app.deadlineDate)}).</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={!reviewer || !note.trim() || create.isPending}
            onClick={() => create.mutate(
              { id: app.id, data: { reviewerId: Number(reviewer), requestNote: note.trim(), dueDate: due || null, documentId: doc ? Number(doc) : null, clientRequestId: uid() } },
              { onSuccess: () => { refresh(app.id); toast({ title: "Review requested" }); onOpenChange(false); setNote(""); setDue(""); setReviewer(""); }, onError: (e) => toast({ title: "Couldn't request review", description: errMsg(e), variant: "destructive" }) },
            )}
            data-testid="button-submit-review-request"
          >{create.isPending ? "Sending…" : "Request review"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReviewsSection({ onRequest }: { onRequest: () => void }) {
  const { app } = useDetail();
  const rounds = [...app.reviews].sort((a, b) => b.roundNumber - a.roundNumber);
  return (
    <Section id="reviews" title="Consultant" italic="reviews" description="Structured feedback rounds from assigned reviewers." action={<Button size="sm" onClick={onRequest} data-testid="button-request-review">Request review</Button>}>
      {!rounds.length && <EmptyState compact title="No review rounds yet" body="When a draft is ready for another set of eyes, request a review." />}
      <ol className="space-y-3">
        {rounds.map((r) => (
          <li key={r.id} className="rounded-lg border border-border bg-background p-3" data-testid={`card-review-round-${r.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-serif text-[15px] italic text-teal">Round {r.roundNumber}</span>
                <ReviewPill status={r.status} />
                {r.targetDocumentChanged && <Pill tone="warn">Draft changed since request</Pill>}
                {r.afterFunderDeadline && <Pill tone="danger">Due after funder deadline</Pill>}
              </div>
              <span className="text-xs tabular text-muted-foreground">Return by {fmtDate(r.dueDate)}</span>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">{r.requesterName} asked {r.reviewerName} · {fmtAgo(r.createdAt)}{r.documentTitle && <> · on <span className="break-all">{r.documentTitle}</span></>}
              {r.targetDocumentUrl && <a href={r.targetDocumentUrl} target="_blank" rel="noreferrer" className="ml-1 inline-flex items-center gap-0.5 text-teal underline">open <ExternalLink className="h-3 w-3" /></a>}
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm">{r.requestNote}</p>
            {r.responseNote && <p className="mt-2 whitespace-pre-wrap border-l-2 border-rose pl-3 text-sm"><span className="font-medium">{r.reviewerName}</span> <span className="text-xs text-muted-foreground">{fmtAgo(r.respondedAt)}</span><br />{r.responseNote}</p>}
            <div className="mt-2.5"><ReviewActions review={r} onRequestNewRound={onRequest} /></div>
          </li>
        ))}
      </ol>
    </Section>
  );
}

function CommentBlock({ c, replies }: { c: CommentItem; replies: CommentItem[] }) {
  const { app } = useDetail();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const create = useCreateComment();
  const update = useUpdateComment();
  const { data: members } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const [reply, setReply] = useState("");
  const [replyOpen, setReplyOpen] = useState(false);
  const done = () => refresh(app.id);
  return (
    <li className="rounded-lg border border-border bg-background p-3" data-testid={`comment-${c.id}`}>
      <div className="flex gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal/90 text-[11px] font-semibold text-ivory">{initials(c.authorName)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-sm font-medium">{c.authorName}</span>
            <span className="text-muted-foreground">{c.authorRole === "owner" ? "Owner" : "Consultant"} · {fmtDateTime(c.createdAt)}</span>
            {c.isQuestion && (c.resolved ? <Pill tone="ok">Resolved question</Pill> : <Pill tone="rose">Open question</Pill>)}
            {c.isQuestion && c.assignedToName && <Pill tone="teal">For {c.assignedToName}</Pill>}
          </div>
          <p className="mt-1 whitespace-pre-wrap text-sm">{c.body}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
            <button className="font-medium text-teal underline" onClick={() => setReplyOpen((o) => !o)}>Reply</button>
            {c.isQuestion && <button className="font-medium text-teal underline" onClick={() => update.mutate({ id: c.id, data: { resolved: !c.resolved } }, { onSuccess: done })}>{c.resolved ? "Reopen" : "Mark resolved"}</button>}
            {c.isQuestion && !c.resolved && (
              <select aria-label="Assign question" className={`${selectCls} h-7 w-[150px] text-xs`} value={c.assignedToId ?? ""} onChange={(e) => update.mutate({ id: c.id, data: { assignedToId: e.target.value ? Number(e.target.value) : null } }, { onSuccess: done })}>
                <option value="">Unassigned</option>
                {members?.filter((m) => m.status === "active").map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
          </div>
          {replies.length > 0 && (
            <ul className="mt-2.5 space-y-2 border-l-2 border-border pl-3">
              {replies.map((r) => (
                <li key={r.id} className="text-sm"><span className="font-medium">{r.authorName}</span> <span className="text-xs text-muted-foreground">{fmtAgo(r.createdAt)}</span><p className="whitespace-pre-wrap">{r.body}</p></li>
              ))}
            </ul>
          )}
          {replyOpen && (
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!reply.trim()) return; create.mutate({ id: app.id, data: { body: reply.trim(), parentId: c.id, clientRequestId: uid() } }, { onSuccess: () => { setReply(""); setReplyOpen(false); done(); }, onError: (er) => toast({ title: "Couldn't reply", description: errMsg(er), variant: "destructive" }) }); }}>
              <Input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write a reply" autoFocus />
              <Button type="submit" size="sm" disabled={create.isPending}>Send</Button>
            </form>
          )}
        </div>
      </div>
    </li>
  );
}

export function Discussion() {
  const { app } = useDetail();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const create = useCreateComment();
  const { data: members } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const [body, setBody] = useState("");
  const [isQ, setIsQ] = useState(false);
  const [assignee, setAssignee] = useState("");
  const top = app.comments.filter((c) => !c.parentId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const repliesOf = (id: number) => app.comments.filter((c) => c.parentId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const openQs = app.comments.filter((c) => c.isQuestion && !c.resolved).length;

  return (
    <Section title="Questions &" italic="discussion" description={openQs ? `${openQs} open question${openQs > 1 ? "s" : ""}` : undefined}>
      {!top.length && <EmptyState compact title="Quiet so far" body="Ask a question or leave context for the team." />}
      <ul className="space-y-2.5">{top.map((c) => <CommentBlock key={c.id} c={c} replies={repliesOf(c.id)} />)}</ul>
      <form className="mt-4 space-y-2 border-t border-border pt-4" onSubmit={(e) => {
        e.preventDefault();
        if (!body.trim()) return;
        create.mutate({ id: app.id, data: { body: body.trim(), isQuestion: isQ, assignedToId: isQ && assignee ? Number(assignee) : null, clientRequestId: uid() } }, {
          onSuccess: () => { setBody(""); setIsQ(false); setAssignee(""); refresh(app.id); },
          onError: (er) => toast({ title: "Couldn't post", description: errMsg(er), variant: "destructive" }),
        });
      }}>
        <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add to the thread" data-testid="input-comment" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#2C5B61]" checked={isQ} onChange={(e) => setIsQ(e.target.checked)} /> This is a question</label>
            {isQ && (
              <select aria-label="Ask" className={`${selectCls} h-8 w-[170px]`} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                <option value="">Anyone</option>
                {members?.filter((m) => m.status === "active").map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
          </div>
          <Button type="submit" size="sm" variant="outline" disabled={create.isPending || !body.trim()} data-testid="button-post-comment"><MessageSquarePlus className="mr-1 h-3.5 w-3.5" /> Post</Button>
        </div>
      </form>
    </Section>
  );
}

export function LibraryAttachments() {
  const { app } = useDetail();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const attach = useAttachLibraryItem();
  const detach = useDetachLibraryItem();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState(false);
  const params = { includeArchived: false };
  const lib = useListLibraryItems(params, { query: { queryKey: getListLibraryItemsQueryKey(params), enabled: open } });
  const attachedIds = new Set(app.libraryAttachments.map((a) => a.libraryItemId));

  return (
    <Section title="From the" italic="library" action={<Button size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="button-attach-library">Attach from library</Button>}>
      {!app.libraryAttachments.length && <p className="text-sm text-muted-foreground">No shared materials attached.</p>}
      <ul className="divide-y divide-border/50">
        {app.libraryAttachments.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                {a.isPinnedToSubmission && <Pin className="h-3.5 w-3.5 text-rose" aria-label="Pinned to submission" />}
                <span className="break-all">{a.title}</span>
                <span className="text-xs text-muted-foreground">v{a.versionNumber}</span>
                {a.visibility === "owner_only" && <Pill tone="rose" icon={<Lock className="h-3 w-3" />}>Owner only</Pill>}
              </div>
              <div className="text-xs text-muted-foreground">{humanize(a.category)}{a.fileName && <> · <span className="break-all">{a.fileName}</span></>}</div>
            </div>
            <div className="flex gap-1">
              {a.restricted ? <span className="text-xs text-muted-foreground">Restricted</span> : <>
                {a.objectPath && <a href={storageUrl(a.objectPath)!} className="text-xs text-teal underline">Download</a>}
                {a.webUrl && <a href={a.webUrl} target="_blank" rel="noreferrer" className="text-xs text-teal underline">Open</a>}
              </>}
              <Button size="sm" variant="ghost" onClick={() => detach.mutate({ id: app.id, attachmentId: a.id }, { onSuccess: () => refresh(app.id) })}>Detach</Button>
            </div>
          </li>
        ))}
      </ul>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg bg-ivory">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal text-teal">Attach from library</DialogTitle>
            <DialogDescription>Reuse the financial model, budget, bio or photos.</DialogDescription>
          </DialogHeader>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#2C5B61]" checked={pin} onChange={(e) => setPin(e.target.checked)} /> Pin the current version to this submission</label>
          <ul className="max-h-[340px] divide-y divide-border/50 overflow-y-auto rounded-md border border-border bg-card">
            {lib.isLoading && <li className="p-3 text-sm text-muted-foreground">Loading…</li>}
            {lib.data?.length === 0 && <li className="p-3 text-sm text-muted-foreground">The library is empty.</li>}
            {lib.data?.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0"><div className="truncate text-sm font-medium">{i.title}</div><div className="text-xs text-muted-foreground">{humanize(i.category)} · v{i.currentVersionNumber}</div></div>
                <Button size="sm" variant="outline" disabled={attachedIds.has(i.id) || attach.isPending}
                  onClick={() => attach.mutate({ id: app.id, data: { libraryItemId: i.id, pinCurrentVersion: pin } }, { onSuccess: () => { refresh(app.id); toast({ title: `Attached ${i.title}` }); }, onError: (e) => toast({ title: "Couldn't attach", description: errMsg(e), variant: "destructive" }) })}>
                  {attachedIds.has(i.id) ? "Attached" : "Attach"}
                </Button>
              </li>
            ))}
          </ul>
          <DialogFooter><Button variant="ghost" onClick={() => setOpen(false)}>Done</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

export function ImportedDetails() {
  const { app } = useDetail();
  const entries = Object.entries(app.importedDetails ?? {});
  if (!entries.length) return null;
  return (
    <Section title="Imported" italic="details" description="Extra columns carried over from the Excel tracker.">
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {entries.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{k}</dt><dd className="break-words text-sm">{v || "—"}</dd></div>)}
      </dl>
    </Section>
  );
}

export function ActivityTimeline() {
  const { app } = useDetail();
  const items = [...app.activity].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <Section title="Activity">
      {!items.length && <p className="text-sm text-muted-foreground">No activity recorded.</p>}
      <ol className="relative space-y-3 border-l border-border pl-4">
        {items.map((a) => (
          <li key={a.id} className="relative">
            <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-mist" aria-hidden />
            <div className="text-sm"><span className="font-medium">{a.actorName}</span> {a.summary}</div>
            {a.fieldName && (a.previousValue !== undefined || a.newValue !== undefined) && (
              <div className="mt-0.5 break-words text-xs">
                <span className="text-muted-foreground">{humanize(a.fieldName)}: </span>
                <span className="text-danger line-through decoration-1">{a.previousValue ?? "empty"}</span>
                <span className="mx-1 text-muted-foreground">→</span>
                <span className="text-ok">{a.newValue ?? "empty"}</span>
              </div>
            )}
            {a.reason && <div className="text-xs italic text-muted-foreground">Reason: {a.reason}</div>}
            <div className="text-[11px] text-muted-foreground">{fmtDateTime(a.createdAt)}</div>
          </li>
        ))}
      </ol>
    </Section>
  );
}
