import { useEffect } from "react";
import { isTauriRuntime, resolveControlPlaneBaseUrl } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

/* A link to a file is HQ's own address with "#file=<id>" behind it. The part after
   the # never reaches a server, a proxy or its logs. Whoever opens it still sees
   only what they may see. */

export interface FilePlace {
  fileId: string;
  /** A block of a page, a page of a PDF or a cell, as its editor names it. */
  spot: string | null;
}

/** The end of a link, which leads there from where HQ is open already. */
export function filePlace(fileId: string, spot?: string) {
  const params = new URLSearchParams({ file: fileId });
  if (spot) params.set("at", spot);
  return `#${params}`;
}

/** Where people open HQ in a browser. The desktop app has an address of its own that
    means nothing on another computer, so there it is that of HQ's server. */
function hqAddress() {
  const { origin, pathname } = window.location;
  const server =
    isTauriRuntime() &&
    resolveControlPlaneBaseUrl(useBolsterHqStore.getState().controlPlaneUrl);
  return server ? `${server}/` : `${origin}${pathname}`;
}

/** A link to give to someone else. */
export const fileLink = (fileId: string, spot?: string) =>
  hqAddress() + filePlace(fileId, spot);

/** Whether an address is this HQ, whatever is in it. */
export const isThisHq = (url: string) =>
  url.startsWith(window.location.origin) || url.startsWith(hqAddress());

export function readFileLink(url: string): FilePlace | null {
  const hash = url.split("#")[1];
  const params = new URLSearchParams(hash ?? "");
  const fileId = params.get("file");
  return fileId ? { fileId, spot: params.get("at") } : null;
}

/** The place in the file that the last link asked for, until its editor went there. */
let wanted: FilePlace | null = null;
function takeSpot(fileId: string): string | null {
  if (wanted?.fileId !== fileId) return null;
  const { spot } = wanted;
  wanted = null;
  return spot;
}

/** For editors: calls `go` with the place a link asks for, when the file opens and
    each time someone follows another link to it while it is open. */
export function followSpots(fileId: string, go: (spot: string) => void) {
  const look = () => {
    const spot = takeSpot(fileId);
    if (spot) go(spot);
  };
  // After HQ itself has read the new address.
  const soon = () => setTimeout(look);
  look();
  window.addEventListener("hashchange", soon);
  window.addEventListener("popstate", soon);
  return () => {
    window.removeEventListener("hashchange", soon);
    window.removeEventListener("popstate", soon);
  };
}

/** Keeps the address in step with the open file, so that reloading, back and
    forward, and copying the address all do what they do on any website. */
export function useFileLinks() {
  const view = useBolsterHqStore((s) => s.view);
  const fileId = useBolsterHqStore((s) => s.activeFileId);

  useEffect(() => {
    const follow = () => {
      const place = readFileLink(window.location.href);
      if (!place) return false;
      wanted = place;
      const s = useBolsterHqStore.getState();
      if (s.view !== "file" || s.activeFileId !== place.fileId)
        s.openFile(place.fileId);
      return true;
    };
    // Back and forward also lead to where no file was open: the list of files.
    const move = () => {
      const s = useBolsterHqStore.getState();
      if (!follow() && s.view === "file" && s.activeFileId) s.openFile(null);
    };
    follow();
    window.addEventListener("popstate", move);
    window.addEventListener("hashchange", move);
    return () => {
      window.removeEventListener("popstate", move);
      window.removeEventListener("hashchange", move);
    };
  }, []);

  useEffect(() => {
    const here = readFileLink(window.location.href);
    const open = view === "file" ? fileId : null;
    if ((here?.fileId ?? null) === open) return;
    window.history.pushState(
      null,
      "",
      window.location.pathname +
        (open ? filePlace(open) : window.location.search),
    );
  }, [view, fileId]);
}
