import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";

export class ObjectNotFoundError extends Error {
  constructor() {
    super("Object not found");
    this.name = "ObjectNotFoundError";
    Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
  }
}

export interface StoredObject {
  filePath: string;
  contentType: string;
  size: number;
  download: () => Promise<[Buffer]>;
}

/**
 * Local filesystem object storage adapter for standalone/local runs.
 * Files are written to LOCAL_UPLOAD_DIR (gitignored) with private read access
 * enforced by the API server's membership and owner-only visibility checks.
 */
export class ObjectStorageService {
  private getRootDir(): string {
    const dir = path.resolve(process.env.LOCAL_UPLOAD_DIR || ".local-uploads");
    fs.mkdirSync(path.join(dir, "uploads"), { recursive: true });
    return dir;
  }

  private resolveSafePath(objectPath: string): string {
    if (!objectPath.startsWith("/objects/")) {
      throw new ObjectNotFoundError();
    }
    const rel = objectPath.slice("/objects/".length);
    if (!rel || rel.includes("..") || path.isAbsolute(rel)) {
      throw new ObjectNotFoundError();
    }
    const root = this.getRootDir();
    const resolved = path.resolve(root, rel);
    if (!resolved.startsWith(root + path.sep)) {
      throw new ObjectNotFoundError();
    }
    return resolved;
  }

  createUploadTarget(origin: string): { uploadURL: string; objectPath: string } {
    const objectId = randomUUID();
    const objectPath = `/objects/uploads/${objectId}`;
    const uploadURL = `${origin}/api/storage/uploads/direct/${objectId}`;
    return { uploadURL, objectPath };
  }

  async writeUploadedObject(
    objectId: string,
    data: Buffer,
    contentType: string,
  ): Promise<string> {
    if (!/^[a-zA-Z0-9_-]+$/.test(objectId)) {
      throw new Error("Invalid object identifier");
    }
    const objectPath = `/objects/uploads/${objectId}`;
    const filePath = this.resolveSafePath(objectPath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    await fs.promises.writeFile(filePath, data);
    await fs.promises.writeFile(
      `${filePath}.meta.json`,
      JSON.stringify({ contentType: contentType || "application/octet-stream" }),
    );
    return objectPath;
  }

  async getObjectEntityFile(objectPath: string): Promise<StoredObject> {
    const filePath = this.resolveSafePath(objectPath);
    if (!fs.existsSync(filePath)) {
      throw new ObjectNotFoundError();
    }
    const stat = await fs.promises.stat(filePath);
    let contentType = "application/octet-stream";
    try {
      const raw = await fs.promises.readFile(`${filePath}.meta.json`, "utf8");
      const meta = JSON.parse(raw) as { contentType?: string };
      if (meta.contentType) contentType = meta.contentType;
    } catch {
      // Fallback to application/octet-stream when no metadata sidecar exists.
    }
    return {
      filePath,
      contentType,
      size: stat.size,
      download: async () => [await fs.promises.readFile(filePath)],
    };
  }
}
