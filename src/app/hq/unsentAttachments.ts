import { convertFileSrc } from "@tauri-apps/api/core";
import { normalizeImageBase64 } from "@/features/chat/lib/resizeImage";
import {
  inspectAttachmentPaths,
  readImageAttachment,
  saveTempImageAttachment,
} from "@/shared/api/system";
import type { ChatAttachmentDraft } from "@/shared/types/messages";

/** In-memory drafts for the current run, used directly while HQ stays open and as a
    fallback when an older installed shell lacks `save_temp_image_attachment`. */
const memoryDrafts = new Map<string, ChatAttachmentDraft[]>();

function previewUrlForPath(path: string): string {
  return typeof window !== "undefined" && window.__TAURI_INTERNALS__
    ? convertFileSrc(path)
    : path;
}

/** Stages any pathless pasted images to disk so `LocalWork.unsentFiles` holds only small
    file paths in `localStorage` (`BEST.md` #4), while preserving full drafts in memory. */
export async function stageUnsentAttachments(
  changeId: string,
  attachments: ChatAttachmentDraft[] | undefined,
): Promise<string[] | undefined> {
  if (!attachments?.length) return undefined;

  const staged: ChatAttachmentDraft[] = [];
  const files: string[] = [];

  for (const attachment of attachments) {
    if (attachment.path) {
      files.push(attachment.path);
      staged.push(attachment);
      continue;
    }
    if (attachment.kind === "image") {
      const savedPath = await saveTempImageAttachment({
        name: attachment.name,
        base64: attachment.base64,
        mimeType: attachment.mimeType,
      }).catch(() => null);
      if (savedPath) {
        files.push(savedPath);
        staged.push({ ...attachment, path: savedPath });
        continue;
      }
    }
    staged.push(attachment);
  }

  memoryDrafts.set(changeId, staged);
  return files.length > 0 ? files : undefined;
}

/** Loads the pending attachments for a change's first message — immediately from memory in
    the same session, or rehydrated from `unsentFiles` on disk after a restart. */
export async function loadUnsentAttachments(
  changeId: string,
  files: string[] | undefined,
): Promise<ChatAttachmentDraft[] | undefined> {
  const cached = memoryDrafts.get(changeId);
  if (cached?.length) return cached;
  if (!files?.length) return undefined;

  const inspected = await inspectAttachmentPaths(files).catch(() => []);
  if (inspected.length === 0) return undefined;

  const drafts: ChatAttachmentDraft[] = [];
  for (const item of inspected) {
    if (item.kind === "directory") {
      drafts.push({
        id: crypto.randomUUID(),
        kind: "directory",
        name: item.name,
        path: item.path,
      });
      continue;
    }
    if (item.mimeType?.startsWith("image/")) {
      const loaded = await readImageAttachment(item.path)
        .then((image) =>
          normalizeImageBase64(image.base64, image.mimeType).catch(() => image),
        )
        .catch(() => null);
      if (loaded) {
        drafts.push({
          id: crypto.randomUUID(),
          kind: "image",
          name: item.name,
          path: item.path,
          mimeType: loaded.mimeType,
          base64: loaded.base64,
          previewUrl: previewUrlForPath(item.path),
        });
        continue;
      }
    }
    drafts.push({
      id: crypto.randomUUID(),
      kind: "file",
      name: item.name,
      path: item.path,
      ...(item.mimeType ? { mimeType: item.mimeType } : {}),
    });
  }
  return drafts.length > 0 ? drafts : undefined;
}

export function clearUnsentAttachments(changeId: string): void {
  memoryDrafts.delete(changeId);
}
