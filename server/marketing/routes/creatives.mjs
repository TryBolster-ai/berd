import { newCreative, nextCode, readCreative } from "../creatives.mjs";
import { MarketingError } from "../errors.mjs";
import { writeHooks } from "../hooks.mjs";
import { newId } from "../ids.mjs";
import { planLaunch } from "../launchPlan.mjs";

const NEXT = {
  brief: "produce",
  script: "produce",
  produce: "live",
  edit: "live",
  qa: "live",
  live: "winner",
};
const ITERATIONS = {
  hook_swap: {
    title: "new hooks",
    note: (c) => `Keep the body of ${c.code} and shoot new openings.`,
  },
  body_remix: {
    title: "new body",
    note: (c) => `Keep the hook of ${c.code} and change what follows.`,
  },
  format_adapt: {
    title: "another format",
    note: (c) => `${c.code}, cut for another network.`,
  },
};

const iterationOf = (hub, parent, mode, note) => {
  const kind = ITERATIONS[mode] ?? ITERATIONS.hook_swap;
  return newCreative(hub, {
    ...parent,
    code: nextCode(hub.creatives),
    title: `${parent.code} with ${kind.title}`,
    stage: "script",
    parentId: parent.id,
    iterationNote: String(note ?? "").trim() || kind.note(parent),
  });
};

export const creativeRoutes = ({ media, complete }) => {
  const creativeOf = (hub, id) => {
    const creative = hub.creatives.find((c) => c.id === id);
    if (!creative) throw new MarketingError("Ad not found", 404);
    return creative;
  };
  /** Changes one cut by what it is at that moment. */
  const editOne = ({ hub, params, edit }, change) => {
    creativeOf(hub, params.id);
    return edit((now) => ({
      creatives: now.creatives.map((c) =>
        c.id === params.id
          ? { ...c, ...change(c), updatedAt: new Date().toISOString() }
          : c,
      ),
    }));
  };
  const add = async (edit, make) => {
    let creative;
    await edit((hub) => {
      creative = make(hub);
      return { creatives: [creative, ...hub.creatives] };
    });
    return { creative };
  };

  return {
    "POST creatives": async ({ body, edit }) => {
      const sent = readCreative(await body());
      if (!sent.title?.trim()) throw new MarketingError("Enter a title");
      return add(edit, (hub) => newCreative(hub, sent));
    },

    /** The same for many cuts at once. */
    "POST creatives/bulk": async ({ body, edit }) => {
      const { ids = [], action, dailyBudgetUsd } = await body();
      const chosen = new Set(ids);
      if (!chosen.size) throw new MarketingError("Choose at least one ad");
      const now = new Date().toISOString();
      const moveTo = (stageOf) => (hub) => ({
        creatives: hub.creatives.map((c) =>
          chosen.has(c.id)
            ? { ...c, stage: stageOf(c.stage), updatedAt: now }
            : c,
        ),
      });
      const actions = {
        approve: moveTo((stage) => NEXT[stage] ?? stage),
        kill: moveTo(() => "killed"),
        clone_v2: (hub) => {
          let { creatives } = hub;
          for (const c of hub.creatives)
            if (chosen.has(c.id))
              creatives = [
                iterationOf({ ...hub, creatives }, c, "hook_swap"),
                ...creatives,
              ];
          return { creatives };
        },
        plan: (hub) => ({
          campaigns: [
            ...hub.creatives
              .filter((c) => chosen.has(c.id))
              .flatMap((c) => planLaunch(hub, c, { dailyBudgetUsd })),
            ...hub.campaigns,
          ],
        }),
      };
      if (!Object.hasOwn(actions, action))
        throw new MarketingError("HQ does not know that action");
      await edit(actions[action]);
    },

    "PATCH creatives/:id": async (call) => {
      const sent = readCreative(await call.body());
      await editOne(call, () => sent);
    },

    "DELETE creatives/:id": async ({ hub, params, edit }) => {
      const creative = creativeOf(hub, params.id);
      await edit((now) => ({
        creatives: now.creatives.filter((c) => c.id !== params.id),
      }));
      await media.removeOf([creative]);
    },

    "POST creatives/:id/iterate": async ({ hub, params, body, edit }) => {
      const { mode, note } = await body();
      creativeOf(hub, params.id);
      return add(edit, (now) =>
        iterationOf(now, creativeOf(now, params.id), mode, note),
      );
    },

    /** Campaigns to create in the ad networks, with names and links. */
    "POST creatives/:id/plan": async ({ hub, params, body, edit }) => {
      const options = await body();
      const planned = planLaunch(hub, creativeOf(hub, params.id), options);
      await edit((now) => ({ campaigns: [...planned, ...now.campaigns] }));
      return { planned };
    },

    /** The file is the whole body. Its name and what it is for are in the address. */
    "POST creatives/:id/media": async (call) => {
      creativeOf(call.hub, call.params.id);
      const asset = await media.save(call.req, {
        name: call.query.get("name"),
        role: call.query.get("role"),
        uploadedBy: call.personId,
      });
      await editOne(call, (c) => ({
        media: asset,
        assets: [asset, ...c.assets],
      }));
      return { asset };
    },
    "DELETE creatives/:id/media/:asset": async (call) => {
      const { assets } = creativeOf(call.hub, call.params.id);
      const isIt = (a) => a.id === call.params.asset;
      if (!assets.some(isIt)) throw new MarketingError("File not found", 404);
      await editOne(call, (c) => {
        const left = c.assets.filter((a) => !isIt(a));
        return {
          assets: left,
          media: c.media && isIt(c.media) ? (left[0] ?? null) : c.media,
        };
      });
      await media.remove(call.params.asset);
    },

    "POST creatives/:id/hooks": async (call) => {
      const hooks = await writeHooks({
        complete,
        hub: call.hub,
        creative: creativeOf(call.hub, call.params.id),
        userId: call.personId,
      });
      await editOne(call, (c) => ({ hooks: [...c.hooks, ...hooks] }));
      return { hooks };
    },

    "POST creatives/:id/comments": async (call) => {
      const { text, sec } = await call.body();
      const words = String(text ?? "")
        .trim()
        .slice(0, 2000);
      if (!words) throw new MarketingError("Write something first");
      const comment = {
        id: newId("cm"),
        sec: Math.max(0, Math.round(Number(sec) || 0)),
        author: call.personId,
        text: words,
        resolved: false,
        at: new Date().toISOString(),
      };
      await editOne(call, (c) => ({
        comments: [...c.comments, comment].sort((a, b) => a.sec - b.sec),
      }));
      return { comment };
    },
    "PATCH creatives/:id/comments/:comment": async (call) => {
      const { resolved } = await call.body();
      await editOne(call, (c) => ({
        comments: c.comments.map((cm) =>
          cm.id === call.params.comment
            ? { ...cm, resolved: Boolean(resolved) }
            : cm,
        ),
      }));
    },
  };
};
