import { useState } from "react";
import { useCreateCheckpoint, useUpdateCheckpoint, useDeleteCheckpoint, useListMembers, getListMembersQueryKey } from "@workspace/api-client-react";
import type { CheckpointItem, CheckpointUpdateInput } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Section, EmptyState, selectCls } from "@/components/bits";
import { Pill } from "@/components/status";
import { useDetail } from "@/components/detail/ctx";
import { useToast } from "@/hooks/use-toast";
import { useRefreshApp } from "@/lib/workspace";
import { errMsg, fmtDate, parseDate } from "@/lib/format";
import { AlertTriangle, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function Checkpoints() {
  const { app } = useDetail();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const create = useCreateCheckpoint();
  const update = useUpdateCheckpoint();
  const del = useDeleteCheckpoint();
  const { data: members } = useListMembers({ query: { queryKey: getListMembersQueryKey() } });
  const active = members?.filter((m) => m.status === "active") ?? [];
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [assignee, setAssignee] = useState("");
  const funderDeadline = app.deadlineType === "fixed" ? parseDate(app.deadlineDate) : null;
  const afterDeadline = (d: string) => !!(funderDeadline && d && parseDate(d)! > funderDeadline);
  const today = new Date(); today.setHours(0, 0, 0, 0);

  const done = () => refresh(app.id);
  const onErr = (e: unknown) => toast({ title: "Couldn't update checkpoint", description: errMsg(e), variant: "destructive" });
  const patch = (c: CheckpointItem, data: CheckpointUpdateInput) => update.mutate({ id: c.id, data }, { onSuccess: done, onError: onErr });

  const sorted = [...app.checkpoints].sort((a, b) => Number(a.completed) - Number(b.completed) || (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9"));

  return (
    <Section title="Checkpoints" description={funderDeadline ? `Funder deadline ${fmtDate(app.deadlineDate)}` : undefined}>
      <form
        className="mb-4 grid gap-2 sm:grid-cols-[1fr_150px_160px_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          create.mutate({ id: app.id, data: { title: title.trim(), dueDate: due || null, assigneeId: assignee ? Number(assignee) : null } }, {
            onSuccess: () => { setTitle(""); setDue(""); setAssignee(""); done(); },
            onError: onErr,
          });
        }}
      >
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a checkpoint, e.g. Budget narrative for review" aria-label="Checkpoint title" data-testid="input-checkpoint-title" />
        <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
        <select className={selectCls} value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Assignee">
          <option value="">Unassigned</option>
          {active.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <Button type="submit" variant="outline" disabled={create.isPending || !title.trim()} data-testid="button-add-checkpoint">Add</Button>
        {afterDeadline(due) && <p className="flex items-center gap-1 text-xs text-warn sm:col-span-4"><AlertTriangle className="h-3.5 w-3.5" /> This date is after the funder deadline.</p>}
      </form>
      {!sorted.length && <EmptyState compact title="No checkpoints yet" body="Break the application into dated steps with owners." />}
      <ul className="divide-y divide-border/50">
        {sorted.map((c) => {
          const overdue = !c.completed && c.dueDate && parseDate(c.dueDate)! < today;
          return (
            <li key={c.id} className="grid grid-cols-[auto_1fr] gap-3 py-2.5 sm:grid-cols-[auto_1fr_auto]" data-testid={`row-checkpoint-${c.id}`}>
              <input type="checkbox" className="mt-1 h-4 w-4 accent-[#2C5B61]" checked={c.completed} onChange={() => patch(c, { completed: !c.completed })} aria-label={c.completed ? `Reopen ${c.title}` : `Complete ${c.title}`} />
              <div className="min-w-0">
                <div className={cn("text-sm", c.completed && "text-muted-foreground line-through")}>{c.title}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {c.completed && <Pill tone="ok">Done {c.completedAt ? fmtDate(c.completedAt, "MMM d") : ""}</Pill>}
                  {overdue && <Pill tone="danger">Overdue</Pill>}
                  {c.afterFunderDeadline && <Pill tone="warn" icon={<AlertTriangle className="h-3 w-3" />}>After funder deadline</Pill>}
                </div>
              </div>
              <div className="col-span-2 flex flex-wrap items-center gap-1.5 sm:col-span-1">
                <Input type="date" className="h-8 w-[145px] text-xs" value={c.dueDate ?? ""} onChange={(e) => patch(c, { dueDate: e.target.value || null })} aria-label="Reschedule" />
                <select className={`${selectCls} h-8 w-[140px] text-xs`} value={c.assigneeId ?? ""} onChange={(e) => patch(c, { assigneeId: e.target.value ? Number(e.target.value) : null })} aria-label="Reassign">
                  <option value="">Unassigned</option>
                  {active.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  {c.assigneeId && !active.some((m) => m.id === c.assigneeId) && <option value={c.assigneeId}>{c.assigneeName}</option>}
                </select>
                <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Delete ${c.title}`} onClick={() => { if (confirm(`Delete checkpoint "${c.title}"?`)) del.mutate({ id: c.id }, { onSuccess: done, onError: onErr }); }}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
