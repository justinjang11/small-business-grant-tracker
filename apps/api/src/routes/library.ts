import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  libraryItemsTable,
  libraryVersionsTable,
  applicationLibraryAttachmentsTable,
  applicationsTable,
  workspaceMembersTable,
} from "@workspace/db";
import {
  ListLibraryItemsQueryParams,
  CreateLibraryItemBody,
  UpdateLibraryItemParams,
  UpdateLibraryItemBody,
  ReplaceLibraryItemVersionParams,
  ReplaceLibraryItemVersionBody,
  AttachLibraryItemParams,
  AttachLibraryItemBody,
  DetachLibraryItemParams,
} from "@workspace/api-zod";
import { requireMember, isSafeWebUrl } from "../lib/auth";

const router: IRouter = Router();

const FINANCIAL_CATEGORIES = new Set([
  "financial_model",
  "budget",
  "lease_estimate",
]);

async function serializeLibraryItems(
  items: Array<typeof libraryItemsTable.$inferSelect>,
) {
  const [versions, attachments, apps, members] = await Promise.all([
    db
      .select()
      .from(libraryVersionsTable)
      .orderBy(desc(libraryVersionsTable.versionNumber)),
    db.select().from(applicationLibraryAttachmentsTable),
    db.select().from(applicationsTable),
    db.select().from(workspaceMembersTable),
  ]);

  const appById = new Map(apps.map((a) => [a.id, a]));
  const memberById = new Map(members.map((m) => [m.id, m]));

  return items.map((item) => {
    const itemVersions = versions
      .filter((v) => v.libraryItemId === item.id)
      .map((v) => ({
        id: v.id,
        versionNumber: v.versionNumber,
        fileName: v.fileName,
        mimeType: v.mimeType ?? null,
        fileSize: v.fileSize ?? null,
        objectPath: v.objectPath ?? null,
        webUrl: v.webUrl ?? null,
        uploadedByName: v.uploadedByMemberId
          ? (memberById.get(v.uploadedByMemberId)?.name ?? "Unknown")
          : "Unknown",
        createdAt: v.createdAt.toISOString(),
      }));

    const usedBy = attachments
      .filter((att) => att.libraryItemId === item.id)
      .map((att) => {
        const app = appById.get(att.applicationId);
        return {
          applicationId: att.applicationId,
          applicationTitle: app?.title ?? `Application #${att.applicationId}`,
          isPinnedToSubmission: att.isPinnedToSubmission,
        };
      });

    return {
      id: item.id,
      title: item.title,
      category: item.category as any,
      sourceType: item.sourceType as any,
      visibility: item.visibility as any,
      fileName: item.fileName ?? null,
      mimeType: item.mimeType ?? null,
      fileSize: item.fileSize ?? null,
      objectPath: item.objectPath ?? null,
      webUrl: item.webUrl ?? null,
      isPinned: item.isPinned,
      isArchived: item.isArchived,
      currentVersionNumber: item.currentVersionNumber,
      addedByName: item.addedByMemberId
        ? (memberById.get(item.addedByMemberId)?.name ?? "Unknown")
        : "Unknown",
      updatedAt: item.updatedAt.toISOString(),
      usedBy,
      versions: itemVersions,
    };
  });
}

router.get("/library", requireMember, async (req, res) => {
  const query = ListLibraryItemsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const all = await db
    .select()
    .from(libraryItemsTable)
    .orderBy(desc(libraryItemsTable.isPinned), desc(libraryItemsTable.updatedAt));

  const isOwner = req.member!.role === "owner";
  const search = query.data.search?.trim().toLowerCase() || "";
  const includeArchived = Boolean(query.data.includeArchived);

  let filtered = all.filter((item) => {
    if (!isOwner && item.visibility === "owner_only") return false;
    if (!includeArchived && item.isArchived) return false;
    return true;
  });

  if (search) {
    filtered = filtered.filter(
      (i) =>
        i.title.toLowerCase().includes(search) ||
        (i.fileName ?? "").toLowerCase().includes(search),
    );
  }
  if (query.data.category) {
    filtered = filtered.filter((i) => i.category === query.data.category);
  }
  if (query.data.pinnedOnly) {
    filtered = filtered.filter((i) => i.isPinned);
  }

  res.json(await serializeLibraryItems(filtered));
});

router.post("/library", requireMember, async (req, res) => {
  const parsed = CreateLibraryItemBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;
  if (!isSafeWebUrl(data.webUrl)) {
    res.status(400).json({ error: "URL must use http:// or https://." });
    return;
  }

  // Default financial materials to owner_only; collaborators can only add workspace-visible materials
  let visibility: "owner_only" | "workspace";
  if (req.member!.role === "owner") {
    visibility =
      data.visibility ??
      (FINANCIAL_CATEGORIES.has(data.category) ? "owner_only" : "workspace");
  } else {
    visibility = "workspace";
  }

  const [created] = await db
    .insert(libraryItemsTable)
    .values({
      title: data.title.trim(),
      category: data.category,
      sourceType: data.sourceType,
      visibility,
      fileName: data.fileName ?? null,
      mimeType: data.mimeType ?? null,
      fileSize: data.fileSize ?? null,
      objectPath: data.objectPath ?? null,
      webUrl: data.webUrl ?? null,
      providerFileId: data.providerFileId ?? null,
      providerDriveId: data.providerDriveId ?? null,
      currentVersionNumber: 1,
      addedByMemberId: req.member!.id,
    })
    .returning();

  await db.insert(libraryVersionsTable).values({
    libraryItemId: created.id,
    versionNumber: 1,
    fileName: data.fileName ?? data.title.trim(),
    mimeType: data.mimeType ?? null,
    fileSize: data.fileSize ?? null,
    objectPath: data.objectPath ?? null,
    webUrl: data.webUrl ?? null,
    uploadedByMemberId: req.member!.id,
  });

  const [serialized] = await serializeLibraryItems([created]);
  res.status(201).json(serialized);
});

