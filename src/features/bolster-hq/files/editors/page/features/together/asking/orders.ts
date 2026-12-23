import type { FaIconName } from "../../../../../../components/FaIcon";

/* What the agent can be asked for in the text without writing it out. */

/** What someone wants, as the agent is told it. */
export interface Wish {
  /** What is asked, in a full sentence. */
  text: string;
  /** The answer takes the place of the text, and so it has to look like it. */
  keeps?: true;
  /** It tells them something. It is not meant to be put in the page. */
  tells?: true;
  /** Shows at once which words are different. */
  compares?: true;
}

export interface Order {
  key: string;
  label: string;
  icon: FaIconName;
  group: string;
  /** Other words people type for it. */
  aliases?: string[];
  wish?: Wish;
  /** A list to choose from first, such as the languages. */
  choices?: Order[];
  /** Goes in the box, for the person to finish. */
  start?: string;
}

const LANGUAGES = [
  "English",
  "Spanish",
  "French",
  "German",
  "Portuguese",
  "Italian",
  "Dutch",
  "Polish",
  "Turkish",
  "Arabic",
  "Hindi",
  "Chinese",
  "Japanese",
  "Korean",
];
const TONES: [string, string][] = [
  ["Friendly", "warm and friendly"],
  ["Professional", "professional and calm"],
  ["Direct", "direct: short sentences, and the point first"],
  ["Confident", "confident, without exaggerating"],
  ["Casual", "casual, as one would say it to a colleague"],
];

export const translateTo = (language: string): Order => ({
  key: `translate:${language}`,
  label: language,
  icon: "globe",
  group: "Translate into",
  wish: { text: `Translate this into ${language}.`, keeps: true },
});

const EDIT = "Change it";
const FROM = "Write from it";

const FOR_TEXT: Order[] = [
  {
    key: "improve",
    label: "Improve the writing",
    icon: "sparkles",
    group: EDIT,
    aliases: ["better", "rewrite", "rephrase"],
    wish: {
      text: "Improve the writing: clearer, smoother and without needless words. Keep the meaning, the tone and about the same length.",
      keeps: true,
    },
  },
  {
    key: "fix",
    label: "Fix spelling and grammar",
    icon: "check",
    group: EDIT,
    aliases: ["correct", "typos", "punctuation"],
    wish: {
      text: "Fix the spelling, grammar and punctuation. Change nothing else, not even words you would choose differently.",
      keeps: true,
      compares: true,
    },
  },
  {
    key: "shorter",
    label: "Make it shorter",
    icon: "arrowUp",
    group: EDIT,
    aliases: ["shorten", "tighten", "concise"],
    wish: {
      text: "Make this clearly shorter, about half as long. Keep what matters, and every name, date and number that does.",
      keeps: true,
    },
  },
  {
    key: "longer",
    label: "Make it longer",
    icon: "arrowDown",
    group: EDIT,
    aliases: ["expand", "more detail"],
    wish: {
      text: "Write this out more fully, up to twice as long, with what a reader needs to understand it. Use only what the text and the page say.",
      keeps: true,
    },
  },
  {
    key: "simpler",
    label: "Say it more simply",
    icon: "smile",
    group: EDIT,
    aliases: ["simplify", "plain", "easy"],
    wish: {
      text: "Say this in plain, everyday words and short sentences, so that someone who is new to the subject understands it.",
      keeps: true,
    },
  },
  {
    key: "tone",
    label: "Change the tone",
    icon: "message",
    group: EDIT,
    aliases: ["style", "voice"],
    choices: TONES.map(([label, tone]) => ({
      key: `tone:${label}`,
      label,
      icon: "message",
      group: "Change the tone",
      wish: {
        text: `Rewrite this so that it sounds ${tone}. Say the same things.`,
        keeps: true,
      },
    })),
  },
  {
    key: "translate",
    label: "Translate",
    icon: "globe",
    group: EDIT,
    aliases: ["language", ...LANGUAGES.map((l) => l.toLowerCase())],
    choices: LANGUAGES.map(translateTo),
  },
  {
    key: "summarise",
    label: "Summarise",
    icon: "listCheck",
    group: FROM,
    aliases: ["summarize", "summary", "tldr"],
    wish: {
      text: "Summarise this in at most three sentences, with what matters most first.",
    },
  },
  {
    key: "todo",
    label: "Find what has to be done",
    icon: "listCheck",
    group: FROM,
    aliases: ["action items", "tasks", "to-do"],
    wish: {
      text: 'List everything that someone still has to do according to this, as "- [ ]" to-dos. Say who and by when only where the text does. If there is nothing to do, say that in one sentence.',
    },
  },
  {
    key: "table",
    label: "Make a table",
    icon: "table",
    group: FROM,
    aliases: ["grid", "columns"],
    wish: {
      text: "Put this in a table with short headings. Leave nothing out, and leave a cell empty where the text says nothing.",
    },
  },
  {
    key: "continue",
    label: "Continue writing",
    icon: "pencil",
    group: FROM,
    aliases: ["go on", "more"],
    wish: {
      text: "Go on where this text ends, with one or two paragraphs in the same style. Answer only with what comes after it.",
    },
  },
  {
    key: "explain",
    label: "Explain it",
    icon: "info",
    group: FROM,
    aliases: ["what does this mean", "help"],
    wish: {
      text: "Explain in a few plain sentences what this means, for someone who does not know the subject.",
      tells: true,
    },
  },
];

const WRITE = "Write";
const PAGE = "From this page";

const starting = (
  key: string,
  label: string,
  icon: FaIconName,
  start: string,
  aliases: string[] = [],
): Order => ({ key, label, icon, group: WRITE, aliases, start });

const CONTINUE: Order = {
  key: "continue",
  label: "Continue writing",
  icon: "pencil",
  group: WRITE,
  aliases: ["go on", "more"],
  wish: {
    text: "Go on writing the page from there, with one to three paragraphs or whatever form the text before it has. Fit it to what comes after.",
  },
};

const FOR_LINE: Order[] = [
  starting("draft", "Write a draft about…", "fileText", "Write a draft about "),
  starting(
    "outline",
    "Make an outline for…",
    "listCheck",
    "Make an outline with headings for ",
    ["structure", "plan"],
  ),
  starting("table", "Make a table of…", "table", "Make a table of ", ["grid"]),
  starting("ideas", "Think of ideas for…", "brain", "List ten ideas for ", [
    "brainstorm",
  ]),
];

const FROM_PAGE: Order[] = [
  {
    key: "summarisePage",
    label: "Summarise this page",
    icon: "listCheck",
    group: PAGE,
    aliases: ["summarize", "summary", "tldr"],
    wish: {
      text: "Summarise the page in a few sentences, with what matters most first.",
    },
  },
  {
    key: "todoPage",
    label: "Find what has to be done",
    icon: "listCheck",
    group: PAGE,
    aliases: ["action items", "tasks", "to-do"],
    wish: {
      text: 'List everything that someone still has to do according to the page, as "- [ ]" to-dos. Say who and by when only where the page does.',
    },
  },
];

/** What to offer: for the text that is selected, or for an empty line in a page that
    has text or none. */
export const ordersFor = (about: "text" | "line", pageHasText: boolean) => {
  if (about === "text") return FOR_TEXT;
  return pageHasText ? [CONTINUE, ...FOR_LINE, ...FROM_PAGE] : FOR_LINE;
};
