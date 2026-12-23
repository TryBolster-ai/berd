import { useEffect, useMemo, useState } from "react";
import { fileApi } from "../../api";
import type { FileNotice, HqFile } from "../../types";
import { useFiles } from "../../useFiles";

export interface InboxItem {
  notice: FileNotice;
  file: HqFile;
}

/** Notices with their file. Left out when it is not in the list of files, because
    then it was deleted or is no longer theirs to see. */
export const itemsOf = (
  notices: FileNotice[],
  files: Record<string, HqFile>,
): InboxItem[] =>
  notices.flatMap((notice) => {
    const file = files[notice.fileId];
    return file ? [{ notice, file }] : [];
  });

/** Someone is waiting for an answer to this. */
export const isWaiting = ({ kind, readAt }: FileNotice) =>
  kind === "request" && !readAt;

const setReadAt = (is: (n: FileNotice) => boolean, readAt: string | null) =>
  useFiles.setState((s) => ({
    notices: s.notices.map((n) => (is(n) ? { ...n, readAt } : n)),
  }));

/** Marks one as answered or not, before the server has it. */
export const setAnswered = (id: string, answered: boolean) =>
  setReadAt((n) => n.id === id, answered ? new Date().toISOString() : null);

export function useInbox(isOpen: boolean) {
  const notices = useFiles((s) => s.notices);
  const files = useFiles((s) => s.files);
  const items = useMemo(() => itemsOf(notices, files), [notices, files]);
  /** What was new when it was opened. It stays in its place while it is read and
      answered. */
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!isOpen) return setFresh(new Set());
    const unseen = notices.filter((n) => !n.readAt);
    if (unseen.length === 0) return;
    setFresh((now) => new Set([...now, ...unseen.map((n) => n.id)]));
    if (unseen.every(isWaiting)) return;
    setReadAt(
      (n) => unseen.includes(n) && !isWaiting(n),
      new Date().toISOString(),
    );
    // Next time is soon enough when this one does not arrive.
    fileApi.readNotices().catch(() => {});
  }, [isOpen, notices]);

  return {
    items,
    fresh,
    /** For the button. What waits for an answer counts until it has one. */
    unread: items.filter(({ notice }) => !notice.readAt).length,
  };
}
