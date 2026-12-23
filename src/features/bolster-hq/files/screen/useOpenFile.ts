import { create } from "zustand";
import type { FileVersion, FileVisitor } from "../types";

/* What the file screen and the editor in it need to know of each other. An editor
   knows nothing about the panels around it, and the panels work with any editor. */

export type SaveState =
  | "saved"
  | "saving"
  /** Kept on this computer until HQ can be reached. */
  | "waiting"
  /** Not kept anywhere yet. `problem` says why. */
  | "failed";

export type FilePanel = "agent" | "comments" | "history";

export interface FileSelection {
  /** What is selected, as text, to quote it. */
  text: string;
  /** Where it is, in a form the editor can find again after others typed. */
  anchor: unknown;
}

/** What an open editor can do for the panels. All optional: a picture has no
    selection. */
export interface EditorHandle {
  selection?: () => FileSelection | null;
  /** Scrolls to a place and lights it up for a moment. */
  goTo?: (anchor: unknown) => void;
  /** Starts a comment on what is selected. False when nothing is. For editors where that
      is something else than the selected text, such as a cell or a picture. */
  comment?: () => boolean;
  /** Puts the keyboard back in the file, where it was. */
  focus?: () => void;
  /** Goes to where another person is. */
  follow?: (visitor: FileVisitor) => void;
  /** What the file says now, including what is not saved yet, for the agent. */
  read?: () => Promise<string>;
  /**
   * Carries out what the agent decided, as one step that can be undone. Only for
   * files that HQ's server cannot change itself. Returns what to tell the agent.
   */
  apply?: (operations: unknown[]) => Promise<string>;
  /** Saves what is waiting, before someone downloads or restores the file. */
  flush?: () => Promise<void>;
  /** The file as a PDF, laid out as it is on screen and with what was typed last. For
      kinds that have pages but are not a PDF, see files/pdfCopy.ts. */
  pdf?: () => Promise<Blob>;
  /** Shows the slides on the whole screen, starting with the one that is open. Call it
      in the click itself: a browser gives the screen to nothing later. */
  present?: () => void;
}

interface OpenFileState {
  fileId: string | null;
  save: SaveState;
  problem: string | null;
  /** Everyone else with this file open. */
  visitors: FileVisitor[];
  panel: FilePanel | null;
  /** The earlier version on screen, or null for the file as it is now. */
  version: FileVersion | null;
  editor: EditorHandle;
  /** Text someone wants to comment on, while they write the comment. */
  commentOn: FileSelection | null;
  /** Counts how often somebody asked to write a comment, with something selected or not,
      because each time the keyboard goes to the box for it. 0 when the panel was only
      opened to read. */
  askedToComment: number;
  /** The thread that is lit up, in the file and in the panel. */
  activeThread: string | null;
}

const fresh: OpenFileState = {
  fileId: null,
  save: "saved",
  problem: null,
  visitors: [],
  panel: null,
  version: null,
  editor: {},
  commentOn: null,
  askedToComment: 0,
  activeThread: null,
};

export const useOpenFile = create<OpenFileState>(() => fresh);

export const openFileActions = {
  /** Called by the screen when another file opens. The panel stays as it was. */
  reset: (fileId: string | null) =>
    useOpenFile.setState((s) => ({ ...fresh, fileId, panel: s.panel })),
  setPanel: (panel: FilePanel | null) =>
    useOpenFile.setState((s) => ({
      panel,
      askedToComment: 0,
      // Closing the history goes back to the file as it is now.
      version: panel === "history" ? s.version : null,
    })),
  showVersion: (version: FileVersion | null) =>
    useOpenFile.setState({ version }),
  /** @param selection null for a comment on the whole file. The keyboard used to stay
      where it was then, and what somebody wrote as a comment went into the file. */
  startComment: (selection: FileSelection | null) =>
    useOpenFile.setState((s) => ({
      commentOn: selection,
      askedToComment: s.askedToComment + 1,
      panel: "comments",
      activeThread: null,
    })),
  /** What is written next is about the whole file. */
  dropCommentOn: () => useOpenFile.setState({ commentOn: null }),
  /** Opens the comments with the keyboard in the box. What they had begun stays. */
  writeComment() {
    openFileActions.setPanel("comments");
    useOpenFile.setState({ askedToComment: 1 });
  },
  showThread: (activeThread: string | null) =>
    useOpenFile.setState({ activeThread }),

  /** For editors: what they can do. Call the result when the editor closes. */
  register(editor: EditorHandle) {
    useOpenFile.setState({ editor });
    return () =>
      useOpenFile.setState((s) => (s.editor === editor ? { editor: {} } : s));
  },
  /** Saves what is waiting, when this is the file that is open. For whoever is about to
      read it from the server. */
  flush: async (fileId: string) => {
    const { fileId: open, editor } = useOpenFile.getState();
    if (open === fileId) await editor.flush?.();
  },
  /** For editors: how saving goes. */
  setSave: (save: SaveState, problem: string | null = null) =>
    useOpenFile.setState({ save, problem }),
};
