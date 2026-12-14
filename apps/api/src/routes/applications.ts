import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  applicationsTable,
  checkpointsTable,
  applicationDocumentsTable,
  documentVersionsTable,
  reviewsTable,
  commentsTable,
  applicationActivityTable,
  applicationLibraryAttachmentsTable,
  libraryItemsTable,
  libraryVersionsTable,
  notificationsTable,
  workspaceMembersTable,
} from "@workspace/db";
import {
  ListApplicationsQueryParams,
  CreateApplicationBody,
  GetApplicationParams,
  UpdateApplicationParams,
  UpdateApplicationBody,
  RecordSubmissionParams,
  RecordSubmissionBody,
  ArchiveApplicationParams,
  ArchiveApplicationBody,
  CreateCheckpointParams,
  CreateCheckpointBody,
  UpdateCheckpointParams,
  UpdateCheckpointBody,
  DeleteCheckpointParams,
  ListReviewsQueryParams,
  CreateReviewRequestParams,
  CreateReviewRequestBody,
  UpdateReviewParams,
  UpdateReviewBody,
  CreateCommentParams,
  CreateCommentBody,
  UpdateCommentParams,
  UpdateCommentBody,
  MarkNotificationReadParams,
} from "@workspace/api-zod";
import { requireMember, requireOwner, isSafeWebUrl } from "../lib/auth";
import { createNotification, recordActivity } from "../lib/notifications";

const router: IRouter = Router();

