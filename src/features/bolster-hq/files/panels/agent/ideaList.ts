import type { FileKind } from "../../types";

export interface Idea {
  label: string;
  /** What is asked. It is sent right away, unless `finish` is set. */
  ask: string;
  /** Goes in the box first, for the person to finish. */
  finish?: true;
}

const idea = (label: string, ask: string): Idea => ({ label, ask });
const start = (label: string, ask: string): Idea => ({
  label,
  ask,
  finish: true,
});

const SUMMARISE = idea(
  "Summarise it",
  "Summarise this in a few sentences, with what matters most first.",
);
const TO_DO = idea(
  "Find what has to be done",
  "List everything someone still has to do according to this, with who and by when if it says so.",
);
const FACTS = idea(
  "Find what matters in it",
  "What are the most important facts, dates and amounts in this?",
);

const READING: Record<FileKind, Idea[]> = {
  page: [SUMMARISE, TO_DO],
  document: [SUMMARISE, TO_DO],
  text: [idea("Explain it", "Explain what this file is for and how it works.")],
  sheet: [
    idea("Explain it", "Explain what this spreadsheet shows and how it works."),
    idea(
      "Look for mistakes",
      "Look for mistakes in this spreadsheet: wrong formulas, odd values and gaps.",
    ),
  ],
  database: [
    idea("Sum it up", "What does this database say as a whole?"),
    TO_DO,
  ],
  slides: [
    SUMMARISE,
    idea(
      "What will people ask?",
      "Which questions will people ask after these slides, and what are good answers?",
    ),
  ],
  pdf: [SUMMARISE, FACTS],
  image: [],
  video: [],
  audio: [],
  other: [SUMMARISE],
  folder: [],
};

const PROOFREAD = idea(
  "Fix spelling and grammar",
  "Fix the spelling and grammar, and change nothing else.",
);
const SHORTEN = idea(
  "Make it shorter",
  "Make this shorter and easier to read without losing anything important.",
);

const CHANGING: Partial<Record<FileKind, Idea[]>> = {
  page: [PROOFREAD, SHORTEN, start("Add a part about…", "Add a part about ")],
  document: [
    PROOFREAD,
    SHORTEN,
    start("Add a table with…", "Add a table with "),
    start("Change how it looks…", "Change how the document looks: "),
  ],
  text: [start("Change something…", "Change ")],
  sheet: [
    start("Write a formula that…", "Write a formula that "),
    idea(
      "Make it easy to read",
      "Make this spreadsheet easier to read: number formats, a header row and column widths.",
    ),
  ],
  database: [
    start("Add rows for…", "Add rows for "),
    start("Add a column with…", "Add a column with "),
  ],
  slides: [start("Add a slide about…", "Add a slide about ")],
  pdf: [
    idea(
      "Highlight what matters",
      "Highlight the most important sentences in this PDF.",
    ),
    start("Fill in the form with…", "Fill in the form with "),
  ],
};

const EMPTY_PAGE: Idea[] = [
  start("Write a first draft about…", "Write a first draft of a page about "),
  start("Plan a meeting about…", "Write an agenda for a meeting about "),
  start("Make a project plan for…", "Write a project plan for "),
  start("Compare…", "Make a table that compares "),
];

const SELECTED: Idea[] = [
  idea("Explain this", "Explain what this means."),
  idea("Check this", "Is this right and clear? What is missing?"),
];
const SELECTED_CHANGING: Idea[] = [
  idea("Improve the writing", "Improve the writing of this."),
  idea("Make it shorter", "Make this shorter."),
];

/** Ways to begin, for someone who does not know yet what an agent can do here. */
export function ideasFor(
  kind: FileKind,
  {
    mayChange,
    empty,
    selected,
  }: { mayChange: boolean; empty: boolean; selected: boolean },
): Idea[] {
  if (selected)
    return [
      ...(mayChange && kind === "page" ? SELECTED_CHANGING : []),
      ...SELECTED,
    ];
  if (kind === "page" && empty && mayChange) return EMPTY_PAGE;
  return [...READING[kind], ...(mayChange ? (CHANGING[kind] ?? []) : [])];
}
