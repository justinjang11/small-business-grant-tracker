import { useEffect, useState } from "react";
import { useAttachDocument, useUpdateDocument, useRemoveDocument, useGetDocumentLivePreview, getGetDocumentLivePreviewQueryKey } from "@workspace/api-client-react";
import type { ApplicationDocument, CloudFileItem, DocumentUpdateInput } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Section, EmptyState, Field } from "@/components/bits";
import { Pill } from "@/components/status";
import { CloudPicker } from "@/components/cloud-picker";
import { useDetail } from "@/components/detail/ctx";
import { useToast } from "@/hooks/use-toast";
import { useMe, useRefreshApp } from "@/lib/workspace";
import { useFileUpload } from "@/lib/upload";
import { errMsg, fmtAgo, fmtBytes, fmtDateTime, storageUrl, uid } from "@/lib/format";
import { Download, ExternalLink, FileText, Link2, RefreshCw, Trash2, Upload, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

const SRC: Record<string, string> = { uploaded: "Uploaded file", google_drive: "Google Drive", microsoft_365: "Microsoft 365", external_url: "External link" };

function AttachDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { app } = useDetail();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const attach = useAttachDocument();
  const { upload, progress, uploading } = useFileUpload();
  const [tab, setTab] = useState("upload");
  const [file, setFile] = useState<File | null>(null);
  const [cloud, setCloud] = useState<CloudFileItem | null>(null);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [asDraft, setAsDraft] = useState(!app.documents.some((d) => d.isWorkingDraft));

  const go = async () => {
    try {
      const base = { isWorkingDraft: asDraft, clientRequestId: uid() };
      if (tab === "upload" && file) {
        const u = await upload(file);
        await attach.mutateAsync({ id: app.id, data: { ...base, title: title.trim() || file.name, sourceType: "uploaded", ...u } });
      } else if (tab === "cloud" && cloud) {
        await attach.mutateAsync({ id: app.id, data: { ...base, title: title.trim() || cloud.name, sourceType: cloud.provider, fileName: cloud.name, mimeType: cloud.mimeType, webUrl: cloud.webUrl, providerFileId: cloud.providerFileId, providerDriveId: cloud.providerDriveId } });
      } else if (tab === "url" && url.trim()) {
        await attach.mutateAsync({ id: app.id, data: { ...base, title: title.trim() || url.trim(), sourceType: "external_url", webUrl: url.trim() } });
      } else return;
      refresh(app.id);
      toast({ title: "Document attached" });
      onOpenChange(false);
      setFile(null); setCloud(null); setUrl(""); setTitle("");
    } catch (e) {
      toast({ title: "Couldn't attach", description: errMsg(e), variant: "destructive" });
    }
  };
  const ready = tab === "upload" ? !!file : tab === "cloud" ? !!cloud : !!url.trim();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-ivory">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-normal text-teal">Add a document</DialogTitle>
          <DialogDescription>Upload a file, link a live cloud document, or attach any URL.</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="grid w-full grid-cols-3 bg-muted">
            <TabsTrigger value="upload">Upload</TabsTrigger>
            <TabsTrigger value="cloud">Cloud</TabsTrigger>
            <TabsTrigger value="url">URL</TabsTrigger>
          </TabsList>
          <TabsContent value="upload" className="pt-3">
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-input bg-card px-4 py-4 hover:border-teal">
              <Upload className="h-5 w-5 shrink-0 text-teal" />
              <span className="min-w-0 flex-1 break-all text-sm">{file ? file.name : "Choose a file"}</span>
              <input type="file" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="input-document-file" />
            </label>
            {uploading && <Progress value={progress} className="mt-2 h-1.5" />}
          </TabsContent>
          <TabsContent value="cloud" className="pt-3"><CloudPicker onPick={setCloud} selected={cloud?.providerFileId} /></TabsContent>
          <TabsContent value="url" className="pt-3"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" data-testid="input-document-url" /></TabsContent>
        </Tabs>
        <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Defaults to the file name" /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#2C5B61]" checked={asDraft} onChange={(e) => setAsDraft(e.target.checked)} /> Make this the working draft</label>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!ready || uploading || attach.isPending} onClick={go} data-testid="button-attach-document">{uploading || attach.isPending ? "Saving…" : tab === "upload" ? "Upload file" : "Attach"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LivePreview({ doc, onReconfirm, canReconfirm }: { doc: ApplicationDocument; onReconfirm: () => void; canReconfirm: boolean }) {
  const q = useGetDocumentLivePreview(doc.id, { query: { queryKey: getGetDocumentLivePreviewQueryKey(doc.id), refetchInterval: 30_000 } });
  const p = q.data;
  const editLabel = doc.sourceType === "google_drive" ? "Edit in Google Docs" : doc.sourceType === "microsoft_365" ? "Edit in Word" : "Open";

  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-border bg-background">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Live preview</span>
          {p?.providerModifiedAt && <> · edited {fmtAgo(p.providerModifiedAt)}{p.editorName && ` by ${p.editorName}`}</>}
          {p?.lastCheckedAt && <> · checked {fmtAgo(p.lastCheckedAt)}</>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {p?.updatedSinceReview && <Pill tone="warn" icon={<AlertTriangle className="h-3 w-3" />}>Updated since review</Pill>}
          {p?.updatedSinceReview && doc.isFinalVersion && canReconfirm && <Button size="sm" variant="outline" onClick={onReconfirm} data-testid="button-reconfirm-final">Reconfirm final</Button>}
          {p?.editUrl && <a href={p.editUrl} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-md bg-teal px-2.5 text-xs font-medium text-ivory hover:bg-teal-deep">{editLabel} <ExternalLink className="h-3 w-3" /></a>}
          <Button size="sm" variant="ghost" onClick={() => q.refetch()} disabled={q.isFetching} aria-label="Refresh preview" data-testid="button-refresh-preview">
            <RefreshCw className={cn("h-3.5 w-3.5", q.isFetching && "animate-spin")} />
          </Button>
        </div>
      </div>
      <div className="max-h-[520px] min-h-[200px] overflow-auto bg-[#EDEAE2] p-3 sm:p-5">
        {q.isLoading && <div className="mx-auto max-w-[640px] space-y-2 rounded bg-ivory p-6">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-4 bg-muted" />)}</div>}
        {q.isError && <p className="text-sm text-danger">Preview unavailable right now. <button className="underline" onClick={() => q.refetch()}>Retry</button></p>}
        {p?.connectionStatus === "reconnect_required" && (
          <div className="mx-auto max-w-md rounded-lg bg-ivory p-5 text-center text-sm">
            <p className="font-serif text-lg text-teal">Reconnect needed</p>
            <p className="mt-1 text-muted-foreground">{p.message ?? "The cloud connection expired. Reconnect it from Team & settings, then refresh."}</p>
          </div>
        )}
        {p?.connectionStatus === "access_denied" && (
          <div className="mx-auto max-w-md rounded-lg bg-ivory p-5 text-center text-sm">
            <p className="font-serif text-lg text-teal">No access to this file</p>
            <p className="mt-1 text-muted-foreground">{p.message ?? "Ask the file's owner to share it with the connected account."}</p>
          </div>
        )}
        {p && !["reconnect_required", "access_denied"].includes(p.connectionStatus) && (
          p.embedUrl ? <iframe title={`Preview of ${doc.title}`} src={p.embedUrl} className="h-[480px] w-full rounded bg-ivory" /> :
          p.previewHtml ? <article className="prose prose-sm mx-auto max-w-[680px] rounded bg-ivory p-6 shadow-sm" dangerouslySetInnerHTML={{ __html: p.previewHtml }} /> :
          p.previewText ? <pre className="mx-auto max-w-[680px] whitespace-pre-wrap rounded bg-ivory p-6 font-serif text-sm leading-relaxed shadow-sm">{p.previewText}</pre> :
          <p className="text-center text-sm text-muted-foreground">{p.message ?? "No inline preview for this file type."} {p.downloadUrl && <a className="text-teal underline" href={p.downloadUrl}>Download</a>}</p>
        )}
      </div>
    </div>
  );
}

export function Documents({ autoFocusDraft }: { autoFocusDraft?: boolean }) {
  const { app } = useDetail();
  const { isOwner } = useMe();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const update = useUpdateDocument();
  const remove = useRemoveDocument();
  const { upload, uploading } = useFileUpload();
  const [open, setOpen] = useState(false);
  const draft = app.documents.find((d) => d.isWorkingDraft) ?? null;
  const [previewId, setPreviewId] = useState<number | null>(draft?.id ?? app.documents[0]?.id ?? null);
  useEffect(() => { if (!previewId && app.documents[0]) setPreviewId(draft?.id ?? app.documents[0].id); }, [app.documents, draft, previewId]);
  const previewDoc = app.documents.find((d) => d.id === previewId) ?? null;

  const patch = (d: ApplicationDocument, data: DocumentUpdateInput, msg: string) =>
    update.mutate({ id: d.id, data }, { onSuccess: () => { refresh(app.id); toast({ title: msg }); }, onError: (e) => toast({ title: "Couldn't update document", description: errMsg(e), variant: "destructive" }) });

  const replaceFile = async (d: ApplicationDocument, f: File) => {
    try {
      const u = await upload(f);
      patch(d, { replacementObjectPath: u.objectPath, replacementFileName: u.fileName, replacementMimeType: u.mimeType, replacementFileSize: u.fileSize }, "New version uploaded");
    } catch (e) {
      toast({ title: "Upload failed", description: errMsg(e), variant: "destructive" });
    }
  };

  return (
    <Section id="documents" title="Working draft &" italic="documents" action={<Button size="sm" onClick={() => setOpen(true)} data-testid="button-add-document"><Upload className="mr-1 h-3.5 w-3.5" /> Upload file</Button>}>
      {!app.documents.length && <EmptyState compact title="No documents yet" body="Upload the draft, connect a Google Doc or Word file, or attach a link." action={<Button size="sm" variant="outline" onClick={() => setOpen(true)}>Add a document</Button>} />}
      <ul className="space-y-2">
        {app.documents.map((d) => {
          const dl = storageUrl(d.objectPath);
          return (
            <li key={d.id} className={cn("rounded-lg border px-3 py-2.5", d.id === previewId ? "border-teal/50 bg-teal/[0.03]" : "border-border", autoFocusDraft && d.isWorkingDraft && "ring-2 ring-rose/40")} data-testid={`row-document-${d.id}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <button className="flex min-w-0 flex-1 items-start gap-2 text-left" onClick={() => setPreviewId(d.id)}>
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-teal" />
                  <div className="min-w-0">
                    <div className="break-all text-sm font-medium">{d.title}</div>
                    <div className="break-all text-xs text-muted-foreground">{SRC[d.sourceType]}{d.fileName && d.fileName !== d.title ? ` · ${d.fileName}` : ""}{d.fileSize ? ` · ${fmtBytes(d.fileSize)}` : ""}{d.uploadedByName && ` · ${d.uploadedByName}`} · {fmtAgo(d.createdAt)}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {d.isWorkingDraft && <Pill tone="teal">Working draft</Pill>}
                      {d.isFinalVersion && <Pill tone="rose">Final version{d.finalDesignatedByName && ` · ${d.finalDesignatedByName}, ${fmtDateTime(d.finalDesignatedAt)}`}</Pill>}
                      {d.isSubmittedCopy && <Pill tone="ok">Submitted copy</Pill>}
                      {d.updatedSinceReview && <Pill tone="warn">Updated since review</Pill>}
                      {d.connectionStatus === "reconnect_required" && <Pill tone="danger">Reconnect required</Pill>}
                      {d.connectionStatus === "access_denied" && <Pill tone="danger">Access denied</Pill>}
                    </div>
                  </div>
                </button>
                <div className="flex flex-wrap items-center gap-1">
                  {dl && <a href={dl} className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-accent" aria-label={`Download ${d.title}`}><Download className="h-3.5 w-3.5 text-teal" /></a>}
                  {d.webUrl && <a href={d.webUrl} target="_blank" rel="noreferrer" className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-accent" aria-label={`Open ${d.title}`}><Link2 className="h-3.5 w-3.5 text-teal" /></a>}
                  {!d.isWorkingDraft && <Button size="sm" variant="ghost" onClick={() => patch(d, { isWorkingDraft: true }, "Working draft set")}>Set as draft</Button>}
                  {isOwner && (d.isFinalVersion
                    ? <Button size="sm" variant="ghost" onClick={() => patch(d, { isFinalVersion: false }, "Final designation removed")}>Unmark final</Button>
                    : <Button size="sm" variant="ghost" onClick={() => patch(d, { isFinalVersion: true }, "Designated final version")} data-testid={`button-mark-final-${d.id}`}>Mark final</Button>)}
                  {d.sourceType === "uploaded" && (
                    <label className="inline-flex h-8 cursor-pointer items-center rounded-md px-2.5 text-xs hover:bg-accent">
                      {uploading ? "…" : "New version"}
                      <input type="file" className="sr-only" onChange={(e) => e.target.files?.[0] && replaceFile(d, e.target.files[0])} />
                    </label>
                  )}
                  <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Remove ${d.title}`} onClick={() => { if (confirm(`Remove "${d.title}" from this application?`)) remove.mutate({ id: d.id }, { onSuccess: () => { refresh(app.id); if (previewId === d.id) setPreviewId(null); } }); }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              {d.versions && d.versions.length > 1 && <div className="mt-1.5 pl-6 text-[11.5px] text-muted-foreground">{d.versions.length} versions · latest v{Math.max(...d.versions.map((v) => v.versionNumber))}</div>}
            </li>
          );
        })}
      </ul>
      {previewDoc && <LivePreview key={previewDoc.id} doc={previewDoc} canReconfirm={isOwner} onReconfirm={() => patch(previewDoc, { reconfirmFinal: true }, "Final version reconfirmed")} />}
      <AttachDialog open={open} onOpenChange={setOpen} />
    </Section>
  );
}
