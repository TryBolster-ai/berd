import crypto from "node:crypto";
import { reactionsSeenBy } from "../messages.mjs";
import { agentInChat } from "../workspace/agentChats.mjs";
import { isDirectKey, isInDirect } from "../workspace/directMessages.mjs";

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
  if (isDirectKey(threadKey)) return isInDirect(threadKey, userId);
  // A chat with an agent, or one stored the old way, which nobody can open.
  if (threadKey.startsWith("dm:")) {
    const agentId = agentInChat(threadKey, userId);
    const agent = (snapshot.agents || []).find((a) => a.id === agentId);
    return canUserAccessAgent(agent, userId);
  }
  const channel = (snapshot.channels || []).find((c) => c.id === threadKey);
  return canUserAccessChannel(channel, userId);
}

/** Whether everyone in HQ can read a conversation. Only an open channel is like that. */
export const isOpenThread = (snapshot, threadKey) =>
  snapshot.channels.some((c) => c.id === threadKey && !c.private);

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
  const authorizedBrainRepoIds = new Set(
    getAuthorizedBrainRepoIdsForUser(snapshot, userId),
  );

  const filteredMessages = {};
  for (const [key, list] of Object.entries(snapshot.messages || {}))
    if (canUserAccessThread(snapshot, key, userId))
      filteredMessages[key] = list.map((m) => ({
        ...m,
        reactions: reactionsSeenBy(m.reactions, userId),
      }));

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

  const filteredSidebarItems = (snapshot.sidebarItems || []).filter(
    (i) =>
      !i.private ||
      !i.ownerId ||
      i.ownerId === userId ||
      (i.memberIds ?? []).includes(userId),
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
    sidebarItems: filteredSidebarItems,
  };
}
