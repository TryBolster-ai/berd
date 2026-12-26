import { providerById } from "./providers.mjs";
import {
  completeSubscriptionOAuth,
  startSubscriptionOAuth,
} from "./subscriptions.mjs";

/* The Customize agent writes mods. It is not a teammate, but can have a model. */
const MOD_WRITER = "mod-writer";

/** Model & subscription OAuth routes, all signed in. Returns null when the path is not one of these. */
export async function handleModelRoute({
  req,
  pathname,
  userId,
  readBody,
  catalog,
  apps,
  visibleAgents,
}) {
  const oauthStartMatch = /^\/api\/v1\/ai\/oauth\/([a-z0-9_-]+)\/start$/.exec(
    pathname,
  );
  if (oauthStartMatch && req.method === "POST") {
    if (!userId) return { status: 401, body: { error: "Sign in first" } };
    const providerId = oauthStartMatch[1];
    if (!providerById(providerId)) {
      return { status: 404, body: { error: "Unknown AI provider" } };
    }
    if (apps && !(await apps.mayConnect(userId))) {
      return {
        status: 403,
        body: { error: "Only an admin can connect company AI subscriptions" },
      };
    }
    const body = (await readBody().catch(() => ({}))) ?? {};
    const started = startSubscriptionOAuth(providerId, {
      redirectPort: body.redirectPort,
      userId,
    });
    return { status: 200, body: started };
  }

  const oauthCompleteMatch =
    /^\/api\/v1\/ai\/oauth\/([a-z0-9_-]+)\/complete$/.exec(pathname);
  if (oauthCompleteMatch && req.method === "POST") {
    if (!userId) return { status: 401, body: { error: "Sign in first" } };
    const providerId = oauthCompleteMatch[1];
    if (!providerById(providerId)) {
      return { status: 404, body: { error: "Unknown AI provider" } };
    }
    if (!apps || !(await apps.mayConnect(userId))) {
      return {
        status: 403,
        body: { error: "Only an admin can connect company AI subscriptions" },
      };
    }
    const body = (await readBody().catch(() => ({}))) ?? {};
    const subscriptionSecret = await completeSubscriptionOAuth(providerId, {
      flowId: body.flowId,
      codeOrUrl: body.codeOrUrl,
      directToken: body.directToken,
    });
    await apps.connect(userId, providerId, { subscriptionSecret });
    await catalog.refresh(providerId).catch(() => {});
    return {
      status: 200,
      body: {
        ok: true,
        providerId,
        authKind: "subscription",
      },
    };
  }

  if (!pathname.startsWith("/api/v1/ai/models")) return null;
  if (!userId) return { status: 401, body: { error: "Sign in first" } };
  const agentIds = [...visibleAgents.map((a) => a.id), MOD_WRITER];
  const describe = async () => ({
    status: 200,
    body: await catalog.describe(agentIds),
  });

  if (pathname === "/api/v1/ai/models" && req.method === "GET")
    return describe();
  if (pathname === "/api/v1/ai/models/refresh" && req.method === "POST") {
    await catalog.refreshAll();
    return describe();
  }
  if (pathname === "/api/v1/ai/models/choice" && req.method === "PUT") {
    const { provider, model, agentId } = await readBody();
    // The same answer for a private agent as for one that does not exist.
    if (agentId && !agentIds.includes(agentId))
      return { status: 404, body: { error: "That agent does not exist" } };
    await catalog.setChoice(
      userId,
      agentId ? `agent:${agentId}` : `provider:${provider}`,
      provider,
      model,
    );
    return describe();
  }
  return null;
}