async function buildApplicationDetail(
  applicationId: number,
  viewerRole: "owner" | "collaborator",
) {
  const [app] = await db
    .select()
    .from(applicationsTable)
    .where(eq(applicationsTable.id, applicationId))
    .limit(1);

  if (!app) return null;

  const [
    members,
    checkpoints,
    documents,
    reviews,
    comments,
    activity,
    libAttachments,
    libItems,
    libVersions,
  ] = await Promise.all([
    db.select().from(workspaceMembersTable),
    db
      .select()
      .from(checkpointsTable)
      .where(eq(checkpointsTable.applicationId, applicationId))
      .orderBy(checkpointsTable.dueDate, checkpointsTable.id),
    db
      .select()
      .from(applicationDocumentsTable)
      .where(eq(applicationDocumentsTable.applicationId, applicationId))
      .orderBy(desc(applicationDocumentsTable.createdAt)),
    db
      .select()
      .from(reviewsTable)
      .where(eq(reviewsTable.applicationId, applicationId))
      .orderBy(desc(reviewsTable.roundNumber)),
    db
      .select()
      .from(commentsTable)
      .where(eq(commentsTable.applicationId, applicationId))
      .orderBy(commentsTable.createdAt),
    db
      .select()
      .from(applicationActivityTable)
      .where(eq(applicationActivityTable.applicationId, applicationId))
      .orderBy(desc(applicationActivityTable.createdAt)),
    db
      .select()
      .from(applicationLibraryAttachmentsTable)
      .where(eq(applicationLibraryAttachmentsTable.applicationId, applicationId)),
    db.select().from(libraryItemsTable),
    db.select().from(libraryVersionsTable),
  ]);

  const docIds = documents.map((d) => d.id);
  const allDocVersions =
    docIds.length > 0
      ? await db
          .select()
          .from(documentVersionsTable)
          .orderBy(desc(documentVersionsTable.versionNumber))
      : [];

  const memberById = new Map(members.map((m) => [m.id, m]));
  const docById = new Map(documents.map((d) => [d.id, d]));
  const libItemById = new Map(libItems.map((i) => [i.id, i]));
  const funderDate = app.deadlineType === "fixed" ? app.deadlineDate : null;

  const serializedCheckpoints = checkpoints.map((cp) => ({
    id: cp.id,
    applicationId: cp.applicationId,
    title: cp.title,
    assigneeId: cp.assigneeId ?? null,
    assigneeName: cp.assigneeId
      ? (memberById.get(cp.assigneeId)?.name ?? null)
      : null,
    dueDate: cp.dueDate ?? null,
    completed: cp.completed,
    completedAt: cp.completedAt ? cp.completedAt.toISOString() : null,
    note: cp.note ?? null,
    afterFunderDeadline: Boolean(funderDate && cp.dueDate && cp.dueDate > funderDate),
    createdAt: cp.createdAt.toISOString(),
  }));

  const serializedDocs = documents.map((doc) => ({
    id: doc.id,
    applicationId: doc.applicationId,
    title: doc.title,
    sourceType: doc.sourceType as any,
    fileName: doc.fileName ?? null,
    mimeType: doc.mimeType ?? null,
    fileSize: doc.fileSize ?? null,
    objectPath: doc.objectPath ?? null,
    webUrl: doc.webUrl ?? null,
    providerFileId: doc.providerFileId ?? null,
    providerDriveId: doc.providerDriveId ?? null,
    providerModifiedAt: doc.providerModifiedAt
      ? doc.providerModifiedAt.toISOString()
      : null,
    lastCheckedAt: doc.lastCheckedAt ? doc.lastCheckedAt.toISOString() : null,
    connectionStatus: doc.connectionStatus ?? null,
    isWorkingDraft: doc.isWorkingDraft,
    isFinalVersion: doc.isFinalVersion,
    isSubmittedCopy: doc.isSubmittedCopy,
    finalDesignatedByName: doc.finalDesignatedByMemberId
      ? (memberById.get(doc.finalDesignatedByMemberId)?.name ?? null)
      : null,
    finalDesignatedAt: doc.finalDesignatedAt
      ? doc.finalDesignatedAt.toISOString()
      : null,
    updatedSinceReview: doc.updatedSinceReview,
    uploadedByName: doc.uploadedByMemberId
      ? (memberById.get(doc.uploadedByMemberId)?.name ?? null)
      : null,
    versions: allDocVersions
      .filter((v) => v.documentId === doc.id)
      .map((v) => ({
        id: v.id,
        versionNumber: v.versionNumber,
        fileName: v.fileName,
        objectPath: v.objectPath ?? null,
        webUrl: v.webUrl ?? null,
        providerRevisionId: v.providerRevisionId ?? null,
        uploadedByName: v.uploadedByMemberId
          ? (memberById.get(v.uploadedByMemberId)?.name ?? "Unknown")
          : "Unknown",
        createdAt: v.createdAt.toISOString(),
      })),
    createdAt: doc.createdAt.toISOString(),
  }));

  const serializedReviews = reviews.map((rev) => {
    const doc = rev.documentId ? docById.get(rev.documentId) : null;
    const currentUrl = doc?.webUrl ?? doc?.objectPath ?? null;
    const targetChanged = Boolean(
      rev.targetDocumentUrl &&
        currentUrl &&
        rev.targetDocumentUrl !== currentUrl,
    );
    return {
      id: rev.id,
      applicationId: rev.applicationId,
      applicationTitle: app.title,
      funder: app.funder ?? null,
      roundNumber: rev.roundNumber,
      status: rev.status as any,
      requesterId: rev.requesterId,
      requesterName: memberById.get(rev.requesterId)?.name ?? "Unknown",
      reviewerId: rev.reviewerId,
      reviewerName: memberById.get(rev.reviewerId)?.name ?? "Unknown",
      documentId: rev.documentId ?? null,
      documentTitle: doc?.title ?? null,
      targetDocumentUrl: rev.targetDocumentUrl ?? null,
      targetDocumentChanged: targetChanged,
      requestNote: rev.requestNote,
      responseNote: rev.responseNote ?? null,
      dueDate: rev.dueDate ?? null,
      afterFunderDeadline: Boolean(
        funderDate && rev.dueDate && rev.dueDate > funderDate,
      ),
      respondedAt: rev.respondedAt ? rev.respondedAt.toISOString() : null,
      resolvedAt: rev.resolvedAt ? rev.resolvedAt.toISOString() : null,
      createdAt: rev.createdAt.toISOString(),
    };
  });

  const serializedComments = comments.map((c) => {
    const author = memberById.get(c.authorId);
    return {
      id: c.id,
      applicationId: c.applicationId,
      parentId: c.parentId ?? null,
      authorId: c.authorId,
      authorName: author?.name ?? "Unknown",
      authorRole: author?.role ?? "collaborator",
      body: c.body,
      isQuestion: c.isQuestion,
      assignedToId: c.assignedToId ?? null,
      assignedToName: c.assignedToId
        ? (memberById.get(c.assignedToId)?.name ?? null)
        : null,
      resolved: c.resolved,
      resolvedAt: c.resolvedAt ? c.resolvedAt.toISOString() : null,
      createdAt: c.createdAt.toISOString(),
    };
  });

  const serializedLibAttachments = libAttachments
    .map((att) => {
      const item = libItemById.get(att.libraryItemId);
      if (!item) return null;
      const restricted =
        item.visibility === "owner_only" && viewerRole !== "owner";
      const targetVersionNum = att.isPinnedToSubmission
        ? (att.pinnedVersionNumber ?? item.currentVersionNumber)
        : item.currentVersionNumber;
      const matchedVer = libVersions.find(
        (v) =>
          v.libraryItemId === item.id && v.versionNumber === targetVersionNum,
      );
      return {
        id: att.id,
        applicationId: att.applicationId,
        libraryItemId: item.id,
        title: restricted ? "Restricted owner-only resource" : item.title,
        category: item.category,
        visibility: item.visibility,
        fileName: restricted
          ? null
          : (matchedVer?.fileName ?? item.fileName ?? null),
        objectPath: restricted
          ? null
          : (matchedVer?.objectPath ?? item.objectPath ?? null),
        webUrl: restricted ? null : (matchedVer?.webUrl ?? item.webUrl ?? null),
        versionNumber: targetVersionNum,
        isPinnedToSubmission: att.isPinnedToSubmission,
        restricted,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    id: app.id,
    title: app.title,
    funder: app.funder ?? null,
    programName: app.programName ?? null,
    cycleYear: app.cycleYear ?? null,
    officialUrl: app.officialUrl ?? null,
    portalUrl: app.portalUrl ?? null,
    funderContact: app.funderContact ?? null,
    eligibilityCriteria: app.eligibilityCriteria ?? null,
    geographicRestrictions: app.geographicRestrictions ?? null,
    eligibleUses: app.eligibleUses ?? null,
    matchingRequirements: app.matchingRequirements ?? null,
    awardMin: app.awardMin ?? null,
    awardMax: app.awardMax ?? null,
    currency: app.currency,
    eligibilityStatus: app.eligibilityStatus as any,
    eligibilityReason: app.eligibilityReason ?? null,
    eligibilitySource: app.eligibilitySource ?? null,
    eligibleLeaseDeposits: app.eligibleLeaseDeposits ?? null,
    eligibleRent: app.eligibleRent ?? null,
    eligibleBuildout: app.eligibleBuildout ?? null,
    eligibleEquipment: app.eligibleEquipment ?? null,
    stage: app.stage as any,
    priority: app.priority as any,
    leadMemberId: app.leadMemberId ?? null,
    leadMemberName: app.leadMemberId
      ? (memberById.get(app.leadMemberId)?.name ?? null)
      : null,
    nextAction: app.nextAction ?? null,
    teamNotes: app.teamNotes ?? null,
    deadlineType: app.deadlineType as any,
    deadlineDate: app.deadlineDate ?? null,
    deadlineTime: app.deadlineTime ?? null,
    deadlineTimezone: app.deadlineTimezone ?? null,
    deadlineTimezoneMissing: Boolean(app.deadlineTime && !app.deadlineTimezone),
    submittedAt: app.submittedAt ?? null,
    confirmationNumber: app.confirmationNumber ?? null,
    receiptUrl: app.receiptUrl ?? null,
    decisionDate: app.decisionDate ?? null,
    amountRequested: app.amountRequested ?? null,
    amountAwarded: app.amountAwarded ?? null,
    amountReceived: app.amountReceived ?? null,
    receiptDate: app.receiptDate ?? null,
    awardRestrictions: app.awardRestrictions ?? null,
    designatedForLeaseGoal: app.designatedForLeaseGoal,
    importedDetails: app.importedDetails ?? {},
    isArchived: app.isArchived,
    isIncomplete:
      !app.funder || (app.deadlineType === "unknown" && !app.deadlineDate),
    createdByName: app.createdByMemberId
      ? (memberById.get(app.createdByMemberId)?.name ?? null)
      : null,
    version: app.version,
    createdAt: app.createdAt.toISOString(),
    updatedAt: app.updatedAt.toISOString(),
    checkpoints: serializedCheckpoints,
    documents: serializedDocs,
    reviews: serializedReviews,
    comments: serializedComments,
    activity: activity.map((act) => ({
      id: act.id,
      applicationId: act.applicationId,
      actorName: act.actorName,
      actionType: act.actionType,
      fieldName: act.fieldName ?? null,
      previousValue: act.previousValue ?? null,
      newValue: act.newValue ?? null,
      reason: act.reason ?? null,
      summary: act.summary,
      createdAt: act.createdAt.toISOString(),
    })),
    libraryAttachments: serializedLibAttachments,
  };
}

router.get("/applications", requireMember, async (req, res) => {
  const query = ListApplicationsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const [apps, checkpoints, reviews, members] = await Promise.all([
    db.select().from(applicationsTable),
    db.select().from(checkpointsTable),
    db.select().from(reviewsTable).orderBy(desc(reviewsTable.createdAt)),
    db.select().from(workspaceMembersTable),
  ]);

  const memberById = new Map(members.map((m) => [m.id, m]));
  const includeArchived = Boolean(query.data.includeArchived);
  const search = query.data.search?.trim().toLowerCase() || "";

  let filtered = apps.filter((a) => (includeArchived ? true : !a.isArchived));

  if (search) {
    filtered = filtered.filter(
      (a) =>
        a.title.toLowerCase().includes(search) ||
        (a.funder ?? "").toLowerCase().includes(search) ||
        (a.programName ?? "").toLowerCase().includes(search),
    );
  }
  if (query.data.stage) {
    filtered = filtered.filter((a) => a.stage === query.data.stage);
  }
  if (query.data.priority) {
    filtered = filtered.filter((a) => a.priority === query.data.priority);
  }
  if (query.data.ownerId) {
    filtered = filtered.filter((a) => a.leadMemberId === query.data.ownerId);
  }
  if (query.data.deadlineType) {
    filtered = filtered.filter(
      (a) => a.deadlineType === query.data.deadlineType,
    );
  }

  let summaries = filtered.map((a) => {
    const openCps = checkpoints
      .filter((c) => c.applicationId === a.id && !c.completed)
      .sort((x, y) => (x.dueDate ?? "9999").localeCompare(y.dueDate ?? "9999"));
    const nextCp = openCps[0];
    const latestReview = reviews.find((r) => r.applicationId === a.id);

    return {
      id: a.id,
      title: a.title,
      funder: a.funder ?? null,
      programName: a.programName ?? null,
      cycleYear: a.cycleYear ?? null,
      stage: a.stage as any,
      priority: a.priority as any,
      eligibilityStatus: a.eligibilityStatus as any,
      deadlineType: a.deadlineType as any,
      deadlineDate: a.deadlineDate ?? null,
      deadlineTime: a.deadlineTime ?? null,
      deadlineTimezone: a.deadlineTimezone ?? null,
      deadlineTimezoneMissing: Boolean(a.deadlineTime && !a.deadlineTimezone),
      leadMemberId: a.leadMemberId ?? null,
      leadMemberName: a.leadMemberId
        ? (memberById.get(a.leadMemberId)?.name ?? null)
        : null,
      nextAction: a.nextAction ?? nextCp?.title ?? null,
      nextActionAssigneeName: nextCp?.assigneeId
        ? (memberById.get(nextCp.assigneeId)?.name ?? null)
        : a.leadMemberId
          ? (memberById.get(a.leadMemberId)?.name ?? null)
          : null,
      nextCheckpointDate: nextCp?.dueDate ?? null,
      reviewState: latestReview?.status ?? null,
      amountRequested: a.amountRequested ?? null,
      amountAwarded: a.amountAwarded ?? null,
      amountReceived: a.amountReceived ?? null,
      designatedForLeaseGoal: a.designatedForLeaseGoal,
      currency: a.currency,
      isArchived: a.isArchived,
      isIncomplete:
        !a.funder || (a.deadlineType === "unknown" && !a.deadlineDate),
      version: a.version,
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
    };
  });

  if (query.data.reviewState) {
    summaries = summaries.filter(
      (s) => (s.reviewState ?? "none") === query.data.reviewState,
    );
  }

  const sortBy = query.data.sortBy ?? "next_deadline";
  summaries.sort((a, b) => {
    if (sortBy === "updated_at") {
      return b.updatedAt.localeCompare(a.updatedAt);
    }
    if (sortBy === "created_at") {
      return b.createdAt.localeCompare(a.createdAt);
    }
    const da = a.deadlineDate ?? "9999-12-31";
    const dbDate = b.deadlineDate ?? "9999-12-31";
    return da.localeCompare(dbDate);
  });

  res.json(summaries);
});

router.post("/applications", requireMember, async (req, res) => {
  const parsed = CreateApplicationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const member = req.member!;
  const data = parsed.data;

  // Idempotency guard for retry safety (e.g., Upload existing application retry)
  if (data.clientRequestId) {
    const [existing] = await db
      .select()
      .from(applicationsTable)
      .where(eq(applicationsTable.clientRequestId, data.clientRequestId))
      .limit(1);
    if (existing) {
      const detail = await buildApplicationDetail(
        existing.id,
        member.role as "owner" | "collaborator",
      );
      res.status(201).json(detail);
      return;
    }
  }

  // Only owner can create already-submitted/awarded records
  const requestedStage = data.stage ?? "considering";
  if (
    member.role !== "owner" &&
    (requestedStage === "submitted" || requestedStage === "awarded")
  ) {
    res.status(403).json({
      error: "Only the workspace owner can record submitted or awarded grants.",
    });
    return;
  }

  const [created] = await db
    .insert(applicationsTable)
    .values({
      title: data.title.trim(),
      funder: data.funder?.trim() || null,
      programName: data.programName?.trim() || null,
      cycleYear: data.cycleYear?.trim() || null,
      stage: requestedStage,
      priority: data.priority ?? "medium",
      deadlineType: data.deadlineType ?? (data.deadlineDate ? "fixed" : "unknown"),
      deadlineDate: data.deadlineDate || null,
      deadlineTime: data.deadlineTime || null,
      deadlineTimezone: data.deadlineTimezone || null,
      currency: (data.currency || "USD").toUpperCase(),
      nextAction: data.nextAction?.trim() || null,
      leadMemberId: member.id,
      createdByMemberId: member.id,
      clientRequestId: data.clientRequestId || null,
    })
    .returning();

  await recordActivity({
    applicationId: created.id,
    actorMemberId: member.id,
    actorName: member.name,
    actionType: "created",
    summary: `Created application "${created.title}" (${created.stage})`,
  });

  if (data.initialCheckpointTitle?.trim()) {
    await db.insert(checkpointsTable).values({
      applicationId: created.id,
      title: data.initialCheckpointTitle.trim(),
      dueDate: data.initialCheckpointDueDate || null,
      assigneeId: member.id,
    });
  }

  if (data.initialFiles && data.initialFiles.length > 0) {
    for (let i = 0; i < data.initialFiles.length; i++) {
      const f = data.initialFiles[i];
      const [doc] = await db
        .insert(applicationDocumentsTable)
        .values({
          applicationId: created.id,
          title: f.fileName,
          sourceType: "uploaded",
          fileName: f.fileName,
          mimeType: f.mimeType,
          fileSize: f.fileSize,
          objectPath: f.objectPath,
          connectionStatus: "uploaded_local",
          isWorkingDraft: f.isWorkingDraft ?? i === 0,
          uploadedByMemberId: member.id,
        })
        .returning();

      await db.insert(documentVersionsTable).values({
        documentId: doc.id,
        versionNumber: 1,
        fileName: f.fileName,
        objectPath: f.objectPath,
        uploadedByMemberId: member.id,
      });
    }
  }

  const detail = await buildApplicationDetail(
    created.id,
    member.role as "owner" | "collaborator",
  );
  res.status(201).json(detail);
});

router.get("/applications/:id", requireMember, async (req, res) => {
  const params = GetApplicationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid application id" });
    return;
  }

  const detail = await buildApplicationDetail(
    params.data.id,
    req.member!.role as "owner" | "collaborator",
  );
  if (!detail) {
    res.status(404).json({ error: "Application not found" });
    return;
  }
  res.json(detail);
});

router.patch("/applications/:id", requireMember, async (req, res) => {
  const params = UpdateApplicationParams.safeParse(req.params);
  const body = UpdateApplicationBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid application update payload" });
    return;
  }

  const member = req.member!;
  const data = body.data;

  // Validate web URLs
  if (
    !isSafeWebUrl(data.officialUrl) ||
    !isSafeWebUrl(data.portalUrl)
  ) {
    res.status(400).json({
      error: "Only http:// and https:// URLs are allowed.",
    });
    return;
  }

  // Enforce owner-only fields: stage -> submitted/awarded/declined, outcome & money fields
  const isOwnerOnlyEdit =
    data.decisionDate !== undefined ||
    data.amountAwarded !== undefined ||
    data.amountReceived !== undefined ||
    data.receiptDate !== undefined ||
    data.awardRestrictions !== undefined ||
    data.designatedForLeaseGoal !== undefined ||
    (data.stage !== undefined &&
      ["submitted", "awarded", "declined"].includes(data.stage));

  if (isOwnerOnlyEdit && member.role !== "owner") {
    res.status(403).json({
      error:
        "Only the workspace owner can record submissions, outcomes, or funds received. Suggest a change in a comment instead.",
      code: "OWNER_ONLY",
    });
    return;
  }

  const [existing] = await db
    .select()
    .from(applicationsTable)
    .where(eq(applicationsTable.id, params.data.id))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: "Application not found" });
    return;
  }

  // Optimistic concurrency check
  if (
    data.expectedVersion !== undefined &&
    data.expectedVersion !== existing.version
  ) {
    const latest = await buildApplicationDetail(
      existing.id,
      member.role as "owner" | "collaborator",
    );
    res.status(409).json({
      error:
        "This record was updated by another teammate since you opened it. Review the latest version before overwriting.",
      latest,
    });
    return;
  }

  const updateFields: Record<string, any> = {
    version: existing.version + 1,
    updatedAt: new Date(),
  };

  const trackedFields: Array<{ key: keyof typeof data; label: string }> = [
    { key: "stage", label: "Stage" },
    { key: "deadlineDate", label: "Funder deadline" },
    { key: "deadlineType", label: "Deadline type" },
    { key: "leadMemberId", label: "Application lead" },
    { key: "priority", label: "Priority" },
    { key: "amountRequested", label: "Amount requested" },
    { key: "amountAwarded", label: "Amount awarded" },
    { key: "amountReceived", label: "Amount received" },
    { key: "designatedForLeaseGoal", label: "Lease funding designation" },
  ];

  const allowedKeys = [
    "title",
    "funder",
    "programName",
    "cycleYear",
    "officialUrl",
    "portalUrl",
    "funderContact",
    "eligibilityCriteria",
    "geographicRestrictions",
    "eligibleUses",
    "matchingRequirements",
    "awardMin",
    "awardMax",
    "currency",
    "eligibilityStatus",
    "eligibilityReason",
    "eligibilitySource",
    "eligibleLeaseDeposits",
    "eligibleRent",
    "eligibleBuildout",
    "eligibleEquipment",
    "stage",
    "priority",
    "leadMemberId",
    "nextAction",
    "teamNotes",
    "deadlineType",
    "deadlineDate",
    "deadlineTime",
    "deadlineTimezone",
    "decisionDate",
    "amountRequested",
    "amountAwarded",
    "amountReceived",
    "receiptDate",
    "awardRestrictions",
    "designatedForLeaseGoal",
  ] as const;

  for (const key of allowedKeys) {
    if (data[key] !== undefined) {
      updateFields[key] = data[key];
    }
  }

  await db
    .update(applicationsTable)
    .set(updateFields)
    .where(eq(applicationsTable.id, existing.id));

  for (const tf of trackedFields) {
    const nextVal = data[tf.key];
    const prevVal = (existing as any)[tf.key];
    if (nextVal !== undefined && String(nextVal ?? "") !== String(prevVal ?? "")) {
      await recordActivity({
        applicationId: existing.id,
        actorMemberId: member.id,
        actorName: member.name,
        actionType: "field_updated",
        fieldName: tf.label,
        previousValue: prevVal !== null && prevVal !== undefined ? String(prevVal) : "none",
        newValue: nextVal !== null && nextVal !== undefined ? String(nextVal) : "none",
        reason: data.correctionReason ?? null,
        summary: `Updated ${tf.label} from ${prevVal ?? "none"} to ${nextVal ?? "none"}`,
      });
    }
  }

  const detail = await buildApplicationDetail(
    existing.id,
    member.role as "owner" | "collaborator",
  );
  res.json(detail);
});

