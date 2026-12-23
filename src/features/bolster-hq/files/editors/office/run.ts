import { toast } from "sonner";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { fileApi } from "../../api";
import { openFileActions, useOpenFile } from "../../screen/useOpenFile";
import { canDo, type FileVersion, type HqFile, titleOf } from "../../types";
import {
  type FrameSays,
  type LiveEntry,
  type OfficeKind,
  type Opened,
  type Opening,
  type Selected,
  talkTo,
} from "./conversation";
import { followOthers, sayPlace } from "./cursors";
import { createList, ListOver, type LiveList, type WhyListOver } from "./list";
import { officeApi } from "./officeApi";
import { itemFrom, linkFrom } from "./fromFrame";
import { me, withName } from "./people";
import { followPhone } from "./phone";
import { createOfficeSaver, type OfficeSaver } from "./saver";
import { hqRoot } from "./stage";
import { startingPoint } from "./startingPoint";
import { readTheme } from "./theme";
import { reaching, unreached } from "./unreached";

/* One run of the editor: a frame with one file in it, the server's list of changes, and
   what goes between the two. It ends when the file has to be loaded again, and the next
   one starts from nothing, see session.ts. */

const NO_LINK = "HQ only opens links to websites and email addresses.";
/** A short break is not worth stopping anybody. Longer, and what they type could come
    too late for the others. */
const PATIENCE_MS = 3_000;
/** For an answer from a page that is there already, with all its scripts. Only what the
    browser shows when there is no such page says nothing. */
const SLOW_MS = 8_000;

/** Why the file has to be loaded again: its list is over, the editor gave up after a
    mistake of its own, or a part of the editor did not come. */
export type WhyOver = WhyListOver | "stopped" | "unreached";

export type Run = ReturnType<typeof createRun>;

const theme = () =>
  readTheme(hqRoot(), useBolsterHqStore.getState().theme === "dark");

export function createRun({
  file,
  version,
  isLive,
  password,
  isReading,
  tab,
  target,
  address,
  events,
}: {
  file: HqFile;
  version: FileVersion | null;
  /** Whether it is the file itself, with a list, and not something to look at. */
  isLive: boolean;
  /** It goes into the editors' frame and nowhere else, not to the server either. */
  password?: string;
  /** Somebody who may edit, but has not asked to, see phone.ts. */
  isReading: boolean;
  /** This tab, as the server knows it. */
  tab: string;
  target: Window;
  address: string;
  events: {
    /** The file has to be loaded again. Without a reason nobody needs to know why. */
    onOver: (why?: WhyOver) => void;
    /** Typing was stopped because the server cannot be reached, or goes on. */
    onCutOff: (on: boolean) => void;
    /** Somebody clicked a link in the file. */
    onLink: (url: string) => void;
    /** A show of the slides began or ended. */
    onPresenting: (on: boolean) => void;
  };
}) {
  const stops: (() => void)[] = [];
  /** What arrives before the frame has been told to open the file. */
  let early: LiveEntry[] | null = [];
  let selected: Selected | null = null;
  let baseIsMade = () => {};
  let cutOff: ReturnType<typeof setTimeout> | undefined;
  let isCutOff = false;
  let isFromList = false;
  /** Ends the opening. Null when it is not opening. */
  let stopOpening: ((why: ListOver) => void) | null = null;
  let isEnded = false;

  const mayComment = !version && !file.trashed && canDo(file, "commenter");
  const isShown = () => useOpenFile.getState().fileId === file.id;
  const need = () => {
    if (!list) throw new Error("This file is only open to look at");
    return list;
  };

  /** Starts a comment on what is selected, or on where the cursor is. In an empty file
      there is nothing to name, so it is about the file. */
  const comment = () => {
    if (!mayComment || !isShown()) return false;
    openFileActions.startComment(
      selected && { text: selected.about, anchor: selected.place },
    );
    return true;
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
    send: (item) => void saver?.send(need().send(itemFrom(item))),
    doneWriting: () => need().doneWriting(),
    unsent: (on) => saver?.typing(on),
    cursor: (at) => {
      if (list && isShown()) sayPlace(at);
    },
    selection(now) {
      selected = now;
      // The panels look when the page says that something else is selected. It cannot
      // know that by itself, as this happens in the frame.
      if (isShown()) document.dispatchEvent(new Event("selectionchange"));
    },
    comment: () => void comment(),
    presenting: events.onPresenting,
    openLink(url) {
      if (!isShown()) return;
      const to = linkFrom(url);
      if (to) events.onLink(to);
      else toast.error(NO_LINK, { id: "office link" });
    },
    press: (key) => {
      const event = { key, ctrlKey: true, bubbles: true, cancelable: true };
      window.dispatchEvent(new KeyboardEvent("keydown", event));
    },
    problem({ code, text }) {
      if (code === "behind" || code === "stopped" || code === "unreached")
        events.onOver(code);
      // Once, also when it happens with every letter.
      else toast.error(text, { id: `office ${code}` });
    },
  };
  const frame = talkTo(target, address, answers);

  const sayReadOnly = () => frame.tell("setReadOnly", isCutOff || isReading);
  const setCutOff = (on: boolean) => {
    if (on === isCutOff) return;
    isCutOff = on;
    sayReadOnly();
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
          onOver(why) {
            if (stopOpening) stopOpening(new ListOver(why));
            else events.onOver(why);
          },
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
      slow = setTimeout(reject, SLOW_MS, unreached());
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
    const from = await startingPoint(
      file,
      list,
      (tell) => {
        baseIsMade = tell;
      },
      () => events.onOver(),
    );
    isFromList = Boolean(from.base);
    return from;
  };

  /** @returns when the first page is drawn */
  const opening = async (): Promise<Opened> => {
    await isThere();
    const from = await reaching(source());
    // Another run has taken its place meanwhile, so nothing may begin here any more.
    if (isEnded) throw new ListOver("replaced");
    const what: Opening = {
      kind: file.kind as OfficeKind,
      ext: file.ext,
      title: titleOf(file),
      me: me(),
      password,
      entries: early ?? [],
      theme: theme(),
      ...from,
    };
    const isOpen = frame.ask("open", what);
    early = null;
    if (isReading) sayReadOnly();
    stops.push(
      followPhone((on) => frame.tell("setNarrow", on)),
      useBolsterHqStore.subscribe((s, was) => {
        // After HQ itself has changed, because the colours are read from it.
        if (s.theme !== was.theme)
          requestAnimationFrame(() => frame.tell("setTheme", theme()));
      }),
    );
    const opened = await isOpen;
    if (list) stops.push(followOthers(file.id, frame));
    return opened;
  };

  return {
    frame,
    list,
    saver,
    selection: () =>
      selected?.text.trim()
        ? { text: selected.text, anchor: selected.place }
        : null,
    comment,
    setReading(on: boolean) {
      isReading = on;
      sayReadOnly();
    },
    /** Whether it opened what somebody's editor made, and not the file itself. */
    isFromList: () => isFromList,

    /** Resolves when the first page is drawn. Throws `unreached` when something that it
        needs did not come, and ListOver as soon as the list is over. The editor would go on
        waiting for a minute then, for a word from the others that never comes. That
        happens when HQ starts again while a file opens, and the others are back first. */
    open: () =>
      Promise.race([
        opening(),
        new Promise<never>((_, reject) => {
          stopOpening = reject;
        }),
      ]).finally(() => {
        stopOpening = null;
      }),

    end() {
      isEnded = true;
      clearTimeout(cutOff);
      for (const stop of stops) stop();
      list?.stop();
      frame.close();
    },
  };
}
