import crypto from "node:crypto";

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return { hash: derived, salt };
}

export function verifyPassword(password, expectedHash, salt) {
  if (!password || !expectedHash || !salt) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function extractBearerToken(req, url) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  // Only the live event stream, whose browser API cannot send headers. Anywhere
  // else a link could carry someone's session, and links end up in logs.
  if (url?.pathname !== "/api/v1/events") return "";
  const queryToken = url.searchParams.get("token");
  return queryToken ? queryToken.trim() : "";
}

/**
 * Hard Server-Side RBAC checks — never trust client-side UI hiding.
 */
export function canUserAccessChannel(channel, userId) {
  if (!channel) return false;
  return !channel.private || (channel.memberIds || []).includes(userId);
}

export function canUserAccessAgent(agent, userId) {
  if (!agent) return false;
  return !agent.private || (agent.memberIds || []).includes(userId);
}

export function getAuthorizedBrainRepoIdsForUser(snapshot, userId) {
  if (!snapshot) return [];
  return (snapshot.connectedRepos || [])
    .filter(
      (r) => r.isBrain && (!r.private || (r.memberIds || []).includes(userId)),
    )
    .map((r) => r.id);
}

export function canUserAccessThread(snapshot, threadKey, userId) {
  if (!snapshot || !threadKey) return false;
  if (threadKey.startsWith("dm:person:")) {
    return true;
  }
  if (threadKey.startsWith("dm:agent:")) {
    const agentId = threadKey.split(":")[2];
    const agent = (snapshot.agents || []).find((a) => a.id === agentId);
    return canUserAccessAgent(agent, userId);
  }
  const channel = (snapshot.channels || []).find((c) => c.id === threadKey);
  return canUserAccessChannel(channel, userId);
}

/**
 * Strips all private channels, private agents, unauthorized messages,
 * unauthorized tasks, and unauthorized Federated Brain docs BEFORE sending
 * a workspace payload to `userId` over the network.
 */
export function filterWorkspaceForUser(snapshot, userId) {
  if (!snapshot) return null;
  const visibleChannels = (snapshot.channels || []).filter((c) =>
    canUserAccessChannel(c, userId),
  );
  const visibleChannelIds = new Set(visibleChannels.map((c) => c.id));

  const visibleAgents = (snapshot.agents || []).filter((a) =>
    canUserAccessAgent(a, userId),
  );
  const visibleAgentIds = new Set(visibleAgents.map((a) => a.id));

  const authorizedBrainRepoIds = new Set(
    getAuthorizedBrainRepoIdsForUser(snapshot, userId),
  );

  const filteredMessages = {};
  for (const [key, list] of Object.entries(snapshot.messages || {})) {
    if (key.startsWith("dm:person:")) {
      filteredMessages[key] = list;
    } else if (key.startsWith("dm:agent:")) {
      const aid = key.split(":")[2];
      if (visibleAgentIds.has(aid)) filteredMessages[key] = list;
    } else if (visibleChannelIds.has(key)) {
      filteredMessages[key] = list;
    }
  }

  const filteredBrainDocs = {};
  for (const [docPath, doc] of Object.entries(snapshot.brainDocs || {})) {
    if (authorizedBrainRepoIds.has(doc.repoId)) {
      filteredBrainDocs[docPath] = doc;
    }
  }

  const filteredTasks = (snapshot.tasks || []).filter(
    (t) => !t.channelId || visibleChannelIds.has(t.channelId),
  );

  const filteredRepos = (snapshot.connectedRepos || []).filter(
    (r) => !r.private || (r.memberIds || []).includes(userId),
  );

  return {
    ...snapshot,
    currentUserId: userId,
    channels: visibleChannels,
    agents: visibleAgents,
    messages: filteredMessages,
    tasks: filteredTasks,
    brainDocs: filteredBrainDocs,
    connectedRepos: filteredRepos,
  };
}