router.post("/applications/:id/submit", requireOwner, async (req, res) => {
  const params = RecordSubmissionParams.safeParse(req.params);
  const body = RecordSubmissionBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid submission payload" });
    return;
  }

  if (!isSafeWebUrl(body.data.receiptUrl)) {
    res.status(400).json({ error: "Receipt URL must use http:// or https://." });
    return;
  }

  const [existing] = await db
    .select()
    .from(applicationsTable)
    .where(eq(applicationsTable.id, params.data.id))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: "Application not found" });
    return;
  }

  await db
    .update(applicationsTable)
    .set({
      stage: "submitted",
      submittedAt: body.data.submittedAt,
      confirmationNumber: body.data.confirmationNumber ?? existing.confirmationNumber,
      receiptUrl: body.data.receiptUrl ?? existing.receiptUrl,
      amountRequested:
        body.data.amountRequested !== undefined
          ? body.data.amountRequested
          : existing.amountRequested,
      version: existing.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(applicationsTable.id, existing.id));

  // Pin any attached Resource Library items to their current version at submission time
  const attachments = await db
    .select()
    .from(applicationLibraryAttachmentsTable)
    .where(eq(applicationLibraryAttachmentsTable.applicationId, existing.id));
  for (const att of attachments) {
    if (!att.isPinnedToSubmission) {
      const [item] = await db
        .select()
        .from(libraryItemsTable)
        .where(eq(libraryItemsTable.id, att.libraryItemId))
        .limit(1);
      if (item) {
        await db
          .update(applicationLibraryAttachmentsTable)
          .set({
            isPinnedToSubmission: true,
            pinnedVersionNumber: item.currentVersionNumber,
          })
          .where(eq(applicationLibraryAttachmentsTable.id, att.id));
      }
    }
  }

  if (body.data.followUpDate) {
    await db.insert(checkpointsTable).values({
      applicationId: existing.id,
      title: body.data.followUpNote?.trim() || "Follow up on funder decision",
      assigneeId: req.member!.id,
      dueDate: body.data.followUpDate,
    });
  }

  await recordActivity({
    applicationId: existing.id,
    actorMemberId: req.member!.id,
    actorName: req.member!.name,
    actionType: "submitted",
    fieldName: "Stage",
    previousValue: existing.stage,
    newValue: "submitted",
    summary: `Recorded submission on ${body.data.submittedAt}${body.data.confirmationNumber ? ` (Confirmation #${body.data.confirmationNumber})` : ""}`,
  });

  const detail = await buildApplicationDetail(existing.id, "owner");
  res.json(detail);
});

