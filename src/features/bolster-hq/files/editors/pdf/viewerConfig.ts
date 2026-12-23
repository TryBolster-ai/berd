import type { ThemeConfig, ViewerConfig } from "@embedpdf/viewer-react";

/* How the PDF viewer looks and what is in its bars. All of it is one constant,
   because the viewer starts over when it gets another one. What the buttons do for
   HQ comes in through `PdfActions`, which may change. */

export interface PdfActions {
  /** Whether this person may write comments. */
  canComment: boolean;
  /** Starts a comment about the selected text. */
  comment: () => void;
  /** Copies a link that opens this PDF at the page they are on. */
  copyPageLink: () => void;
  /** Saves without waiting for a pause. */
  save: () => void;
  /** The PDF as it is on screen, under the name the file has in HQ. */
  download: () => void;
}

/** A sheet with a folded corner. HQ's own comments button has the speech bubble. */
const NOTES_ICON = [
  "M13 20l7 -7",
  "M13 20v-6a1 1 0 0 1 1 -1h6v-7a2 2 0 0 0 -2 -2h-12a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7",
];

export const VIEWER_CONFIG = {
  locale: "en",
  // HQ saves by itself and asks before the tab closes, and only when needed.
  warnBeforeLeaving: false,
  features: {
    // One file at a time, as everywhere in HQ.
    "documents.open": false,
    "documents.tabs": false,
  },
  strings: {
    en: {
      // HQ has comments of its own, for every kind of file, with mentions and
      // messages to people. These are written into the PDF, so they stay with it
      // when it goes to someone else.
      "panel:comments": "Notes in the PDF",
      "annotation:comment": "Note",
    },
  },
  icons: { "hq-notes": NOTES_ICON },
  commands: [
    {
      id: "hq:comment",
      label: "Comment",
      icon: "comment",
      visible: ({ appState }) => appState.canComment,
      run: ({ appState }) => appState.comment(),
    },
    {
      id: "document:download",
      // Cmd+S saves, as in every other file. People press it out of habit.
      shortcut: [],
      run: ({ appState }) => appState.download(),
    },
    {
      id: "hq:save",
      label: "Save now",
      shortcut: "Mod+S",
      shortcutInTextFields: true,
      run: ({ appState }) => appState.save(),
    },
    {
      id: "hq:page-link",
      label: "Copy link to this page",
      icon: "link",
      run: ({ appState }) => appState.copyPageLink(),
    },
  ],
  layout: (layout) =>
    layout
      .add("hq:comment", { to: "selection", before: "selection:copy" })
      .add("hq:page-link", { to: "document", after: "document:download" })
      .panel("comments", { icon: "hq-notes" }),
} satisfies ViewerConfig<PdfActions>;

/* HQ's colours, which are the ones bolster-hq.css has. As variables, so the viewer
   goes along when HQ turns dark. */
export const themeFor = (dark: boolean): ThemeConfig => ({
  preference: dark ? "dark" : "light",
  tokens: {
    accent: "var(--b-blueprint)",
    background: "var(--b-page)",
    surface: "var(--b-white)",
    "surface-raised": "var(--b-white)",
    text: "var(--b-pitch)",
    "text-muted": "var(--b-pitch-600)",
    border: "var(--b-line-card)",
    hover: "var(--b-hover-wash)",
    canvas: "var(--b-page)",
    "page-shadow": "0 1px 2px rgb(0 0 0 / 0.08), 0 6px 18px rgb(0 0 0 / 0.1)",
    radius: "var(--b-radius-control)",
    font: "var(--b-font-body)",
  },
});
