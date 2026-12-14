import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { Workbook, Worksheet, Cell } from "documonster/excel";
import { ExcelCsv } from "documonster/excel/csv";
import {
  db,
  applicationsTable,
  checkpointsTable,
  applicationDocumentsTable,
  reviewsTable,
  commentsTable,
  libraryItemsTable,
  libraryVersionsTable,
  importBatchesTable,
  workspaceMembersTable,
} from "@workspace/db";
import {
  PreviewImportBody,
  CommitImportBody,
} from "@workspace/api-zod";
import { requireMember, requireOwner } from "../lib/auth";
import { ObjectStorageService } from "../lib/objectStorage";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

const MAX_IMPORT_ROWS = 2000;

const STAGE_SYNONYMS: Record<string, string> = {
  considering: "considering",
  prospect: "considering",
  research: "considering",
  identified: "considering",
  preparing: "preparing",
  "in progress": "preparing",
  drafting: "preparing",
  working: "preparing",
  submitted: "submitted",
  applied: "submitted",
  pending: "submitted",
  awarded: "awarded",
  won: "awarded",
  funded: "awarded",
  approved: "awarded",
  declined: "declined",
  rejected: "declined",
  denied: "declined",
  withdrawn: "withdrawn",
  closed: "closed_without_applying",
  "closed without applying": "closed_without_applying",
  "not applying": "closed_without_applying",
  passed: "closed_without_applying",
};

