import { KIND_NAMES } from "./kindNames.mjs";

const text = { type: "string" };

/**
 * Templates for agents in chats, routines and through MCP, so that "make a project brief
 * for the new app" gives what the company uses for that. Making a template is left to
 * people: it is a choice for the whole company.
 */
export const templateTools = ({ tool, templates, tree, pages }) => [
  tool(
    "list_templates",
    "List the templates for new pages and databases: those of the company first, then those that come with Bolster HQ, such as meeting notes, a project brief, a product spec or a bug triage board. Look here before writing such a page from scratch.",
    {},
    [],
    async (_, userId) => ({
      templates: (await templates.all(userId)).map((t) => ({
        ...t,
        kind: KIND_NAMES[t.kind],
      })),
    }),
  ),
  tool(
    "create_from_template",
    "Make a new page or database from a template, by its id from list_templates. Returns what the page says, to fill in with write_page and replace true. Keep blocks such as ::database{...} letter for letter. parentId puts it in a folder or under another page. It is as open as its folder, or for everyone in the company at the top, unless private is true.",
    {
      template: text,
      title: text,
      parentId: text,
      private: { type: "boolean" },
    },
    ["template", "title"],
    async (args, userId) => {
      const id = await templates.use(userId, args.template, {
        title: args.title,
        parentId: args.parentId || null,
        access: args.private ? "private" : undefined,
      });
      const { kind, everyone } = await tree.get(userId, id);
      return {
        fileId: id,
        // A private template gives a private page, which the agent has to know to say.
        private: everyone === null,
        ...(kind === "page" && { text: await pages.markdown(id) }),
      };
    },
  ),
];
