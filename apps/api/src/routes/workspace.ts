import crypto from "crypto";
import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  workspaceSettingsTable,
  workspaceMembersTable,
  workspaceInvitationsTable,
} from "@workspace/db";
import {
  UpdateWorkspaceSettingsBody,
  UpdateMemberParams,
  UpdateMemberBody,
  CreateInvitationBody,
  ResendInvitationParams,
  RevokeInvitationParams,
  AcceptInvitationBody,
} from "@workspace/api-zod";
import {
  requireAuthenticated,
  requireMember,
  requireOwner,
  getRequestOrigin,
} from "../lib/auth";

const router: IRouter = Router();

async function getOrCreateSettings() {
  const [existing] = await db
    .select()
    .from(workspaceSettingsTable)
    .where(eq(workspaceSettingsTable.id, 1))
    .limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(workspaceSettingsTable)
    .values({ id: 1, leaseFundingCurrency: "USD" })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const [fallback] = await db
    .select()
    .from(workspaceSettingsTable)
    .where(eq(workspaceSettingsTable.id, 1))
    .limit(1);
  return fallback!;
}

export function isProductionEnvironment(): boolean {
  return (
    process.env.NODE_ENV === "production"
  );
}

function getExpectedOwnerEmail(): string | null {
  if (isProductionEnvironment()) {
    return process.env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase() || null;
  }
  return (
    process.env.WORKSPACE_TEST_OWNER_EMAIL?.trim().toLowerCase() ||
    process.env.WORKSPACE_OWNER_EMAIL?.trim().toLowerCase() ||
    null
  );
}

function serializeSettings(row: typeof workspaceSettingsTable.$inferSelect) {
  const configuredOwnerEmail = getExpectedOwnerEmail();
  let hint: string | null = null;
  if (configuredOwnerEmail && configuredOwnerEmail.includes("@")) {
    const [local, domain] = configuredOwnerEmail.split("@");
    hint = `${local.slice(0, 2)}***@${domain}`;
  }
  return {
    leaseFundingGoal: row.leaseFundingGoal ?? null,
    leaseFundingCurrency: row.leaseFundingCurrency,
    supportContact: row.supportContact ?? null,
    hostMaintainer: row.hostMaintainer ?? null,
    configuredOwnerEmailHint: hint,
  };
}

function serializeMember(m: typeof workspaceMembersTable.$inferSelect) {
  return {
    id: m.id,
    clerkUserId: m.clerkUserId,
    email: m.email,
    name: m.name,
    role: m.role as "owner" | "collaborator",
    status: m.status as "active" | "revoked",
    joinedAt: m.joinedAt.toISOString(),
    revokedAt: m.revokedAt ? m.revokedAt.toISOString() : null,
  };
}

export function evaluateOwnerClaim(authUser: {
  email: string;
  emailVerified: boolean;
}): {
  canClaim: boolean;
  claimClosed: boolean;
  reason: string | null;
  code: string | null;
} {
  const isProd = isProductionEnvironment();
  const expectedEmail = getExpectedOwnerEmail();

  if (!expectedEmail) {
    return {
      canClaim: false,
      claimClosed: true,
      reason: isProd
        ? "Production workspace setup is closed until the verified owner email is configured in WORKSPACE_OWNER_EMAIL."
        : "Test workspace setup is closed until WORKSPACE_TEST_OWNER_EMAIL is configured.",
      code: "CLAIM_CLOSED",
    };
  }

  if (!authUser.emailVerified) {
    return {
      canClaim: false,
      claimClosed: false,
      reason:
        "Your email address must be verified before you can claim the workspace owner role.",
      code: "EMAIL_UNVERIFIED",
    };
  }

  if (authUser.email.trim().toLowerCase() !== expectedEmail) {
    return {
      canClaim: false,
      claimClosed: false,
      reason: isProd
        ? "Initial owner setup is reserved for the configured, verified owner email address."
        : "Test workspace owner setup is reserved for the configured test owner email address.",
      code: "OWNER_EMAIL_MISMATCH",
    };
  }

  return { canClaim: true, claimClosed: false, reason: null, code: null };
}

