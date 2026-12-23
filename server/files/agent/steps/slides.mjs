import {
  CHARTS,
  checkBackground,
  checkChart,
  checkFilled,
  checkLineUp,
  checkPicture,
  checkShape,
  checkShapeChange,
  checkTable,
  checkText,
  checkTexts,
  checkTheme,
  SHAPES,
} from "./slidesChecks.mjs";

/* What an agent can do in open slides. The editor carries these out, see
   office/src/commands/slides.js, which has the same list. It also makes text smaller to
   fit its place, says so when there is too much of it, and keeps new things from lying on
   others, so nothing here is about that. What is wrong with a step by itself is found in
   slidesChecks.mjs. Slides have the number they had when the agent read the deck, whatever
   the steps before did. */

const TEXT =
  'a line for each paragraph: "- " in front for a bullet, "1. " for a numbered one, two spaces more for each level below, **bold**';
const COLOR =
  'accent1 to accent6, text, background, text2, background2, or one like "#1f6feb"';

const inWords = (list) => `${list.slice(0, -1).join(", ")} or ${list.at(-1)}`;

const slide = {
  type: ["number", "text"],
  help: "its number, or the name you gave a new one",
};
const slides = { type: "list", help: "such as [2, 5]" };
const after = {
  type: ["number", "text"],
  help: "the slide it goes behind, 0 for the front, or left out for the end",
  optional: true,
};
const name = {
  type: "text",
  help: 'a word of yours for the steps that follow, such as "plan"',
  optional: true,
};
const shape = { type: "text", help: "its name, as you were shown it" };
const at = {
  type: "values",
  help: '{"x": 6, "y": 25, "w": 40, "h": 60} in percent of the slide',
};
/** For what goes into a place of the layout by itself. */
const where = {
  type: ["values", "text"],
  help: `the name of an empty place, or ${at.help}. Leave it out for the place that the layout has for it, or where there is room`,
  optional: true,
};
const line = {
  type: "text",
  help: `the colour of its edge: ${COLOR}, or none`,
  optional: true,
};
const look = {
  size: { type: "number", help: "of the letters, in points", optional: true },
  color: {
    type: "text",
    help: `of the letters: ${COLOR}`,
    optional: true,
  },
  bold: { type: "yes", help: "true or false", optional: true },
};
const align = {
  type: "text",
  help: "left, center or right",
  optional: true,
};

