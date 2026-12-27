import crypto from "node:crypto";
import { COLLECTIONS, loadCollection } from "../workspace/collections.mjs";

/**
 * Workspace-level MCP tools for Stuff organization and People lookup so any agent
 * in Bolster HQ can organize folders/items in Stuff and look up teammates.
 */
export function createHqWorkspaceAgentTools({ adapter, stuff }) {
  return [
    {
      name: "stuff_list",
      description:
        "List all folders and item placements in Bolster HQ's Stuff sidebar visible to the current user.",
      inputSchema: { type: "object", properties: {} },
      async run(_args, ctx = {}) {
        const places = await stuff.list(ctx.userId);
        return { places };
      },
    },
    {
      name: "stuff_create_folder",
      description: "Create a new folder in Bolster HQ's Stuff sidebar.",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string", description: "Folder name." },
          parentId: {
            type: "string",
            description:
              "Optional parent folder id (e.g. folder:abc or file:xyz).",
          },
        },
        required: ["title"],
      },
      async run(args = {}, ctx = {}) {
        const title = String(args.title || "").trim();
        if (!title) throw new Error("Folder title is required.");
        const id = `folder:${crypto.randomBytes(6).toString("hex")}`;
        await stuff.put(ctx.userId, [
          {
            id,
            title,
            parentId: args.parentId || null,
            position: Date.now(),
          },
        ]);
        return { ok: true, id, title };
      },
    },
    {
      name: "stuff_move",
      description:
        "Move an item (product:<id>, database:<id>, channel:<id>, file:<id>, link:<id>) into a Stuff folder or back to the top level.",
      inputSchema: {
        type: "object",
        properties: {
          id: {
            type: "string",
            description:
              "Item id (e.g. product:p1, database:db-123, channel:general).",
          },
          parentId: {
            type: "string",
            description: "Destination folder id, or null/empty for top level.",
          },
        },
        required: ["id"],
      },
      async run(args = {}, ctx = {}) {
        const id = String(args.id || "").trim();
        if (!id) throw new Error("Item id is required.");
        await stuff.put(ctx.userId, [
          {
            id,
            parentId: args.parentId || null,
            position: Date.now(),
          },
        ]);
        return { ok: true, id, parentId: args.parentId || null };
      },
    },
    {
      name: "people_list",
      description:
        "List people in Bolster HQ (id, name, email, role) for assigning product owners or sharing databases/files.",
      inputSchema: { type: "object", properties: {} },
      async run() {
        const people = await loadCollection(adapter, COLLECTIONS.people);
        return {
          people: people.map((p) => ({
            id: p.id,
            name: p.name,
            email: p.email ?? "",
            role: p.role ?? "member",
          })),
        };
      },
    },
  ];
}
