/* What an agent can do in open slides. The editor carries these out, see
   office/src/commands/slides.js, which has the same list. */
export const SLIDES_STEPS = {
  addSlide: {
    help: "Adds a slide at the end with a title and lines of text below it.",
    fields: {
      title: { type: "text", help: "the title" },
      lines: {
        type: "list",
        help: '["first line", "second line"]',
        optional: true,
      },
    },
  },
  replaceText: {
    help: "Replaces the words on all slides. They keep how they look.",
    fields: {
      find: { type: "text", help: "the exact words, within one paragraph" },
      replace: { type: "text", help: "the new words" },
    },
  },
};
