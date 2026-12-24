import { create } from "zustand";
import type { HqFile } from "../types";
import type { Destination } from "./actions";

export interface Choice {
  id: string;
  label: string;
  help?: string;
}

export interface Question {
  title: string;
  /** One paragraph each. */
  text: string[];
  /** The first is chosen at the start. Without any it is a yes or no. */
  choices?: Choice[];
  confirm: string;
  /** It cannot be undone. */
  danger?: boolean;
}

export type FileDialog =
  | { kind: "share"; fileId: string }
  | { kind: "rename"; fileId: string }
  | { kind: "icon"; fileId: string }
  | { kind: "move"; files: HqFile[] }
  /** What was exported elsewhere, into a folder or beside everything else. */
  | { kind: "import"; parentId: string | null }
  /** What to start from. Makes a new file there, or fills an empty page. */
  | { kind: "templates"; to: Destination }
  | { kind: "templates"; fills: HqFile }
  | { kind: "ask"; question: Question; answer: (id: string | null) => void };

/* The one dialog of Files that is open. Menus open them from the list, the sidebar
   and an open file alike, and a menu is gone before its dialog shows. So they are
   drawn by FilesLayer and not by whoever asked. */
export const useFileDialog = create<{ dialog: FileDialog | null }>(() => ({
  dialog: null,
}));

export const openDialog = (dialog: FileDialog) => {
  const { dialog: open } = useFileDialog.getState();
  if (open?.kind === "ask") open.answer(null);
  useFileDialog.setState({ dialog });
};

export const closeDialog = () => useFileDialog.setState({ dialog: null });

/** Asks something and waits. Gives the choice, "yes" without choices, or null when
    they changed their mind. */
export const ask = (question: Question) =>
  new Promise<string | null>((resolve) => {
    openDialog({ kind: "ask", question, answer: resolve });
  });