router.post("/applications/:id/archive", requireOwner, async (req, res) => {
  const params = ArchiveApplicationParams.safeParse(req.params);
  const body = ArchiveApplicationBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid archive payload" });
    return;
  }

  const [existing] = await db
    .select()
    .from(applicationsTable)
    .where(eq(applicationsTable.id, params.data.id))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Application not found" });
    return;
  }

  await db
    .update(applicationsTable)
    .set({
      isArchived: body.data.archived,
      version: existing.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(applicationsTable.id, existing.id));

  await recordActivity({
    applicationId: existing.id,
    actorMemberId: req.member!.id,
    actorName: req.member!.name,
    actionType: body.data.archived ? "archived" : "restored",
    summary: body.data.archived
      ? "Archived application"
      : "Restored application from archive",
  });

  const detail = await buildApplicationDetail(existing.id, "owner");
  res.json(detail);
});

// Checkpoints
router.post("/applications/:id/checkpoints", requireMember, async (req, res) => {
  const params = CreateCheckpointParams.safeParse(req.params);
  const body = CreateCheckpointBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid checkpoint input" });
    return;
  }

  const [app] = await db
    .select()
    .from(applicationsTable)
    .where(eq(applicationsTable.id, params.data.id))
    .limit(1);
  if (!app) {
    res.status(404).json({ error: "Application not found" });
    return;
  }

  const [created] = await db
    .insert(checkpointsTable)
    .values({
      applicationId: app.id,
      title: body.data.title.trim(),
      assigneeId: body.data.assigneeId ?? null,
      dueDate: body.data.dueDate || null,
      note: body.data.note?.trim() || null,
    })
    .returning();

  let assigneeName: string | null = null;
  if (created.assigneeId) {
    const [assignee] = await db
      .select()
      .from(workspaceMembersTable)
      .where(eq(workspaceMembersTable.id, created.assigneeId))
      .limit(1);
    assigneeName = assignee?.name ?? null;
    if (assignee && assignee.id !== req.member!.id) {
      await createNotification({
        recipientMemberId: assignee.id,
        type: "checkpoint_assigned",
        title: `Assigned task on ${app.title}`,
        message: `${req.member!.name} assigned you: "${created.title}"${created.dueDate ? ` (due ${created.dueDate})` : ""}`,
        linkPath: `/applications/${app.id}`,
      });
    }
  }

  const funderDate = app.deadlineType === "fixed" ? app.deadlineDate : null;
  res.status(201).json({
    id: created.id,
    applicationId: created.applicationId,
    title: created.title,
    assigneeId: created.assigneeId ?? null,
    assigneeName,
    dueDate: created.dueDate ?? null,
    completed: created.completed,
    completedAt: null,
    note: created.note ?? null,
    afterFunderDeadline: Boolean(
      funderDate && created.dueDate && created.dueDate > funderDate,
    ),
    createdAt: created.createdAt.toISOString(),
  });
});

