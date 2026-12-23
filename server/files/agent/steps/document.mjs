/* What an agent can do in an open document. The editor carries these out, see
   office/src/commands/document.js, which has the same list. */
export const DOCUMENT_STEPS = {
  addText: {
    help: 'Adds paragraphs at the end, or below the first one that has the words in "after".',
    fields: {
      paragraphs: {
        type: "list",
        help: '[{"text": "...", "style": "Heading 1"}, ...], where "style" can be left out',
      },
      after: {
        type: "text",
        help: "words of the paragraph to put it below",
        optional: true,
      },
    },
  },
  replaceText: {
    help: "Replaces the words everywhere in the document. They keep how they look.",
    fields: {
      find: { type: "text", help: "the exact words, within one paragraph" },
      replace: { type: "text", help: "the new words" },
    },
  },
};
