/* What an agent can do in an open PDF. The editor carries these out, see
   src/features/bolster-hq/files/editors/pdf/operations.ts. All page numbers are
   those of the PDF as the agent was shown it, whatever earlier steps did. */
const pages = {
  type: "list",
  help: "a list of page numbers, as they are now",
};

export const PDF_STEPS = {
  highlight: {
    help: "highlights words on a page",
    fields: {
      quote: {
        type: "text",
        help: "the words, copied letter for letter from one page",
      },
      note: {
        type: "text",
        optional: true,
        help: "a note that belongs to the highlight",
      },
      page: {
        type: "number",
        optional: true,
        help: "the page number, when the words are in the PDF more than once",
      },
    },
  },
  comment: {
    help: "puts a note on a page, about the page as a whole",
    fields: {
      page: { type: "number", help: "the page number" },
      text: { type: "text", help: "what the note says" },
    },
  },
  fill: {
    help: 'fills in form fields. Their names are listed under "# Form"',
    fields: {
      values: {
        type: "values",
        help: 'an object with the value for each field name: text, true or false for a checkbox, one of the options for a choice, for example {"applicant.name": "Ada Byron", "agree": true}',
      },
    },
  },
  rotate: {
    help: "turns pages clockwise",
    fields: { pages, by: { type: "number", help: "90, 180 or 270" } },
  },
  move: {
    help: "moves pages, in the order you list them",
    fields: {
      pages,
      before: {
        type: "number",
        optional: true,
        help: "the number of the page they go in front of; leave it out for the end",
      },
    },
  },
  delete: { help: "deletes pages", fields: { pages } },
};
