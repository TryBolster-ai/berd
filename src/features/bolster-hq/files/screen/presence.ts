import { onRealtime } from "../../platform/realtime";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { fileApi } from "../api";
import type { FileVisitor } from "../types";
import { useOpenFile } from "./useOpenFile";

/* The server forgets a tab that has been quiet for 50 seconds. */
const BEAT_MS = 20_000;

/** This tab. One person can have a file open in several. */
export const tabId = crypto.randomUUID();

/** Colours that can be told apart from each other, on light and on dark. */
const COLORS = [
  "#084bff",
  "#c2410c",
  "#0c8a4d",
  "#b0169b",
  "#8f6a00",
  "#0e7490",
  "#dc2645",
  "#7c3aed",
  "#5c7c0f",
  "#64748b",
];

/** The colour someone has everywhere. By their place in the list of people, so that no
    two in a small company have the same one, which a colour made from the id would
    often give. */
export function colorOf(personId: string) {
  const place = useBolsterHqStore
    .getState()
    .people.findIndex((p) => p.id === personId);
  if (place >= 0) return COLORS[place % COLORS.length];
  let sum = 0;
  for (const c of personId) sum = (sum * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[sum % COLORS.length];
}

/** The files this tab is in, the one opened last at the end. A row opened beside its
    database is a second one, and after it the database is the open file again. */
const open: { say: (state: string | null) => void }[] = [];

/** For editors: tells the others where this person is in the file. Any text the
    same editor can read back from `visitors`. */
export const sayWhereIAm = (state: string | null) => open.at(-1)?.say(state);

/**
 * Shows this tab to everyone else with the file open and keeps `visitors` current.
 * Only one message is on its way at a time and the newest replaces any that wait,
 * so moving a cursor never piles up requests on a slow connection.
 */
export function joinFile(fileId: string) {
  let state: string | null = null;
  let busy = false;
  let again = false;
  let left = false;

  const setVisitors = (change: (now: FileVisitor[]) => FileVisitor[]) =>
    useOpenFile.setState((s) =>
      s.fileId === fileId ? { visitors: change(s.visitors) } : s,
    );

  const send = async () => {
    if (left) return;
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      const { others } = await fileApi.presence(fileId, {
        clientId: tabId,
        state,
      });
      if (!left) setVisitors(() => others);
    } catch {
      // Offline, so nobody can be shown. The next beat tries again.
      if (!left) setVisitors(() => []);
    }
    busy = false;
    if (again) {
      again = false;
      void send();
    }
  };

  const self = {
    say: (next: string | null) => {
      if (next === state) return;
      state = next;
      void send();
    },
  };
  open.push(self);
  void send();
  const beat = setInterval(() => void send(), BEAT_MS);

  const stops = [
    onRealtime("connected", () => void send()),
    onRealtime("file_presence", (data) => {
      if (data.fileId !== fileId || data.clientId === tabId) return;
      const visitor = {
        clientId: String(data.clientId),
        userId: String(data.userId),
        state: (data.state as string | null) ?? null,
      };
      setVisitors((now) => {
        const rest = now.filter((v) => v.clientId !== visitor.clientId);
        return data.leaving ? rest : [...rest, visitor];
      });
    }),
  ];

  const leave = () => {
    if (left) return;
    left = true;
    clearInterval(beat);
    for (const stop of stops) stop();
    window.removeEventListener("pagehide", leave);
    open.splice(open.indexOf(self), 1);
    void fileApi
      .presence(fileId, { clientId: tabId, leaving: true })
      .catch(() => {});
  };
  window.addEventListener("pagehide", leave);
  return leave;
}
