import { useMemo, useState } from "react";
import { Link } from "wouter";
import {
  useListLibraryItems,
  getListLibraryItemsQueryKey,
  useCreateLibraryItem,
  useUpdateLibraryItem,
  useReplaceLibraryItemVersion,
} from "@workspace/api-client-react";
import type { LibraryItem, ListLibraryItemsParams, CloudFileItem, LibraryItemCategory } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { PageHeader, EmptyState, ErrorState, RowsSkeleton, Field, selectCls } from "@/components/bits";
import { Pill } from "@/components/status";
import { CloudPicker } from "@/components/cloud-picker";
import { useToast } from "@/hooks/use-toast";
import { useMe, useRefreshApp } from "@/lib/workspace";
import { useFileUpload } from "@/lib/upload";
import { errMsg, fmtAgo, fmtBytes, humanize, storageUrl } from "@/lib/format";
import { Download, ExternalLink, FileUp, Cloud, Pin, PinOff, Search, Lock, History } from "lucide-react";

export const CATEGORIES: LibraryItemCategory[] = ["financial_model", "budget", "artist_bio", "studio_photos", "lease_estimate", "legal", "migration_reference", "other"];
const SENSITIVE = ["financial_model", "budget", "lease_estimate"];
const ACCEPT = ".docx,.xlsx,.pdf,.png,.jpg,.jpeg";

