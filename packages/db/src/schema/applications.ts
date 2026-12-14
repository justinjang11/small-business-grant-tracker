import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  boolean,
  timestamp,
  jsonb,
} from "drizzle-orm/pg-core";
import { workspaceMembersTable } from "./workspace";

export const applicationsTable = pgTable("applications", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  funder: text("funder"),
  programName: text("program_name"),
  cycleYear: text("cycle_year"),
  officialUrl: text("official_url"),
  portalUrl: text("portal_url"),
  funderContact: text("funder_contact"),
  eligibilityCriteria: text("eligibility_criteria"),
  geographicRestrictions: text("geographic_restrictions"),
  eligibleUses: text("eligible_uses"),
  matchingRequirements: text("matching_requirements"),
  awardMin: doublePrecision("award_min"),
  awardMax: doublePrecision("award_max"),
  currency: text("currency").notNull().default("USD"),

  eligibilityStatus: text("eligibility_status").notNull().default("unchecked"),
  eligibilityReason: text("eligibility_reason"),
  eligibilitySource: text("eligibility_source"),
  eligibleLeaseDeposits: boolean("eligible_lease_deposits"),
  eligibleRent: boolean("eligible_rent"),
  eligibleBuildout: boolean("eligible_buildout"),
  eligibleEquipment: boolean("eligible_equipment"),

  stage: text("stage").notNull().default("considering"),
  priority: text("priority").notNull().default("medium"),
  leadMemberId: integer("lead_member_id").references(
    () => workspaceMembersTable.id,
    { onDelete: "set null" },
  ),
  nextAction: text("next_action"),
  teamNotes: text("team_notes"),

  deadlineType: text("deadline_type").notNull().default("unknown"),
  deadlineDate: text("deadline_date"),
  deadlineTime: text("deadline_time"),
  deadlineTimezone: text("deadline_timezone"),

  submittedAt: text("submitted_at"),
  confirmationNumber: text("confirmation_number"),
  receiptUrl: text("receipt_url"),

  decisionDate: text("decision_date"),
  amountRequested: doublePrecision("amount_requested"),
  amountAwarded: doublePrecision("amount_awarded"),
  amountReceived: doublePrecision("amount_received"),
  receiptDate: text("receipt_date"),
  awardRestrictions: text("award_restrictions"),
  designatedForLeaseGoal: boolean("designated_for_lease_goal")
    .notNull()
    .default(false),

  importedDetails: jsonb("imported_details")
    .$type<Record<string, string>>()
    .notNull()
    .default({}),

  isArchived: boolean("is_archived").notNull().default(false),
  createdByMemberId: integer("created_by_member_id").references(
    () => workspaceMembersTable.id,
    { onDelete: "set null" },
  ),
  clientRequestId: text("client_request_id"),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const checkpointsTable = pgTable("checkpoints", {
  id: serial("id").primaryKey(),
  applicationId: integer("application_id")
    .notNull()
    .references(() => applicationsTable.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  assigneeId: integer("assignee_id").references(() => workspaceMembersTable.id, {
    onDelete: "set null",
  }),
  dueDate: text("due_date"),
  completed: boolean("completed").notNull().default(false),
  completedAt: timestamp("completed_at"),
  note: text("note"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const applicationDocumentsTable = pgTable("application_documents", {
  id: serial("id").primaryKey(),
  applicationId: integer("application_id")
    .notNull()
    .references(() => applicationsTable.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  sourceType: text("source_type").notNull(), // 'uploaded' | 'google_drive' | 'microsoft_365' | 'external_url'
  fileName: text("file_name"),
  mimeType: text("mime_type"),
  fileSize: integer("file_size"),
  objectPath: text("object_path"),
  webUrl: text("web_url"),
  providerFileId: text("provider_file_id"),
  providerDriveId: text("provider_drive_id"),
  providerRevisionId: text("provider_revision_id"),
  providerModifiedAt: timestamp("provider_modified_at"),
  lastCheckedAt: timestamp("last_checked_at"),
  connectionStatus: text("connection_status"),
  isWorkingDraft: boolean("is_working_draft").notNull().default(false),
  isFinalVersion: boolean("is_final_version").notNull().default(false),
  isSubmittedCopy: boolean("is_submitted_copy").notNull().default(false),
  finalDesignatedByMemberId: integer("final_designated_by_member_id").references(
    () => workspaceMembersTable.id,
    { onDelete: "set null" },
  ),
  finalDesignatedAt: timestamp("final_designated_at"),
  lastReviewedRevisionId: text("last_reviewed_revision_id"),
  updatedSinceReview: boolean("updated_since_review").notNull().default(false),
  uploadedByMemberId: integer("uploaded_by_member_id").references(
    () => workspaceMembersTable.id,
    { onDelete: "set null" },
  ),
  clientRequestId: text("client_request_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const documentVersionsTable = pgTable("document_versions", {
  id: serial("id").primaryKey(),
  documentId: integer("document_id")
    .notNull()
    .references(() => applicationDocumentsTable.id, { onDelete: "cascade" }),
  versionNumber: integer("version_number").notNull(),
  fileName: text("file_name").notNull(),
  objectPath: text("object_path"),
  webUrl: text("web_url"),
  providerRevisionId: text("provider_revision_id"),
  uploadedByMemberId: integer("uploaded_by_member_id").references(
    () => workspaceMembersTable.id,
    { onDelete: "set null" },
  ),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const reviewsTable = pgTable("reviews", {
  id: serial("id").primaryKey(),
  applicationId: integer("application_id")
    .notNull()
    .references(() => applicationsTable.id, { onDelete: "cascade" }),
  roundNumber: integer("round_number").notNull().default(1),
  status: text("status").notNull().default("requested"), // 'requested' | 'in_progress' | 'changes_suggested' | 'ready' | 'resolved' | 'cancelled'
  requesterId: integer("requester_id")
    .notNull()
    .references(() => workspaceMembersTable.id, { onDelete: "cascade" }),
  reviewerId: integer("reviewer_id")
    .notNull()
    .references(() => workspaceMembersTable.id, { onDelete: "cascade" }),
  documentId: integer("document_id").references(
    () => applicationDocumentsTable.id,
    { onDelete: "set null" },
  ),
  targetDocumentUrl: text("target_document_url"),
  targetDocumentRevision: text("target_document_revision"),
  requestNote: text("request_note").notNull(),
  responseNote: text("response_note"),
  dueDate: text("due_date"),
  respondedAt: timestamp("responded_at"),
  resolvedAt: timestamp("resolved_at"),
  clientRequestId: text("client_request_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const commentsTable = pgTable("comments", {
  id: serial("id").primaryKey(),
  applicationId: integer("application_id")
    .notNull()
    .references(() => applicationsTable.id, { onDelete: "cascade" }),
  parentId: integer("parent_id"),
  authorId: integer("author_id")
    .notNull()
    .references(() => workspaceMembersTable.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  isQuestion: boolean("is_question").notNull().default(false),
  assignedToId: integer("assigned_to_id").references(
    () => workspaceMembersTable.id,
    { onDelete: "set null" },
  ),
  resolved: boolean("resolved").notNull().default(false),
  resolvedAt: timestamp("resolved_at"),
  clientRequestId: text("client_request_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const applicationActivityTable = pgTable("application_activity", {
  id: serial("id").primaryKey(),
  applicationId: integer("application_id")
    .notNull()
    .references(() => applicationsTable.id, { onDelete: "cascade" }),
  actorMemberId: integer("actor_member_id").references(
    () => workspaceMembersTable.id,
    { onDelete: "set null" },
  ),
  actorName: text("actor_name").notNull(),
  actionType: text("action_type").notNull(),
  fieldName: text("field_name"),
  previousValue: text("previous_value"),
  newValue: text("new_value"),
  reason: text("reason"),
  summary: text("summary").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
