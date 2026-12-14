import { useMemo, useState } from "react";
import { useGetCloudIntegrationStatus, getGetCloudIntegrationStatusQueryKey, useListCloudFiles, getListCloudFilesQueryKey } from "@workspace/api-client-react";
import type { CloudFileItem, ListCloudFilesParams } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SiGoogledrive } from "react-icons/si";
import { FileText } from "lucide-react";

type Provider = "google_drive" | "microsoft_365";

export function CloudPicker({ onPick, selected }: { onPick: (f: CloudFileItem) => void; selected?: string | null }) {
  const [provider, setProvider] = useState<Provider>("google_drive");
  const [q, setQ] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [submitted, setSubmitted] = useState<{ query?: string; shareUrl?: string }>({});
  const { data: status, isLoading: statusLoading } = useGetCloudIntegrationStatus({ query: { queryKey: getGetCloudIntegrationStatusQueryKey() } });
  const state = provider === "google_drive" ? status?.googleDrive : status?.microsoft365;
  const params = useMemo<ListCloudFilesParams>(() => ({ provider, ...submitted }), [provider, submitted]);
  const files = useListCloudFiles(params, { query: { queryKey: getListCloudFilesQueryKey(params), enabled: !!state?.connected } });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Cloud provider">
        {(["google_drive", "microsoft_365"] as Provider[]).map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={provider === p}
            onClick={() => { setProvider(p); setSubmitted({}); }}
            className={cn("flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm", provider === p ? "border-teal bg-teal/5 font-medium text-teal" : "border-input")}
          >
            {p === "google_drive" ? <SiGoogledrive className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
            {p === "google_drive" ? "Google Drive" : "Microsoft 365"}
          </button>
        ))}
      </div>
      {statusLoading && <Skeleton className="h-16 bg-muted" />}
      {state && !state.configured && <p className="rounded-md bg-muted px-3 py-2 text-[13px] text-muted-foreground">This provider isn't configured on the server yet. Ask the host maintainer, or attach a share link as an external URL instead.</p>}
      {state?.configured && !state.connected && (
        <div className="rounded-md border border-border bg-background px-3 py-3 text-[13px]">
          Not connected.{" "}
          {state.authUrl ? <a className="font-medium text-teal underline" href={state.authUrl}>Connect {provider === "google_drive" ? "Google Drive" : "Microsoft 365"}</a> : "Connect it from Team & settings."}
        </div>
      )}
      {state?.connected && (
        <>
          <div className="text-xs text-muted-foreground">Connected as {state.accountEmail ?? "your account"}</div>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setSubmitted({ query: q || undefined }); }}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files" data-testid="input-cloud-search" />
            <Button type="submit" variant="outline">Search</Button>
          </form>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setSubmitted({ shareUrl: shareUrl || undefined }); }}>
            <Input value={shareUrl} onChange={(e) => setShareUrl(e.target.value)} placeholder="…or paste a share URL" data-testid="input-cloud-share-url" />
            <Button type="submit" variant="outline">Find</Button>
          </form>
          <div className="max-h-56 overflow-y-auto rounded-md border border-border">
            {files.isLoading && <div className="space-y-1 p-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8 bg-muted" />)}</div>}
            {files.isError && <p className="p-3 text-[13px] text-danger">Couldn't list files. The connection may need to be renewed.</p>}
            {files.data?.length === 0 && <p className="p-3 text-[13px] text-muted-foreground">No files found.</p>}
            {files.data?.map((f) => (
              <button
                type="button"
                key={f.providerFileId}
                onClick={() => onPick(f)}
                className={cn("flex w-full items-center justify-between gap-2 border-b border-border/50 px-3 py-2 text-left text-[13px] last:border-0 hover:bg-muted", selected === f.providerFileId && "bg-teal/10")}
              >
                <span className="min-w-0 break-all">{f.name}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{f.modifiedAt ? fmtAgo(f.modifiedAt) : ""}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
