import {
  db,
  notificationsTable,
  applicationActivityTable,
} from "@workspace/db";

export async function createNotification(input: {
  recipientMemberId: number;
  type: string;
  title: string;
  message: string;
  linkPath: string;
}) {
  await db.insert(notificationsTable).values({
    recipientMemberId: input.recipientMemberId,
    type: input.type,
    title: input.title,
    message: input.message,
    linkPath: input.linkPath,
  });
}

export async function recordActivity(input: {
  applicationId: number;
  actorMemberId: number | null;
  actorName: string;
  actionType: string;
  fieldName?: string | null;
  previousValue?: string | null;
  newValue?: string | null;
  reason?: string | null;
  summary: string;
}) {
  await db.insert(applicationActivityTable).values({
    applicationId: input.applicationId,
    actorMemberId: input.actorMemberId,
    actorName: input.actorName,
    actionType: input.actionType,
    fieldName: input.fieldName ?? null,
    previousValue: input.previousValue ?? null,
    newValue: input.newValue ?? null,
    reason: input.reason ?? null,
    summary: input.summary,
  });
}