router.get("/workspace/me", requireAuthenticated, async (req, res) => {
  const authUser = req.authUser!;
  const settings = await getOrCreateSettings();
  const environment = isProductionEnvironment() ? "production" : "test";

  const [member] = await db
    .select()
    .from(workspaceMembersTable)
    .where(eq(workspaceMembersTable.clerkUserId, authUser.clerkUserId))
    .limit(1);

  const [existingOwner] = await db
    .select()
    .from(workspaceMembersTable)
    .where(eq(workspaceMembersTable.role, "owner"))
    .limit(1);

  const needsOwnerClaim = !existingOwner;
  const claimEval = needsOwnerClaim
    ? evaluateOwnerClaim(authUser)
    : { canClaim: false, claimClosed: false, reason: null, code: null };

  let pendingInvitationToken: string | null = null;
  if (!member && authUser.email) {
    const invites = await db
      .select()
      .from(workspaceInvitationsTable)
      .where(
        and(
          eq(workspaceInvitationsTable.email, authUser.email.toLowerCase()),
          eq(workspaceInvitationsTable.status, "pending"),
        ),
      )
      .orderBy(desc(workspaceInvitationsTable.createdAt))
      .limit(1);
    const inv = invites[0];
    if (inv && inv.expiresAt.getTime() > Date.now()) {
      pendingInvitationToken = inv.token;
    }
  }

  let hasAccess = false;
  let accessDeniedReason: string | null = null;
  if (member) {
    if (member.status === "active") {
      hasAccess = true;
    } else {
      accessDeniedReason =
        "Your access to this Grant Tracker workspace has been revoked. Contact the workspace owner if you need access restored.";
    }
  } else if (!needsOwnerClaim) {
    accessDeniedReason =
      "This is a private workspace for the business owner and invited consultants. Ask the workspace owner for a single-use invitation link.";
  }

  res.json({
    authenticated: true,
    hasAccess,
    needsOwnerClaim,
    canClaimOwner: claimEval.canClaim,
    claimClosed: claimEval.claimClosed,
    claimClosedReason: claimEval.reason,
    environment,
    accessDeniedReason,
    userEmail: authUser.email || null,
    userName: authUser.name || null,
    member: member ? serializeMember(member) : null,
    pendingInvitationToken,
    settings: serializeSettings(settings),
  });
});

router.post("/workspace/claim", requireAuthenticated, async (req, res) => {
  const authUser = req.authUser!;
  const settings = await getOrCreateSettings();
  const environment = isProductionEnvironment() ? "production" : "test";

  const [existingOwner] = await db
    .select()
    .from(workspaceMembersTable)
    .where(eq(workspaceMembersTable.role, "owner"))
    .limit(1);

  if (existingOwner) {
    res.status(403).json({
      error: "This workspace already has a registered owner.",
      code: "ALREADY_CLAIMED",
    });
    return;
  }

  const claimEval = evaluateOwnerClaim(authUser);
  if (!claimEval.canClaim) {
    res.status(403).json({
      error:
        claimEval.reason ??
        "First-owner setup is bound to the configured, verified workspace owner email address.",
      code: claimEval.code ?? "OWNER_EMAIL_MISMATCH",
    });
    return;
  }

  const [created] = await db
    .insert(workspaceMembersTable)
    .values({
      clerkUserId: authUser.clerkUserId,
      email: authUser.email,
      name: authUser.name,
      role: "owner",
      status: "active",
    })
    .returning();

  res.json({
    authenticated: true,
    hasAccess: true,
    needsOwnerClaim: false,
    canClaimOwner: false,
    claimClosed: false,
    claimClosedReason: null,
    environment,
    accessDeniedReason: null,
    userEmail: authUser.email || null,
    userName: authUser.name || null,
    member: serializeMember(created),
    pendingInvitationToken: null,
    settings: serializeSettings(settings),
  });
});

