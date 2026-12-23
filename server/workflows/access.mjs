import { canUserAccessChannel } from "../auth/auth.mjs";
import { WorkflowError } from "./errors.mjs";

/**
 * Who may see and change what. Workflows and lists belong to a channel, and
 * anyone in that channel may use and edit them, the same as its messages.
 */
export function createAccess(db) {
  const channelFor = async (userId, channelId) => {
    // Private conversations are never a workflow's channel, whatever is stored.
    const channel =
      channelId && !String(channelId).startsWith("dm:")
        ? await db.getChannel(String(channelId))
        : null;
    return channel && canUserAccessChannel(channel, userId) ? channel : null;
  };
  // Live updates check access without waiting for the database, so the last
  // known membership of each channel is kept here.
  const membership = new Map();

  return {
    async canUse(userId, channelId) {
      return (await channelFor(userId, channelId)) !== null;
    },
    /** One answer for missing and forbidden, so private channels stay unknown. */
    async requireChannel(userId, channelId) {
      const channel = await channelFor(userId, channelId);
      if (!channel)
        throw new WorkflowError("That channel is not available", 404);
      membership.set(channel.id, channel);
      return channel;
    },
    sees(userId, channelId) {
      const channel = membership.get(channelId);
      return Boolean(channel && canUserAccessChannel(channel, userId));
    },
    async refresh(channelId) {
      const channel = await db.getChannel(String(channelId));
      if (channel) membership.set(channel.id, channel);
      else membership.delete(channelId);
    },
  };
}
