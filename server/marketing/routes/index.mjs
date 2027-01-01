import { MarketingError } from "../errors.mjs";
import { canSee, summaryOf } from "../store.mjs";
import { campaignRoutes } from "./campaigns.mjs";
import { creativeRoutes } from "./creatives.mjs";
import { hubRoutes, newHub } from "./hubs.mjs";
import { ideaRoutes } from "./ideas.mjs";
import { partnerRoutes } from "./partners.mjs";
import { ruleRoutes } from "./rules.mjs";

const AT = "/api/v1/marketing";

/** Finds the route for "POST creatives/cr-1/launch" in a table of
    "POST creatives/:id/launch", and what stands for each ":name". */
function createFinder(table) {
  const routes = Object.entries(table).map(([key, run]) => {
    const [method, path] = key.split(" ");
    return { method, parts: path ? path.split("/") : [], run };
  });
  return (method, parts) => {
    for (const route of routes) {
      if (route.method !== method || route.parts.length !== parts.length)
        continue;
      const params = {};
      const fits = route.parts.every((part, i) => {
        if (!part.startsWith(":")) return part === parts[i];
        params[part.slice(1)] = parts[i];
        return true;
      });
      if (fits) return { run: route.run, params };
    }
    return null;
  };
}

/**
 * Marketing for people who are signed in.
 *
 * Who may do what: everyone who sees a hub works on its cuts, ideas and plans. What costs
 * money or changes the hub (`manage`) is for its owner and admins. Which accounts of the
 * company a hub uses (`connect`) is for admins, as in Apps. Anyone who saw a hub used to
 * be able to do all of it.
 *
 * Each group of routes is a table. A route gets `call`:
 *   hub, personId, params, query, req   what is asked, and by whom
 *   body()          what was sent, as an object
 *   manage(), connect()                 refuse who may not
 *   edit(change)    changes the hub by what it is at that moment
 * After a change the answer has the whole hub, besides what the route gives back.
 */
export function createRoutes(services) {
  const { store, payments, may, readBody, broadcast } = services;
  const find = createFinder({
    ...hubRoutes(services),
    ...creativeRoutes(services),
    ...ideaRoutes(services),
    ...campaignRoutes(services),
    ...partnerRoutes(services),
    ...ruleRoutes(services),
  });
  const tell = (hubId) => broadcast("marketing_changed", { hubId });

  const rightsOf = async (hub, personId) => {
    const isAdmin = await may(personId, "admin");
    return { manage: isAdmin || hub.ownerId === personId, connect: isAdmin };
  };
  const present = async (hub, can) => ({
    ...hub,
    partners: await payments.withEarnings(hub),
    can,
  });

  const answer = async ({ req, parts, url, personId }) => {
    const body = () => readBody(req);
    if (!parts.length) {
      if (req.method === "GET")
        return { hubs: (await store.listFor(personId)).map(summaryOf) };
      if (req.method !== "POST") return null;
      const hub = await store.create({
        ...newHub(await body()),
        ownerId: personId,
      });
      tell(hub.id);
      return { hub: await present(hub, await rightsOf(hub, personId)) };
    }

    const [hubId, ...rest] = parts;
    const hub = await store.get(hubId);
    if (!canSee(hub, personId))
      throw new MarketingError("Marketing hub not found", 404);
    const route = find(req.method, rest);
    if (!route) return null;
    const can = await rightsOf(hub, personId);
    const refuseUnless = (right, who) => () => {
      if (!can[right]) throw new MarketingError(`Only ${who} can do that`, 403);
    };
    const result = await route.run({
      req,
      hub,
      personId,
      params: route.params,
      query: url.searchParams,
      body,
      manage: refuseUnless("manage", "the owner of this hub or an admin"),
      connect: refuseUnless("connect", "an admin"),
      edit: async (change) => {
        const changed = await store.change(hubId, change);
        if (!changed) throw new MarketingError("Marketing hub not found", 404);
        tell(hubId);
        return changed;
      },
    });
    if (req.method === "GET" && rest.length) return result;
    const now = await store.get(hubId);
    return { ...result, hub: now && (await present(now, can)) };
  };

  return async function handleRoute({ req, pathname, url, auth }) {
    if (pathname !== AT && !pathname.startsWith(`${AT}/`)) return null;
    const parts = pathname
      .slice(AT.length)
      .split("/")
      .filter(Boolean)
      .map(decodeURIComponent);
    try {
      const body = await answer({ req, parts, url, personId: auth.userId });
      return body && { status: 200, body };
    } catch (err) {
      if (!err.statusCode) throw err;
      return { status: err.statusCode, body: { error: err.message } };
    }
  };
}
