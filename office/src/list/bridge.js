import { createLocks } from "./locks.js";
import { createMembers } from "./members.js";
import { createWatch } from "./watch.js";

/* Lets an editor work without the server it was made for.

   An editor expects a server that numbers changes, hands out locks and says who is there.
   HQ's server knows nothing of that: it keeps one list, in the same order for everyone,
   and lets one tab write at a time. This plays the editor's server on top of the list.
   Every tab does so for itself, and as all read the same list, all give the same answers.

   What the editor sends is in its own words here, and only here. */

const NOTHING = -1;
const isCut = (index) => index != null && index !== NOTHING;

/** How the editor names a tab: the id it was given for the user, then the number. */
export const editorUserId = ({ userId, index }) => `${userId}-${index}`;
export const plainUserId = ({ userId }) => `${userId}-`;

/**
 * @param me the clientId of this tab
 * @param hq `ask` and `tell`, see conversation.js
 * @param onBehind this tab no longer has what the others have
 * @param onCursor the editor says where its person is, in its own form
 */
export function createBridge({ kind, me, hq, onBehind, onCursor }) {
  const members = createMembers();
  const locks = createLocks(kind);
  /** Everything anyone changed since the base, in the editor's own form. */
  const changes = [];
  /** The newest entry that was taken in, and the newest with changes. */
  let seq = 0;
  let changed = 0;
  /** Sends the editor a message from its server. There from when on it hears about
      everything by itself. */
  let toEditor = null;
  let lost = false;
  /** How many changes of ours are on their way to the list. */
  let sending = 0;
  /** The editor waits until the list has a cut of ours. */
  let isCutting = false;
  const watch = createWatch();
  let onRefused = () => {};

  const self = () => members.get(me);
  const say = (message) => {
    toEditor?.(message);
  };
  const participants = () =>
    members.all().map((m) => ({
      id: editorUserId(m),
      idOriginal: plainUserId(m),
      username: m.name,
      indexUser: m.index,
      view: !m.canEdit,
      connectionId: m.clientId,
      isCloseCoAuthoring: false,
    }));
  const sayWhoIsThere = (waitAuth) =>
    say({
      type: "connectState",
      participantsTimestamp: seq,
      participants: participants(),
      waitAuth,
    });

  const behind = () => {
    if (lost) return;
    lost = true;
    onBehind();
  };

  /** Takes back changes, when whoever asks may still do that. */
  const cut = (member, index) => {
    if (!isCut(index)) return true;
    if (!member.mayCut) {
      if (member.clientId === me && toEditor) behind();
      return false;
    }
    if (index >= changes.length) return true;
    changes.length = index;
    // Somebody who only looks takes them back as well.
    if (member.clientId !== me)
      say({
        type: "saveChanges",
        changes: [],
        changesIndex: index,
        syncChangesIndex: index,
        endSaveChanges: true,
        locks: [],
      });
    return true;
  };

  const release = (member, at) => {
    const gone = locks.release(editorUserId(member), at);
    if (gone.length) say({ type: "releaseLock", locks: gone });
  };

  // The list tells something new.
  const take = {
    join(entry) {
      const wasAlone = self()?.mayCut;
      members.join(entry);
      sayWhoIsThere(
        Boolean(wasAlone && entry.body.canEdit && entry.clientId !== me),
      );
    },
    leave({ at }, member) {
      release(member, at);
      members.leave(member.clientId);
      sayWhoIsThere(false);
    },
    lock({ at, body }, member) {
      const user = editorUserId(member);
      const isTaken = locks.take(user, body.blocks, at);
      if (!isTaken && member.clientId === me)
        onRefused(locks.keysOf(body.blocks));
      say({ type: "getLock", locks: locks.all() });
    },
    release({ at, body }, member) {
      cut(member, body.cut);
      if (isCutting && member.clientId === me) {
        isCutting = false;
        letGo();
      }
      if (body.locks) release(member, at);
      if (body.settled) members.settle(member.clientId, body.settled);
      if (body.begins) members.begin(member.clientId);
    },
    changes(entry, member) {
      const { at, body } = entry;
      changed = entry.seq;
      const isMine = member.clientId === me && toEditor;
      if (isMine) sending--;
      if (body.start && !cut(member, body.cut)) return;
      const start = changes.length;
      const user = editorUserId(member);
      const time = Math.floor(at / 1000) * 1000;
      const added = body.changes.map((change) => ({
        docid: "file",
        change: JSON.stringify(change),
        time,
        user,
        useridoriginal: plainUserId(member),
      }));
      changes.push(...added);
      const total = changes.length;
      const released = body.end && body.locks ? locks.release(user, at) : [];
      if (body.settled) members.settle(member.clientId, body.settled);
      if (!isMine)
        return say({
          type: "saveChanges",
          changes: added,
          changesIndex: total,
          syncChangesIndex: total,
          endSaveChanges: body.end,
          locks: released,
          excelAdditionalInfo: body.sheet ?? undefined,
        });
      const index = body.start && !isCut(body.cut) ? start : NOTHING;
      if (body.end)
        say({ type: "unSaveLock", index, time, syncChangesIndex: total });
      else
        say({
          type: "savePartChanges",
          changesIndex: index,
          syncChangesIndex: total,
        });
    },
  };

  /** Also says how many changes there are, because the editor does not count after it
      took some back. */
  const letGo = () =>
    say({
      type: "unSaveLock",
      index: NOTHING,
      time: NOTHING,
      syncChangesIndex: changes.length,
    });

  // The editor tells its server something. What is not here needs no answer.
  const hear = {
    async isSaveLock({ syncChangesIndex = 0 }) {
      const isCurrent =
        syncChangesIndex === changes.length && self()?.canEdit && !lost;
      // Refused, it asks again by itself.
      const granted =
        isCurrent && (await hq.ask("mayWrite", changed).catch(() => false));
      say({ type: "saveLock", saveLock: !granted });
    },
    saveChanges(message) {
      // Sent again after a minute without an answer. HQ still has the first one.
      if (message.reSave) return;
      const end = Boolean(message.endSaveChanges);
      sending++;
      hq.tell("send", {
        kind: "changes",
        seen: changed,
        done: end,
        body: {
          changes: JSON.parse(message.changes),
          start: Boolean(message.startSaveChanges),
          end,
          cut: message.deleteIndex ?? null,
          locks: Boolean(message.releaseLocks),
          sheet: message.excelAdditionalInfo ?? null,
          settled: message.unlock && end ? seq : null,
        },
      });
    },
    getLock: ({ block }) =>
      hq.tell("send", { kind: "lock", body: { blocks: block } }),
    unLockDocument({ isSave, unlock, deleteIndex, releaseLocks }) {
      if (unlock || releaseLocks || isCut(deleteIndex))
        hq.tell("send", {
          kind: "release",
          body: {
            cut: deleteIndex ?? null,
            locks: Boolean(releaseLocks),
            settled: unlock ? seq : null,
          },
        });
      if (!isSave) return;
      hq.tell("doneWriting");
      isCutting = isCut(deleteIndex);
      if (!isCutting) letGo();
    },
    unSaveLock() {
      hq.tell("doneWriting");
      letGo();
    },
    cursor: ({ cursor }) => onCursor(cursor),
    getMessages: () => say({ type: "message", messages: [] }),
  };

  return {
    /** Call for every entry of the list, in order. */
    entry(entry) {
      seq = entry.seq;
      const member = members.get(entry.clientId);
      if (entry.kind === "join" || member) take[entry.kind]?.(entry, member);
      watch.look();
    },
    cursor({ clientId, at }) {
      const member = members.get(clientId);
      if (member && at)
        say({
          type: "cursor",
          messages: [
            {
              cursor: at,
              time: Date.now(),
              user: editorUserId(member),
              useridoriginal: plainUserId(member),
            },
          ],
        });
    },

    /** Resolves when what is in the list cannot be taken back by someone who thinks
        they are alone. Only for a tab that will edit. */
    async settle(patienceMs) {
      const isSettled = () => !members.isWaitingFor(me);
      if (await watch.until(isSettled, patienceMs)) return;
      hq.tell("send", { kind: "release", body: { begins: true } });
      if (!(await watch.until(isSettled, 60_000)))
        throw new Error("HQ cannot be reached");
    },

    /** What the editor starts with, besides the base. */
    changes: () => changes.slice(),
    participants,
    /** The editor has those now and hears the rest as it comes. */
    attach(send) {
      toEditor = send;
      const taken = locks.all();
      if (Object.keys(taken).length) say({ type: "getLock", locks: taken });
      // Somebody came while this tab was loading. It starts out together with them.
      if (
        self().mayCut &&
        members.all().some((m) => m.canEdit && m.clientId !== me)
      )
        hq.tell("send", { kind: "release", body: { settled: seq } });
    },
    fromEditor: (message) => hear[message.type]?.(message),

    members: members.all,
    self,
    /** The newest entry the editor was told about, and how many changes that makes. */
    seq: () => seq,
    count: () => changes.length,
    isSending: () => sending > 0,
    /** For commands, which take locks the way the editor does. Without this it only
        finds out after five seconds that somebody else was first. */
    whenRefused(listener) {
      onRefused = listener;
    },
  };
}