router.patch("/checkpoints/:id", requireMember, async (req, res) => {
  const params = UpdateCheckpointParams.safeParse(req.params);
  const body = UpdateCheckpointBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid checkpoint update" });
    return;
  }

  const [existing] = await db
    .select()
    .from(checkpointsTable)
    .where(eq(checkpointsTable.id, params.data.id))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Checkpoint not found" });
    return;
  }

  const [updated] = await db
    .update(checkpointsTable)
    .set({
      ...(body.data.title !== undefined ? { title: body.data.title.trim() } : {}),
      ...(body.data.assigneeId !== undefined
        ? { assigneeId: body.data.assigneeId }
        : {}),
      ...(body.data.dueDate !== undefined ? { dueDate: body.data.dueDate } : {}),
      ...(body.data.note !== undefined ? { note: body.data.note } : {}),
      ...(body.data.completed !== undefined
        ? {
            completed: body.data.completed,
            completedAt: body.data.completed ? new Date() : null,
          }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(checkpointsTable.id, existing.id))
    .returning();

  const [app] = await db
    .select()
    .from(applicationsTable)
    .where(eq(applicationsTable.id, updated.applicationId))
    .limit(1);

  let assigneeName: string | null = null;
  if (updated.assigneeId) {
    const [assignee] = await db
      .select()
      .from(workspaceMembersTable)
      .where(eq(workspaceMembersTable.id, updated.assigneeId))
      .limit(1);
    assigneeName = assignee?.name ?? null;
  }

  const funderDate =
    app && app.deadlineType === "fixed" ? app.deadlineDate : null;

  res.json({
    id: updated.id,
    applicationId: updated.applicationId,
    title: updated.title,
    assigneeId: updated.assigneeId ?? null,
    assigneeName,
    dueDate: updated.dueDate ?? null,
    completed: updated.completed,
    completedAt: updated.completedAt ? updated.completedAt.toISOString() : null,
    note: updated.note ?? null,
    afterFunderDeadline: Boolean(
      funderDate && updated.dueDate && updated.dueDate > funderDate,
    ),
    createdAt: updated.createdAt.toISOString(),
  });
});