export const SLIDES_STEPS = {
  addSlide: {
    help: "Adds a slide with one of the layouts of this deck. Take the layout that fits what the slide says, and vary them. A slide makes one point, and its title says that point. Keep text short: at most five lines of about ten words. In columns, start each one with a short **bold** line. What you leave empty is taken off the slide.",
    fields: {
      layout: { type: "text", help: "the name of a layout" },
      texts: {
        type: "values",
        help: `text for the places of that layout, as in {"Title": "Sales doubled", "Text": "- One\\n- Two"}. Text is ${TEXT}`,
        optional: true,
      },
      notes: {
        type: "text",
        help: "what the speaker says",
        optional: true,
      },
      after,
      name,
    },
    check: checkTexts,
  },
  setText: {
    help: "Replaces all text in a place or a shape. It keeps how it looks.",
    fields: {
      slide,
      shape,
      text: { type: ["text", "list"], help: TEXT },
      ...look,
    },
    check: checkText,
  },
  replaceText: {
    help: "Replaces words on all slides, also in tables and notes, or only on some. They keep how they look.",
    fields: {
      find: { type: "text", help: "the exact words, within one paragraph" },
      replace: { type: "text", help: "the new words" },
      slides: { ...slides, optional: true },
    },
    check: checkFilled("find", "slides"),
  },
  setNotes: {
    help: "Replaces the speaker notes of a slide.",
    fields: { slide, text: { type: "text", help: "the new notes" } },
  },
  duplicateSlide: {
    help: "Copies a slide with everything on it. The copy goes right behind it unless you say where.",
    fields: { slide, after, name },
  },
  deleteSlides: {
    help: "Deletes slides.",
    fields: { slides },
    check: checkFilled("slides"),
  },
  moveSlides: {
    help: "Moves slides, in the order you list them.",
    fields: {
      slides,
      after: {
        type: ["number", "text"],
        help: "the slide they go behind, or 0 for the front",
      },
    },
    check: checkFilled("slides"),
  },
  setLayout: {
    help: "Gives slides another layout. What they say moves to its places.",
    fields: { slides, layout: { type: "text", help: "the name of a layout" } },
    check: checkFilled("slides"),
  },
  addChart: {
    help: "Adds a chart. Only with numbers you were given.",
    fields: {
      slide,
      kind: {
        type: "text",
        help: inWords(CHARTS),
      },
      categories: { type: "list", help: '["Q1", "Q2"]' },
      series: {
        type: "list",
        help: '[{"name": "Sales in $k", "values": [12, 19]}]',
      },
      title: { type: "text", help: "above the chart", optional: true },
      at: where,
    },
    check: checkChart,
  },
  addTable: {
    help: "Adds a table. The first row is the heading.",
    fields: {
      slide,
      rows: { type: "list", help: '[["Area", "Cost"], ["Staff", "$40k"]]' },
      at: where,
    },
    check: checkTable,
  },
  setCell: {
    help: "Replaces the text of one cell of a table.",
    fields: {
      slide,
      shape,
      row: { type: "number", help: "1 is the heading" },
      column: { type: "number", help: "from the left, starting with 1" },
      text: { type: "text", help: "the new text" },
    },
  },
  addPicture: {
    help: "Adds a picture that is a file in HQ. Look for one with <search> first when they did not give you any.",
    fields: {
      slide,
      picture: { type: "text", help: "the id of the file" },
      alt: {
        type: "text",
        help: "what it shows, for whoever cannot see it",
        optional: true,
      },
      at: where,
    },
    check: checkPicture,
  },
  addShape: {
    help: "Adds a shape or a text box. Only for what no layout has a place for, such as a label, a number that stands out, or a diagram.",
    fields: {
      slide,
      kind: {
        type: "text",
        help: inWords(SHAPES),
      },
      at,
      text: { type: ["text", "list"], help: TEXT, optional: true },
      name,
      fill: { type: "text", help: `${COLOR}, or none`, optional: true },
      line,
      ...look,
      align,
    },
    check: checkShape,
  },
  changeShape: {
    help: "Moves something on a slide, or changes how it looks. What you leave out stays as it is.",
    fields: {
      slide,
      shape,
      at: { ...at, help: `${at.help}, or only some of these`, optional: true },
      fill: { type: "text", help: `${COLOR}, or none`, optional: true },
      line,
      ...look,
      align,
      layer: {
        type: "text",
        help: "front or back, for what lies on something else",
        optional: true,
      },
    },
    check: checkShapeChange,
  },
  deleteShapes: {
    help: "Takes things off a slide.",
    fields: { slide, shapes: { type: "list", help: "their names" } },
    check: checkFilled("shapes"),
  },
  alignShapes: {
    help: "Lines things up with each other, or one thing with the slide.",
    fields: {
      slide,
      shapes: { type: "list", help: "their names" },
      to: {
        type: "text",
        help: "left, center, right, top, middle or bottom, or across or down for the same gaps",
      },
    },
    check: checkLineUp,
  },
  setBackground: {
    help: "Changes the background of some slides, or of all.",
    fields: {
      color: {
        type: "text",
        help: `${COLOR}, or layout for the one it comes with`,
      },
      slides: { ...slides, optional: true },
    },
    check: checkBackground,
  },
  setTheme: {
    help: "Changes the colours and fonts of the whole deck at once. Use this and not single shapes when they want their own colours.",
    fields: {
      colors: {
        type: "values",
        help: '{"accent1": "#0a7d4f", "text": "#1c1a1b"}. Names: accent1 to accent6, text, background, text2, background2',
        optional: true,
      },
      titleFont: { type: "text", help: "for titles", optional: true },
      textFont: { type: "text", help: "for everything else", optional: true },
    },
    check: checkTheme,
  },
};
