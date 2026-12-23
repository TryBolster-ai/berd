import { HqServerError } from "../../platform/bridge";
import { emitRealtime } from "../../platform/realtime";
import type { LiveEntry, LiveItem } from "../editors/office/conversation";
import type { OfficeApi } from "../editors/office/officeApi";

/* The server's list for one office file, as server/files/live.mjs keeps it, for tests
   without a server. */

export const FILE_ID = "f1";

export function fakeOfficeServer() {
  const server = {
    session: "s1",
    entries: [] as LiveEntry[],
    base: null as ArrayBuffer | null,
    saved: 0,
    files: [] as { seq: number; text: string }[],
    /** Nobody gets an answer. */
    isDown: false,
    /** These get no events. */
    deaf: new Set<string>(),
    /** Each of these answers is lost on its way back, after the server did its part. */
    lostAnswers: 0,
    /** The next answers are refusals with this status. */
    refusals: [] as number[],
    asked: [] as string[],
  };
  const heard = new Map<string, number>();
  const tell = (data: object) =>
    emitRealtime(
      "file_live",
      JSON.stringify({ fileId: FILE_ID, session: server.session, ...data }),
    );
  const add = (entry: Partial<LiveEntry>) => {
    const whole = {
      seq: server.entries.length + 1,
      at: 0,
      n: null,
      userId: "u",
      body: null,
      ...entry,
    } as LiveEntry;
    server.entries.push(whole);
    if (!server.deaf.size) tell({ entry: whole });
    return whole.seq;
  };
  const answering = async <T>(what: string, work: () => T): Promise<T> => {
    server.asked.push(what);
    if (server.isDown) throw new TypeError("Failed to fetch");
    const refusal = server.refusals.shift();
    if (refusal) throw new HqServerError("No", refusal);
    const answer = work();
    if (server.lostAnswers > 0) {
      server.lostAnswers--;
      throw new TypeError("Failed to fetch");
    }
    return answer;
  };
  const isIn = (clientId: string) =>
    server.entries.findLast(
      (e) => e.clientId === clientId && /join|leave/.test(e.kind),
    )?.kind === "join";

  const apiFor = (clientId: string) =>
    ({
      open: ({ session, after = 0 }: { session?: string; after?: number }) =>
        answering("open", () => {
          if (!isIn(clientId) || session !== server.session)
            add({
              kind: "join",
              clientId,
              body: { index: server.entries.length + 1, canEdit: true },
            });
          return {
            session: server.session,
            base: server.base ? "ready" : "make",
            canEdit: true,
            saved: server.saved,
            entries: server.entries.filter(
              (e) => session !== server.session || e.seq > after,
            ),
          };
        }),
      send: (session: string, item: LiveItem & { n: number }) =>
        answering(`send ${item.n}`, () => {
          if (session !== server.session) throw new HqServerError("Over", 410);
          if (!isIn(clientId)) throw new HqServerError("Join again", 409);
          if (item.n > (heard.get(clientId) ?? 0)) {
            heard.set(clientId, item.n);
            add({ kind: item.kind, clientId, n: item.n, body: item.body });
          }
          return { seq: server.entries.length };
        }),
      mayWrite: () => answering("may-write", () => true),
      stillWriting: () => answering("still-writing", () => null),
      doneWriting: () => answering("done-writing", () => null),
      base: () => answering("base", () => server.base ?? new ArrayBuffer(0)),
      putFile: (_session: string, seq: number, bytes: Uint8Array) =>
        answering(`file ${seq}`, () => {
          server.files.push({ seq, text: new TextDecoder().decode(bytes) });
          server.saved = seq;
          tell({ saved: seq });
        }),
    }) as unknown as OfficeApi;

  return { server, add, tell, apiFor };
}
