import { fileApi } from "@/features/bolster-hq/files/api";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { fileActions } from "@/features/bolster-hq/files/useFiles";
import type { Upload } from "./types";

/** More at once would only make each of them slower. */
const AT_ONCE = 3;

interface QueueOptions {
  pageId: string;
  onChange: (upload: Upload) => void;
  onDone: (upload: Upload, file: HqFile) => void;
}

/** Sends files into a page, a few at a time. One that failed waits for a retry and
    holds up none of the others. */
export function createQueue({ pageId, onChange, onDone }: QueueOptions) {
  const waiting: Upload[] = [];
  const sending = new Map<Upload, AbortController>();

  const change = (upload: Upload, to: Partial<Upload>) => {
    Object.assign(upload, to);
    onChange(upload);
  };

  const next = () => {
    while (sending.size < AT_ONCE) {
      const upload = waiting.shift();
      if (!upload) return;
      void send(upload);
    }
  };

  const send = async (upload: Upload) => {
    const stop = new AbortController();
    sending.set(upload, stop);
    change(upload, { state: "sending", part: 0, problem: null });
    try {
      const file = await fileApi.upload(
        upload.data,
        {
          name: upload.data.name || "Picture.png",
          parentId: pageId,
          inPage: "1",
        },
        {
          signal: stop.signal,
          onProgress: (part) => change(upload, { part }),
        },
      );
      // Known here before the live event, so that it shows at once.
      fileActions.put(file);
      if (!stop.signal.aborted) onDone(upload, file);
    } catch (err) {
      if (!stop.signal.aborted)
        change(upload, { state: "failed", problem: (err as Error).message });
    } finally {
      sending.delete(upload);
      next();
    }
  };

  return {
    add(uploads: Upload[]) {
      waiting.push(...uploads);
      next();
    },
    retry(upload: Upload) {
      change(upload, { state: "waiting", problem: null });
      waiting.push(upload);
      next();
    },
    cancel(upload: Upload) {
      const at = waiting.indexOf(upload);
      if (at >= 0) waiting.splice(at, 1);
      sending.get(upload)?.abort();
    },
    /** How many would be lost if the page closed now. */
    stop() {
      const count = waiting.length + sending.size;
      waiting.length = 0;
      for (const stop of sending.values()) stop.abort();
      return count;
    },
  };
}
export type Queue = ReturnType<typeof createQueue>;
