import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { usePreviewImport, useCommitImport, useListImportBatches, getListImportBatchesQueryKey } from "@workspace/api-client-react";
import type { ImportPreviewResult, ImportRowDecisionAction } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { PageHeader, Section, EmptyState, ErrorState, RowsSkeleton, Field, selectCls } from "@/components/bits";
import { Pill } from "@/components/status";
import { useToast } from "@/hooks/use-toast";
import { useMe, useRefreshApp } from "@/lib/workspace";
import { useFileUpload } from "@/lib/upload";
import { basePath, errMsg, fmtDateTime, uid } from "@/lib/format";
import { Download, FileSpreadsheet, AlertTriangle } from "lucide-react";

const TARGETS: [string, string][] = [
  ["", "Keep as imported detail"],
  ["__exclude", "Ignore column"],
  ["title", "Title"],
  ["funder", "Funder"],
  ["programName", "Program name"],
  ["cycleYear", "Cycle / year"],
  ["stage", "Stage"],
  ["priority", "Priority"],
  ["deadlineType", "Deadline type"],
  ["deadlineDate", "Deadline date"],
  ["deadlineTime", "Deadline time"],
  ["deadlineTimezone", "Deadline timezone"],
  ["officialUrl", "Official URL"],
  ["portalUrl", "Portal URL"],
  ["funderContact", "Funder contact"],
  ["amountRequested", "Amount requested"],
  ["amountAwarded", "Amount awarded"],
  ["amountReceived", "Amount received"],
  ["currency", "Currency"],
  ["nextAction", "Next action"],
  ["teamNotes", "Team notes"],
  ["eligibilityCriteria", "Eligibility criteria"],
];

