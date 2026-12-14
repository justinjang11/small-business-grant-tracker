import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import { clerkClient, getAuth } from "@clerk/express";
import { eq } from "drizzle-orm";
import { db, workspaceMembersTable, type WorkspaceMember } from "@workspace/db";

export interface AuthenticatedUserInfo {
  clerkUserId: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUserInfo;
      member?: WorkspaceMember;
    }
  }
}

export function isDemoAuthEnabled(): boolean {
  return process.env.DEMO_AUTH === "true";
}

const DEMO_IDENTITIES: Record<string, AuthenticatedUserInfo> = {
  owner: {
    clerkUserId: "demo_owner_maya",
    email: "maya@junipergoods.example.com",
    emailVerified: true,
    name: "Maya Lin",
  },
  collaborator: {
    clerkUserId: "demo_consultant_devon",
    email: "devon@consulting.example.com",
    emailVerified: true,
    name: "Devon Patel",
  },
  revoked: {
    clerkUserId: "demo_consultant_jordan",
    email: "jordan@consulting.example.com",
    emailVerified: true,
    name: "Jordan Brooks",
  },
};

interface CachedClerkUser {
  info: AuthenticatedUserInfo;
  expiresAt: number;
}

const clerkUserCache = new Map<string, CachedClerkUser>();

export async function resolveClerkUser(
  clerkUserId: string,
): Promise<AuthenticatedUserInfo | null> {
  const now = Date.now();
  const cached = clerkUserCache.get(clerkUserId);
  if (cached && cached.expiresAt > now) {
    return cached.info;
  }
  try {
    const user = await clerkClient.users.getUser(clerkUserId);
    const primaryEmailObj =
      user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId) ??
      user.emailAddresses[0];
    const email = (primaryEmailObj?.emailAddress ?? "").trim().toLowerCase();
    const emailVerified =
      primaryEmailObj?.verification?.status === "verified" || false;
    const fullName =
      [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
      user.username ||
      email ||
      "Workspace Member";
    const info: AuthenticatedUserInfo = {
      clerkUserId,
      email,
      emailVerified,
      name: fullName,
    };
    clerkUserCache.set(clerkUserId, { info, expiresAt: now + 30_000 });
    return info;
  } catch {
    return null;
  }
}

export async function requireAuthenticated(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (isDemoAuthEnabled()) {
    const requestedRole = String(
      req.headers["x-demo-role"] ||
        (req.cookies as Record<string, string> | undefined)?.demo_role ||
        "owner",
    ).toLowerCase();
    if (requestedRole === "unauthenticated") {
      res.status(401).json({ error: "Sign in required", code: "UNAUTHENTICATED" });
      return;
    }
    const demoIdentity = DEMO_IDENTITIES[requestedRole] ?? DEMO_IDENTITIES.owner;
    req.authUser = demoIdentity;
    next();
    return;
  }

  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) {
    res.status(401).json({ error: "Sign in required", code: "UNAUTHENTICATED" });
    return;
  }
  const info = await resolveClerkUser(userId);
  if (!info) {
    res
      .status(401)
      .json({ error: "Unable to verify user identity", code: "UNAUTHENTICATED" });
    return;
  }
  req.authUser = info;
  next();
}

export async function requireMember(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  await requireAuthenticated(req, res, async () => {
    const clerkUserId = req.authUser!.clerkUserId;
    const [member] = await db
      .select()
      .from(workspaceMembersTable)
      .where(eq(workspaceMembersTable.clerkUserId, clerkUserId))
      .limit(1);

    if (!member || member.status !== "active") {
      res.status(403).json({
        error:
          member?.status === "revoked"
            ? "Your workspace access has been revoked."
            : "You do not have access to this private workspace.",
        code: member?.status === "revoked" ? "REVOKED" : "ACCESS_DENIED",
      });
      return;
    }

    req.member = member;
    next();
  });
}

export async function requireOwner(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  await requireMember(req, res, () => {
    if (req.member?.role !== "owner") {
      res.status(403).json({
        error: "This action is restricted to the workspace owner.",
        code: "OWNER_ONLY",
      });
      return;
    }
    next();
  });
}

export function isSafeWebUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function getEncryptionKey(): Buffer {
  const secret =
    process.env.TOKEN_ENCRYPTION_KEY ||
    process.env.SESSION_SECRET ||
    "grant-tracker-local-dev-key";
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${tag.toString("base64")}.${encrypted.toString("base64")}`;
}

export function decryptSecret(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(".");
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error("Invalid encrypted token format");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(ivB64, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function getRequestOrigin(req: Request): string {
  const proto =
    (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim() ||
    req.protocol ||
    "http";
  const host =
    (req.headers["x-forwarded-host"] as string | undefined)?.split(",")[0]?.trim() ||
    req.get("host") ||
    "localhost:4000";
  return `${proto}://${host}`;
}
