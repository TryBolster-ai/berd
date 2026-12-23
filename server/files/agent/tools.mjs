import { databaseTools } from "../database/tools.mjs";
import { KIND_NAMES } from "./kindNames.mjs";
import { templateTools } from "./templateTools.mjs";
import { writtenPage } from "./written.mjs";

const MAX_TEXT = 100_000;
const text = { type: "string" };
/* What an agent read elsewhere is not known here, so any address could come from a text
   that means harm. See shared/outside.mjs. */
const OUTSIDE = "Pictures and cards from other websites become links.";

/**
 * Files for every agent in HQ, in chats, routines and through MCP. An agent works
 * for a person and can do in files exactly what that person can. Deleting and
 * sharing are left out on purpose: a person decides those.
 */
export function fileAgentTools({
  tree,
  pages,
  content,
  search,
  lookup,
  databases,
  templates,
}) {
  const tool = (name, description, properties, required, run) => ({
    name,
    category: "files",
    alwaysLoaded: false,
    description,
    inputSchema: { type: "object", properties, required },
    run,
  });
  return [
    tool(
      "search_files",
      "Find files, pages, documents, spreadsheets and PDFs in Bolster HQ by words in their name or in them.",
      { query: text },
      ["query"],
      async ({ query }, userId) => ({
        files: await search.find(userId, query),
      }),
    ),
    tool(
      "read_file",
      "Read what a file says, by its id from search_files. Pages come as Markdown, and databases as a table of their rows.",
      { fileId: text },
      ["fileId"],
      async ({ fileId }, userId) => {
        const { file } = await lookup.open(userId, fileId);
        const read = {
          page: () => pages.markdown(file.id),
          // Without the rows this person may not see, which search has none of.
          database: () => databases.markdown(userId, file.id),
        }[file.kind];
        const body = await (read ?? search.text)(file.id);
        return {
          title: file.title,
          kind: KIND_NAMES[file.kind],
          text: body.slice(0, MAX_TEXT),
          cutOff: body.length > MAX_TEXT,
        };
      },
    ),
    tool(
      "create_page",
      `Write a new page in Files, in Markdown. parentId puts it in a folder or under another page. Everyone in the company can see and edit it unless private is true or its folder is private. ${OUTSIDE}`,
      {
        title: text,
        markdown: text,
        parentId: text,
        private: { type: "boolean" },
      },
      ["title", "markdown"],
      async (args, userId) => {
        const id = await content.create(userId, {
          kind: "page",
          title: args.title,
          doc: await writtenPage(args.markdown, ""),
          parentId: args.parentId ?? null,
          access: args.private ? "private" : null,
        });
        return { fileId: id };
      },
    ),
    tool(
      "write_page",
      `Change a page: add Markdown at its end, or with replace true, replace everything in it. The page as it was stays in its history. Read it first. ${OUTSIDE}`,
      { fileId: text, markdown: text, replace: { type: "boolean" } },
      ["fileId", "markdown"],
      async ({ fileId, markdown, replace }, userId) => {
        const { file } = await lookup.open(userId, fileId, "editor");
        const added = await writtenPage(
          markdown,
          await pages.markdown(file.id),
        );
        await pages.replace(userId, file.id, (now) =>
          replace
            ? added
            : { ...now, content: [...(now.content ?? []), ...added.content] },
        );
        return { fileId: file.id };
      },
    ),
    tool(
      "rename_or_move_file",
      "Rename a file, or move it into a folder or page (parentId, empty for the top).",
      { fileId: text, title: text, parentId: text },
      ["fileId"],
      async ({ fileId, title, parentId }, userId) => {
        await tree.update(userId, fileId, {
          ...(title === undefined ? {} : { title }),
          ...(parentId === undefined ? {} : { parentId: parentId || null }),
        });
        return { fileId };
      },
    ),
    ...templateTools({ tool, templates, tree, pages }),
    ...databaseTools({ databases }),
  ];
}