router.delete("/checkpoints/:id", requireMember, async (req, res) => {
  const params = DeleteCheckpointParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid checkpoint id" });
    return;
  }
  await db
    .delete(checkpointsTable)
    .where(eq(checkpointsTable.id, params.data.id));
  res.json({ success: true });
});

// Reviews
router.get("/reviews", requireMember, async (req, res) => {
  const query = ListReviewsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const [reviews, apps, members, docs] = await Promise.all([
    db.select().from(reviewsTable).orderBy(desc(reviewsTable.createdAt)),
    db.select().from(applicationsTable),
    db.select().from(workspaceMembersTable),
    db.select().from(applicationDocumentsTable),
  ]);

  const appById = new Map(apps.map((a) => [a.id, a]));
  const memberById = new Map(members.map((m) => [m.id, m]));
  const docById = new Map(docs.map((d) => [d.id, d]));

  let list = reviews.filter((r) => {
    const app = appById.get(r.applicationId);
    return app && !app.isArchived;
  });

  if (query.data.mine) {
    list = list.filter((r) => r.reviewerId === req.member!.id);
  }
  if (query.data.status) {
    list = list.filter((r) => r.status === query.data.status);
  }

  res.json(
    list.map((rev) => {
      const app = appById.get(rev.applicationId);
      const doc = rev.documentId ? docById.get(rev.documentId) : null;
      const funderDate =
        app && app.deadlineType === "fixed" ? app.deadlineDate : null;
      const currentUrl = doc?.webUrl ?? doc?.objectPath ?? null;
      return {
        id: rev.id,
        applicationId: rev.applicationId,
        applicationTitle: app?.title ?? null,
        funder: app?.funder ?? null,
        roundNumber: rev.roundNumber,
        status: rev.status as any,
        requesterId: rev.requesterId,
        requesterName: memberById.get(rev.requesterId)?.name ?? "Unknown",
        reviewerId: rev.reviewerId,
        reviewerName: memberById.get(rev.reviewerId)?.name ?? "Unknown",
        documentId: rev.documentId ?? null,
        documentTitle: doc?.title ?? null,
        targetDocumentUrl: rev.targetDocumentUrl ?? null,
        targetDocumentChanged: Boolean(
          rev.targetDocumentUrl &&
            currentUrl &&
            rev.targetDocumentUrl !== currentUrl,
        ),
        requestNote: rev.requestNote,
        responseNote: rev.responseNote ?? null,
        dueDate: rev.dueDate ?? null,
        afterFunderDeadline: Boolean(
          funderDate && rev.dueDate && rev.dueDate > funderDate,
        ),
        respondedAt: rev.respondedAt ? rev.respondedAt.toISOString() : null,
        resolvedAt: rev.resolvedAt ? rev.resolvedAt.toISOString() : null,
        createdAt: rev.createdAt.toISOString(),
      };
    }),
  );
});

