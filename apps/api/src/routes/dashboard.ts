import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import {
  db,
  applicationsTable,
  checkpointsTable,
  reviewsTable,
  commentsTable,
  workspaceMembersTable,
  workspaceSettingsTable,
} from "@workspace/db";
import { requireMember } from "../lib/auth";

const router: IRouter = Router();

const TERMINAL_STAGES = new Set([
  "submitted",
  "awarded",
  "declined",
  "withdrawn",
  "closed_without_applying",
]);

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysYmd(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

router.get("/dashboard", requireMember, async (req, res) => {
  const currentMember = req.member!;
  const today = todayYmd();
  const in7Days = addDaysYmd(7);

  const [apps, checkpoints, reviews, comments, members, settingsRows] =
    await Promise.all([
      db.select().from(applicationsTable),
      db.select().from(checkpointsTable),
      db.select().from(reviewsTable),
      db.select().from(commentsTable),
      db.select().from(workspaceMembersTable),
      db
        .select()
        .from(workspaceSettingsTable)
        .where(eq(workspaceSettingsTable.id, 1))
        .limit(1),
    ]);

  const activeApps = apps.filter((a) => !a.isArchived);
  const appById = new Map(activeApps.map((a) => [a.id, a]));
  const memberById = new Map(members.map((m) => [m.id, m]));
  const settings = settingsRows[0];

  type QueueItem = {
    id: string;
    itemType: "funder_deadline" | "checkpoint" | "review" | "question";
    title: string;
    subtitle: string | null;
    applicationId: number;
    applicationTitle: string;
    funder: string | null;
    dueDate: string | null;
    dueTime: string | null;
    dueTimezone: string | null;
    statusLabel: string | null;
    assigneeName: string | null;
    isOverdue: boolean;
    linkPath: string;
  };

  const myNextActions: QueueItem[] = [];
  const dueNext7Days: QueueItem[] = [];
  const overdue: QueueItem[] = [];
  const waitingOnReviewers: QueueItem[] = [];
  const feedbackForOwner: QueueItem[] = [];

  // 1. Funder deadlines (only for non-terminal active apps)
  for (const app of activeApps) {
    if (
      !TERMINAL_STAGES.has(app.stage) &&
      app.deadlineType === "fixed" &&
      app.deadlineDate
    ) {
      const isOverdue = app.deadlineDate < today;
      const isNext7 = app.deadlineDate >= today && app.deadlineDate <= in7Days;
      const item: QueueItem = {
        id: `funder-${app.id}`,
        itemType: "funder_deadline",
        title: `Funder deadline: ${app.title}`,
        subtitle: app.funder ?? "Funder not set",
        applicationId: app.id,
        applicationTitle: app.title,
        funder: app.funder ?? null,
        dueDate: app.deadlineDate,
        dueTime: app.deadlineTime ?? null,
        dueTimezone: app.deadlineTimezone ?? null,
        statusLabel: isOverdue ? "Overdue" : "Funder deadline",
        assigneeName: app.leadMemberId
          ? (memberById.get(app.leadMemberId)?.name ?? null)
          : null,
        isOverdue,
        linkPath: `/applications/${app.id}`,
      };
      if (isOverdue) overdue.push(item);
      else if (isNext7) dueNext7Days.push(item);
    }
  }

  // 2. Checkpoints (incomplete checkpoints on active apps, including post-submission follow-ups!)
  for (const cp of checkpoints) {
    if (cp.completed) continue;
    const app = appById.get(cp.applicationId);
    if (!app) continue;
    const isOverdue = Boolean(cp.dueDate && cp.dueDate < today);
    const isNext7 = Boolean(
      cp.dueDate && cp.dueDate >= today && cp.dueDate <= in7Days,
    );
    const assignee = cp.assigneeId ? memberById.get(cp.assigneeId) : null;

    const item: QueueItem = {
      id: `checkpoint-${cp.id}`,
      itemType: "checkpoint",
      title: cp.title,
      subtitle: app.title,
      applicationId: app.id,
      applicationTitle: app.title,
      funder: app.funder ?? null,
      dueDate: cp.dueDate ?? null,
      dueTime: null,
      dueTimezone: null,
      statusLabel: isOverdue ? "Overdue task" : "Internal checkpoint",
      assigneeName: assignee?.name ?? null,
      isOverdue,
      linkPath: `/applications/${app.id}`,
    };

    if (isOverdue) overdue.push(item);
    else if (isNext7) dueNext7Days.push(item);

    if (
      cp.assigneeId === currentMember.id ||
      (!cp.assigneeId && currentMember.role === "owner")
    ) {
      myNextActions.push(item);
    }
  }

  // 3. Reviews
  for (const rev of reviews) {
    const app = appById.get(rev.applicationId);
    if (!app) continue;
    const reviewer = memberById.get(rev.reviewerId);
    const isActiveReview =
      rev.status === "requested" || rev.status === "in_progress";
    const isReturned =
      rev.status === "changes_suggested" || rev.status === "ready";
    const isOverdue = Boolean(isActiveReview && rev.dueDate && rev.dueDate < today);
    const isNext7 = Boolean(
      isActiveReview &&
        rev.dueDate &&
        rev.dueDate >= today &&
        rev.dueDate <= in7Days,
    );

    const statusLabelMap: Record<string, string> = {
      requested: "Review requested",
      in_progress: "In progress",
      changes_suggested: "Changes suggested",
      ready: "Ready from reviewer",
      resolved: "Resolved",
      cancelled: "Cancelled",
    };

    const item: QueueItem = {
      id: `review-${rev.id}`,
      itemType: "review",
      title: `Round ${rev.roundNumber} review — ${app.title}`,
      subtitle: isReturned
        ? (rev.responseNote ?? rev.requestNote)
        : rev.requestNote,
      applicationId: app.id,
      applicationTitle: app.title,
      funder: app.funder ?? null,
      dueDate: rev.dueDate ?? null,
      dueTime: null,
      dueTimezone: null,
      statusLabel: statusLabelMap[rev.status] ?? rev.status,
      assigneeName: reviewer?.name ?? null,
      isOverdue,
      linkPath: `/applications/${app.id}`,
    };

    if (isOverdue) overdue.push(item);
    else if (isNext7) dueNext7Days.push(item);

    if (isActiveReview) {
      waitingOnReviewers.push(item);
      if (rev.reviewerId === currentMember.id) {
        myNextActions.push(item);
      }
    }

    if (isReturned) {
      feedbackForOwner.push(item);
      if (currentMember.role === "owner") {
        myNextActions.push(item);
      }
    }
  }

  // 4. Open assigned questions
  for (const c of comments) {
    if (!c.isQuestion || c.resolved) continue;
    const app = appById.get(c.applicationId);
    if (!app) continue;
    const assignee = c.assignedToId ? memberById.get(c.assignedToId) : null;
    const item: QueueItem = {
      id: `question-${c.id}`,
      itemType: "question",
      title: `Open question on ${app.title}`,
      subtitle: c.body,
      applicationId: app.id,
      applicationTitle: app.title,
      funder: app.funder ?? null,
      dueDate: null,
      dueTime: null,
      dueTimezone: null,
      statusLabel: "Open question",
      assigneeName: assignee?.name ?? null,
      isOverdue: false,
      linkPath: `/applications/${app.id}`,
    };
    if (assignee && assignee.role === "collaborator") {
      waitingOnReviewers.push(item);
    }
    if (c.assignedToId === currentMember.id) {
      myNextActions.push(item);
    }
  }

  const byDueAsc = (a: QueueItem, b: QueueItem) => {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return 0;
  };

  myNextActions.sort(byDueAsc);
  dueNext7Days.sort(byDueAsc);
  overdue.sort(byDueAsc);

  // Rolling or unknown deadlines (active non-terminal apps)
  const rollingOrUnknown = activeApps
    .filter(
      (a) =>
        !TERMINAL_STAGES.has(a.stage) &&
        (a.deadlineType === "rolling" ||
          a.deadlineType === "unknown" ||
          !a.deadlineDate),
    )
    .map((a) => ({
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
      nextAction: a.nextAction ?? null,
      nextActionAssigneeName: null,
      nextCheckpointDate: null,
      reviewState: null,
      amountRequested: a.amountRequested ?? null,
      amountAwarded: a.amountAwarded ?? null,
      amountReceived: a.amountReceived ?? null,
      designatedForLeaseGoal: a.designatedForLeaseGoal,
      currency: a.currency,
      isArchived: a.isArchived,
      isIncomplete: !a.funder || (a.deadlineType === "unknown" && !a.deadlineDate),
      version: a.version,
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
    }));

  // Currency-grouped funding totals (requested, awarded, received, leaseDesignatedReceived)
  // Never double-count awarded and received — they are tracked in separate columns,
  // and leaseDesignatedReceived counts ONLY received money explicitly designated for the lease goal.
  const currencyMap = new Map<
    string,
    {
      currency: string;
      requested: number;
      awarded: number;
      received: number;
      leaseDesignatedReceived: number;
    }
  >();

  for (const app of activeApps) {
    const cur = (app.currency || "USD").toUpperCase();
    const bucket = currencyMap.get(cur) ?? {
      currency: cur,
      requested: 0,
      awarded: 0,
      received: 0,
      leaseDesignatedReceived: 0,
    };
    if (typeof app.amountRequested === "number") {
      bucket.requested += app.amountRequested;
    }
    if (typeof app.amountAwarded === "number") {
      bucket.awarded += app.amountAwarded;
    }
    if (typeof app.amountReceived === "number") {
      bucket.received += app.amountReceived;
      if (app.designatedForLeaseGoal) {
        bucket.leaseDesignatedReceived += app.amountReceived;
      }
    }
    currencyMap.set(cur, bucket);
  }

  const stageMap = new Map<string, number>();
  for (const app of activeApps) {
    stageMap.set(app.stage, (stageMap.get(app.stage) ?? 0) + 1);
  }

  const incompleteCount = activeApps.filter(
    (a) => !a.funder || (a.deadlineType === "unknown" && !a.deadlineDate),
  ).length;

  res.json({
    myNextActions,
    dueNext7Days,
    overdue,
    waitingOnReviewers,
    feedbackForOwner,
    rollingOrUnknown,
    currencyTotals: Array.from(currencyMap.values()),
    stageCounts: Array.from(stageMap.entries()).map(([stage, count]) => ({
      stage,
      count,
    })),
    totalApplications: activeApps.length,
    incompleteCount,
    leaseGoal: settings?.leaseFundingGoal ?? null,
    leaseCurrency: settings?.leaseFundingCurrency ?? "USD",
  });
});

export default router;
