import {
  type BlobRecord,
  callHqServer,
  downloadBlob,
} from "../platform/bridge";
import type { MessageFile } from "./files";

export const readBase64 = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("The file could not be read"));
    reader.readAsDataURL(file);
  });

/** Uploads a file to a conversation. Only people who can see it may open the file. */
export async function storeFile(
  file: File,
  threadKey: string,
  serverUrl: string,
): Promise<MessageFile> {
  const type = file.type || "application/octet-stream";
  const { blob } = await callHqServer<{ blob: BlobRecord }>(
    "POST",
    "/api/v1/blobs",
    {
      filename: file.name,
      contentBase64: await readBase64(file),
      mimeType: type,
      category: "chat",
      channelId: threadKey,
    },
    serverUrl,
  );
  return { id: blob.id, name: file.name, type, size: file.size };
}

/** Copies files into another conversation, whose people may not open the first. */
export const copyFiles = (
  files: MessageFile[],
  threadKey: string,
  serverUrl: string,
) =>
  Promise.all(
    files.map(async (f) =>
      storeFile(
        new File([await downloadBlob(f.id, serverUrl)], f.name, {
          type: f.type,
        }),
        threadKey,
        serverUrl,
      ),
    ),
  );

/** Best effort. The server refuses files that someone else sent. */
export const deleteStoredFile = (id: string, serverUrl: string) =>
  callHqServer(
    "DELETE",
    `/api/v1/blobs/${encodeURIComponent(id)}`,
    undefined,
    serverUrl,
  ).catch(() => {});
