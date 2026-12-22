/* The Customize agent writes mods. It is not a teammate, but can have a model. */
const MOD_WRITER = "mod-writer";

/** Model routes, all signed in. Returns null when the path is not one of these. */
export async function handleModelRoute({
  req,
  pathname,
  userId,
  readBody,
  catalog,
  visibleAgents,
}) {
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
