import { hasFileServer } from "../../api";
import type { HqFile } from "../../types";
import { type OfficeKind, talkTo } from "./conversation";
import { officeAddress } from "./officeApi";
import { isPhone } from "./phone";

/* Fetches the office editors while nobody waits for them. They are 14 to 20 MB, which the
   browser then keeps until HQ gets a new version of them. Nothing of it stays in memory.

   All three, for everybody, soon after HQ starts. It used to wait until somebody who had
   such a file opened Files. So whoever made their first spreadsheet from the sidebar waited
   for all of it: far from the server that was more than half a minute.

   Not on a phone, or where the browser asks to spare the connection. */

const KINDS: OfficeKind[] = ["document", "sheet", "slides"];
/** First everything that is on the screen. */
const PAUSE_MS = 4_000;

/** Also while it is under way. */
let isDone = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const isSparing = () =>
  isPhone() ||
  Boolean(
    (navigator as { connection?: { saveData?: boolean } }).connection?.saveData,
  );

/** Those that somebody has files of go first: they are the likeliest to be opened. */
export const inOrder = (files: Record<string, HqFile>) => {
  const had = new Set<string>();
  for (const { kind, trashed } of Object.values(files))
    if (!trashed) had.add(kind);
  return KINDS.toSorted((a, b) => Number(had.has(b)) - Number(had.has(a)));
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

/** Call whenever HQ is reached. Does it once, when there is time, and again only when it
    did not work.
    @param files gives those that are known by then. The list of files calls this, so it is
      not imported here */
export function warmOffice(files: () => Record<string, HqFile>) {
  if (isDone || !hasFileServer() || isSparing()) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    isDone = true;
    // It only saves time, so nobody has to hear that it did not work.
    fetchEditors(inOrder(files())).catch(() => {
      isDone = false;
    });
  }, PAUSE_MS);
}