router.post("/applications/:id/reviews", requireMember, async (req, res) => {
  const params = CreateReviewRequestParams.safeParse(req.params);
  const body = CreateReviewRequestBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid review request payload" });
    return;
  }

  const [app] = await db
    .select()
    .from(applicationsTable)
    .where(eq(applicationsTable.id, params.data.id))
    .limit(1);
  if (!app) {
    res.status(404).json({ error: "Application not found" });
    return;
  }

  if (body.data.clientRequestId) {
    const [dup] = await db
      .select()
      .from(reviewsTable)
      .where(eq(reviewsTable.clientRequestId, body.data.clientRequestId))
      .limit(1);
    if (dup) {
      const members = await db.select().from(workspaceMembersTable);
      const memberById = new Map(members.map((m) => [m.id, m]));
      res.status(201).json({
        id: dup.id,
        applicationId: dup.applicationId,
        applicationTitle: app.title,
        funder: app.funder ?? null,
        roundNumber: dup.roundNumber,
        status: dup.status as any,
        requesterId: dup.requesterId,
        requesterName: memberById.get(dup.requesterId)?.name ?? "Unknown",
        reviewerId: dup.reviewerId,
        reviewerName: memberById.get(dup.reviewerId)?.name ?? "Unknown",
        documentId: dup.documentId ?? null,
        documentTitle: null,
        targetDocumentUrl: dup.targetDocumentUrl ?? null,
        targetDocumentChanged: false,
        requestNote: dup.requestNote,
        responseNote: dup.responseNote ?? null,
        dueDate: dup.dueDate ?? null,
        afterFunderDeadline: false,
        respondedAt: dup.respondedAt ? dup.respondedAt.toISOString() : null,
        resolvedAt: dup.resolvedAt ? dup.resolvedAt.toISOString() : null,
        createdAt: dup.createdAt.toISOString(),
      });
      return;
    }
  }

  const existingRounds = await db
    .select()
    .from(reviewsTable)
    .where(eq(reviewsTable.applicationId, app.id));
  const roundNumber = existingRounds.length + 1;

  let targetDoc: typeof applicationDocumentsTable.$inferSelect | null = null;
  if (body.data.documentId) {
    const [d] = await db
      .select()
      .from(applicationDocumentsTable)
      .where(eq(applicationDocumentsTable.id, body.data.documentId))
      .limit(1);
    targetDoc = d ?? null;
  }

  const [created] = await db
    .insert(reviewsTable)
    .values({
      applicationId: app.id,
      roundNumber,
      status: "requested",
      requesterId: req.member!.id,
      reviewerId: body.data.reviewerId,
      documentId: targetDoc?.id ?? null,
      targetDocumentUrl: targetDoc?.webUrl ?? targetDoc?.objectPath ?? null,
      targetDocumentRevision: targetDoc?.providerRevisionId ?? null,
      requestNote: body.data.requestNote.trim(),
      dueDate: body.data.dueDate || null,
      clientRequestId: body.data.clientRequestId || null,
    })
    .returning();

  const [reviewer] = await db
    .select()
    .from(workspaceMembersTable)
    .where(eq(workspaceMembersTable.id, body.data.reviewerId))
    .limit(1);

  if (reviewer && reviewer.id !== req.member!.id) {
    await createNotification({
      recipientMemberId: reviewer.id,
      type: "review_requested",
      title: `Review requested: ${app.title}`,
      message: `${req.member!.name} requested Round ${roundNumber} review: "${created.requestNote}"`,
      linkPath: `/applications/${app.id}`,
    });
  }

  await recordActivity({
    applicationId: app.id,
    actorMemberId: req.member!.id,
    actorName: req.member!.name,
    actionType: "review_requested",
    summary: `Requested Round ${roundNumber} review from ${reviewer?.name ?? "teammate"}`,
  });

  const funderDate = app.deadlineType === "fixed" ? app.deadlineDate : null;

  res.status(201).json({
    id: created.id,
    applicationId: created.applicationId,
    applicationTitle: app.title,
    funder: app.funder ?? null,
    roundNumber: created.roundNumber,
    status: created.status as any,
    requesterId: created.requesterId,
    requesterName: req.member!.name,
    reviewerId: created.reviewerId,
    reviewerName: reviewer?.name ?? "Unknown",
    documentId: created.documentId ?? null,
    documentTitle: targetDoc?.title ?? null,
    targetDocumentUrl: created.targetDocumentUrl ?? null,
    targetDocumentChanged: false,
    requestNote: created.requestNote,
    responseNote: null,
    dueDate: created.dueDate ?? null,
    afterFunderDeadline: Boolean(
      funderDate && created.dueDate && created.dueDate > funderDate,
    ),
    respondedAt: null,
    resolvedAt: null,
    createdAt: created.createdAt.toISOString(),
  });
});

router.patch("/reviews/:id", requireMember, async (req, res) => {
  const params = UpdateReviewParams.safeParse(req.params);
  const body = UpdateReviewBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid review update payload" });
    return;
  }

  const [existing] = await db
    .select()
    .from(reviewsTable)
    .where(eq(reviewsTable.id, params.data.id))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Review not found" });
    return;
  }

  const nextStatus = body.data.status ?? existing.status;
  const isReturningFeedback =
    nextStatus === "changes_suggested" || nextStatus === "ready";
  const isResolving = nextStatus === "resolved";

  const [updated] = await db
    .update(reviewsTable)
    .set({
      status: nextStatus,
      ...(body.data.responseNote !== undefined
        ? { responseNote: body.data.responseNote }
        : {}),
      ...(body.data.reviewerId !== undefined
        ? { reviewerId: body.data.reviewerId }
        : {}),
      ...(isReturningFeedback ? { respondedAt: new Date() } : {}),
      ...(isResolving ? { resolvedAt: new Date() } : {}),
      updatedAt: new Date(),
    })
    .where(eq(reviewsTable.id, existing.id))
    .returning();

  // If review returned feedback on a document, record lastReviewedRevisionId and clear updatedSinceReview
  if (isReturningFeedback && updated.documentId) {
    const [doc] = await db
      .select()
      .from(applicationDocumentsTable)
      .where(eq(applicationDocumentsTable.id, updated.documentId))
      .limit(1);
    if (doc) {
      await db
        .update(applicationDocumentsTable)
        .set({
          lastReviewedRevisionId: doc.providerRevisionId ?? `reviewed-${Date.now()}`,
          updatedSinceReview: false,
        })
        .where(eq(applicationDocumentsTable.id, doc.id));
    }
  }

  const [app] = await db
    .select()
    .from(applicationsTable)
    .where(eq(applicationsTable.id, updated.applicationId))
    .limit(1);
  const members = await db.select().from(workspaceMembersTable);
  const memberById = new Map(members.map((m) => [m.id, m]));

  if (isReturningFeedback && updated.requesterId !== req.member!.id && app) {
    await createNotification({
      recipientMemberId: updated.requesterId,
      type: "review_returned",
      title: `Feedback returned on ${app.title}`,
      message: `${req.member!.name} marked Round ${updated.roundNumber} as "${nextStatus === "ready" ? "Ready from my side" : "Changes suggested"}"`,
      linkPath: `/applications/${app.id}`,
    });
  }

  if (app) {
    await recordActivity({
      applicationId: app.id,
      actorMemberId: req.member!.id,
      actorName: req.member!.name,
      actionType: "review_updated",
      summary: `Round ${updated.roundNumber} review updated to "${nextStatus.replace(/_/g, " ")}"`,
    });
  }

  const funderDate =
    app && app.deadlineType === "fixed" ? app.deadlineDate : null;

  res.json({
    id: updated.id,
    applicationId: updated.applicationId,
    applicationTitle: app?.title ?? null,
    funder: app?.funder ?? null,
    roundNumber: updated.roundNumber,
    status: updated.status as any,
    requesterId: updated.requesterId,
    requesterName: memberById.get(updated.requesterId)?.name ?? "Unknown",
    reviewerId: updated.reviewerId,
    reviewerName: memberById.get(updated.reviewerId)?.name ?? "Unknown",
    documentId: updated.documentId ?? null,
    documentTitle: null,
    targetDocumentUrl: updated.targetDocumentUrl ?? null,
    targetDocumentChanged: false,
    requestNote: updated.requestNote,
    responseNote: updated.responseNote ?? null,
    dueDate: updated.dueDate ?? null,
    afterFunderDeadline: Boolean(
      funderDate && updated.dueDate && updated.dueDate > funderDate,
    ),
    respondedAt: updated.respondedAt ? updated.respondedAt.toISOString() : null,
    resolvedAt: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
    createdAt: updated.createdAt.toISOString(),
  });
});

