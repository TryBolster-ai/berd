import { fileApi } from "@/features/bolster-hq/files/api";
import { chooseFiles } from "@/features/bolster-hq/files/drive/dropped";
import { tellBusy, tellProblem } from "@/features/bolster-hq/files/drive/tell";
import type { FileChange } from "@/features/bolster-hq/files/api";
import { fileActions } from "@/features/bolster-hq/files/useFiles";
import { HQ_PICTURE } from "../features/inline/common/pictures";

/** Changes how the page looks at its top, and says so when that did not work. */
export const dress = (id: string, change: FileChange) =>
  void fileActions.update(id, change).catch(tellProblem);

/** Lets them choose a picture from the computer and keeps it as a file in the page.
    Gives its `hq-file:` address, or null when they chose none or it failed. */
export async function ownPicture(pageId: string): Promise<string | null> {
  const [data] = await chooseFiles({ multiple: false, accept: "image/*" });
  if (!data) return null;
  const stop = new AbortController();
  const busy = tellBusy(`Uploading ${data.name}`, () => stop.abort());
  try {
    const file = await fileApi.upload(
      data,
      { name: data.name, parentId: pageId, inPage: "1" },
      { signal: stop.signal },
    );
    fileActions.put(file);
    return `${HQ_PICTURE}${file.id}`;
  } catch (err) {
    if (!stop.signal.aborted) tellProblem(err);
    return null;
  } finally {
    busy.end();
  }
}