router.patch("/library/:id", requireMember, async (req, res) => {
  const params = UpdateLibraryItemParams.safeParse(req.params);
  const body = UpdateLibraryItemBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid library update" });
    return;
  }

  const [existing] = await db
    .select()
    .from(libraryItemsTable)
    .where(eq(libraryItemsTable.id, params.data.id))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Library item not found" });
    return;
  }

  const isOwner = req.member!.role === "owner";
  if (!isOwner && existing.visibility === "owner_only") {
    res.status(403).json({ error: "Access denied" });
    return;
  }
  if (!isOwner && (body.data.visibility !== undefined || body.data.isArchived !== undefined)) {
    res.status(403).json({
      error: "Only the workspace owner can change sharing visibility or archive library items.",
    });
    return;
  }

  const [updated] = await db
    .update(libraryItemsTable)
    .set({
      ...(body.data.title !== undefined ? { title: body.data.title.trim() } : {}),
      ...(body.data.category !== undefined ? { category: body.data.category } : {}),
      ...(body.data.visibility !== undefined
        ? { visibility: body.data.visibility }
        : {}),
      ...(body.data.isPinned !== undefined ? { isPinned: body.data.isPinned } : {}),
      ...(body.data.isArchived !== undefined
        ? { isArchived: body.data.isArchived }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(libraryItemsTable.id, existing.id))
    .returning();

  const [serialized] = await serializeLibraryItems([updated]);
  res.json(serialized);
});

router.post("/library/:id/versions", requireMember, async (req, res) => {
  const params = ReplaceLibraryItemVersionParams.safeParse(req.params);
  const body = ReplaceLibraryItemVersionBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid replacement version payload" });
    return;
  }

  const [existing] = await db
    .select()
    .from(libraryItemsTable)
    .where(eq(libraryItemsTable.id, params.data.id))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Library item not found" });
    return;
  }

  if (existing.visibility === "owner_only" && req.member!.role !== "owner") {
    res.status(403).json({ error: "Access denied" });
    return;
  }

  const nextVersion = existing.currentVersionNumber + 1;

  await db.insert(libraryVersionsTable).values({
    libraryItemId: existing.id,
    versionNumber: nextVersion,
    fileName: body.data.fileName,
    mimeType: body.data.mimeType ?? null,
    fileSize: body.data.fileSize ?? null,
    objectPath: body.data.objectPath,
    uploadedByMemberId: req.member!.id,
  });

  const [updated] = await db
    .update(libraryItemsTable)
    .set({
      fileName: body.data.fileName,
      mimeType: body.data.mimeType ?? existing.mimeType,
      fileSize: body.data.fileSize ?? existing.fileSize,
      objectPath: body.data.objectPath,
      currentVersionNumber: nextVersion,
      updatedAt: new Date(),
    })
    .where(eq(libraryItemsTable.id, existing.id))
    .returning();

  const [serialized] = await serializeLibraryItems([updated]);
  res.json(serialized);
});

router.post(
  "/applications/:id/library-attachments",
  requireMember,
  async (req, res) => {
    const params = AttachLibraryItemParams.safeParse(req.params);
    const body = AttachLibraryItemBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid library attachment payload" });
      return;
    }

    const [item] = await db
      .select()
      .from(libraryItemsTable)
      .where(eq(libraryItemsTable.id, body.data.libraryItemId))
      .limit(1);
    if (!item) {
      res.status(404).json({ error: "Library item not found" });
      return;
    }

    if (item.visibility === "owner_only" && req.member!.role !== "owner") {
      res.status(403).json({ error: "You do not have access to this resource." });
      return;
    }

    const pin = Boolean(body.data.pinCurrentVersion);
    const [created] = await db
      .insert(applicationLibraryAttachmentsTable)
      .values({
        applicationId: params.data.id,
        libraryItemId: item.id,
        pinnedVersionNumber: pin ? item.currentVersionNumber : null,
        isPinnedToSubmission: pin,
      })
      .returning();

    res.status(201).json({
      id: created.id,
      applicationId: created.applicationId,
      libraryItemId: item.id,
      title: item.title,
      category: item.category,
      visibility: item.visibility,
      fileName: item.fileName ?? null,
      objectPath: item.objectPath ?? null,
      webUrl: item.webUrl ?? null,
      versionNumber: item.currentVersionNumber,
      isPinnedToSubmission: created.isPinnedToSubmission,
      restricted: false,
    });
  },
);

router.delete(
  "/applications/:id/library-attachments/:attachmentId",
  requireMember,
  async (req, res) => {
    const params = DetachLibraryItemParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid attachment id" });
      return;
    }
    await db
      .delete(applicationLibraryAttachmentsTable)
      .where(
        and(
          eq(applicationLibraryAttachmentsTable.id, params.data.attachmentId),
          eq(applicationLibraryAttachmentsTable.applicationId, params.data.id),
        ),
      );
    res.json({ success: true });
  },
);

export default router;
