import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const workspaceSettingsTable = pgTable("workspace_settings", {
  id: integer("id").primaryKey().default(1),
  leaseFundingGoal: doublePrecision("lease_funding_goal"),
  leaseFundingCurrency: text("lease_funding_currency").notNull().default("USD"),
  supportContact: text("support_contact"),
  hostMaintainer: text("host_maintainer"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const workspaceMembersTable = pgTable("workspace_members", {
  id: serial("id").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull().unique(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default("collaborator"), // 'owner' | 'collaborator'
  status: text("status").notNull().default("active"), // 'active' | 'revoked'
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
  revokedAt: timestamp("revoked_at"),
});

export const workspaceInvitationsTable = pgTable("workspace_invitations", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  role: text("role").notNull().default("collaborator"),
  token: text("token").notNull().unique(),
  status: text("status").notNull().default("pending"), // 'pending' | 'accepted' | 'revoked' | 'expired'
  invitedByMemberId: integer("invited_by_member_id").references(
    () => workspaceMembersTable.id,
    { onDelete: "set null" },
  ),
  expiresAt: timestamp("expires_at").notNull(),
  acceptedAt: timestamp("accepted_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const cloudConnectionsTable = pgTable(
  "cloud_connections",
  {
    id: serial("id").primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => workspaceMembersTable.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(), // 'google_drive' | 'microsoft_365'
    accountEmail: text("account_email"),
    encryptedAccessToken: text("encrypted_access_token").notNull(),
    encryptedRefreshToken: text("encrypted_refresh_token"),
    tokenExpiresAt: timestamp("token_expires_at"),
    lastSyncedAt: timestamp("last_synced_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("cloud_connections_member_provider_idx").on(
      table.memberId,
      table.provider,
    ),
  ],
);

export type WorkspaceMember = typeof workspaceMembersTable.$inferSelect;
export type WorkspaceInvitation = typeof workspaceInvitationsTable.$inferSelect;
export type WorkspaceSettings = typeof workspaceSettingsTable.$inferSelect;
export type CloudConnection = typeof cloudConnectionsTable.$inferSelect;