function AddItemDialog({ open, onOpenChange, mode }: { open: boolean; onOpenChange: (o: boolean) => void; mode: "upload" | "cloud" }) {
  const { isOwner } = useMe();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const create = useCreateLibraryItem();
  const { upload, progress, uploading } = useFileUpload();
  const [file, setFile] = useState<File | null>(null);
  const [cloud, setCloud] = useState<CloudFileItem | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<LibraryItemCategory>("other");
  const [share, setShare] = useState(true);
  const [touchedShare, setTouchedShare] = useState(false);
  const effectiveShare = touchedShare ? share : !SENSITIVE.includes(category);
  const visibility = !isOwner ? "workspace" : effectiveShare ? "workspace" : "owner_only";

  const save = async () => {
    try {
      if (mode === "upload" && file) {
        const u = await upload(file);
        await create.mutateAsync({ data: { title: title.trim() || file.name, category, sourceType: "uploaded", visibility, ...u } });
      } else if (cloud) {
        await create.mutateAsync({
          data: { title: title.trim() || cloud.name, category, sourceType: cloud.provider, visibility, fileName: cloud.name, mimeType: cloud.mimeType, webUrl: cloud.webUrl, providerFileId: cloud.providerFileId, providerDriveId: cloud.providerDriveId },
        });
      } else return;
      refresh();
      toast({ title: "Saved to library" });
      onOpenChange(false);
      setFile(null); setCloud(null); setTitle(""); setTouchedShare(false);
    } catch (e) {
      toast({ title: "Couldn't save", description: errMsg(e), variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-ivory">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-normal text-teal">{mode === "upload" ? "Upload file" : "Connect cloud document"}</DialogTitle>
          <DialogDescription>Reusable material: financial models, budgets, bios, store photos, lease estimates.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3.5">
          {mode === "upload" ? (
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-input bg-card px-4 py-4 hover:border-teal">
              <FileUp className="h-5 w-5 shrink-0 text-teal" />
              <span className="min-w-0 flex-1 break-all text-sm">{file ? file.name : "DOCX, XLSX, PDF, PNG or JPEG"}</span>
              <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="input-library-file" />
            </label>
          ) : (
            <CloudPicker onPick={setCloud} selected={cloud?.providerFileId} />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Defaults to file name" /></Field>
            <Field label="Category">
              <select className={selectCls} value={category} onChange={(e) => setCategory(e.target.value as LibraryItemCategory)} data-testid="select-category">
                {CATEGORIES.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
              </select>
            </Field>
          </div>
          <div className="rounded-lg border border-border bg-card px-3 py-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-medium">Audience: {visibility === "workspace" ? "Everyone in the workspace" : "Owner only"}</div>
                <div className="text-xs text-muted-foreground">{isOwner ? "Financial models, budgets and lease estimates default to owner only." : "Collaborator uploads are visible to the whole workspace."}</div>
              </div>
              {isOwner && (
                <label className="flex items-center gap-2 text-xs">
                  Share with team
                  <Switch checked={effectiveShare} onCheckedChange={(v) => { setTouchedShare(true); setShare(v); }} data-testid="switch-share-team" />
                </label>
              )}
            </div>
          </div>
          {uploading && <Progress value={progress} className="h-1.5" />}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={(mode === "upload" ? !file : !cloud) || uploading || create.isPending} data-testid="button-save-library-item">
            {uploading || create.isPending ? "Saving…" : "Save to library"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LibraryRow({ item }: { item: LibraryItem }) {
  const { isOwner } = useMe();
  const { toast } = useToast();
  const refresh = useRefreshApp();
  const update = useUpdateLibraryItem();
  const replace = useReplaceLibraryItemVersion();
  const { upload, uploading } = useFileUpload();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const dl = storageUrl(item.objectPath);

  const patch = (data: Parameters<typeof update.mutate>[0]["data"], msg: string) =>
    update.mutate({ id: item.id, data }, { onSuccess: () => { refresh(); toast({ title: msg }); }, onError: (e) => toast({ title: "Couldn't update", description: errMsg(e), variant: "destructive" }) });

  const onReplace = async (f: File) => {
    try {
      const u = await upload(f);
      await replace.mutateAsync({ id: item.id, data: u });
      refresh();
      toast({ title: `Version ${item.currentVersionNumber + 1} saved`, description: "Older versions and pinned submission references are kept." });
    } catch (e) {
      toast({ title: "Replace failed", description: errMsg(e), variant: "destructive" });
    }
  };

  return (
    <li className="border-b border-border/50 px-4 py-3 last:border-0" data-testid={`row-library-${item.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {item.isPinned && <Pin className="h-3.5 w-3.5 text-rose" aria-label="Pinned" />}
            <span className="font-medium">{item.title}</span>
            <Pill>{humanize(item.category)}</Pill>
            {item.visibility === "owner_only" ? <Pill tone="rose" icon={<Lock className="h-3 w-3" />}>Owner only</Pill> : <Pill tone="teal">Shared with team</Pill>}
            {item.isArchived && <Pill>Archived</Pill>}
          </div>
          <div className="mt-0.5 break-all text-xs text-muted-foreground">
            {item.fileName ?? item.webUrl} {item.fileSize ? `· ${fmtBytes(item.fileSize)}` : ""} · v{item.currentVersionNumber} · {item.addedByName} · {fmtAgo(item.updatedAt)}
          </div>
          {item.usedBy.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1 text-xs">
              <span className="text-muted-foreground">Used by:</span>
              {item.usedBy.map((u) => (
                <Link key={u.applicationId} href={`/applications/${u.applicationId}`} className="text-teal underline">{u.applicationTitle}{u.isPinnedToSubmission && " (pinned)"}</Link>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {dl && <a href={dl} className="inline-flex h-8 items-center gap-1 rounded-md border border-input px-2.5 text-xs text-teal hover:bg-accent" data-testid={`link-download-${item.id}`}><Download className="h-3.5 w-3.5" /> Download</a>}
          {item.webUrl && <a href={item.webUrl} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-md border border-input px-2.5 text-xs text-teal hover:bg-accent"><ExternalLink className="h-3.5 w-3.5" /> Open</a>}
          {item.versions.length > 1 && <Button size="sm" variant="ghost" onClick={() => setShowVersions((s) => !s)}><History className="mr-1 h-3.5 w-3.5" /> {item.versions.length} versions</Button>}
          {isOwner && (
            <>
              <Button size="sm" variant="ghost" onClick={() => patch({ isPinned: !item.isPinned }, item.isPinned ? "Unpinned" : "Pinned")} aria-label={item.isPinned ? "Unpin" : "Pin"}>
                {item.isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => patch({ visibility: item.visibility === "owner_only" ? "workspace" : "owner_only" }, "Audience updated")}>
                {item.visibility === "owner_only" ? "Share with team" : "Make owner only"}
              </Button>
              {item.sourceType === "uploaded" && (
                <label className="inline-flex h-8 cursor-pointer items-center rounded-md px-2.5 text-xs hover:bg-accent">
                  {uploading ? "Uploading…" : "Replace version"}
                  <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => e.target.files?.[0] && onReplace(e.target.files[0])} />
                </label>
              )}
              <Button size="sm" variant="ghost" onClick={() => (item.isArchived ? patch({ isArchived: false }, "Restored") : setArchiveOpen(true))}>
                {item.isArchived ? "Restore" : "Archive"}
              </Button>
            </>
          )}
        </div>
      </div>
      {showVersions && (
        <ul className="mt-2 space-y-1 rounded-lg bg-background p-2 text-xs">
          {item.versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="break-all">v{v.versionNumber} · {v.fileName} · {v.uploadedByName} · {fmtAgo(v.createdAt)}</span>
              {v.objectPath && <a href={storageUrl(v.objectPath)!} className="text-teal underline">Download</a>}
            </li>
          ))}
        </ul>
      )}
      <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <AlertDialogContent className="bg-ivory">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-serif font-normal text-teal">Archive "{item.title}"?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div>
                {item.usedBy.length ? (
                  <>
                    <p>It's attached to {item.usedBy.length} application{item.usedBy.length > 1 ? "s" : ""}. Existing attachments and pinned submission versions stay intact.</p>
                    <ul className="mt-2 list-disc pl-5">{item.usedBy.map((u) => <li key={u.applicationId}>{u.applicationTitle}{u.isPinnedToSubmission && " — pinned to submission"}</li>)}</ul>
                  </>
                ) : (
                  <p>Not used by any application. You can restore it later.</p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction onClick={() => patch({ isArchived: true }, "Archived")}>Archive</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

export default function LibraryPage() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [mode, setMode] = useState<"upload" | "cloud" | null>(null);
  const params = useMemo<ListLibraryItemsParams>(() => ({ ...(search.trim() ? { search: search.trim() } : {}), ...(category ? { category } : {}), pinnedOnly, includeArchived }), [search, category, pinnedOnly, includeArchived]);
  const { data, isLoading, isError, refetch } = useListLibraryItems(params, { query: { queryKey: getListLibraryItemsQueryKey(params) } });

  return (
    <div>
      <PageHeader eyebrow="Reusable materials" title="Resource" italic="library" sub="Financial models, budgets, and business documents you attach across applications.">
        <Button variant="outline" onClick={() => setMode("cloud")} data-testid="button-connect-cloud"><Cloud className="mr-1 h-4 w-4" /> Connect cloud document</Button>
        <Button onClick={() => setMode("upload")} data-testid="button-upload-library"><FileUp className="mr-1 h-4 w-4" /> Upload file</Button>
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-card-border bg-card p-3">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Search</span>
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search library" data-testid="input-library-search" />
        </label>
        <select aria-label="Category" className={`${selectCls} w-[200px]`} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
        </select>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="h-4 w-4 accent-[#2C5B61]" checked={pinnedOnly} onChange={(e) => setPinnedOnly(e.target.checked)} /> Pinned only</label>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="h-4 w-4 accent-[#2C5B61]" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} /> Include archived</label>
      </div>
      {isLoading && <RowsSkeleton />}
      {isError && <ErrorState onRetry={() => refetch()} />}
      {data && !data.length && <EmptyState title="The shelf is empty" body="Upload the financial model or lease estimate once, then attach it to every application that needs it." action={<Button onClick={() => setMode("upload")}>Upload file</Button>} />}
      {data && data.length > 0 && <ul className="rounded-xl border border-card-border bg-card">{data.map((i) => <LibraryRow key={i.id} item={i} />)}</ul>}
      {mode && <AddItemDialog open={!!mode} onOpenChange={(o) => !o && setMode(null)} mode={mode} />}
    </div>
  );
}
