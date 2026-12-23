import type { ZipDeflate, ZipPassThrough } from "fflate";
import {
  downloadFile,
  filenameOf,
  readForDownload,
  saveBlob,
} from "../download";
import { type HqFile, titleOf } from "../types";
import { useFiles } from "../useFiles";
import { freeName, splitName } from "./names";
import { filesInFolder } from "./places";
import { type Files, topOnly } from "./tree";
import { tellBusy, tellWarning } from "./tell";

const AT_ONCE = 3;
/** These are packed already. Doing it again costs time and saves nothing. */
const PACKED = new Set(["image", "video", "audio", "pdf"]);

interface ZipEntry {
  /** With "/" between folders. */
  path: string;
  file: HqFile;
}

/** A name of only dots means another folder to a computer, so someone who opens the
    zip would get files outside it. */
const safeName = (file: HqFile) => {
  const name = filenameOf(file);
  return /^\.+$/.test(name) ? name.replaceAll(".", "_") : name;
};

/** Everything that goes in, folder by folder. Two files that would have the same
    name get a number, and what is in a page goes in a folder beside it. */
export function filesInZip(files: Files, chosen: HqFile[]): ZipEntry[] {
  const entries: ZipEntry[] = [];
  const add = (list: HqFile[], folder: string) => {
    const taken = new Set<string>();
    for (const file of list) {
      const name = freeName(safeName(file), taken);
      taken.add(name.toLowerCase());
      const inside = filesInFolder(files, file);
      const isFolder = file.kind === "folder" || file.kind === "database";
      // A folder needs an entry of its own only when nothing else names it.
      if (!isFolder || inside.length === 0)
        entries.push({ path: folder + name, file });
      if (inside.length === 0) continue;
      const beside = isFolder ? name : freeName(splitName(name).title, taken);
      taken.add(beside.toLowerCase());
      add(inside, `${folder}${beside}/`);
    }
  };
  add(topOnly(files, chosen), "");
  return entries;
}

/** One file as it is, and folders or several files as one zip. */
export async function downloadFiles(chosen: HqFile[]) {
  const { files } = useFiles.getState();
  if (chosen.length === 1 && chosen[0].kind !== "folder")
    return downloadFile(chosen[0]);
  return downloadZip(files, chosen);
}

/**
 * Puts everything together in the browser, because only it knows what this person
 * may see.
 *
 * A file that cannot be read is left out, and named at the end.
 */
async function downloadZip(files: Files, chosen: HqFile[]) {
  const { Zip, ZipDeflate, ZipPassThrough } = await import("fflate");
  const entries = filesInZip(files, chosen);
  const name = `${chosen.length === 1 ? safeName(chosen[0]) : "Files"}.zip`;
  const stop = new AbortController();
  const busy = tellBusy("Getting your files ready", () => stop.abort());

  const parts: BlobPart[] = [];
  const failed: string[] = [];
  const zip = new Zip((err, chunk) => {
    if (err) throw err;
    parts.push(chunk as Uint8Array<ArrayBuffer>);
  });
  const put = (entry: ZipDeflate | ZipPassThrough, date: string) => {
    entry.mtime = new Date(date);
    zip.add(entry);
    return entry;
  };
  let done = 0;
  const waiting = [...entries];
  const worker = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      if (stop.signal.aborted) return;
      const { path, file } = next;
      if (file.kind === "folder" || file.kind === "database") {
        put(new ZipPassThrough(`${path}/`), file.updatedAt).push(
          new Uint8Array(),
          true,
        );
        continue;
      }
      try {
        const { signal } = stop;
        const bytes = await readForDownload(file, { signal });
        const data = new Uint8Array(await bytes.arrayBuffer());
        const Entry = PACKED.has(file.kind) ? ZipPassThrough : ZipDeflate;
        put(new Entry(path), file.updatedAt).push(data, true);
      } catch {
        failed.push(titleOf(file));
      }
      done += 1;
      busy.say(`Getting your files ready: ${done} of ${entries.length}`);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  busy.end();
  if (stop.signal.aborted) return;
  zip.end();
  saveBlob(new Blob(parts, { type: "application/zip" }), name);
  if (failed.length)
    tellWarning(
      `Not in the zip, because HQ could not read ${failed.length === 1 ? "it" : "them"}: ${new Intl.ListFormat("en").format(failed.slice(0, 5))}`,
    );
}
