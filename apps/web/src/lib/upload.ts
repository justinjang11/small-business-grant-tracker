import { useCallback, useRef, useState } from "react";
import { useRequestUploadUrl } from "@workspace/api-client-react";

export interface UploadedFile {
  objectPath: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
}

function guessMime(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = {
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pdf: "application/pdf",
    csv: "text/csv",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
  };
  return (ext && map[ext]) || "application/octet-stream";
}

export function useFileUpload() {
  const requestUrl = useRequestUploadUrl();
  const mutateRef = useRef(requestUrl.mutateAsync);
  mutateRef.current = requestUrl.mutateAsync;
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);

  const upload = useCallback(async (file: File): Promise<UploadedFile> => {
    setUploading(true);
    setProgress(0);
    try {
      const mimeType = guessMime(file);
      const { uploadURL, objectPath } = await mutateRef.current({
        data: { name: file.name, size: Math.max(file.size, 1), contentType: mimeType },
      });
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", uploadURL);
        xhr.setRequestHeader("Content-Type", mimeType);
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
        };
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
        xhr.onerror = () => reject(new Error("Network error during upload"));
        xhr.send(file);
      });
      setProgress(100);
      return { objectPath, fileName: file.name, mimeType, fileSize: file.size };
    } finally {
      setUploading(false);
    }
  }, []);

  return { upload, progress, uploading };
}