router.patch("/workspace/settings", requireOwner, async (req, res) => {
  const parsed = UpdateWorkspaceSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  await getOrCreateSettings();
  const [updated] = await db
    .update(workspaceSettingsTable)
    .set({
      ...(parsed.data.leaseFundingGoal !== undefined
        ? { leaseFundingGoal: parsed.data.leaseFundingGoal }
        : {}),
      ...(parsed.data.leaseFundingCurrency !== undefined
        ? { leaseFundingCurrency: parsed.data.leaseFundingCurrency }
        : {}),
      ...(parsed.data.supportContact !== undefined
        ? { supportContact: parsed.data.supportContact }
        : {}),
      ...(parsed.data.hostMaintainer !== undefined
        ? { hostMaintainer: parsed.data.hostMaintainer }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(workspaceSettingsTable.id, 1))
    .returning();

  res.json(serializeSettings(updated));
});

router.get("/members", requireMember, async (_req, res) => {
  const rows = await db
    .select()
    .from(workspaceMembersTable)
    .orderBy(workspaceMembersTable.joinedAt);
  res.json(rows.map(serializeMember));
});

router.patch("/members/:id", requireOwner, async (req, res) => {
  const params = UpdateMemberParams.safeParse(req.params);
  const body = UpdateMemberBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid member update request" });
    return;
  }

  const [target] = await db
    .select()
    .from(workspaceMembersTable)
    .where(eq(workspaceMembersTable.id, params.data.id))
    .limit(1);

  if (!target) {
    res.status(404).json({ error: "Member not found" });
    return;
  }

  if (target.role === "owner" && body.data.status === "revoked") {
    res
      .status(400)
      .json({ error: "Cannot revoke the workspace owner account." });
    return;
  }

  const [updated] = await db
    .update(workspaceMembersTable)
    .set({
      status: body.data.status,
      revokedAt: body.data.status === "revoked" ? new Date() : null,
    })
    .where(eq(workspaceMembersTable.id, params.data.id))
    .returning();

  res.json(serializeMember(updated));
});

router.get("/invitations", requireOwner, async (req, res) => {
  const origin = getRequestOrigin(req);
  const invites = await db
    .select()
    .from(workspaceInvitationsTable)
    .orderBy(desc(workspaceInvitationsTable.createdAt));
  const members = await db.select().from(workspaceMembersTable);
  const memberById = new Map(members.map((m) => [m.id, m]));

  const now = Date.now();
  const results = invites.map((inv) => {
    const effectiveStatus =
      inv.status === "pending" && inv.expiresAt.getTime() <= now
        ? "expired"
        : inv.status;
    return {
      id: inv.id,
      email: inv.email,
      role: "collaborator" as const,
      status: effectiveStatus as "pending" | "accepted" | "revoked" | "expired",
      inviteToken: effectiveStatus === "pending" ? inv.token : null,
      inviteUrl:
        effectiveStatus === "pending"
          ? `${origin}/invite?token=${inv.token}`
          : null,
      expiresAt: inv.expiresAt.toISOString(),
      createdAt: inv.createdAt.toISOString(),
      invitedByName: inv.invitedByMemberId
        ? (memberById.get(inv.invitedByMemberId)?.name ?? null)
        : null,
    };
  });

  res.json(results);
});

router.post("/invitations", requireOwner, async (req, res) => {
  const parsed = CreateInvitationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const expiresInDays = parsed.data.expiresInDays ?? 7;
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
  const token = crypto.randomBytes(24).toString("hex");
  const origin = getRequestOrigin(req);

  const [created] = await db
    .insert(workspaceInvitationsTable)
    .values({
      email,
      role: "collaborator",
      token,
      status: "pending",
      invitedByMemberId: req.member!.id,
      expiresAt,
    })
    .returning();

  res.status(201).json({
    id: created.id,
    email: created.email,
    role: "collaborator" as const,
    status: "pending" as const,
    inviteToken: created.token,
    inviteUrl: `${origin}/invite?token=${created.token}`,
    expiresAt: created.expiresAt.toISOString(),
    createdAt: created.createdAt.toISOString(),
    invitedByName: req.member!.name,
  });
});

router.post("/invitations/:id/resend", requireOwner, async (req, res) => {
  const params = ResendInvitationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid invitation id" });
    return;
  }

  const [existing] = await db
    .select()
    .from(workspaceInvitationsTable)
    .where(eq(workspaceInvitationsTable.id, params.data.id))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: "Invitation not found" });
    return;
  }
  if (existing.status === "accepted") {
    res.status(400).json({ error: "Invitation was already accepted." });
    return;
  }

  const newToken = crypto.randomBytes(24).toString("hex");
  const newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const origin = getRequestOrigin(req);

  const [updated] = await db
    .update(workspaceInvitationsTable)
    .set({
      token: newToken,
      status: "pending",
      expiresAt: newExpiresAt,
    })
    .where(eq(workspaceInvitationsTable.id, params.data.id))
    .returning();

  res.json({
    id: updated.id,
    email: updated.email,
    role: "collaborator" as const,
    status: "pending" as const,
    inviteToken: updated.token,
    inviteUrl: `${origin}/invite?token=${updated.token}`,
    expiresAt: updated.expiresAt.toISOString(),
    createdAt: updated.createdAt.toISOString(),
    invitedByName: req.member!.name,
  });
});

