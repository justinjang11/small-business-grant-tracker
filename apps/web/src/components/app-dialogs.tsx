import { useState } from "react";
import { useLocation } from "wouter";
import { useCreateApplication } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Field, selectCls } from "@/components/bits";
import { useToast } from "@/hooks/use-toast";
import { useRefreshApp } from "@/lib/workspace";
import { useFileUpload, type UploadedFile } from "@/lib/upload";
import { CURRENCIES, errMsg, fmtBytes, strOrNull, uid } from "@/lib/format";
import { FileUp, X } from "lucide-react";

export function QuickAddDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const create = useCreateApplication();
  const [title, setTitle] = useState("");
  const [funder, setFunder] = useState("");
  const [deadlineType, setDeadlineType] = useState<"fixed" | "rolling" | "unknown">("unknown");
  const [deadlineDate, setDeadlineDate] = useState("");
  const [priority, setPriority] = useState<"high" | "medium" | "low">("medium");
  const [currency, setCurrency] = useState("USD");
  const [nextAction, setNextAction] = useState("");
  const [requestId] = useState(uid);

  const incomplete = !funder.trim() || (deadlineType === "fixed" && !deadlineDate);

  const submit = () => {
    if (!title.trim()) return;
    create.mutate(
      {
        data: {
          title: title.trim(),
          funder: strOrNull(funder),
          deadlineType,
          deadlineDate: deadlineType === "fixed" ? strOrNull(deadlineDate) : null,
          priority,
          currency,
          nextAction: strOrNull(nextAction),
          clientRequestId: requestId,
        },
      },
      {
        onSuccess: (app) => {
          refresh();
          onOpenChange(false);
          toast({ title: "Application added", description: app.isIncomplete ? "Marked incomplete until funder and deadline are filled in." : app.title });
          setLocation(`/applications/${app.id}`);
        },
        onError: (e) => toast({ title: "Couldn't add application", description: errMsg(e), variant: "destructive" }),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-ivory">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-normal text-teal">Add application</DialogTitle>
          <DialogDescription>Only a title is required. Fill the rest in later.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Title *" className="sm:col-span-2">
            <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Neighborhood Retail Expansion Grant" data-testid="input-title" />
          </Field>
          <Field label="Funder" className="sm:col-span-2">
            <Input value={funder} onChange={(e) => setFunder(e.target.value)} placeholder="e.g. Metro Small Business Fund" data-testid="input-funder" />
          </Field>
          <Field label="Deadline type">
            <select className={selectCls} value={deadlineType} onChange={(e) => setDeadlineType(e.target.value as typeof deadlineType)} data-testid="select-deadline-type">
              <option value="fixed">Fixed date</option>
              <option value="rolling">Rolling</option>
              <option value="unknown">Unknown</option>
            </select>
          </Field>
          <Field label="Deadline date">
            <Input type="date" disabled={deadlineType !== "fixed"} value={deadlineDate} onChange={(e) => setDeadlineDate(e.target.value)} data-testid="input-deadline-date" />
          </Field>
          <Field label="Priority">
            <select className={selectCls} value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </Field>
          <Field label="Currency">
            <select className={selectCls} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Next action" className="sm:col-span-2">
            <Input value={nextAction} onChange={(e) => setNextAction(e.target.value)} placeholder="Confirm eligibility for buildout costs" />
          </Field>
        </div>
        {title.trim() && incomplete && (
          <p className="rounded-md border border-[#E5CFA3] bg-[#F6EBD6] px-3 py-2 text-xs text-warn">
            Incomplete: {!funder.trim() && "add a funder"}{!funder.trim() && deadlineType === "fixed" && !deadlineDate && " and "}{deadlineType === "fixed" && !deadlineDate && "pick a deadline date"}. You can still save it now.
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={!title.trim() || create.isPending} data-testid="button-save-application">
            {create.isPending ? "Saving…" : "Add application"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UploadExistingDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const create = useCreateApplication();
  const { upload, progress, uploading } = useFileUpload();
  const [title, setTitle] = useState("");
  const [funder, setFunder] = useState("");
  const [main, setMain] = useState<File | null>(null);
  const [extras, setExtras] = useState<File[]>([]);
  const [step, setStep] = useState("");
  const [requestId] = useState(uid);

  const submit = async () => {
    if (!main) return;
    try {
      const files: UploadedFile[] = [];
      setStep(`Uploading ${main.name}`);
      const m = await upload(main);
      files.push(m);
      for (const f of extras) {
        setStep(`Uploading ${f.name}`);
        files.push(await upload(f));
      }
      setStep("Creating record");
      const app = await create.mutateAsync({
        data: {
          title: title.trim() || main.name.replace(/\.[^.]+$/, ""),
          funder: strOrNull(funder),
          stage: "preparing",
          clientRequestId: requestId,
          initialFiles: files.map((f, i) => ({ ...f, isWorkingDraft: i === 0 })),
        },
      });
      refresh();
      onOpenChange(false);
      toast({ title: "Draft uploaded", description: "Ready to request a consultant review." });
      setLocation(`/applications/${app.id}?review=1`);
    } catch (e) {
      toast({ title: "Upload failed", description: errMsg(e), variant: "destructive" });
    } finally {
      setStep("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-ivory">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-normal text-teal">Upload existing application</DialogTitle>
          <DialogDescription>Drop in a draft you already started. We'll create a Preparing record with it as the working draft.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3.5">
          <Field label="Application draft (DOCX or PDF) *">
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-input bg-card px-4 py-4 hover:border-teal">
              <FileUp className="h-5 w-5 shrink-0 text-teal" />
              <span className="min-w-0 flex-1 break-all text-sm">{main ? main.name : "Choose a file"}</span>
              {main && <span className="text-xs text-muted-foreground">{fmtBytes(main.size)}</span>}
              <input type="file" accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="sr-only" onChange={(e) => setMain(e.target.files?.[0] ?? null)} data-testid="input-main-file" />
            </label>
          </Field>
          <Field label="Supporting files (optional)">
            <input type="file" multiple className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-teal-deep" onChange={(e) => setExtras((p) => [...p, ...Array.from(e.target.files ?? [])])} data-testid="input-extra-files" />
            {extras.length > 0 && (
              <ul className="mt-2 space-y-1">
                {extras.map((f, i) => (
                  <li key={i} className="flex items-center gap-2 rounded bg-muted px-2 py-1 text-xs">
                    <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
                    <button aria-label={`Remove ${f.name}`} onClick={() => setExtras((p) => p.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Defaults to file name" /></Field>
            <Field label="Funder"><Input value={funder} onChange={(e) => setFunder(e.target.value)} /></Field>
          </div>
          {step && (
            <div className="space-y-1.5">
              <div className="truncate text-xs text-muted-foreground">{step}…</div>
              <Progress value={uploading ? progress : 100} className="h-1.5" />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={!main || !!step} data-testid="button-upload-application">
            {step ? "Working…" : "Upload file"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
