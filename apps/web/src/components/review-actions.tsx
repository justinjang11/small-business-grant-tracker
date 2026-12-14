import { useState } from "react";
import { useUpdateReview, useListMembers, getListMembersQueryKey } from "@workspace/api-client-react";
import type { ReviewRound, ReviewUpdateInput } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useMe, useRefreshApp } from "@/lib/workspace";
import { errMsg } from "@/lib/format";
import { selectCls } from "@/components/bits";

export function ReviewActions({ review, onRequestNewRound }: { review: ReviewRound; onRequestNewRound?: () => void }) {
  const { member, isOwner } = useMe();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const update = useUpdateReview();
  const { data: members } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const [note, setNote] = useState(review.responseNote ?? "");
  const [noteOpen, setNoteOpen] = useState(false);
  const [reassign, setReassign] = useState(false);
  const isReviewer = member?.id === review.reviewerId;
  const open = !["resolved", "cancelled"].includes(review.status);

  const send = (data: ReviewUpdateInput, msg: string) =>
    update.mutate(
      { id: review.id, data },
      {
        onSuccess: () => {
          refresh(review.applicationId);
          toast({ title: msg });
          setNoteOpen(false);
          setReassign(false);
        },
        onError: (e) => toast({ title: "Couldn't update review", description: errMsg(e), variant: "destructive" }),
      },
    );

  if (!open)
    return isOwner && onRequestNewRound ? (
      <Button size="sm" variant="outline" onClick={onRequestNewRound} data-testid={`button-new-round-${review.id}`}>Request new round</Button>
    ) : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {isReviewer && review.status === "requested" && (
          <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => send({ status: "in_progress" }, "Marked in progress")} data-testid={`button-start-review-${review.id}`}>Start review</Button>
        )}
        {isReviewer && (
          <Button size="sm" variant="outline" onClick={() => setNoteOpen((o) => !o)} data-testid={`button-respond-review-${review.id}`}>Leave feedback</Button>
        )}
        {isOwner && (
          <>
            <Button size="sm" disabled={update.isPending} onClick={() => send({ status: "resolved" }, "Review resolved")} data-testid={`button-resolve-review-${review.id}`}>Resolve</Button>
            {onRequestNewRound && <Button size="sm" variant="outline" onClick={onRequestNewRound}>Request new round</Button>}
            <Button size="sm" variant="outline" onClick={() => setReassign((r) => !r)}>Reassign</Button>
            <Button size="sm" variant="ghost" className="text-danger" disabled={update.isPending} onClick={() => send({ status: "cancelled" }, "Review cancelled")} data-testid={`button-cancel-review-${review.id}`}>Cancel</Button>
          </>
        )}
      </div>
      {reassign && (
        <select
          aria-label="Reassign reviewer"
          className={selectCls}
          defaultValue=""
          onChange={(e) => e.target.value && send({ reviewerId: Number(e.target.value) }, "Reviewer reassigned")}
        >
          <option value="">Choose a new reviewer…</option>
          {members?.filter((m) => m.status === "active" && m.id !== review.reviewerId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      )}
      {noteOpen && (
        <div className="space-y-2 rounded-lg border border-border bg-background p-3">
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you checked, what to change, what's solid." data-testid={`input-review-note-${review.id}`} />
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => send({ status: "changes_suggested", responseNote: note || null }, "Changes suggested")}>Changes suggested</Button>
            <Button size="sm" disabled={update.isPending} onClick={() => send({ status: "ready", responseNote: note || null }, "Marked ready")}>Ready from my side</Button>
          </div>
        </div>
      )}
    </div>
  );
}
