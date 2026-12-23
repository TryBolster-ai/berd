import { toast } from "sonner";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { fileApi } from "../../api";
import { type FileSelection, useOpenFile } from "../../screen/useOpenFile";
import { type FileVersion, type HqFile, titleOf } from "../../types";
import {
  type FrameSays,
  type LiveEntry,
  type OfficeKind,
  type Opening,
  talkTo,
} from "./conversation";
import { followOthers, sayPlace } from "./cursors";
import { createList, type LiveList, type WhyListOver } from "./list";
import { officeApi } from "./officeApi";
import { me, withName } from "./people";
import { createOfficeSaver, type OfficeSaver } from "./saver";
import { hqRoot } from "./stage";
import { startingPoint } from "./startingPoint";
import { readTheme } from "./theme";

/* One run of the editor: a frame with one file in it, the server's list of changes, and
   what goes between the two. It ends when the file has to be loaded again, and the next
   one starts from nothing, see session.ts. */

/** A short break is not worth stopping anybody. Longer, and what they type could come
    too late for the others. */
const PATIENCE_MS = 3_000;
/** For a page of a few kilobytes. The large rest of the editor comes later. */
const SLOW_MS = 20_000;

/** Why the file has to be loaded again: its list is over, or the editor gave up after a
    mistake of its own. */
export type WhyOver = WhyListOver | "stopped";

export type Run = ReturnType<typeof createRun>;

const theme = () =>
  readTheme(hqRoot(), useBolsterHqStore.getState().theme === "dark");

function openLink(url: string) {
  // The file wrote it, so it may only be an address and never a script.
  if (/^(https?|mailto):/i.test(url))
    window.open(url, "_blank", "noopener,noreferrer");
}

export function createRun({
  file,
  version,
  isLive,
  tab,
  target,
  address,
  events,
}: {
  file: HqFile;
  version: FileVersion | null;
  /** Whether it is the file itself, with a list, and not something to look at. */
  isLive: boolean;
  /** This tab, as the server knows it. */
  tab: string;
  target: Window;
  address: string;
  events: {
    /** The file has to be loaded again. Without a reason nobody needs to know why. */
    onOver: (why?: WhyOver) => void;
    /** Typing was stopped because the server cannot be reached, or goes on. */
    onCutOff: (on: boolean) => void;
  };
}) {
  const stops: (() => void)[] = [];
  /** What arrives before the frame has been told to open the file. */
  let early: LiveEntry[] | null = [];
  let selected: FileSelection | null = null;
  let baseIsMade = () => {};
  let cutOff: ReturnType<typeof setTimeout> | undefined;
  let isCutOff = false;

  const isShown = () => useOpenFile.getState().fileId === file.id;
  const need = () => {
    if (!list) throw new Error("This file is only open to look at");
    return list;
  };

  const answers: FrameSays = {
    async putBase(base) {
      const isOurs = await need().putBase(base);
      return isOurs ? null : need().base();
    },
    mayWrite: (seen) => need().mayWrite(seen),
    putMedia: async ({ name, bytes }) => {
      await need().putMedia(name, bytes);
    },
    getMedia: (name) => need().media(name),
    send: (item) => void saver?.send(need().send(item)),
    doneWriting: () => need().doneWriting(),
    unsent: (on) => saver?.typing(on),
    cursor: (at) => {
      if (list && isShown()) sayPlace(at);
    },
    selection(now) {
      selected = now && { text: now.text, anchor: now.place };
      // The panels look when the page says that something else is selected. It cannot
      // know that by itself, as this happens in the frame.
      if (isShown()) document.dispatchEvent(new Event("selectionchange"));
    },
    openLink,
    press: (key) => {
      const event = { key, ctrlKey: true, bubbles: true, cancelable: true };
      window.dispatchEvent(new KeyboardEvent("keydown", event));
    },
    problem({ code, text }) {
      if (code === "behind" || code === "stopped") events.onOver(code);
      // Once, also when it happens with every letter.
      else toast.error(text, { id: `office ${code}` });
    },
  };
  const frame = talkTo(target, address, answers);

  const setCutOff = (on: boolean) => {
    if (on === isCutOff) return;
    isCutOff = on;
    frame.tell("setReadOnly", on);
    events.onCutOff(on);
  };
  const list: LiveList | null = isLive
    ? createList({
        fileId: file.id,
        clientId: tab,
        api: officeApi(file.id, tab),
        events: {
          onEntry(entry) {
            if (early) early.push(withName(entry));
            else frame.tell("entry", withName(entry));
          },
          onBase: () => baseIsMade(),
          onSave: () => void saver?.write().catch(() => {}),
          onOver: events.onOver,
          onReachable(on) {
            saver?.reachable(on);
            if (!on) cutOff ??= setTimeout(() => setCutOff(true), PATIENCE_MS);
            else {
              clearTimeout(cutOff);
              cutOff = undefined;
              setCutOff(false);
            }
          },
        },
      })
    : null;
  const saver: OfficeSaver | null =
    list && createOfficeSaver({ file, list, frame });

  const isThere = async () => {
    let slow: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<never>((_, reject) => {
      slow = setTimeout(
        reject,
        SLOW_MS,
        new Error("The editor did not load. Check your connection."),
      );
    });
    await Promise.race([frame.ask("hello"), tooLong]);
    clearTimeout(slow);
  };

  /** What to open the file from. */
  const source = async () => {
    if (!list)
      return {
        live: false,
        canEdit: false,
        bytes: await (await fileApi.bytes(file.id, version?.id)).arrayBuffer(),
      };
    return startingPoint(
      file,
      list,
      (tell) => {
        baseIsMade = tell;
      },
      () => events.onOver(),
    );
  };

  return {
    frame,
    list,
    saver,
    selection: () => selected,

    /** Resolves when the first page is drawn. */
    async open() {
      await isThere();
      const from = await source();
      const opening: Opening = {
        kind: file.kind as OfficeKind,
        ext: file.ext,
        title: titleOf(file),
        me: me(),
        entries: early ?? [],
        theme: theme(),
        ...from,
      };
      const isOpen = frame.ask("open", opening);
      early = null;
      await isOpen;
      stops.push(
        useBolsterHqStore.subscribe((s, was) => {
          // After HQ itself has changed, because the colours are read from it.
          if (s.theme !== was.theme)
            requestAnimationFrame(() => frame.tell("setTheme", theme()));
        }),
      );
      if (list) stops.push(followOthers(file.id, frame));
    },

    end() {
      clearTimeout(cutOff);
      for (const stop of stops) stop();
      list?.stop();
      frame.close();
    },
  };
}