// Comments & Questions
router.post("/applications/:id/comments", requireMember, async (req, res) => {
  const params = CreateCommentParams.safeParse(req.params);
  const body = CreateCommentBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid comment payload" });
    return;
  }

  const [app] = await db
    .select()
    .from(applicationsTable)
    .where(eq(applicationsTable.id, params.data.id))
    .limit(1);
  if (!app) {
    res.status(404).json({ error: "Application not found" });
    return;
  }

  if (body.data.clientRequestId) {
    const [dup] = await db
      .select()
      .from(commentsTable)
      .where(eq(commentsTable.clientRequestId, body.data.clientRequestId))
      .limit(1);
    if (dup) {
      res.status(201).json({
        id: dup.id,
        applicationId: dup.applicationId,
        parentId: dup.parentId ?? null,
        authorId: dup.authorId,
        authorName: req.member!.name,
        authorRole: req.member!.role,
        body: dup.body,
        isQuestion: dup.isQuestion,
        assignedToId: dup.assignedToId ?? null,
        assignedToName: null,
        resolved: dup.resolved,
        resolvedAt: dup.resolvedAt ? dup.resolvedAt.toISOString() : null,
        createdAt: dup.createdAt.toISOString(),
      });
      return;
    }
  }

  const [created] = await db
    .insert(commentsTable)
    .values({
      applicationId: app.id,
      parentId: body.data.parentId ?? null,
      authorId: req.member!.id,
      body: body.data.body.trim(),
      isQuestion: Boolean(body.data.isQuestion),
      assignedToId: body.data.assignedToId ?? null,
      clientRequestId: body.data.clientRequestId || null,
    })
    .returning();

  let assignedToName: string | null = null;
  if (created.assignedToId) {
    const [assignee] = await db
      .select()
      .from(workspaceMembersTable)
      .where(eq(workspaceMembersTable.id, created.assignedToId))
      .limit(1);
    assignedToName = assignee?.name ?? null;
    if (assignee && assignee.id !== req.member!.id) {
      await createNotification({
        recipientMemberId: assignee.id,
        type: "question_assigned",
        title: `Question assigned on ${app.title}`,
        message: `${req.member!.name}: "${created.body.slice(0, 120)}"`,
        linkPath: `/applications/${app.id}`,
      });
    }
  }

  res.status(201).json({
    id: created.id,
    applicationId: created.applicationId,
    parentId: created.parentId ?? null,
    authorId: created.authorId,
    authorName: req.member!.name,
    authorRole: req.member!.role,
    body: created.body,
    isQuestion: created.isQuestion,
    assignedToId: created.assignedToId ?? null,
    assignedToName,
    resolved: created.resolved,
    resolvedAt: null,
    createdAt: created.createdAt.toISOString(),
  });
});

router.patch("/comments/:id", requireMember, async (req, res) => {
  const params = UpdateCommentParams.safeParse(req.params);
  const body = UpdateCommentBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid comment update payload" });
    return;
  }

  const [existing] = await db
    .select()
    .from(commentsTable)
    .where(eq(commentsTable.id, params.data.id))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Comment not found" });
    return;
  }

  const [updated] = await db
    .update(commentsTable)
    .set({
      ...(body.data.body !== undefined ? { body: body.data.body.trim() } : {}),
      ...(body.data.assignedToId !== undefined
        ? { assignedToId: body.data.assignedToId }
        : {}),
      ...(body.data.resolved !== undefined
        ? {
            resolved: body.data.resolved,
            resolvedAt: body.data.resolved ? new Date() : null,
          }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(commentsTable.id, existing.id))
    .returning();

  const members = await db.select().from(workspaceMembersTable);
  const memberById = new Map(members.map((m) => [m.id, m]));
  const author = memberById.get(updated.authorId);

  res.json({
    id: updated.id,
    applicationId: updated.applicationId,
    parentId: updated.parentId ?? null,
    authorId: updated.authorId,
    authorName: author?.name ?? "Unknown",
    authorRole: author?.role ?? "collaborator",
    body: updated.body,
    isQuestion: updated.isQuestion,
    assignedToId: updated.assignedToId ?? null,
    assignedToName: updated.assignedToId
      ? (memberById.get(updated.assignedToId)?.name ?? null)
      : null,
    resolved: updated.resolved,
    resolvedAt: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
    createdAt: updated.createdAt.toISOString(),
  });
});

// Notifications
router.get("/notifications", requireMember, async (req, res) => {
  const rows = await db
    .select()
    .from(notificationsTable)
    .where(eq(notificationsTable.recipientMemberId, req.member!.id))
    .orderBy(desc(notificationsTable.createdAt))
    .limit(50);

  const unreadCount = rows.filter((r) => !r.read).length;
  res.json({
    unreadCount,
    items: rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      message: r.message,
      read: r.read,
      linkPath: r.linkPath,
      createdAt: r.createdAt.toISOString(),
    })),
  });
});

router.patch("/notifications/:id/read", requireMember, async (req, res) => {
  const params = MarkNotificationReadParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid notification id" });
    return;
  }
  await db
    .update(notificationsTable)
    .set({ read: true })
    .where(
      and(
        eq(notificationsTable.id, params.data.id),
        eq(notificationsTable.recipientMemberId, req.member!.id),
      ),
    );
  res.json({ success: true });
});

router.post("/notifications/read-all", requireMember, async (req, res) => {
  await db
    .update(notificationsTable)
    .set({ read: true })
    .where(eq(notificationsTable.recipientMemberId, req.member!.id));
  res.json({ success: true });
});

export default router;
