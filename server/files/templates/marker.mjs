/**
 * Whether others are made from a file. One marker in its `props` says so, which only HQ
 * sets (see KEPT in tree.mjs): a page in a database with it is what new rows start from,
 * and any other page or database with it is a template of the company.
 *
 * A template is an ordinary file in every other way. It is edited, shared, commented on
 * and thrown away like one, and has a history. Only lists and search leave it out, with
 * everything in it, because nobody who looks for a project wants its empty form.
 */
export const isTemplate = (file) =>
  // Looked for first, because reading the settings of every file takes time.
  Boolean(file?.props_json?.includes('"template"')) &&
  JSON.parse(file.props_json).template === true;
