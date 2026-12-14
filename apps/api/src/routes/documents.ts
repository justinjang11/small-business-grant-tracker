import crypto from "crypto";
import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  applicationsTable,
  applicationDocumentsTable,
  documentVersionsTable,
  cloudConnectionsTable,
  workspaceMembersTable,
} from "@workspace/db";
import {
  AttachDocumentParams,
  AttachDocumentBody,
  UpdateDocumentParams,
  UpdateDocumentBody,
  RemoveDocumentParams,
  GetDocumentLivePreviewParams,
  DisconnectCloudProviderParams,
  ListCloudFilesQueryParams,
} from "@workspace/api-zod";
import {
  requireMember,
  isSafeWebUrl,
  encryptSecret,
  decryptSecret,
  getRequestOrigin,
} from "../lib/auth";
import { recordActivity } from "../lib/notifications";

const router: IRouter = Router();

const oauthStateStore = new Map<
  string,
  { memberId: number; provider: "google_drive" | "microsoft_365"; expiresAt: number }
>();

function isGoogleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function isMicrosoftConfigured(): boolean {
  return Boolean(
    process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET,
  );
}

async function getValidCloudAccessToken(
  memberId: number,
  provider: "google_drive" | "microsoft_365",
): Promise<{ accessToken: string; accountEmail: string | null } | null> {
  const [conn] = await db
    .select()
    .from(cloudConnectionsTable)
    .where(
      and(
        eq(cloudConnectionsTable.memberId, memberId),
        eq(cloudConnectionsTable.provider, provider),
      ),
    )
    .limit(1);

  if (!conn) return null;

  let accessToken = decryptSecret(conn.encryptedAccessToken);
  const isExpired =
    conn.tokenExpiresAt && conn.tokenExpiresAt.getTime() < Date.now() + 60_000;

  if (isExpired && conn.encryptedRefreshToken) {
    const refreshToken = decryptSecret(conn.encryptedRefreshToken);
    try {
      if (provider === "google_drive" && isGoogleConfigured()) {
        const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: process.env.GOOGLE_CLIENT_ID!,
            client_secret: process.env.GOOGLE_CLIENT_SECRET!,
            refresh_token: refreshToken,
            grant_type: "refresh_token",
          }),
        });
        if (tokenRes.ok) {
          const data: any = await tokenRes.json();
          accessToken = data.access_token;
          await db
            .update(cloudConnectionsTable)
            .set({
              encryptedAccessToken: encryptSecret(accessToken),
              tokenExpiresAt: new Date(
                Date.now() + (data.expires_in ?? 3600) * 1000,
              ),
              updatedAt: new Date(),
            })
            .where(eq(cloudConnectionsTable.id, conn.id));
        } else {
          return null;
        }
      } else if (provider === "microsoft_365" && isMicrosoftConfigured()) {
        const tenant = process.env.MICROSOFT_TENANT_ID || "common";
        const tokenRes = await fetch(
          `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
          {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              client_id: process.env.MICROSOFT_CLIENT_ID!,
              client_secret: process.env.MICROSOFT_CLIENT_SECRET!,
              refresh_token: refreshToken,
              grant_type: "refresh_token",
              scope: "offline_access Files.Read User.Read",
            }),
          },
        );
        if (tokenRes.ok) {
          const data: any = await tokenRes.json();
          accessToken = data.access_token;
          await db
            .update(cloudConnectionsTable)
            .set({
              encryptedAccessToken: encryptSecret(accessToken),
              ...(data.refresh_token
                ? { encryptedRefreshToken: encryptSecret(data.refresh_token) }
                : {}),
              tokenExpiresAt: new Date(
                Date.now() + (data.expires_in ?? 3600) * 1000,
              ),
              updatedAt: new Date(),
            })
            .where(eq(cloudConnectionsTable.id, conn.id));
        } else {
          return null;
        }
      }
    } catch {
      return null;
    }
  }

  return { accessToken, accountEmail: conn.accountEmail ?? null };
}

router.get("/integrations/cloud/status", requireMember, async (req, res) => {
  const origin = getRequestOrigin(req);
  const conns = await db
    .select()
    .from(cloudConnectionsTable)
    .where(eq(cloudConnectionsTable.memberId, req.member!.id));

  const gConn = conns.find((c) => c.provider === "google_drive");
  const mConn = conns.find((c) => c.provider === "microsoft_365");

  res.json({
    googleDrive: {
      provider: "google_drive" as const,
      configured: isGoogleConfigured(),
      connected: Boolean(gConn),
      accountEmail: gConn?.accountEmail ?? null,
      authUrl: isGoogleConfigured()
        ? `${origin}/api/integrations/cloud/google_drive/start`
        : null,
      lastSyncedAt: gConn?.lastSyncedAt ? gConn.lastSyncedAt.toISOString() : null,
    },
    microsoft365: {
      provider: "microsoft_365" as const,
      configured: isMicrosoftConfigured(),
      connected: Boolean(mConn),
      accountEmail: mConn?.accountEmail ?? null,
      authUrl: isMicrosoftConfigured()
        ? `${origin}/api/integrations/cloud/microsoft_365/start`
        : null,
      lastSyncedAt: mConn?.lastSyncedAt ? mConn.lastSyncedAt.toISOString() : null,
    },
  });
});

router.get(
  "/integrations/cloud/:provider/start",
  requireMember,
  async (req, res) => {
    const provider = req.params.provider as "google_drive" | "microsoft_365";
    const origin = getRequestOrigin(req);
    const state = crypto.randomBytes(20).toString("hex");
    oauthStateStore.set(state, {
      memberId: req.member!.id,
      provider,
      expiresAt: Date.now() + 10 * 60_000,
    });

    if (provider === "google_drive") {
      if (!isGoogleConfigured()) {
        res.status(400).json({
          error:
            "Google Drive OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in workspace secrets.",
        });
        return;
      }
      const redirectUri = `${origin}/api/integrations/cloud/google_drive/callback`;
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID!);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("response_type", "code");
      url.searchParams.set(
        "scope",
        "https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/userinfo.email",
      );
      url.searchParams.set("access_type", "offline");
      url.searchParams.set("prompt", "consent");
      url.searchParams.set("state", state);
      res.redirect(url.toString());
      return;
    }

    if (provider === "microsoft_365") {
      if (!isMicrosoftConfigured()) {
        res.status(400).json({
          error:
            "Microsoft 365 OAuth is not configured yet. Add MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET in workspace secrets.",
        });
        return;
      }
      const tenant = process.env.MICROSOFT_TENANT_ID || "common";
      const redirectUri = `${origin}/api/integrations/cloud/microsoft_365/callback`;
      const url = new URL(
        `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
      );
      url.searchParams.set("client_id", process.env.MICROSOFT_CLIENT_ID!);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", "offline_access Files.Read User.Read");
      url.searchParams.set("state", state);
      res.redirect(url.toString());
      return;
    }

    res.status(400).json({ error: "Unsupported cloud provider" });
  },
);