function normalizeKey(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function suggestColumnMapping(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  for (const h of headers) {
    const k = h.trim().toLowerCase();
    if (!k) continue;
    if (/(grant|opportunity|application|title|name)/.test(k) && !/(funder|org|owner|lead|file)/.test(k)) {
      if (!Object.values(mapping).includes("title")) mapping[h] = "title";
    } else if (/(funder|foundation|organization|sponsor|agency)/.test(k)) {
      if (!Object.values(mapping).includes("funder")) mapping[h] = "funder";
    } else if (/(program)/.test(k)) {
      if (!Object.values(mapping).includes("programName")) mapping[h] = "programName";
    } else if (/(cycle|year|round|cohort)/.test(k)) {
      if (!Object.values(mapping).includes("cycleYear")) mapping[h] = "cycleYear";
    } else if (/(stage|status)/.test(k)) {
      if (!Object.values(mapping).includes("stage")) mapping[h] = "stage";
    } else if (/(deadline|due date|cutoff|close date)/.test(k)) {
      if (!Object.values(mapping).includes("deadline")) mapping[h] = "deadline";
    } else if (/(awarded|award amount|won)/.test(k)) {
      if (!Object.values(mapping).includes("amountAwarded")) mapping[h] = "amountAwarded";
    } else if (/(received|paid)/.test(k)) {
      if (!Object.values(mapping).includes("amountReceived")) mapping[h] = "amountReceived";
    } else if (/(amount|request|funding|ask|grant size)/.test(k)) {
      if (!Object.values(mapping).includes("amountRequested")) mapping[h] = "amountRequested";
    } else if (/(owner|lead|assignee|contact|point)/.test(k)) {
      if (!Object.values(mapping).includes("owner")) mapping[h] = "owner";
    } else if (/(priority)/.test(k)) {
      if (!Object.values(mapping).includes("priority")) mapping[h] = "priority";
    } else if (/(draft|doc|drive|word|sharepoint|working)/.test(k)) {
      if (!Object.values(mapping).includes("draftUrl")) mapping[h] = "draftUrl";
    } else if (/(portal|apply|submission)/.test(k) && /(url|link)/.test(k)) {
      if (!Object.values(mapping).includes("portalUrl")) mapping[h] = "portalUrl";
    } else if (/(url|link|website)/.test(k)) {
      if (!Object.values(mapping).includes("officialUrl")) mapping[h] = "officialUrl";
    } else if (/(note|comment|description|summary)/.test(k)) {
      if (!Object.values(mapping).includes("teamNotes")) mapping[h] = "teamNotes";
    } else if (/(next action|next step)/.test(k)) {
      if (!Object.values(mapping).includes("nextAction")) mapping[h] = "nextAction";
    }
  }
  return mapping;
}

function parseCurrencyAmount(raw: string): { value: number | null; currency?: string; warning?: string } {
  const s = raw.trim();
  if (!s || /^(-|n\/a|tbd|unknown|none)$/i.test(s)) return { value: null };
  let currency: string | undefined;
  if (s.includes("€")) currency = "EUR";
  else if (s.includes("£")) currency = "GBP";
  else if (s.includes("$")) currency = "USD";
  const cleaned = s.replace(/[$,€£,\s]/g, "");
  const num = Number(cleaned);
  if (Number.isNaN(num)) {
    return { value: null, warning: `Unrecognized funding amount "${s}" (preserved as unknown)` };
  }
  return { value: num, currency };
}

function parseDeadlineValue(raw: string): {
  deadlineType: "fixed" | "rolling" | "unknown";
  deadlineDate: string | null;
  warning?: string;
} {
  const s = raw.trim();
  if (!s || /^(-|n\/a|unknown|none)$/i.test(s)) {
    return { deadlineType: "unknown", deadlineDate: null };
  }
  if (/rolling|ongoing|open/i.test(s)) {
    return { deadlineType: "rolling", deadlineDate: null };
  }
  if (/tbd|to be determined|varies/i.test(s)) {
    return { deadlineType: "unknown", deadlineDate: null };
  }
  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return { deadlineType: "fixed", deadlineDate: s };
  }
  // MM/DD/YYYY or DD/MM/YYYY check
  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += 2000;
    const isAmbiguous = a <= 12 && b <= 12 && a !== b;
    const month = a <= 12 ? a : b;
    const day = a <= 12 ? b : a;
    const ymd = `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return {
      deadlineType: "fixed",
      deadlineDate: ymd,
      warning: isAmbiguous
        ? `Ambiguous date "${s}" interpreted as ${ymd} (MM/DD/YYYY) — please confirm`
        : undefined,
    };
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return {
      deadlineType: "fixed",
      deadlineDate: parsed.toISOString().slice(0, 10),
    };
  }
  return {
    deadlineType: "unknown",
    deadlineDate: null,
    warning: `Could not parse deadline "${s}" — preserved as unknown`,
  };
}

async function loadWorkbookFromStorage(
  objectPath: string,
  fileName: string,
): Promise<Workbook.Handle> {
  const file = await objectStorageService.getObjectEntityFile(objectPath);
  const [buffer] = await file.download();
  if (fileName.toLowerCase().endsWith(".csv")) {
    return ExcelCsv.read(buffer, { sheetName: "Sheet1" });
  }
  return Workbook.read(buffer);
}

function extractSheetRows(
  sheet: Worksheet.Handle,
  headerRowIndex: number,
): {
  headers: string[];
  rows: Array<{
    rowNumber: number;
    rawValues: Record<string, string>;
    hyperlinks: Record<string, string>;
    formulaWarnings: string[];
  }>;
} {
  const dims = Worksheet.getDimensions(sheet);
  if (!dims) return { headers: [], rows: [] };

  const headerRow = headerRowIndex + 1;
  const headers: string[] = [];
  for (let c = dims.left; c <= dims.right; c++) {
    const pos = { row: headerRow, col: c };
    const val = (Cell.getDisplayText(sheet, pos) || Cell.getText(sheet, pos)).trim();
    headers.push(val || `Column ${c}`);
  }

  const rows: Array<{
    rowNumber: number;
    rawValues: Record<string, string>;
    hyperlinks: Record<string, string>;
    formulaWarnings: string[];
  }> = [];

  for (let r = headerRow + 1; r <= dims.bottom; r++) {
    if (rows.length >= MAX_IMPORT_ROWS) break;
    const rawValues: Record<string, string> = {};
    const hyperlinks: Record<string, string> = {};
    const formulaWarnings: string[] = [];
    let nonEmpty = false;

    for (let c = dims.left; c <= dims.right; c++) {
      const colName = headers[c - dims.left];
      const pos = { row: r, col: c };

      const formula = Cell.getFormula(sheet, pos);
      const cachedResult = formula !== undefined ? Cell.getResult(sheet, pos) : undefined;
      if (
        formula &&
        (cachedResult === undefined || cachedResult === null || cachedResult === "")
      ) {
        formulaWarnings.push(
          `Formula in "${colName}" has no cached value (formulas are never executed)`,
        );
      }

      let displayVal = "";
      const rawVal = Cell.getValue(sheet, pos);
      if (rawVal instanceof Date) {
        displayVal = rawVal.toISOString().slice(0, 10);
      } else if (cachedResult instanceof Date) {
        displayVal = cachedResult.toISOString().slice(0, 10);
      } else if (
        formula &&
        (cachedResult === undefined || cachedResult === null || cachedResult === "")
      ) {
        displayVal = "";
      } else {
        const dt = Cell.getDisplayText(sheet, pos).trim();
        displayVal = dt || Cell.getText(sheet, pos).trim();
      }

      const link = Cell.getHyperlink(sheet, pos);
      if (link) {
        hyperlinks[colName] = link;
      }

      if (displayVal) {
        nonEmpty = true;
        rawValues[colName] = displayVal;
      }
    }

    if (nonEmpty) {
      rows.push({
        rowNumber: r,
        rawValues,
        hyperlinks,
        formulaWarnings,
      });
    }
  }

  return { headers, rows };
}

function neutralizeFormula(val: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

router.post("/imports/preview", requireMember, async (req, res) => {
  const parsed = PreviewImportBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { objectPath, fileName } = parsed.data;
  const lower = fileName.toLowerCase();
  if (!lower.endsWith(".xlsx") && !lower.endsWith(".csv")) {
    res.status(400).json({
      error: "Unsupported file format. Please upload an .xlsx or .csv file.",
    });
    return;
  }

  try {
    const wb = await loadWorkbookFromStorage(objectPath, fileName);
    const worksheets = Workbook.listWorksheets(wb);
    const sheetNames = worksheets.map((s) => Worksheet.getName(s));
    if (sheetNames.length === 0) {
      res.status(400).json({ error: "Workbook contains no worksheets." });
      return;
    }

    const selectedSheet =
      parsed.data.sheetName && sheetNames.includes(parsed.data.sheetName)
        ? parsed.data.sheetName
        : sheetNames[0];
    const sheet = Workbook.getWorksheet(wb, selectedSheet);
    if (!sheet) {
      res.status(400).json({ error: `Worksheet "${selectedSheet}" not found.` });
      return;
    }

    // Auto-detect header row if not provided (first row with >= 2 non-empty cells)
    let headerRowIndex = parsed.data.headerRowIndex ?? 0;
    if (parsed.data.headerRowIndex === undefined || parsed.data.headerRowIndex === null) {
      const dims = Worksheet.getDimensions(sheet);
      if (dims) {
        for (let r = dims.top; r <= Math.min(dims.bottom, 16); r++) {
          let count = 0;
          for (let c = dims.left; c <= dims.right; c++) {
            if (Cell.getText(sheet, { row: r, col: c }).trim()) count++;
          }
          if (count >= 2) {
            headerRowIndex = r - 1;
            break;
          }
        }
      }
    }

    const { headers, rows } = extractSheetRows(sheet, headerRowIndex);
    const mapping =
      parsed.data.columnMapping && Object.keys(parsed.data.columnMapping).length > 0
        ? parsed.data.columnMapping
        : suggestColumnMapping(headers);

    const existingApps = await db.select().from(applicationsTable);
    const existingByDupKey = new Map(
      existingApps.map((a) => [
        `${normalizeKey(a.funder)}|${normalizeKey(a.programName || a.title)}|${normalizeKey(a.cycleYear)}`,
        a,
      ]),
    );

    let newCount = 0;
    let duplicateCount = 0;
    let warningCount = 0;
    let errorCount = 0;

    const previewRows = rows.map((row) => {
      const warnings = [...row.formulaWarnings];
      const mapped: Record<string, any> = {};
      const extraDetails: Record<string, string> = {};

      for (const [col, val] of Object.entries(row.rawValues)) {
        const targetField = mapping[col];
        if (!targetField || targetField === "ignore") {
          if (targetField !== "ignore") {
            extraDetails[col] = row.hyperlinks[col]
              ? `${val} (${row.hyperlinks[col]})`
              : val;
          }
          continue;
        }
        if (targetField === "draftUrl" || targetField === "officialUrl" || targetField === "portalUrl") {
          mapped[targetField] = row.hyperlinks[col] || val;
          if (row.hyperlinks[col] && val && val !== row.hyperlinks[col]) {
            mapped[`${targetField}Label`] = val;
          }
        } else {
          mapped[targetField] = val;
        }
      }

      if (!mapped.title) {
        warnings.push("Missing grant / opportunity name");
      }

      // Parse stage
      if (mapped.stage) {
        const normStage = STAGE_SYNONYMS[String(mapped.stage).trim().toLowerCase()];
        if (normStage) {
          mapped.stage = normStage;
        } else {
          warnings.push(
            `Unfamiliar status "${mapped.stage}" — will default to Considering unless mapped`,
          );
          mapped.originalStage = mapped.stage;
          mapped.stage = "considering";
        }
      } else {
        mapped.stage = "considering";
      }

      // Parse deadline
      if (mapped.deadline) {
        const dl = parseDeadlineValue(String(mapped.deadline));
        mapped.deadlineType = dl.deadlineType;
        mapped.deadlineDate = dl.deadlineDate;
        if (dl.warning) warnings.push(dl.warning);
      } else {
        mapped.deadlineType = "unknown";
        mapped.deadlineDate = null;
      }

      // Parse amounts
      for (const amtKey of ["amountRequested", "amountAwarded", "amountReceived"]) {
        if (mapped[amtKey]) {
          const parsedAmt = parseCurrencyAmount(String(mapped[amtKey]));
          mapped[amtKey] = parsedAmt.value;
          if (parsedAmt.currency) mapped.currency = parsedAmt.currency;
          if (parsedAmt.warning) warnings.push(parsedAmt.warning);
        }
      }

      mapped.extraDetails = extraDetails;

      // Duplicate detection
      const dupKey = `${normalizeKey(mapped.funder)}|${normalizeKey(mapped.programName || mapped.title)}|${normalizeKey(mapped.cycleYear)}`;
      const dupApp = mapped.title ? existingByDupKey.get(dupKey) : undefined;
      const duplicateDiff: string[] = [];
      if (dupApp) {
        if (mapped.stage && mapped.stage !== dupApp.stage) {
          duplicateDiff.push(`Stage: ${dupApp.stage} → ${mapped.stage}`);
        }
        if (mapped.deadlineDate && mapped.deadlineDate !== dupApp.deadlineDate) {
          duplicateDiff.push(
            `Deadline: ${dupApp.deadlineDate ?? "none"} → ${mapped.deadlineDate}`,
          );
        }
        if (
          typeof mapped.amountRequested === "number" &&
          mapped.amountRequested !== dupApp.amountRequested
        ) {
          duplicateDiff.push(
            `Requested: ${dupApp.amountRequested ?? "unknown"} → ${mapped.amountRequested}`,
          );
        }
      }

      let status: "new" | "duplicate" | "warning" | "error" = "new";
      if (!mapped.title) {
        status = "error";
        errorCount++;
      } else if (dupApp) {
        status = "duplicate";
        duplicateCount++;
      } else if (warnings.length > 0) {
        status = "warning";
        warningCount++;
      } else {
        newCount++;
      }

      return {
        rowNumber: row.rowNumber,
        status,
        rawValues: row.rawValues,
        parsed: mapped,
        warnings,
        duplicateOfId: dupApp?.id ?? null,
        duplicateOfTitle: dupApp?.title ?? null,
        duplicateDiff,
      };
    });

    res.json({
      fileName,
      objectPath,
      sheetNames,
      selectedSheet,
      headerRowIndex,
      headers,
      suggestedMapping: mapping,
      rows: previewRows,
      counts: {
        total: previewRows.length,
        newCount,
        duplicateCount,
        warningCount,
        errorCount,
      },
    });
  } catch (err) {
    req.log.error({ err }, "Import preview failed");
    res.status(400).json({
      error: "Unable to parse the uploaded spreadsheet. Ensure it is a valid .xlsx or .csv file.",
    });
  }
});

router.post("/imports/commit", requireOwner, async (req, res) => {
  const parsed = CommitImportBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;

  // Idempotency: prevent duplicate commits on retry or double-click
  const [existingBatch] = await db
    .select()
    .from(importBatchesTable)
    .where(eq(importBatchesTable.idempotencyKey, data.idempotencyKey))
    .limit(1);

  if (existingBatch) {
    res.json({
      id: existingBatch.id,
      fileName: existingBatch.fileName,
      sheetName: existingBatch.sheetName ?? null,
      actorName: existingBatch.actorName,
      createdCount: existingBatch.createdCount,
      updatedCount: existingBatch.updatedCount,
      skippedCount: existingBatch.skippedCount,
      libraryItemId: existingBatch.libraryItemId ?? null,
      affectedIds: existingBatch.affectedIds ?? [],
      createdAt: existingBatch.createdAt.toISOString(),
    });
    return;
  }

  const wb = await loadWorkbookFromStorage(data.objectPath, data.fileName);
  const sheet = Workbook.getWorksheet(wb, data.selectedSheet);
  if (!sheet) {
    res.status(400).json({ error: `Worksheet "${data.selectedSheet}" not found.` });
    return;
  }

  const { rows } = extractSheetRows(sheet, data.headerRowIndex);
  const rowByNum = new Map(rows.map((r) => [r.rowNumber, r]));
  const excludedSet = new Set(data.excludedExtraColumns ?? []);

  const result = await db.transaction(async (tx) => {
    // Save original workbook in Resource Library as migration reference
    const [libItem] = await tx
      .insert(libraryItemsTable)
      .values({
        title: `Migration workbook: ${data.fileName}`,
        category: "migration_reference",
        sourceType: "uploaded",
        visibility: "workspace",
        fileName: data.fileName,
        objectPath: data.objectPath,
        currentVersionNumber: 1,
        addedByMemberId: req.member!.id,
      })
      .returning();

    await tx.insert(libraryVersionsTable).values({
      libraryItemId: libItem.id,
      versionNumber: 1,
      fileName: data.fileName,
      objectPath: data.objectPath,
      uploadedByMemberId: req.member!.id,
    });

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const affectedIds: number[] = [];

    for (const dec of data.decisions) {
      if (dec.action === "skip") {
        skippedCount++;
        continue;
      }

      const row = rowByNum.get(dec.rowNumber);
      if (!row) {
        skippedCount++;
        continue;
      }

      const mapped: Record<string, any> = {};
      const importedDetails: Record<string, string> = {};

      for (const [col, val] of Object.entries(row.rawValues)) {
        const target = data.columnMapping[col];
        if (!target || target === "ignore") {
          if (target !== "ignore" && !excludedSet.has(col)) {
            importedDetails[col] = row.hyperlinks[col]
              ? `${val} (${row.hyperlinks[col]})`
              : val;
          }
          continue;
        }
        if (target === "draftUrl" || target === "officialUrl" || target === "portalUrl") {
          mapped[target] = row.hyperlinks[col] || val;
        } else {
          mapped[target] = val;
        }
      }

      const title = String(mapped.title || "").trim();
      if (!title) {
        skippedCount++;
        continue;
      }

      const stage =
        dec.overrideStage ||
        (mapped.stage
          ? (STAGE_SYNONYMS[String(mapped.stage).trim().toLowerCase()] ?? "considering")
          : "considering");

      const dl = dec.overrideDeadlineDate
        ? { deadlineType: "fixed" as const, deadlineDate: dec.overrideDeadlineDate }
        : mapped.deadline
          ? parseDeadlineValue(String(mapped.deadline))
          : { deadlineType: "unknown" as const, deadlineDate: null };

      const reqAmt = mapped.amountRequested
        ? parseCurrencyAmount(String(mapped.amountRequested))
        : { value: null };
      const awdAmt = mapped.amountAwarded
        ? parseCurrencyAmount(String(mapped.amountAwarded))
        : { value: null };
      const recAmt = mapped.amountReceived
        ? parseCurrencyAmount(String(mapped.amountReceived))
        : { value: null };

      if (dec.action === "update" && dec.duplicateTargetId) {
        const [existing] = await tx
          .select()
          .from(applicationsTable)
          .where(eq(applicationsTable.id, dec.duplicateTargetId))
          .limit(1);

        if (existing) {
          // Preserve existing non-blank fields when incoming values are blank
          await tx
            .update(applicationsTable)
            .set({
              ...(mapped.funder ? { funder: mapped.funder } : {}),
              ...(mapped.programName ? { programName: mapped.programName } : {}),
              ...(mapped.cycleYear ? { cycleYear: mapped.cycleYear } : {}),
              ...(mapped.officialUrl ? { officialUrl: mapped.officialUrl } : {}),
              ...(mapped.portalUrl ? { portalUrl: mapped.portalUrl } : {}),
              ...(mapped.teamNotes ? { teamNotes: mapped.teamNotes } : {}),
              ...(mapped.nextAction ? { nextAction: mapped.nextAction } : {}),
              ...(dl.deadlineDate ? { deadlineType: dl.deadlineType, deadlineDate: dl.deadlineDate } : {}),
              ...(reqAmt.value !== null ? { amountRequested: reqAmt.value } : {}),
              ...(awdAmt.value !== null ? { amountAwarded: awdAmt.value } : {}),
              ...(recAmt.value !== null ? { amountReceived: recAmt.value } : {}),
              ...(dec.overrideLeadMemberId ? { leadMemberId: dec.overrideLeadMemberId } : {}),
              stage,
              importedDetails: {
                ...(existing.importedDetails ?? {}),
                ...importedDetails,
              },
              version: existing.version + 1,
              updatedAt: new Date(),
            })
            .where(eq(applicationsTable.id, existing.id));

          updatedCount++;
          affectedIds.push(existing.id);
          continue;
        }
      }

      const [created] = await tx
        .insert(applicationsTable)
        .values({
          title,
          funder: mapped.funder || null,
          programName: mapped.programName || null,
          cycleYear: mapped.cycleYear || null,
          officialUrl: mapped.officialUrl || null,
          portalUrl: mapped.portalUrl || null,
          stage,
          priority:
            mapped.priority &&
            ["high", "medium", "low"].includes(String(mapped.priority).toLowerCase())
              ? String(mapped.priority).toLowerCase()
              : "medium",
          leadMemberId: dec.overrideLeadMemberId ?? req.member!.id,
          nextAction: mapped.nextAction || null,
          teamNotes: mapped.teamNotes || null,
          deadlineType: dl.deadlineType,
          deadlineDate: dl.deadlineDate,
          amountRequested: reqAmt.value,
          amountAwarded: awdAmt.value,
          amountReceived: recAmt.value,
          currency: reqAmt.currency || "USD",
          importedDetails,
          createdByMemberId: req.member!.id,
        })
        .returning();

      if (mapped.draftUrl) {
        const urlStr = String(mapped.draftUrl);
        const sourceType = urlStr.includes("docs.google.com") || urlStr.includes("drive.google.com")
          ? "google_drive"
          : urlStr.includes("sharepoint.com") || urlStr.includes("onedrive") || urlStr.includes("1drv.ms")
            ? "microsoft_365"
            : "external_url";

        await tx.insert(applicationDocumentsTable).values({
          applicationId: created.id,
          title: `${title} — Imported draft link`,
          sourceType,
          webUrl: urlStr,
          connectionStatus: sourceType === "external_url" ? "external_link" : "reconnect_required",
          isWorkingDraft: true,
          uploadedByMemberId: req.member!.id,
        });
      }

      createdCount++;
      affectedIds.push(created.id);
    }

    const [batch] = await tx
      .insert(importBatchesTable)
      .values({
        idempotencyKey: data.idempotencyKey,
        fileName: data.fileName,
        sheetName: data.selectedSheet,
        actorMemberId: req.member!.id,
        actorName: req.member!.name,
        createdCount,
        updatedCount,
        skippedCount,
        libraryItemId: libItem.id,
        affectedIds,
      })
      .returning();

    return batch;
  });

  res.json({
    id: result.id,
    fileName: result.fileName,
    sheetName: result.sheetName ?? null,
    actorName: result.actorName,
    createdCount: result.createdCount,
    updatedCount: result.updatedCount,
    skippedCount: result.skippedCount,
    libraryItemId: result.libraryItemId ?? null,
    affectedIds: result.affectedIds ?? [],
    createdAt: result.createdAt.toISOString(),
  });
});

router.get("/imports", requireMember, async (_req, res) => {
  const batches = await db
    .select()
    .from(importBatchesTable)
    .orderBy(desc(importBatchesTable.createdAt));

  res.json(
    batches.map((b) => ({
      id: b.id,
      fileName: b.fileName,
      sheetName: b.sheetName ?? null,
      actorName: b.actorName,
      createdCount: b.createdCount,
      updatedCount: b.updatedCount,
      skippedCount: b.skippedCount,
      libraryItemId: b.libraryItemId ?? null,
      affectedIds: b.affectedIds ?? [],
      createdAt: b.createdAt.toISOString(),
    })),
  );
});

// Owner-only full multi-table spreadsheet export with formula neutralization
router.get("/export/workbook", requireOwner, async (_req, res) => {
  const [apps, checkpoints, docs, reviews, comments, members] = await Promise.all([
    db.select().from(applicationsTable).orderBy(applicationsTable.id),
    db.select().from(checkpointsTable).orderBy(checkpointsTable.id),
    db.select().from(applicationDocumentsTable).orderBy(applicationDocumentsTable.id),
    db.select().from(reviewsTable).orderBy(reviewsTable.id),
    db.select().from(commentsTable).orderBy(commentsTable.id),
    db.select().from(workspaceMembersTable),
  ]);

  const memberById = new Map(members.map((m) => [m.id, m.name]));

  const wb = Workbook.create();

  const appendJsonSheet = (
    name: string,
    rows: Array<Record<string, string | number>>,
    emptyHeaders: string[],
  ) => {
    const ws = Workbook.addWorksheet(wb, name);
    if (rows.length > 0) {
      Worksheet.addJson(ws, rows);
    } else {
      Worksheet.addAoa(ws, [emptyHeaders]);
    }
  };

  appendJsonSheet(
    "Applications",
    apps.map((a) => ({
      ApplicationID: a.id,
      Title: neutralizeFormula(a.title),
      Funder: neutralizeFormula(a.funder),
      ProgramName: neutralizeFormula(a.programName),
      CycleYear: neutralizeFormula(a.cycleYear),
      Stage: a.stage,
      Priority: a.priority,
      EligibilityStatus: a.eligibilityStatus,
      DeadlineType: a.deadlineType,
      DeadlineDate: a.deadlineDate ?? "",
      DeadlineTime: a.deadlineTime ?? "",
      DeadlineTimezone: a.deadlineTimezone ?? "",
      Lead: a.leadMemberId ? neutralizeFormula(memberById.get(a.leadMemberId)) : "",
      NextAction: neutralizeFormula(a.nextAction),
      OfficialURL: neutralizeFormula(a.officialUrl),
      PortalURL: neutralizeFormula(a.portalUrl),
      Archived: a.isArchived ? "Yes" : "No",
      UpdatedAt: a.updatedAt.toISOString(),
    })),
    [
      "ApplicationID",
      "Title",
      "Funder",
      "ProgramName",
      "CycleYear",
      "Stage",
      "Priority",
      "EligibilityStatus",
      "DeadlineType",
      "DeadlineDate",
      "DeadlineTime",
      "DeadlineTimezone",
      "Lead",
      "NextAction",
      "OfficialURL",
      "PortalURL",
      "Archived",
      "UpdatedAt",
    ],
  );

  appendJsonSheet(
    "Outcomes",
    apps.map((a) => ({
      ApplicationID: a.id,
      Title: neutralizeFormula(a.title),
      Currency: a.currency,
      SubmittedAt: a.submittedAt ?? "",
      ConfirmationNumber: neutralizeFormula(a.confirmationNumber),
      DecisionDate: a.decisionDate ?? "",
      AmountRequested: a.amountRequested ?? "",
      AmountAwarded: a.amountAwarded ?? "",
      AmountReceived: a.amountReceived ?? "",
      ReceiptDate: a.receiptDate ?? "",
      DesignatedForLeaseGoal: a.designatedForLeaseGoal ? "Yes" : "No",
      AwardRestrictions: neutralizeFormula(a.awardRestrictions),
    })),
    [
      "ApplicationID",
      "Title",
      "Currency",
      "SubmittedAt",
      "ConfirmationNumber",
      "DecisionDate",
      "AmountRequested",
      "AmountAwarded",
      "AmountReceived",
      "ReceiptDate",
      "DesignatedForLeaseGoal",
      "AwardRestrictions",
    ],
  );

  appendJsonSheet(
    "Checkpoints",
    checkpoints.map((c) => ({
      CheckpointID: c.id,
      ApplicationID: c.applicationId,
      Action: neutralizeFormula(c.title),
      Assignee: c.assigneeId ? neutralizeFormula(memberById.get(c.assigneeId)) : "",
      DueDate: c.dueDate ?? "",
      Completed: c.completed ? "Yes" : "No",
      Note: neutralizeFormula(c.note),
    })),
    ["CheckpointID", "ApplicationID", "Action", "Assignee", "DueDate", "Completed", "Note"],
  );

  appendJsonSheet(
    "Documents",
    docs.map((d) => ({
      DocumentID: d.id,
      ApplicationID: d.applicationId,
      Title: neutralizeFormula(d.title),
      SourceType: d.sourceType,
      FileName: neutralizeFormula(d.fileName),
      WebURL: neutralizeFormula(d.webUrl),
      WorkingDraft: d.isWorkingDraft ? "Yes" : "No",
      FinalVersion: d.isFinalVersion ? "Yes" : "No",
      SubmittedCopy: d.isSubmittedCopy ? "Yes" : "No",
    })),
    [
      "DocumentID",
      "ApplicationID",
      "Title",
      "SourceType",
      "FileName",
      "WebURL",
      "WorkingDraft",
      "FinalVersion",
      "SubmittedCopy",
    ],
  );

  appendJsonSheet(
    "Reviews",
    reviews.map((r) => ({
      ReviewID: r.id,
      ApplicationID: r.applicationId,
      Round: r.roundNumber,
      Status: r.status,
      Requester: neutralizeFormula(memberById.get(r.requesterId)),
      Reviewer: neutralizeFormula(memberById.get(r.reviewerId)),
      DueDate: r.dueDate ?? "",
      RequestNote: neutralizeFormula(r.requestNote),
      ResponseNote: neutralizeFormula(r.responseNote),
    })),
    [
      "ReviewID",
      "ApplicationID",
      "Round",
      "Status",
      "Requester",
      "Reviewer",
      "DueDate",
      "RequestNote",
      "ResponseNote",
    ],
  );

  appendJsonSheet(
    "Comments",
    comments.map((c) => ({
      CommentID: c.id,
      ApplicationID: c.applicationId,
      Author: neutralizeFormula(memberById.get(c.authorId)),
      IsQuestion: c.isQuestion ? "Yes" : "No",
      Resolved: c.resolved ? "Yes" : "No",
      Body: neutralizeFormula(c.body),
      CreatedAt: c.createdAt.toISOString(),
    })),
    ["CommentID", "ApplicationID", "Author", "IsQuestion", "Resolved", "Body", "CreatedAt"],
  );

  const importedRows: Array<Record<string, string | number>> = [];
  for (const a of apps) {
    const details = a.importedDetails ?? {};
    for (const [key, val] of Object.entries(details)) {
      importedRows.push({
        ApplicationID: a.id,
        Title: neutralizeFormula(a.title),
        Column: neutralizeFormula(key),
        Value: neutralizeFormula(val),
      });
    }
  }
  appendJsonSheet("ImportedDetails", importedRows, [
    "ApplicationID",
    "Title",
    "Column",
    "Value",
  ]);

  const rawBuf = await Workbook.toBuffer(wb);
  const buf = Buffer.isBuffer(rawBuf) ? rawBuf : Buffer.from(rawBuf);
  const dateStamp = new Date().toISOString().slice(0, 10);
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="juniper-goods-grant-tracker-${dateStamp}.xlsx"`,
  );
  res.send(buf);
});

export default router;
