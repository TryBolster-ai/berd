import { useEffect, useRef } from "react";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { canDo, type HqFile } from "../types";
import {
  type Destination,
  hasTabs,
  openInNewTab,
  starFiles,
  trashFiles,
} from "./actions";
import { clipboard, useClipboard } from "./clipboard";
import { openDialog } from "./dialogs";
import { fromFiles, nameCopied } from "./dropped";
import { SEARCH_ID } from "./SearchBox";
import { everything, NOTHING, only, step } from "./selection";
import { tellProblem } from "./tell";
import { typeAhead } from "./typeAhead";
import { undoLast } from "./undo";
import { uploadTo } from "./uploads";
import { driveActions, useDrive } from "./useDrive";

interface Options {
  files: HqFile[];
  columns: number;
  /** Goes to what the open folder is in. Null at the top. */
  goUp: (() => void) | null;
  /** Where files that are pasted go. Null when nothing can be added here. */
  to: Destination | null;
}

const WRITES = "input, textarea, select, [contenteditable=true]";
const OVER = "[role=dialog], [role=menu]";
/** While one of these is open, the keyboard can be nowhere in particular. A key then
    did something to the files behind it, such as put them in the trash. */
const isCovered = () => document.querySelector("[aria-modal=true]") !== null;

/** The keys that people know from Drive, Finder and Explorer. They work without
    clicking the list first, and never while someone types. */
export function useDriveKeys(options: Options) {
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || e.isComposing) return;
      if (target.closest(WRITES) || target.closest(OVER) || isCovered()) return;
      const inFiles = Boolean(target.closest("[data-file-drop]"));
      if (target !== document.body && !inFiles) return;
      // A button that has the keyboard keeps the keys that press it.
      if (target.closest("button, a") && ["Enter", " "].includes(e.key)) return;
      if (press(e, latest.current)) e.preventDefault();
    };
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement;
      const { to } = latest.current;
      if (!to || isCovered()) return;
      if (target.closest?.(WRITES) || target.closest?.(OVER)) return;
      const brought = [...(e.clipboardData?.files ?? [])].map((f) =>
        nameCopied(f),
      );
      if (brought.length === 0) return void clipboard.paste(to);
      e.preventDefault();
      uploadTo(fromFiles(brought), to).catch(tellProblem);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
    };
  }, []);
}

/** True when the key did something. */
function press(e: KeyboardEvent, { files, columns, goUp }: Options): boolean {
  const { selection } = useDrive.getState();
  const { openFile } = useBolsterHqStore.getState();
  const order = files.map((f) => f.id);
  const chosen = files.filter((f) => selection.ids.has(f.id));
  const one = chosen.length === 1 ? chosen[0] : null;
  const active = files.find((f) => f.id === selection.active) ?? one;
  const mod = e.metaKey || e.ctrlKey;
  const live = chosen.length > 0 && chosen.every((f) => !f.trashed);
  const mayEdit = live && chosen.every((f) => canDo(f, "editor"));
  const go = (by: number) => {
    driveActions.select(step(selection, order, by, e.shiftKey));
    return true;
  };

  if (mod && e.altKey) {
    // Alt changes what a key writes on a Mac, so these go by where the key is.
    if (e.code === "KeyS" && live)
      void starFiles(chosen, !chosen.every((f) => f.starredAt));
    else if (e.code === "KeyA" && one && live)
      openDialog({ kind: "share", fileId: one.id });
    else if (e.code === "KeyM" && mayEdit)
      openDialog({ kind: "move", files: chosen });
    // What Drive uses. Space does the same.
    else if (e.code === "KeyP" && active) driveActions.preview(true);
    else return false;
    return true;
  }
  if (mod) {
    switch (e.key.toLowerCase()) {
      case "a":
        driveActions.select(everything(order, selection));
        return true;
      case "z":
        return !e.shiftKey && undoLast();
      case "x":
        if (mayEdit) clipboard.put(chosen, true);
        return mayEdit;
      case "c":
        if (live) clipboard.put(chosen, false);
        return live;
      case "enter":
        if (active && hasTabs()) openInNewTab(active);
        return Boolean(active);
      case "arrowup":
        goUp?.();
        return goUp !== null;
      case "arrowdown":
        if (active) openFile(active.id);
        return Boolean(active);
      default:
        return false;
    }
  }
  switch (e.key) {
    case "ArrowDown":
      return go(columns);
    case "ArrowUp":
      return go(-columns);
    case "ArrowRight":
      return columns > 1 && go(1);
    case "ArrowLeft":
      return columns > 1 && go(-1);
    case "Home":
      return go(-files.length);
    case "End":
      return go(files.length);
    case "Enter":
      if (active) openFile(active.id);
      return Boolean(active);
    case " ":
      if (active) driveActions.preview(true);
      return true;
    case "F2":
      if (one && mayEdit) driveActions.rename(one.id);
      return Boolean(one);
    case "Delete":
    case "Backspace":
    case "#":
      if (mayEdit) void trashFiles(chosen);
      return true;
    case "/":
      document.getElementById(SEARCH_ID)?.focus();
      return true;
    case "Escape":
      if (useClipboard.getState().cut) clipboard.clear();
      else if (selection.ids.size) driveActions.select(NOTHING);
      else return false;
      return true;
    default:
      return typeTo(e, files, active);
  }
}

/** True for every letter, also when no name starts with it. */
function typeTo(e: KeyboardEvent, files: HqFile[], active: HqFile | null) {
  if (e.key.length !== 1 || e.altKey) return false;
  const found = typeAhead(files, active, e.key);
  if (found) driveActions.select(only(found.id));
  return true;
}
