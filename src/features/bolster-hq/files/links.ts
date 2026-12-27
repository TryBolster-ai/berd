import { useEffect, useRef } from "react";
import { isTauriRuntime, resolveControlPlaneBaseUrl } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { HqViewId } from "../types";
import { PLACES, type Place } from "./drive/places";
import { driveActions, useDrive } from "./drive/useDrive";
import { cameBack } from "./screen/scrollPlaces";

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

/** External Google-Drive-style share link for non-Bolster viewers. */
export const publicShareLink = (token: string) =>
  `${hqAddress().replace(/\/$/, "")}/share/${encodeURIComponent(token)}`;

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

const placeInLists = (place: string): place is Place =>
  Object.hasOwn(PLACES, place);

/** One of the lists of files, such as Recent, in the same way: "#files=recent". It has
    no address to give to others, because the lists are different for everyone. */
const listPlace = (place: Place) => `#${new URLSearchParams({ files: place })}`;
function readListPlace(url: string): Place | null {
  const place = new URLSearchParams(url.split("#")[1] ?? "").get("files");
  return place !== null && placeInLists(place) ? place : null;
}

/** What the address should say. Nothing about Files while something else is open. */
function addressNow() {
  const { view, activeFileId } = useBolsterHqStore.getState();
  if (view !== "file") return "";
  return activeFileId
    ? filePlace(activeFileId)
    : listPlace(useDrive.getState().place);
}
/** What it says, without the place in the file. */
function addressShown() {
  const { href } = window.location;
  const file = readFileLink(href);
  if (file) return filePlace(file.fileId);
  const list = readListPlace(href);
  return list ? listPlace(list) : "";
}

/** Kept with each step in the browser's history that HQ knows. */
const HERE = { hqFiles: true };
const wasHere = () => Boolean(window.history.state?.hqFiles);
const markHere = () => {
  if (!wasHere()) window.history.replaceState(HERE, "");
};

/** Keeps the address in step with the open file or list of files, so that reloading,
    back and forward, and copying the address all do what they do on any website. The
    lists had no address, so reloading Recent or the trash led out of Files, and back
    from the first folder led nowhere. The rest of HQ has none yet. */
export function useFileLinks() {
  const view = useBolsterHqStore((s) => s.view);
  const fileId = useBolsterHqStore((s) => s.activeFileId);
  const place = useDrive((s) => s.place);
  /** Where someone was before they went to Files. */
  const before = useRef<HqViewId | null>(null);

  useEffect(() => {
    const follow = () => {
      const s = useBolsterHqStore.getState();
      const link = readFileLink(window.location.href);
      if (link) {
        wanted = link;
        if (s.view !== "file" || s.activeFileId !== link.fileId)
          s.openFile(link.fileId);
        return true;
      }
      const list = readListPlace(window.location.href);
      if (!list) return false;
      // The list that was open last is as they left it, with its search and filters.
      if (list !== useDrive.getState().place) driveActions.show(list);
      else if (s.view !== "file" || s.activeFileId) s.openFile(null);
      return true;
    };
    const move = (e: Event) => {
      const s = useBolsterHqStore.getState();
      const link = readFileLink(window.location.href);
      // Another link in the address looks the same, except that it was never here.
      if (e.type === "popstate" && link && !link.spot && wasHere())
        cameBack(link.fileId);
      markHere();
      if (follow() || s.view !== "file") return;
      if (before.current) s.switchView(before.current);
      else if (s.activeFileId) s.openFile(null);
    };
    if (follow()) markHere();
    window.addEventListener("popstate", move);
    window.addEventListener("hashchange", move);
    return () => {
      window.removeEventListener("popstate", move);
      window.removeEventListener("hashchange", move);
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when one of them changes
  useEffect(() => {
    // From the store, because a link that was just followed is there already. With what
    // was drawn, each link that HQ opened with left an extra step to go back.
    const now = useBolsterHqStore.getState().view;
    if (now !== "file") before.current = now;
    const address = addressNow();
    if (address === addressShown()) return;
    window.history.pushState(
      HERE,
      "",
      window.location.pathname + (address || window.location.search),
    );
  }, [view, fileId, place]);
}