export default function ImportPage() {
  const { isOwner } = useMe();
  const { toast } = useToast();
  const qc = useQueryClient();
  const refresh = useRefreshApp();
  const { upload, progress, uploading } = useFileUpload();
  const preview = usePreviewImport();
  const commit = useCommitImport();
  const batches = useListImportBatches({ query: { queryKey: getListImportBatchesQueryKey() } });
  const [result, setResult] = useState<ImportPreviewResult | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [decisions, setDecisions] = useState<Record<number, ImportRowDecisionAction>>({});
  const [idemKey, setIdemKey] = useState(uid);

  const applyResult = (r: ImportPreviewResult) => {
    setResult(r);
    setMapping({ ...r.suggestedMapping });
    const d: Record<number, ImportRowDecisionAction> = {};
    r.rows.forEach((row) => (d[row.rowNumber] = row.status === "duplicate" ? "skip" : row.status === "error" ? "skip" : "create"));
    setDecisions(d);
  };

  const onFile = async (f: File) => {
    try {
      const u = await upload(f);
      const r = await preview.mutateAsync({ data: { objectPath: u.objectPath, fileName: u.fileName } });
      applyResult(r);
      setIdemKey(uid());
    } catch (e) {
      toast({ title: "Couldn't read that file", description: errMsg(e), variant: "destructive" });
    }
  };

  const rePreview = (patch: { sheetName?: string; headerRowIndex?: number; useMapping?: boolean }) => {
    if (!result) return;
    preview.mutate(
      {
        data: {
          objectPath: result.objectPath,
          fileName: result.fileName,
          sheetName: patch.sheetName ?? result.selectedSheet,
          headerRowIndex: patch.headerRowIndex ?? result.headerRowIndex,
          columnMapping: patch.useMapping ? Object.fromEntries(Object.entries(mapping).filter(([, v]) => v && v !== "__exclude")) : undefined,
        },
      },
      { onSuccess: (r) => (patch.useMapping ? (setResult(r)) : applyResult(r)), onError: (e) => toast({ title: "Preview failed", description: errMsg(e), variant: "destructive" }) },
    );
  };

  const counts = useMemo(() => {
    const c = { create: 0, update: 0, skip: 0 };
    Object.values(decisions).forEach((a) => c[a]++);
    return c;
  }, [decisions]);

  const doCommit = () => {
    if (!result) return;
    const cleanMap = Object.fromEntries(Object.entries(mapping).filter(([, v]) => v && v !== "__exclude"));
    commit.mutate(
      {
        data: {
          idempotencyKey: idemKey,
          objectPath: result.objectPath,
          fileName: result.fileName,
          selectedSheet: result.selectedSheet,
          headerRowIndex: result.headerRowIndex,
          columnMapping: cleanMap,
          excludedExtraColumns: Object.entries(mapping).filter(([, v]) => v === "__exclude").map(([k]) => k),
          decisions: result.rows.map((r) => ({ rowNumber: r.rowNumber, action: decisions[r.rowNumber] ?? "skip", duplicateTargetId: decisions[r.rowNumber] === "update" ? r.duplicateOfId ?? null : null })),
        },
      },
      {
        onSuccess: (b) => {
          toast({ title: "Import committed", description: `${b.createdCount} created, ${b.updatedCount} updated, ${b.skippedCount} skipped.` });
          setResult(null);
          refresh();
          qc.invalidateQueries({ queryKey: getListImportBatchesQueryKey() });
        },
        onError: (e) => toast({ title: "Import failed — nothing was changed", description: errMsg(e), variant: "destructive" }),
      },
    );
  };

  return (
    <div>
      <PageHeader eyebrow="Excel tracker migration" title="Import &" italic="export" sub="Bring over the old spreadsheet. Nothing is written until the owner commits, and the commit is all-or-nothing.">
        {isOwner && (
          <a href={`${basePath}/api/export/workbook`} className="inline-flex h-9 items-center rounded-md border border-input px-3 text-sm text-teal hover:bg-accent" data-testid="link-export-workbook">
            <Download className="mr-1 h-4 w-4" /> Export all data (.xlsx)
          </a>
        )}
      </PageHeader>

      <div className="space-y-5">
        {!result && (
          <Section title="1. Upload" italic="a workbook" description=".xlsx or .csv. The original file is kept as a migration reference.">
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-input bg-background px-6 py-10 text-center hover:border-teal">
              <FileSpreadsheet className="h-7 w-7 text-teal" />
              <span className="text-sm font-medium">{uploading ? "Uploading…" : preview.isPending ? "Reading sheets…" : "Choose a workbook"}</span>
              <span className="text-xs text-muted-foreground">Ambiguous dates, unfamiliar statuses and formula cells are flagged before anything is saved.</span>
              <input type="file" accept=".xlsx,.csv" className="sr-only" disabled={uploading || preview.isPending} onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} data-testid="input-workbook" />
            </label>
            {uploading && <Progress value={progress} className="mt-3 h-1.5" />}
          </Section>
        )}

        {result && (
          <>
            <Section
              title="2. Sheet &"
              italic="headers"
              description={<span className="break-all">{result.fileName}</span>}
              action={<Button variant="ghost" size="sm" onClick={() => setResult(null)}>Start over</Button>}
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Sheet">
                  <select className={selectCls} value={result.selectedSheet} onChange={(e) => rePreview({ sheetName: e.target.value })} data-testid="select-sheet">
                    {result.sheetNames.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </Field>
                <Field label="Header row">
                  <select className={selectCls} value={result.headerRowIndex} onChange={(e) => rePreview({ headerRowIndex: Number(e.target.value) })}>
                    {Array.from({ length: 10 }).map((_, i) => <option key={i} value={i}>Row {i + 1}</option>)}
                  </select>
                </Field>
                <div className="flex flex-wrap items-end gap-1.5 text-xs">
                  <Pill>{result.counts.total} rows</Pill>
                  <Pill tone="teal">{result.counts.newCount} new</Pill>
                  <Pill tone="clay">{result.counts.duplicateCount} possible duplicates</Pill>
                  <Pill tone="warn">{result.counts.warningCount} warnings</Pill>
                  {result.counts.errorCount > 0 && <Pill tone="danger">{result.counts.errorCount} errors</Pill>}
                </div>
              </div>
            </Section>

            <Section title="3. Column" italic="mapping" action={<Button size="sm" variant="outline" disabled={preview.isPending} onClick={() => rePreview({ useMapping: true })}>Re-check rows</Button>}>
              <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                {result.headers.map((h) => (
                  <label key={h} className="flex items-center gap-2">
                    <span className="w-1/2 truncate text-[13px] font-medium" title={h}>{h}</span>
                    <select className={selectCls} value={mapping[h] ?? ""} onChange={(e) => setMapping((m) => ({ ...m, [h]: e.target.value }))} aria-label={`Map ${h}`}>
                      {TARGETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </Section>

            <Section title="4. Inspect" italic="rows" description="Duplicates default to skip. Choose update to merge into the existing record, or create to keep both.">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-2 py-2 font-medium">Row</th>
                      <th className="px-2 py-2 font-medium">From the sheet</th>
                      <th className="px-2 py-2 font-medium">Match & warnings</th>
                      <th className="px-2 py-2 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((r) => (
                      <tr key={r.rowNumber} className="border-b border-border/50 align-top">
                        <td className="px-2 py-2.5 tabular text-muted-foreground">{r.rowNumber}</td>
                        <td className="max-w-[300px] px-2 py-2.5">
                          <div className="font-medium">{String(r.parsed.title ?? Object.values(r.rawValues)[0] ?? "—")}</div>
                          <div className="line-clamp-2 text-xs text-muted-foreground">{Object.entries(r.rawValues).slice(1, 5).map(([k, v]) => `${k}: ${v}`).join(" · ")}</div>
                        </td>
                        <td className="max-w-[320px] px-2 py-2.5">
                          {r.status === "duplicate" && (
                            <div className="grid grid-cols-2 gap-2 rounded-md border border-[#E0CBB9] bg-[#F2E6DC]/60 p-2 text-xs">
                              <div><div className="font-semibold text-clay">Incoming</div>{String(r.parsed.title ?? "")}</div>
                              <div><div className="font-semibold text-clay">Existing</div>{r.duplicateOfTitle}</div>
                              {r.duplicateDiff?.length ? <div className="col-span-2 text-muted-foreground">Differs: {r.duplicateDiff.join(", ")}</div> : null}
                            </div>
                          )}
                          {r.warnings?.map((w, i) => (
                            <div key={i} className="mt-1 flex items-start gap-1 text-xs text-warn"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {w}</div>
                          ))}
                          {r.status === "new" && !r.warnings?.length && <Pill tone="teal">New</Pill>}
                          {r.status === "error" && <Pill tone="danger">Error</Pill>}
                        </td>
                        <td className="px-2 py-2.5">
                          <select
                            className={selectCls}
                            value={decisions[r.rowNumber] ?? "skip"}
                            onChange={(e) => setDecisions((d) => ({ ...d, [r.rowNumber]: e.target.value as ImportRowDecisionAction }))}
                            aria-label={`Action for row ${r.rowNumber}`}
                            data-testid={`select-decision-${r.rowNumber}`}
                          >
                            <option value="create">Create</option>
                            {r.duplicateOfId && <option value="update">Update existing</option>}
                            <option value="skip">Skip</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <div className="text-sm tabular">{counts.create} create · {counts.update} update · {counts.skip} skip</div>
                {isOwner ? (
                  <Button onClick={doCommit} disabled={commit.isPending} data-testid="button-commit-import">{commit.isPending ? "Committing…" : "Commit import"}</Button>
                ) : (
                  <span className="text-sm text-muted-foreground">Only the workspace owner can commit an import.</span>
                )}
              </div>
            </Section>
          </>
        )}

        <Section title="Import" italic="history">
          {batches.isLoading && <RowsSkeleton rows={3} />}
          {batches.isError && <ErrorState onRetry={() => batches.refetch()} />}
          {batches.data && !batches.data.length && <EmptyState compact title="No imports yet" />}
          {batches.data && batches.data.length > 0 && (
            <ul className="divide-y divide-border/50">
              {batches.data.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <div className="break-all font-medium">{b.fileName}{b.sheetName && ` · ${b.sheetName}`}</div>
                    <div className="text-xs text-muted-foreground">{b.actorName} · {fmtDateTime(b.createdAt)}</div>
                  </div>
                  <div className="flex gap-1.5 tabular"><Pill tone="teal">{b.createdCount} created</Pill><Pill tone="clay">{b.updatedCount} updated</Pill><Pill>{b.skippedCount} skipped</Pill></div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
