import { create } from "zustand";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { errorMessage } from "../workflows/fields";
import { joinFiles, MAX_FILE_BYTES, sizeLabel, splitFiles } from "./files";
import { deleteStoredFile, storeFile } from "./storedFiles";

/* Drafts and the files on their way to them. Both are kept by draft and outside
   the text box, so looking at another channel during an upload neither loses the
   file nor lets the message go without it. Closing the page loses them. The restart
   of an update keeps the drafts and waits for the files. */

/** Each thread keeps its own draft. They used to share one, so text written for
    one thread could be sent to another. */
export const threadDraftKey = (msgId: string) => `thread:${msgId}`;
/** A sent message being changed. */
export const editDraftKey = (msgId: string) => `edit:${msgId}`;

/** A file on its way to the server, or one that did not get there. */
export interface Upload {
  key: number;
  file: File;
  /** The conversation, which limits who may open the file. */
  threadKey: string;
  error: string;
  /** False when another try would fail the same way. */
  canRetry: boolean;
}

export const useUploads = create<Record<string, Upload[]>>(() => ({}));
let nextKey = 0;

/* A file on its way is lost with the page, so closing it asks first. */
window.addEventListener("beforeunload", (e) => {
  const all = Object.values(useUploads.getState()).flat();
  if (all.some((upload) => !upload.error)) e.preventDefault();
});

const setUploads = (draftKey: string, change: (all: Upload[]) => Upload[]) =>
  useUploads.setState((s) => ({ [draftKey]: change(s[draftKey] ?? []) }));

export const readDraft = (draftKey: string) =>
  useBolsterHqStore.getState().chatDrafts[draftKey] ?? "";

export const writeDraft = (draftKey: string, text: string) =>
  useBolsterHqStore.getState().setChatDraft(draftKey, text);

/** Changes the words of a draft and keeps its files. */
export const writeDraftBody = (draftKey: string, body: string) =>
  writeDraft(draftKey, joinFiles(body, splitFiles(readDraft(draftKey)).files));

const serverUrl = () => useBolsterHqStore.getState().controlPlaneUrl;

/* A file nobody was sent should not stay for others to find in the files list. */
const deleteFile = (id: string) => void deleteStoredFile(id, serverUrl());

async function start(draftKey: string, { key, file, threadKey }: Upload) {
  const waiting = () =>
    useUploads.getState()[draftKey]?.some((u) => u.key === key);
  try {
    const saved = await storeFile(file, threadKey, serverUrl());
    if (!waiting()) {
      deleteFile(saved.id);
      return;
    }
    const { body, files } = splitFiles(readDraft(draftKey));
    writeDraft(draftKey, joinFiles(body, [...files, saved]));
    setUploads(draftKey, (all) => all.filter((u) => u.key !== key));
  } catch (err) {
    const error = errorMessage(err);
    setUploads(draftKey, (all) =>
      all.map((u) => (u.key === key ? { ...u, error, canRetry: true } : u)),
    );
  }
}

/* Files upload as soon as they are added, so sending does not wait. There is no
   offline queue for them: a file added offline shows an error and a retry. */
export function addFiles(draftKey: string, threadKey: string, files: File[]) {
  const added = files.map((file) => ({
    key: nextKey++,
    file,
    threadKey,
    error:
      file.size > MAX_FILE_BYTES
        ? `Files can be up to ${sizeLabel(MAX_FILE_BYTES)}`
        : "",
    canRetry: false,
  }));
  setUploads(draftKey, (all) => [...all, ...added]);
  for (const upload of added) if (!upload.error) void start(draftKey, upload);
}

export function retryUpload(draftKey: string, upload: Upload) {
  setUploads(draftKey, (all) =>
    all.map((u) =>
      u.key === upload.key ? { ...u, error: "", canRetry: false } : u,
    ),
  );
  void start(draftKey, upload);
}

export const removeUpload = (draftKey: string, key: number) =>
  setUploads(draftKey, (all) => all.filter((u) => u.key !== key));

/** Takes a file off a draft. One that a sent message still has is only deleted
    when the edit is saved, which the server does. */
export function removeFile(draftKey: string, id: string, sentText = "") {
  const { body, files } = splitFiles(readDraft(draftKey));
  writeDraft(
    draftKey,
    joinFiles(
      body,
      files.filter((f) => f.id !== id),
    ),
  );
  if (!sentText.includes(id)) deleteFile(id);
}

/** Drops an edit, with any files added during it. */
export function discardEdit(draftKey: string, sentText: string) {
  setUploads(draftKey, () => []);
  for (const file of splitFiles(readDraft(draftKey)).files)
    if (!sentText.includes(file.id)) deleteFile(file.id);
  writeDraft(draftKey, "");
}
