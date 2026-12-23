import { HqServerError } from "../../platform/bridge";
import { emitRealtime, type RealtimeEvent } from "../../platform/realtime";
import type { LiveApi, LiveEntry } from "../editors/pdf/live/liveApi";

/** The parts of server/files/live.mjs that a tab depends on, without the network. */
export function fakeLiveServer() {
  let sessions = 0;
  /** What the next change is answered with, when set. */
  const live = { refuse: null as HqServerError | null };
  const server = {
    session: "s1",
    entries: [] as LiveEntry[],
    heard: new Map<string, number>(),
    writer: null as string | null,
    stillWriting: 0,
    base: "ready" as "ready" | "make" | "wait" | "alone",
    files: [] as number[],
    /** Tabs whose connection is broken get no events. */
    deaf: new Set<string>(),
    tell(data: object) {
      emitRealtime(
        "file_live" as RealtimeEvent,
        JSON.stringify({ fileId: "f1", session: server.session, ...data }),
      );
    },
    add(
      clientId: string,
      kind: LiveEntry["kind"],
      body: unknown = null,
      n: number | null = null,
    ) {
      const entry = {
        seq: server.entries.length + 1,
        kind,
        clientId,
        n,
        userId: clientId,
        body,
      };
      server.entries.push(entry);
      if (server.deaf.size === 0) server.tell({ entry });
      return entry.seq;
    },
    /** Someone saved other bytes. */
    replace() {
      server.tell({ over: true });
      sessions += 1;
      server.session = `s${sessions + 1}`;
      server.entries = [];
      server.heard.clear();
      server.writer = null;
    },
    newest: () =>
      server.entries.filter((e) => e.kind === "changes").at(-1)?.seq ?? 0,
  };
  const check = (session: string) => {
    if (session !== server.session) throw new HqServerError("Replaced", 410);
  };
  const apiFor = (clientId: string): LiveApi => ({
    isBegun: async () => server.entries.length > 0,
    async open({ session, after = 0 }) {
      if (!server.entries.some((e) => e.clientId === clientId))
        server.add(clientId, "join", { canEdit: true });
      return {
        session: server.session,
        base: server.base,
        entries: server.entries.slice(session === server.session ? after : 0),
      };
    },
    async mayWrite(session, seen) {
      check(session);
      if (server.writer && server.writer !== clientId) return false;
      if (seen !== server.newest()) return false;
      server.writer = clientId;
      return true;
    },
    async stillWriting() {
      server.stillWriting += 1;
    },
    async doneWriting() {
      if (server.writer === clientId) server.writer = null;
    },
    async send(session, n, _seen, body) {
      check(session);
      if (live.refuse) throw live.refuse;
      if (n <= (server.heard.get(clientId) ?? 0))
        return { seq: server.entries.length };
      server.heard.set(clientId, n);
      return { seq: server.add(clientId, "changes", body, n) };
    },
    base: async (session) => {
      check(session);
      return new Blob(["base"]);
    },
    async putBase(session) {
      check(session);
      server.base = "ready";
      return new Response();
    },
    async putFile(session, seq) {
      check(session);
      server.files.push(seq);
      return new Response();
    },
  });
  return Object.assign(live, { server, apiFor });
}
