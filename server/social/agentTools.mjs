import crypto from "node:crypto";
import {
  canSeeSocialHub,
  SOCIAL_PLATFORMS,
  summarizeSocialHub,
} from "./store.mjs";

/**
 * MCP tools exposed to `@social-researcher`, `@social-manager`, and `@bolton`
 * so agents can research rising formats, retire stale ones, mix Topic × Hook × Format
 * × Product tie-in into voice-matched posts, and queue Golden-Hour replies in `Needs you`.
 */
export function createSocialAgentTools({ store, broadcast }) {
  async function resolveHub(hubId, userId) {
    const visible = await store.listFor(userId || "elena");
    if (!hubId) return visible[0] ?? null;
    const key = String(hubId).trim();
    const hit =
      visible.find((h) => h.id === key) ??
      visible.find((h) => h.name.toLowerCase() === key.toLowerCase());
    if (!hit || !canSeeSocialHub(hit, userId || "elena")) return null;
    return hit;
  }

  return [
    {
      name: "social_get_research",
      description:
        "Inspect the Social Research Engine: active/stale/retired Formats, Hooks, Topics (with Product tie-ins), and Outlier Watchlist.",
      inputSchema: {
        type: "object",
        properties: { hubId: { type: "string" } },
      },
      async run(args = {}, ctx = {}) {
        const hub = await resolveHub(args.hubId, ctx.userId);
        if (!hub) return { error: "Social hub not found" };
        return {
          hubId: hub.id,
          summary: summarizeSocialHub(hub, ctx.userId),
          formats: hub.formats,
          hooks: hub.hooks,
          topics: hub.topics,
          watchlist: hub.watchlist,
        };
      },
    },
    {
      name: "social_create_format",
      description:
        "Create a newly discovered rising social format or retire a stale format in the Social Research Engine.",
      inputSchema: {
        type: "object",
        properties: {
          hubId: { type: "string" },
          name: { type: "string" },
          spec: { type: "string" },
          lifecycle: {
            type: "string",
            enum: ["new", "rising", "peak", "stale", "retired"],
          },
          platforms: { type: "array", items: { type: "string" } },
          assetDefault: { type: "string", enum: ["auto", "shoot"] },
        },
        required: ["name"],
      },
      async run(args = {}, ctx = {}) {
        const hub = await resolveHub(args.hubId, ctx.userId);
        if (!hub) return { error: "Social hub not found" };
        const fmt = {
          id: `f-${crypto.randomBytes(4).toString("hex")}`,
          name: String(args.name).trim(),
          lifecycle: args.lifecycle || "new",
          platforms: Array.isArray(args.platforms)
            ? args.platforms
            : ["linkedin"],
          savesLift: "+75%",
          assetDefault: args.assetDefault === "shoot" ? "shoot" : "auto",
          structureDefault: "single",
          spec: String(args.spec || "Discovered by @social-researcher"),
          updatedAt: new Date().toISOString(),
        };
        await store.save(hub.id, { formats: [fmt, ...(hub.formats || [])] });
        broadcast?.("social_changed", { hubId: hub.id });
        return { ok: true, format: fmt };
      },
    },
    {
      name: "social_assign_post",
      description:
        "Mix a Topic + Hook + Format + Product tie-in into a voice-matched post (or Golden-Hour reply) and assign it into a teammate's Needs you queue.",
      inputSchema: {
        type: "object",
        properties: {
          hubId: { type: "string" },
          personId: { type: "string" },
          platform: { type: "string" },
          text: { type: "string" },
          firstComment: { type: "string" },
          taskKind: { type: "string", enum: ["post", "reply"] },
          whenLabel: { type: "string" },
        },
        required: ["personId", "platform", "text"],
      },
      async run(args = {}, ctx = {}) {
        const hub = await resolveHub(args.hubId, ctx.userId);
        if (!hub) return { error: "Social hub not found" };
        const post = {
          id: `sp-${crypto.randomBytes(5).toString("hex")}`,
          taskKind: args.taskKind === "reply" ? "reply" : "post",
          personId: String(args.personId),
          personName: String(args.personId),
          platform: SOCIAL_PLATFORMS.includes(args.platform)
            ? args.platform
            : "linkedin",
          campaign: "AI Mix",
          whenLabel: String(args.whenLabel || "Tomorrow at 9:00 AM"),
          day: "Wed",
          time: "9:00a",
          status: "assigned",
          source: "@social-manager",
          structure: "single",
          firstComment: String(args.firstComment || ""),
          text: String(args.text),
          updatedAt: new Date().toISOString(),
        };
        await store.save(hub.id, { posts: [post, ...(hub.posts || [])] });
        broadcast?.("social_changed", { hubId: hub.id });
        return { ok: true, post };
      },
    },
  ];
}
