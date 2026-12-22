import {
  canUserSeeAgent,
  canUserSeeChannel,
  useBolsterHqStore,
} from "../store/useBolsterHqStore";

/** Someone or something a message can point at. `token` is what the text holds. */
export interface MentionTarget {
  token: string;
  name: string;
  detail: string;
  kind: "person" | "agent" | "channel";
}

/** Everyone and everything the signed-in person may mention. */
export function mentionTargets(): MentionTarget[] {
  const { agents, people, channels, currentUserId } =
    useBolsterHqStore.getState();
  return [
    ...people.map((p) => ({
      token: p.handle,
      name: p.name,
      detail: p.role,
      kind: "person" as const,
    })),
    ...agents
      .filter((a) => canUserSeeAgent(a, currentUserId))
      .map((a) => ({
        token: a.handle,
        name: a.name,
        detail: a.harness,
        kind: "agent" as const,
      })),
    ...channels
      .filter((c) => canUserSeeChannel(c, currentUserId))
      .map((c) => ({
        token: `#${c.name}`,
        name: c.name,
        detail: c.desc,
        kind: "channel" as const,
      })),
  ];
}

/** Best matches first: names that start with what was typed, then the rest. */
export function searchMentions(char: "@" | "#", query: string) {
  const q = query.toLowerCase();
  const rank = (t: MentionTarget) => {
    const names = [t.token.slice(1), ...t.name.split(/\s+/)].map((n) =>
      n.toLowerCase(),
    );
    if (names.some((n) => n.startsWith(q))) return 0;
    return `${t.token} ${t.name}`.toLowerCase().includes(q) ? 1 : 2;
  };
  return mentionTargets()
    .filter((t) => t.token.startsWith(char) && rank(t) < 2)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 30);
}
