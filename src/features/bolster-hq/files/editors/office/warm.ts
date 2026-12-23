import { hasFileServer } from "../../api";
import type { HqFile } from "../../types";
import { useFiles } from "../../useFiles";
import { type OfficeKind, talkTo } from "./conversation";
import { officeAddress } from "./officeApi";
import { isPhone } from "./phone";

/* Fetches the office editors while nobody waits for them. They are 14 to 20 MB, which the
   browser then keeps until HQ gets a new version of them. Nothing of it stays in memory.

   Only for somebody who has such files, and not on a phone or where the browser asks to
   spare the connection. */

const KINDS: OfficeKind[] = ["document", "sheet", "slides"];
/** First everything that is on the screen. */
const PAUSE_MS = 4_000;

let isDone = false;

const isSparing = () =>
  isPhone() ||
  Boolean(
    (navigator as { connection?: { saveData?: boolean } }).connection?.saveData,
  );

const kindsIn = (files: Record<string, HqFile>) => {
  const all = new Set<string>();
  for (const { kind, trashed } of Object.values(files))
    if (!trashed) all.add(kind);
  return KINDS.filter((kind) => all.has(kind));
};

async function fetchEditors(kinds: OfficeKind[]) {
  const address = await officeAddress();
  if (!address) return;
  const element = document.createElement("iframe");
  element.hidden = true;
  element.src = `${address}/host.html`;
  const isLoaded = new Promise((resolve) => {
    element.addEventListener("load", resolve, { once: true });
  });
  document.body.append(element);
  try {
    await isLoaded;
    if (!element.contentWindow) return;
    const frame = talkTo(element.contentWindow, address, {});
    await frame.ask("warm", kinds);
    frame.close();
  } finally {
    element.remove();
  }
}

/** Call when Files is on the screen. Does it once, when there is time.
    @returns what stops it, as long as it has not begun */
export function warmOffice() {
  if (isDone || !hasFileServer() || isSparing()) return () => {};
  const timer = setTimeout(() => {
    const kinds = kindsIn(useFiles.getState().files);
    if (isDone || kinds.length === 0) return;
    isDone = true;
    // It only saves time, so nobody has to hear that it did not work.
    fetchEditors(kinds).catch(() => {});
  }, PAUSE_MS);
  return () => clearTimeout(timer);
}
