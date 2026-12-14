import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
} from "drizzle-orm/pg-core";
import { workspaceMembersTable } from "./workspace";
import { applicationsTable } from "./applications";

export const libraryItemsTable = pgTable("library_items", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  category: text("category").notNull().default("other"),
  sourceType: text("source_type").notNull().default("uploaded"),
  visibility: text("visibility").notNull().default("owner_only"), // 'owner_only' | 'workspace'
  fileName: text("file_name"),
  mimeType: text("mime_type"),
  fileSize: integer("file_size"),
  objectPath: text("object_path"),
  webUrl: text("web_url"),
  providerFileId: text("provider_file_id"),
  providerDriveId: text("provider_drive_id"),
  isPinned: boolean("is_pinned").notNull().default(false),
  isArchived: boolean("is_archived").notNull().default(false),
  currentVersionNumber: integer("current_version_number").notNull().default(1),
  addedByMemberId: integer("added_by_member_id").references(
    () => workspaceMembersTable.id,
    { onDelete: "set null" },
  ),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const libraryVersionsTable = pgTable("library_versions", {
  id: serial("id").primaryKey(),
  libraryItemId: integer("library_item_id")
    .notNull()
    .references(() => libraryItemsTable.id, { onDelete: "cascade" }),
  versionNumber: integer("version_number").notNull(),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type"),
  fileSize: integer("file_size"),
  objectPath: text("object_path"),
  webUrl: text("web_url"),
  uploadedByMemberId: integer("uploaded_by_member_id").references(
    () => workspaceMembersTable.id,
    { onDelete: "set null" },
  ),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const applicationLibraryAttachmentsTable = pgTable(
  "application_library_attachments",
  {
    id: serial("id").primaryKey(),
    applicationId: integer("application_id")
      .notNull()
      .references(() => applicationsTable.id, { onDelete: "cascade" }),
    libraryItemId: integer("library_item_id")
      .notNull()
      .references(() => libraryItemsTable.id, { onDelete: "cascade" }),
    pinnedVersionNumber: integer("pinned_version_number"),
    isPinnedToSubmission: boolean("is_pinned_to_submission")
      .notNull()
      .default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
);

export const notificationsTable = pgTable("notifications", {
  id: serial("id").primaryKey(),
  recipientMemberId: integer("recipient_member_id")
    .notNull()
    .references(() => workspaceMembersTable.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  read: boolean("read").notNull().default(false),
  linkPath: text("link_path").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const importBatchesTable = pgTable("import_batches", {
  id: serial("id").primaryKey(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  fileName: text("file_name").notNull(),
  sheetName: text("sheet_name"),
  actorMemberId: integer("actor_member_id").references(
    () => workspaceMembersTable.id,
    { onDelete: "set null" },
  ),
  actorName: text("actor_name").notNull(),
  createdCount: integer("created_count").notNull().default(0),
  updatedCount: integer("updated_count").notNull().default(0),
  skippedCount: integer("skipped_count").notNull().default(0),
  libraryItemId: integer("library_item_id").references(
    () => libraryItemsTable.id,
    { onDelete: "set null" },
  ),
  affectedIds: jsonb("affected_ids").$type<number[]>().notNull().default([]),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