router.get("/integrations/cloud/:provider/callback", async (req, res) => {
  const provider = req.params.provider as "google_drive" | "microsoft_365";
  const code = String(req.query.code || "");
  const state = String(req.query.state || "");
  const origin = getRequestOrigin(req);

  const entry = oauthStateStore.get(state);
  oauthStateStore.delete(state);
  if (!entry || entry.expiresAt < Date.now() || entry.provider !== provider) {
    res.redirect("/team?cloudError=invalid_state");
    return;
  }

  try {
    if (provider === "google_drive" && isGoogleConfigured()) {
      const redirectUri = `${origin}/api/integrations/cloud/google_drive/callback`;
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: process.env.GOOGLE_CLIENT_ID!,
          client_secret: process.env.GOOGLE_CLIENT_SECRET!,
          code,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      });
      const tokens: any = await tokenRes.json();
      if (!tokenRes.ok || !tokens.access_token) {
        res.redirect("/team?cloudError=google_token_failed");
        return;
      }

      let email: string | null = null;
      const userRes = await fetch(
        "https://www.googleapis.com/oauth2/v2/userinfo",
        {
          headers: { Authorization: `Bearer ${tokens.access_token}` },
        },
      );
      if (userRes.ok) {
        const userInfo: any = await userRes.json();
        email = userInfo.email ?? null;
      }

      await db
        .insert(cloudConnectionsTable)
        .values({
          memberId: entry.memberId,
          provider: "google_drive",
          accountEmail: email,
          encryptedAccessToken: encryptSecret(tokens.access_token),
          encryptedRefreshToken: tokens.refresh_token
            ? encryptSecret(tokens.refresh_token)
            : null,
          tokenExpiresAt: new Date(
            Date.now() + (tokens.expires_in ?? 3600) * 1000,
          ),
          lastSyncedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [
            cloudConnectionsTable.memberId,
            cloudConnectionsTable.provider,
          ],
          set: {
            accountEmail: email,
            encryptedAccessToken: encryptSecret(tokens.access_token),
            ...(tokens.refresh_token
              ? { encryptedRefreshToken: encryptSecret(tokens.refresh_token) }
              : {}),
            tokenExpiresAt: new Date(
              Date.now() + (tokens.expires_in ?? 3600) * 1000,
            ),
            lastSyncedAt: new Date(),
            updatedAt: new Date(),
          },
        });

      res.redirect("/team?cloudConnected=google_drive");
      return;
    }

    if (provider === "microsoft_365" && isMicrosoftConfigured()) {
      const tenant = process.env.MICROSOFT_TENANT_ID || "common";
      const redirectUri = `${origin}/api/integrations/cloud/microsoft_365/callback`;
      const tokenRes = await fetch(
        `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: process.env.MICROSOFT_CLIENT_ID!,
            client_secret: process.env.MICROSOFT_CLIENT_SECRET!,
            code,
            redirect_uri: redirectUri,
            grant_type: "authorization_code",
            scope: "offline_access Files.Read User.Read",
          }),
        },
      );
      const tokens: any = await tokenRes.json();
      if (!tokenRes.ok || !tokens.access_token) {
        res.redirect("/team?cloudError=microsoft_token_failed");
        return;
      }

      let email: string | null = null;
      const userRes = await fetch("https://graph.microsoft.com/v1.0/me", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (userRes.ok) {
        const me: any = await userRes.json();
        email = me.mail || me.userPrincipalName || null;
      }

      await db
        .insert(cloudConnectionsTable)
        .values({
          memberId: entry.memberId,
          provider: "microsoft_365",
          accountEmail: email,
          encryptedAccessToken: encryptSecret(tokens.access_token),
          encryptedRefreshToken: tokens.refresh_token
            ? encryptSecret(tokens.refresh_token)
            : null,
          tokenExpiresAt: new Date(
            Date.now() + (tokens.expires_in ?? 3600) * 1000,
          ),
          lastSyncedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [
            cloudConnectionsTable.memberId,
            cloudConnectionsTable.provider,
          ],
          set: {
            accountEmail: email,
            encryptedAccessToken: encryptSecret(tokens.access_token),
            ...(tokens.refresh_token
              ? { encryptedRefreshToken: encryptSecret(tokens.refresh_token) }
              : {}),
            tokenExpiresAt: new Date(
              Date.now() + (tokens.expires_in ?? 3600) * 1000,
            ),
            lastSyncedAt: new Date(),
            updatedAt: new Date(),
          },
        });

      res.redirect("/team?cloudConnected=microsoft_365");
      return;
    }
  } catch (err) {
    req.log.error({ err, provider }, "Cloud OAuth callback error");
  }

  res.redirect("/team?cloudError=callback_failed");
});

router.post(
  "/integrations/cloud/:provider/disconnect",
  requireMember,
  async (req, res) => {
    const params = DisconnectCloudProviderParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid provider" });
      return;
    }
    await db
      .delete(cloudConnectionsTable)
      .where(
        and(
          eq(cloudConnectionsTable.memberId, req.member!.id),
          eq(cloudConnectionsTable.provider, params.data.provider),
        ),
      );
    res.json({ success: true });
  },
);

router.get("/integrations/cloud/files", requireMember, async (req, res) => {
  const query = ListCloudFilesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const { provider, query: searchTerm, shareUrl } = query.data;
  const tokenObj = await getValidCloudAccessToken(req.member!.id, provider);
  if (!tokenObj) {
    res.status(403).json({
      error: `Please connect your ${provider === "google_drive" ? "Google Drive" : "Microsoft 365"} account first.`,
    });
    return;
  }

  try {
    if (provider === "google_drive") {
      if (shareUrl) {
        const idMatch = shareUrl.match(/\/d\/([a-zA-Z0-9_-]+)/);
        const fileId = idMatch?.[1];
        if (!fileId) {
          res.status(400).json({ error: "Could not parse Google Drive file ID from URL." });
          return;
        }
        const r = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,webViewLink,modifiedTime&supportsAllDrives=true`,
          { headers: { Authorization: `Bearer ${tokenObj.accessToken}` } },
        );
        if (!r.ok) {
          res.status(r.status).json({ error: "Unable to access that Google Drive file with your account." });
          return;
        }
        const f: any = await r.json();
        res.json([
          {
            provider: "google_drive" as const,
            providerFileId: f.id,
            providerDriveId: null,
            name: f.name,
            mimeType: f.mimeType ?? null,
            webUrl: f.webViewLink || shareUrl,
            modifiedAt: f.modifiedTime ?? null,
          },
        ]);
        return;
      }

      const qParts = ["trashed = false"];
      if (searchTerm) {
        qParts.push(`name contains '${searchTerm.replace(/'/g, "\\'")}'`);
      }
      const listUrl = new URL("https://www.googleapis.com/drive/v3/files");
      listUrl.searchParams.set("q", qParts.join(" and "));
      listUrl.searchParams.set("pageSize", "20");
      listUrl.searchParams.set(
        "fields",
        "files(id,name,mimeType,webViewLink,modifiedTime)",
      );
      listUrl.searchParams.set("orderBy", "modifiedTime desc");

      const r = await fetch(listUrl.toString(), {
        headers: { Authorization: `Bearer ${tokenObj.accessToken}` },
      });
      if (!r.ok) {
        res.status(r.status).json({ error: "Google Drive listing failed. Reconnect may be required." });
        return;
      }
      const data: any = await r.json();
      res.json(
        (data.files ?? []).map((f: any) => ({
          provider: "google_drive" as const,
          providerFileId: f.id,
          providerDriveId: null,
          name: f.name,
          mimeType: f.mimeType ?? null,
          webUrl: f.webViewLink,
          modifiedAt: f.modifiedTime ?? null,
        })),
      );
      return;
    }

    // Microsoft 365 Graph
    if (shareUrl) {
      const encoded =
        "u!" +
        Buffer.from(shareUrl)
          .toString("base64")
          .replace(/=+$/, "")
          .replace(/\//g, "_")
          .replace(/\+/g, "-");
      const r = await fetch(
        `https://graph.microsoft.com/v1.0/shares/${encoded}/driveItem`,
        { headers: { Authorization: `Bearer ${tokenObj.accessToken}` } },
      );
      if (!r.ok) {
        res.status(r.status).json({ error: "Unable to access that OneDrive/SharePoint file with your account." });
        return;
      }
      const f: any = await r.json();
      res.json([
        {
          provider: "microsoft_365" as const,
          providerFileId: f.id,
          providerDriveId: f.parentReference?.driveId ?? null,
          name: f.name,
          mimeType: f.file?.mimeType ?? null,
          webUrl: f.webUrl || shareUrl,
          modifiedAt: f.lastModifiedDateTime ?? null,
        },
      ]);
      return;
    }

    const endpoint = searchTerm
      ? `https://graph.microsoft.com/v1.0/me/drive/root/search(q='${encodeURIComponent(searchTerm)}')?$top=20`
      : "https://graph.microsoft.com/v1.0/me/drive/recent?$top=20";
    const r = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${tokenObj.accessToken}` },
    });
    if (!r.ok) {
      res.status(r.status).json({ error: "Microsoft 365 listing failed. Reconnect may be required." });
      return;
    }
    const data: any = await r.json();
    res.json(
      (data.value ?? []).map((f: any) => ({
        provider: "microsoft_365" as const,
        providerFileId: f.id,
        providerDriveId: f.parentReference?.driveId ?? null,
        name: f.name,
        mimeType: f.file?.mimeType ?? null,
        webUrl: f.webUrl,
        modifiedAt: f.lastModifiedDateTime ?? null,
      })),
    );
  } catch (err) {
    req.log.error({ err }, "Error listing cloud files");
    res.status(500).json({ error: "Failed to query cloud provider" });
  }
});

// Attach document to application
router.post("/applications/:id/documents", requireMember, async (req, res) => {
  const params = AttachDocumentParams.safeParse(req.params);
  const body = AttachDocumentBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid document attachment payload" });
    return;
  }

  const data = body.data;
  if (!isSafeWebUrl(data.webUrl)) {
    res.status(400).json({ error: "Document URL must use http:// or https://." });
    return;
  }

  if ((data.isFinalVersion || data.isSubmittedCopy) && req.member!.role !== "owner") {
    res.status(403).json({
      error: "Only the workspace owner can designate a final version or submitted copy.",
    });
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

  if (data.isWorkingDraft) {
    await db
      .update(applicationDocumentsTable)
      .set({ isWorkingDraft: false })
      .where(eq(applicationDocumentsTable.applicationId, app.id));
  }
  if (data.isFinalVersion) {
    await db
      .update(applicationDocumentsTable)
      .set({ isFinalVersion: false })
      .where(eq(applicationDocumentsTable.applicationId, app.id));
  }

  const [created] = await db
    .insert(applicationDocumentsTable)
    .values({
      applicationId: app.id,
      title: data.title.trim(),
      sourceType: data.sourceType,
      fileName: data.fileName ?? null,
      mimeType: data.mimeType ?? null,
      fileSize: data.fileSize ?? null,
      objectPath: data.objectPath ?? null,
      webUrl: data.webUrl ?? null,
      providerFileId: data.providerFileId ?? null,
      providerDriveId: data.providerDriveId ?? null,
      connectionStatus:
        data.sourceType === "uploaded"
          ? "uploaded_local"
          : data.sourceType === "external_url"
            ? "external_link"
            : "connected",
      isWorkingDraft: Boolean(data.isWorkingDraft),
      isFinalVersion: Boolean(data.isFinalVersion),
      isSubmittedCopy: Boolean(data.isSubmittedCopy),
      finalDesignatedByMemberId: data.isFinalVersion ? req.member!.id : null,
      finalDesignatedAt: data.isFinalVersion ? new Date() : null,
      uploadedByMemberId: req.member!.id,
      clientRequestId: data.clientRequestId ?? null,
    })
    .returning();

  if (data.objectPath || data.webUrl) {
    await db.insert(documentVersionsTable).values({
      documentId: created.id,
      versionNumber: 1,
      fileName: data.fileName ?? data.title,
      objectPath: data.objectPath ?? null,
      webUrl: data.webUrl ?? null,
      uploadedByMemberId: req.member!.id,
    });
  }

  await recordActivity({
    applicationId: app.id,
    actorMemberId: req.member!.id,
    actorName: req.member!.name,
    actionType: "document_attached",
    summary: `Attached "${created.title}" (${created.sourceType.replace(/_/g, " ")})`,
  });

  res.status(201).json({
    id: created.id,
    applicationId: created.applicationId,
    title: created.title,
    sourceType: created.sourceType as any,
    fileName: created.fileName ?? null,
    mimeType: created.mimeType ?? null,
    fileSize: created.fileSize ?? null,
    objectPath: created.objectPath ?? null,
    webUrl: created.webUrl ?? null,
    providerFileId: created.providerFileId ?? null,
    providerDriveId: created.providerDriveId ?? null,
    providerModifiedAt: null,
    lastCheckedAt: null,
    connectionStatus: created.connectionStatus ?? null,
    isWorkingDraft: created.isWorkingDraft,
    isFinalVersion: created.isFinalVersion,
    isSubmittedCopy: created.isSubmittedCopy,
    finalDesignatedByName: created.isFinalVersion ? req.member!.name : null,
    finalDesignatedAt: created.finalDesignatedAt
      ? created.finalDesignatedAt.toISOString()
      : null,
    updatedSinceReview: false,
    uploadedByName: req.member!.name,
    versions: [],
    createdAt: created.createdAt.toISOString(),
  });
});

router.patch("/documents/:id", requireMember, async (req, res) => {
  const params = UpdateDocumentParams.safeParse(req.params);
  const body = UpdateDocumentBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid document update" });
    return;
  }

  const [existing] = await db
    .select()
    .from(applicationDocumentsTable)
    .where(eq(applicationDocumentsTable.id, params.data.id))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Document not found" });
    return;
  }

  if (
    (body.data.isFinalVersion || body.data.reconfirmFinal) &&
    req.member!.role !== "owner"
  ) {
    res.status(403).json({
      error: "Only the workspace owner can designate or reconfirm the final version.",
    });
    return;
  }

  if (body.data.isWorkingDraft) {
    await db
      .update(applicationDocumentsTable)
      .set({ isWorkingDraft: false })
      .where(eq(applicationDocumentsTable.applicationId, existing.applicationId));
  }
  if (body.data.isFinalVersion) {
    await db
      .update(applicationDocumentsTable)
      .set({ isFinalVersion: false })
      .where(eq(applicationDocumentsTable.applicationId, existing.applicationId));
  }

  const updates: Record<string, any> = { updatedAt: new Date() };
  if (body.data.title !== undefined) updates.title = body.data.title.trim();
  if (body.data.isWorkingDraft !== undefined)
    updates.isWorkingDraft = body.data.isWorkingDraft;
  if (body.data.isFinalVersion !== undefined) {
    updates.isFinalVersion = body.data.isFinalVersion;
    if (body.data.isFinalVersion) {
      updates.finalDesignatedByMemberId = req.member!.id;
      updates.finalDesignatedAt = new Date();
      updates.updatedSinceReview = false;
    }
  }
  if (body.data.reconfirmFinal) {
    updates.finalDesignatedByMemberId = req.member!.id;
    updates.finalDesignatedAt = new Date();
    updates.updatedSinceReview = false;
  }

  if (body.data.replacementObjectPath && body.data.replacementFileName) {
    const existingVers = await db
      .select()
      .from(documentVersionsTable)
      .where(eq(documentVersionsTable.documentId, existing.id));
    const nextVer = existingVers.length + 1;
    await db.insert(documentVersionsTable).values({
      documentId: existing.id,
      versionNumber: nextVer,
      fileName: body.data.replacementFileName,
      objectPath: body.data.replacementObjectPath,
      uploadedByMemberId: req.member!.id,
    });
    updates.objectPath = body.data.replacementObjectPath;
    updates.fileName = body.data.replacementFileName;
    updates.mimeType = body.data.replacementMimeType ?? existing.mimeType;
    updates.fileSize = body.data.replacementFileSize ?? existing.fileSize;
    updates.updatedSinceReview = Boolean(existing.lastReviewedRevisionId);
  }

  const [updated] = await db
    .update(applicationDocumentsTable)
    .set(updates)
    .where(eq(applicationDocumentsTable.id, existing.id))
    .returning();

  if (body.data.isFinalVersion) {
    await recordActivity({
      applicationId: existing.applicationId,
      actorMemberId: req.member!.id,
      actorName: req.member!.name,
      actionType: "final_link_designated",
      fieldName: "Final version",
      newValue: updated.title,
      summary: `Designated "${updated.title}" as the final version`,
    });
  } else if (body.data.replacementObjectPath) {
    await recordActivity({
      applicationId: existing.applicationId,
      actorMemberId: req.member!.id,
      actorName: req.member!.name,
      actionType: "working_draft_updated",
      summary: `Working draft updated: uploaded new version "${updated.fileName}"`,
    });
  }

  const versions = await db
    .select()
    .from(documentVersionsTable)
    .where(eq(documentVersionsTable.documentId, updated.id))
    .orderBy(desc(documentVersionsTable.versionNumber));
  const members = await db.select().from(workspaceMembersTable);
  const memberById = new Map(members.map((m) => [m.id, m]));

  res.json({
    id: updated.id,
    applicationId: updated.applicationId,
    title: updated.title,
    sourceType: updated.sourceType as any,
    fileName: updated.fileName ?? null,
    mimeType: updated.mimeType ?? null,
    fileSize: updated.fileSize ?? null,
    objectPath: updated.objectPath ?? null,
    webUrl: updated.webUrl ?? null,
    providerFileId: updated.providerFileId ?? null,
    providerDriveId: updated.providerDriveId ?? null,
    providerModifiedAt: updated.providerModifiedAt
      ? updated.providerModifiedAt.toISOString()
      : null,
    lastCheckedAt: updated.lastCheckedAt
      ? updated.lastCheckedAt.toISOString()
      : null,
    connectionStatus: updated.connectionStatus ?? null,
    isWorkingDraft: updated.isWorkingDraft,
    isFinalVersion: updated.isFinalVersion,
    isSubmittedCopy: updated.isSubmittedCopy,
    finalDesignatedByName: updated.finalDesignatedByMemberId
      ? (memberById.get(updated.finalDesignatedByMemberId)?.name ?? null)
      : null,
    finalDesignatedAt: updated.finalDesignatedAt
      ? updated.finalDesignatedAt.toISOString()
      : null,
    updatedSinceReview: updated.updatedSinceReview,
    uploadedByName: updated.uploadedByMemberId
      ? (memberById.get(updated.uploadedByMemberId)?.name ?? null)
      : null,
    versions: versions.map((v) => ({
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
    createdAt: updated.createdAt.toISOString(),
  });
});

router.delete("/documents/:id", requireMember, async (req, res) => {
  const params = RemoveDocumentParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid document id" });
    return;
  }
  await db
    .delete(applicationDocumentsTable)
    .where(eq(applicationDocumentsTable.id, params.data.id));
  res.json({ success: true });
});

// Live authorized preview + freshness polling
router.get("/documents/:id/live-preview", requireMember, async (req, res) => {
  const params = GetDocumentLivePreviewParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid document id" });
    return;
  }

  const [doc] = await db
    .select()
    .from(applicationDocumentsTable)
    .where(eq(applicationDocumentsTable.id, params.data.id))
    .limit(1);
  if (!doc) {
    res.status(404).json({ error: "Document not found" });
    return;
  }

  const nowIso = new Date().toISOString();

  if (doc.sourceType === "uploaded") {
    res.json({
      documentId: doc.id,
      sourceType: doc.sourceType,
      connectionStatus: "uploaded_local" as const,
      providerModifiedAt: doc.updatedAt.toISOString(),
      lastCheckedAt: nowIso,
      editorName: null,
      updatedSinceReview: doc.updatedSinceReview,
      hasNewChanges: false,
      previewText: null,
      previewHtml: null,
      embedUrl:
        doc.mimeType === "application/pdf" && doc.objectPath
          ? `/api/storage${doc.objectPath}`
          : null,
      editUrl: null,
      downloadUrl: doc.objectPath ? `/api/storage${doc.objectPath}` : null,
      message:
        "Uploaded version stored privately. Download original bytes or replace with a newer upload.",
    });
    return;
  }

  if (doc.sourceType === "external_url") {
    res.json({
      documentId: doc.id,
      sourceType: doc.sourceType,
      connectionStatus: "external_link" as const,
      providerModifiedAt: null,
      lastCheckedAt: nowIso,
      editorName: null,
      updatedSinceReview: doc.updatedSinceReview,
      hasNewChanges: false,
      previewText: null,
      previewHtml: null,
      embedUrl: null,
      editUrl: doc.webUrl ?? null,
      downloadUrl: null,
      message:
        "External URL reference. Connect Google Drive or Microsoft 365 for live in-app preview and automatic change detection.",
    });
    return;
  }

  // Cloud providers: ALWAYS verify viewer's own authorization (never use another user's token!)
  const provider = doc.sourceType as "google_drive" | "microsoft_365";
  const configured =
    provider === "google_drive" ? isGoogleConfigured() : isMicrosoftConfigured();
  if (!configured) {
    res.json({
      documentId: doc.id,
      sourceType: doc.sourceType,
      connectionStatus: "not_configured" as const,
      providerModifiedAt: doc.providerModifiedAt
        ? doc.providerModifiedAt.toISOString()
        : null,
      lastCheckedAt: nowIso,
      editorName: null,
      updatedSinceReview: doc.updatedSinceReview,
      hasNewChanges: false,
      previewText: null,
      previewHtml: null,
      embedUrl: null,
      editUrl: doc.webUrl ?? null,
      downloadUrl: null,
      message: `${provider === "google_drive" ? "Google Drive" : "Microsoft 365"} OAuth credentials are not configured in this environment yet.`,
    });
    return;
  }

  const tokenObj = await getValidCloudAccessToken(req.member!.id, provider);
  if (!tokenObj) {
    res.json({
      documentId: doc.id,
      sourceType: doc.sourceType,
      connectionStatus: "reconnect_required" as const,
      providerModifiedAt: doc.providerModifiedAt
        ? doc.providerModifiedAt.toISOString()
        : null,
      lastCheckedAt: nowIso,
      editorName: null,
      updatedSinceReview: doc.updatedSinceReview,
      hasNewChanges: false,
      previewText: null,
      previewHtml: null,
      embedUrl: null,
      editUrl: doc.webUrl ?? null,
      downloadUrl: null,
      message: `Connect your own ${provider === "google_drive" ? "Google Drive" : "Microsoft 365"} account in Team & Settings to authorize live preview.`,
    });
    return;
  }

  if (!doc.providerFileId) {
    res.json({
      documentId: doc.id,
      sourceType: doc.sourceType,
      connectionStatus: "reconnect_required" as const,
      providerModifiedAt: null,
      lastCheckedAt: nowIso,
      editorName: null,
      updatedSinceReview: doc.updatedSinceReview,
      hasNewChanges: false,
      previewText: null,
      previewHtml: null,
      embedUrl: null,
      editUrl: doc.webUrl ?? null,
      downloadUrl: null,
      message: "Missing provider file ID. Re-link this document from your drive.",
    });
    return;
  }

  try {
    let providerModifiedAt: string | null = null;
    let revisionId: string | null = null;
    let editorName: string | null = null;
    let previewText: string | null = null;
    let editUrl: string | null = doc.webUrl ?? null;

    if (provider === "google_drive") {
      const metaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(doc.providerFileId)}?fields=id,name,mimeType,modifiedTime,version,webViewLink,lastModifyingUser(displayName)&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${tokenObj.accessToken}` } },
      );
      if (metaRes.status === 401) {
        res.json({
          documentId: doc.id,
          sourceType: doc.sourceType,
          connectionStatus: "reconnect_required" as const,
          providerModifiedAt: doc.providerModifiedAt?.toISOString() ?? null,
          lastCheckedAt: nowIso,
          editorName: null,
          updatedSinceReview: doc.updatedSinceReview,
          hasNewChanges: false,
          previewText: null,
          previewHtml: null,
          embedUrl: null,
          editUrl: doc.webUrl ?? null,
          downloadUrl: null,
          message: "Reconnect required — your Google Drive session expired.",
        });
        return;
      }
      if (metaRes.status === 403 || metaRes.status === 404) {
        res.json({
          documentId: doc.id,
          sourceType: doc.sourceType,
          connectionStatus: "access_denied" as const,
          providerModifiedAt: null,
          lastCheckedAt: nowIso,
          editorName: null,
          updatedSinceReview: doc.updatedSinceReview,
          hasNewChanges: false,
          previewText: null,
          previewHtml: null,
          embedUrl: null,
          editUrl: doc.webUrl ?? null,
          downloadUrl: null,
          message:
            "Access denied by Google Drive. Your account does not have permission to view this document.",
        });
        return;
      }

      const meta: any = await metaRes.json();
      providerModifiedAt = meta.modifiedTime ?? null;
      revisionId = meta.version ? String(meta.version) : meta.modifiedTime ?? null;
      editorName = meta.lastModifyingUser?.displayName ?? null;
      editUrl = meta.webViewLink || doc.webUrl || null;

      if (meta.mimeType === "application/vnd.google-apps.document") {
        const expRes = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(doc.providerFileId)}/export?mimeType=text/plain`,
          { headers: { Authorization: `Bearer ${tokenObj.accessToken}` } },
        );
        if (expRes.ok) {
          previewText = await expRes.text();
        }
      }
    } else {
      const itemPath = doc.providerDriveId
        ? `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(doc.providerDriveId)}/items/${encodeURIComponent(doc.providerFileId)}`
        : `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(doc.providerFileId)}`;

      const metaRes = await fetch(itemPath, {
        headers: { Authorization: `Bearer ${tokenObj.accessToken}` },
      });
      if (metaRes.status === 401) {
        res.json({
          documentId: doc.id,
          sourceType: doc.sourceType,
          connectionStatus: "reconnect_required" as const,
          providerModifiedAt: doc.providerModifiedAt?.toISOString() ?? null,
          lastCheckedAt: nowIso,
          editorName: null,
          updatedSinceReview: doc.updatedSinceReview,
          hasNewChanges: false,
          previewText: null,
          previewHtml: null,
          embedUrl: null,
          editUrl: doc.webUrl ?? null,
          downloadUrl: null,
          message: "Reconnect required — your Microsoft 365 session expired.",
        });
        return;
      }
      if (metaRes.status === 403 || metaRes.status === 404) {
        res.json({
          documentId: doc.id,
          sourceType: doc.sourceType,
          connectionStatus: "access_denied" as const,
          providerModifiedAt: null,
          lastCheckedAt: nowIso,
          editorName: null,
          updatedSinceReview: doc.updatedSinceReview,
          hasNewChanges: false,
          previewText: null,
          previewHtml: null,
          embedUrl: null,
          editUrl: doc.webUrl ?? null,
          downloadUrl: null,
          message:
            "Access denied by Microsoft 365. Your account does not have permission to view this file.",
        });
        return;
      }

      const meta: any = await metaRes.json();
      providerModifiedAt = meta.lastModifiedDateTime ?? null;
      revisionId = meta.eTag || meta.cTag || meta.lastModifiedDateTime || null;
      editorName = meta.lastModifiedBy?.user?.displayName ?? null;
      editUrl = meta.webUrl || doc.webUrl || null;
    }

    const hasNewChanges = Boolean(
      revisionId && doc.providerRevisionId && revisionId !== doc.providerRevisionId,
    );
    const updatedSinceReview = Boolean(
      doc.lastReviewedRevisionId &&
        revisionId &&
        revisionId !== doc.lastReviewedRevisionId,
    );

    await db
      .update(applicationDocumentsTable)
      .set({
        providerRevisionId: revisionId ?? doc.providerRevisionId,
        providerModifiedAt: providerModifiedAt
          ? new Date(providerModifiedAt)
          : doc.providerModifiedAt,
        lastCheckedAt: new Date(),
        connectionStatus: "connected",
        updatedSinceReview: updatedSinceReview || doc.updatedSinceReview,
        updatedAt: new Date(),
      })
      .where(eq(applicationDocumentsTable.id, doc.id));

    if (hasNewChanges) {
      await recordActivity({
        applicationId: doc.applicationId,
        actorMemberId: null,
        actorName: editorName || (provider === "google_drive" ? "Google Drive" : "Microsoft 365"),
        actionType: "working_draft_updated",
        summary: `Working draft updated: "${doc.title}"${editorName ? ` by ${editorName}` : ""}`,
      });
    }

    res.json({
      documentId: doc.id,
      sourceType: doc.sourceType,
      connectionStatus: "connected" as const,
      providerModifiedAt,
      lastCheckedAt: nowIso,
      editorName,
      updatedSinceReview: updatedSinceReview || doc.updatedSinceReview,
      hasNewChanges,
      previewText,
      previewHtml: null,
      embedUrl: null,
      editUrl,
      downloadUrl: null,
      message: null,
    });
  } catch (err) {
    req.log.error({ err }, "Live preview fetch failed");
    res.json({
      documentId: doc.id,
      sourceType: doc.sourceType,
      connectionStatus: "reconnect_required" as const,
      providerModifiedAt: doc.providerModifiedAt?.toISOString() ?? null,
      lastCheckedAt: nowIso,
      editorName: null,
      updatedSinceReview: doc.updatedSinceReview,
      hasNewChanges: false,
      previewText: null,
      previewHtml: null,
      embedUrl: null,
      editUrl: doc.webUrl ?? null,
      downloadUrl: null,
      message: `Last verified at ${doc.lastCheckedAt?.toISOString() ?? "unknown"} — provider temporarily unreachable.`,
    });
  }
});

export default router;
