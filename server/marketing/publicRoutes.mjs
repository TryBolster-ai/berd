import {
  renderCreatorPortalHtml,
  renderPartnerPortalHtml,
  renderPixelJs,
} from "./portals.mjs";
import { AD_PLATFORMS } from "./store.mjs";
import { newSwipe } from "./swipes.mjs";

const AT = "/api/v1/marketing";
const MOST_ASSETS = 60;

/**
 * What people and websites without an account reach. Each has a link or a token that
 * nobody can work out, except the tag on the website and what it sends: those anybody can
 * use, so what comes in there is never trusted with money.
 *
 * Payments do not come in here. Stripe sends them to the webhook address of its connection,
 * which checks the signature.
 */
export function createPublicRoutes({
  store,
  events,
  media,
  payments,
  readBody,
  broadcast,
}) {
  const json = (res, status, body) => {
    res.writeHead(status, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, X-Bolster-Extension-Token",
      "Content-Type": "application/json; charset=utf-8",
    });
    res.end(JSON.stringify(body));
  };
  const page = (res, html) => {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      // The link is the key. A site that somebody goes on to must not be told it.
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    });
    res.end(html);
  };
  const missing = (res) => json(res, 404, { error: "This link does not work" });

  const routes = {
    "GET /pixel.js": async ({ res, url, origin }) => {
      const hub = await store.get(url.searchParams.get("hub"));
      if (!hub) return missing(res);
      res.writeHead(200, {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      });
      return res.end(renderPixelJs(hub, origin));
    },

    "POST /collect": async ({ req, res }) => {
      const body = await readBody(req);
      const hub = body.hubId ? await store.get(body.hubId) : null;
      if (!hub) return missing(res);
      await events.record(hub, body);
      return json(res, 201, { ok: true });
    },

    /** An ad that the browser extension of HQ saves. */
    "POST /extension/save": async ({ req, res }) => {
      const token = String(req.headers["x-bolster-extension-token"] ?? "");
      const hub = await store.findWith("commissionConfig", token);
      if (hub?.commissionConfig.extensionToken !== token)
        return json(res, 401, { error: "The token is not of this hub" });
      const body = await readBody(req);
      const swipe = newSwipe({
        ...body,
        platform: AD_PLATFORMS.includes(body.platform) ? body.platform : "meta",
      });
      await store.change(hub.id, (now) => ({ swipes: [swipe, ...now.swipes] }));
      broadcast("marketing_changed", { hubId: hub.id });
      return json(res, 201, { ok: true, swipe });
    },
  };

  const creatorPage = async ({ req, res, url }, token, isUpload) => {
    const hub = await store.findWith("creatives", token);
    const creative = hub?.creatives.find((c) => c.shareToken === token);
    if (!creative) return missing(res);
    if (!isUpload) return page(res, renderCreatorPortalHtml(hub, creative));
    if (creative.assets.length >= MOST_ASSETS)
      return json(res, 409, { error: "This brief has enough files" });
    const asset = await media.save(req, {
      name: url.searchParams.get("name"),
      role: url.searchParams.get("role"),
      uploadedBy: "creator",
    });
    await store.change(hub.id, (now) => ({
      creatives: now.creatives.map((c) =>
        c.id === creative.id
          ? {
              ...c,
              media: asset,
              assets: [asset, ...c.assets],
              stage: c.stage === "produce" ? "edit" : c.stage,
              updatedAt: asset.uploadedAt,
            }
          : c,
      ),
    }));
    broadcast("marketing_changed", { hubId: hub.id });
    return json(res, 201, { ok: true });
  };

  const partnerPage = async ({ res }, token) => {
    const hub = await store.findWith("partners", token);
    const partner = hub?.partners.find((p) => p.portalToken === token);
    if (!partner) return missing(res);
    const all = await payments.withEarnings(hub);
    return page(
      res,
      renderPartnerPortalHtml(
        hub,
        all.find((p) => p.id === partner.id),
      ),
    );
  };

  const routeFor = (method, path) => {
    const fixed = routes[`${method} ${path}`];
    if (fixed) return fixed;
    const [, kind, id, action] =
      /^\/(media|public\/creative|public\/partner)\/([\w-]+)(?:\/(upload))?$/.exec(
        path,
      ) ?? [];
    if (kind === "media" && method === "GET")
      return ({ req, res }) => media.send(req, res, id);
    if (kind === "public/partner" && method === "GET")
      return (call) => partnerPage(call, id);
    if (kind === "public/creative" && method === (action ? "POST" : "GET"))
      return (call) => creatorPage(call, id, Boolean(action));
    return null;
  };

  /** Whether it was one of these, and is answered. */
  return async function handlePublicRoute({ req, res, pathname, url, origin }) {
    if (!pathname.startsWith(`${AT}/`)) return false;
    const path = pathname.slice(AT.length);
    const route = routeFor(req.method, path);
    if (!route) return false;
    try {
      await route({ req, res, url, origin });
    } catch (err) {
      if (!err.statusCode) console.error("[marketing]", err);
      if (res.headersSent) res.destroy();
      else
        json(res, err.statusCode ?? 500, {
          error: err.statusCode ? err.message : "Something went wrong in HQ",
        });
    }
    return true;
  };
}