router.delete("/invitations/:id", requireOwner, async (req, res) => {
  const params = RevokeInvitationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid invitation id" });
    return;
  }

  const [updated] = await db
    .update(workspaceInvitationsTable)
    .set({ status: "revoked" })
    .where(eq(workspaceInvitationsTable.id, params.data.id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Invitation not found" });
    return;
  }

  res.json({
    id: updated.id,
    email: updated.email,
    role: "collaborator" as const,
    status: "revoked" as const,
    inviteToken: null,
    inviteUrl: null,
    expiresAt: updated.expiresAt.toISOString(),
    createdAt: updated.createdAt.toISOString(),
    invitedByName: req.member!.name,
  });
});

router.post("/invitations/accept", requireAuthenticated, async (req, res) => {
  const parsed = AcceptInvitationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invitation token is required." });
    return;
  }

  const authUser = req.authUser!;
  const [invite] = await db
    .select()
    .from(workspaceInvitationsTable)
    .where(eq(workspaceInvitationsTable.token, parsed.data.token.trim()))
    .limit(1);

  if (!invite) {
    res.status(400).json({ error: "Invitation link is invalid." });
    return;
  }
  if (invite.status !== "pending") {
    res
      .status(400)
      .json({ error: `This invitation has already been ${invite.status}.` });
    return;
  }
  if (invite.expiresAt.getTime() <= Date.now()) {
    await db
      .update(workspaceInvitationsTable)
      .set({ status: "expired" })
      .where(eq(workspaceInvitationsTable.id, invite.id));
    res.status(400).json({
      error: "This invitation has expired. Ask the workspace owner to reissue a new link.",
    });
    return;
  }

  if (!authUser.emailVerified) {
    res.status(403).json({
      error: "Please verify your email address before accepting this workspace invitation.",
    });
    return;
  }

  if (invite.email.toLowerCase() !== authUser.email.toLowerCase()) {
    res.status(403).json({
      error: `This invitation is bound to ${invite.email}. You are signed in as ${authUser.email}.`,
    });
    return;
  }

  const [existingMember] = await db
    .select()
    .from(workspaceMembersTable)
    .where(eq(workspaceMembersTable.clerkUserId, authUser.clerkUserId))
    .limit(1);

  let memberRow = existingMember;
  if (existingMember) {
    const [reactivated] = await db
      .update(workspaceMembersTable)
      .set({ status: "active", revokedAt: null, name: authUser.name })
      .where(eq(workspaceMembersTable.id, existingMember.id))
      .returning();
    memberRow = reactivated;
  } else {
    const [inserted] = await db
      .insert(workspaceMembersTable)
      .values({
        clerkUserId: authUser.clerkUserId,
        email: authUser.email,
        name: authUser.name,
        role: "collaborator",
        status: "active",
      })
      .returning();
    memberRow = inserted;
  }

  await db
    .update(workspaceInvitationsTable)
    .set({ status: "accepted", acceptedAt: new Date() })
    .where(eq(workspaceInvitationsTable.id, invite.id));

  const settings = await getOrCreateSettings();

  res.json({
    authenticated: true,
    hasAccess: true,
    needsOwnerClaim: false,
    canClaimOwner: false,
    claimClosed: false,
    claimClosedReason: null,
    environment: isProductionEnvironment() ? "production" : "test",
    accessDeniedReason: null,
    userEmail: authUser.email || null,
    userName: authUser.name || null,
    member: serializeMember(memberRow),
    pendingInvitationToken: null,
    settings: serializeSettings(settings),
  });
});

export default router;
