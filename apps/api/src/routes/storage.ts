import express, { Router, type IRouter, type Request, type Response } from "express";
import fs from "fs";
import { eq } from "drizzle-orm";
import { db, libraryItemsTable, libraryVersionsTable } from "@workspace/db";
import { RequestUploadUrlBody } from "@workspace/api-zod";
import {
  ObjectStorageService,
  ObjectNotFoundError,
} from "../lib/objectStorage";
import { getRequestOrigin, requireMember } from "../lib/auth";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
const ALLOWED_EXTENSIONS = new Set([
  ".docx",
  ".xlsx",
  ".csv",
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
]);

function hasAllowedExtension(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  for (const ext of ALLOWED_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

router.post(
  "/storage/uploads/request-url",
  requireMember,
  async (req: Request, res: Response) => {
    const parsed = RequestUploadUrlBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Missing or invalid upload metadata." });
      return;
    }

    const { name, size, contentType } = parsed.data;
    if (size > MAX_FILE_SIZE_BYTES) {
      res.status(400).json({
        error: "File exceeds the 25 MB upload limit.",
      });
      return;
    }
    if (!hasAllowedExtension(name)) {
      res.status(400).json({
        error:
          "Unsupported file type. Allowed formats: DOCX, XLSX, CSV, PDF, PNG, JPEG.",
      });
      return;
    }

    try {
      const origin = getRequestOrigin(req);
      const { uploadURL, objectPath } =
        objectStorageService.createUploadTarget(origin);

      res.json({
        uploadURL,
        objectPath,
        metadata: { name, size, contentType },
      });
    } catch (error) {
      req.log.error({ error }, "Error generating upload URL");
      res.status(500).json({ error: "Failed to generate upload URL" });
    }
  },
);

router.put(
  "/storage/uploads/direct/:objectId",
  requireMember,
  express.raw({ type: "*/*", limit: "25mb" }),
  async (req: Request, res: Response) => {
    try {
      const objectId = String(req.params.objectId || "");
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
      const contentType =
        (req.headers["content-type"] as string | undefined) ||
        "application/octet-stream";
      await objectStorageService.writeUploadedObject(objectId, buf, contentType);
      res.status(200).json({ ok: true });
    } catch (error) {
      req.log.error({ error }, "Error storing uploaded file");
      res.status(500).json({ error: "Failed to store uploaded file" });
    }
  },
);

router.get(
  "/storage/objects/*objectPath",
  requireMember,
  async (req: Request, res: Response) => {
    try {
      const wildcardParam = req.params.objectPath;
      const subpath = Array.isArray(wildcardParam)
        ? wildcardParam.join("/")
        : wildcardParam;
      const objectPath = `/objects/${subpath}`;

      // Enforce owner-only visibility for restricted Resource Library files & historical versions
      if (req.member!.role !== "owner") {
        const [directItem] = await db
          .select()
          .from(libraryItemsTable)
          .where(eq(libraryItemsTable.objectPath, objectPath))
          .limit(1);
        if (directItem && directItem.visibility === "owner_only") {
          res.status(403).json({
            error: "This file is restricted to the workspace owner.",
          });
          return;
        }

        const [ver] = await db
          .select()
          .from(libraryVersionsTable)
          .where(eq(libraryVersionsTable.objectPath, objectPath))
          .limit(1);
        if (ver) {
          const [parentItem] = await db
            .select()
            .from(libraryItemsTable)
            .where(eq(libraryItemsTable.id, ver.libraryItemId))
            .limit(1);
          if (parentItem && parentItem.visibility === "owner_only") {
            res.status(403).json({
              error: "This file version is restricted to the workspace owner.",
            });
            return;
          }
        }
      }

      const stored = await objectStorageService.getObjectEntityFile(objectPath);
      res.setHeader("Content-Type", stored.contentType);
      res.setHeader("Content-Length", String(stored.size));
      res.setHeader("Cache-Control", "private, max-age=60");
      fs.createReadStream(stored.filePath).pipe(res);
    } catch (error) {
      if (error instanceof ObjectNotFoundError) {
        res.status(404).json({ error: "File not found" });
        return;
      }
      req.log.error({ error }, "Error serving private object");
      res.status(500).json({ error: "Failed to serve file" });
    }
  },
);

export default router;
