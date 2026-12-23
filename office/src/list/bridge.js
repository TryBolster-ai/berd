import { createLocks } from "./locks.js";
import { createMembers } from "./members.js";
import { createParts } from "./parts.js";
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
  const parts = createParts();
  /** Everything anyone changed since the base, in the editor's own form. */
  const changes = [];
  /** The newest entry that was taken in, and the newest with changes. */
  let seq = 0;
  let changed = 0;
  /** While the editor has its turn: the newest entry with changes that what it sends
      counts from. It may first have to load a picture that somebody else put in, and then
      another tab can have taken the turn and added something. */
  let countedFrom = null;
  /** Sends the editor a message from its server. There from when on it hears about
      everything by itself. */
  let toEditor = null;
  let lost = false;
  /** How many changes of ours are on their way to the list. */
  let sending = 0;
  const watch = createWatch();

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

  /** How many changes stay when somebody sends more, which can take back some that are in
      the list. Spreadsheets ask for the same twice when somebody comes in that moment, and
      then nothing is left to do.
      @returns null when they may not do that any more */
  const kept = (member, cut) => {
    if (!isCut(cut) || cut >= changes.length) return changes.length;
    return member.mayCut ? cut : null;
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
      parts.leave(member.clientId);
      release(member, at);
      members.leave(member.clientId);
      sayWhoIsThere(false);
    },
    lock({ at, body }, member) {
      const user = editorUserId(member);
      const owner = locks.take(user, body.blocks, at);
      // The editor waits until it hears something about the first one it asked for.
      if (owner && member.clientId === me)
        locks.refuse(body.blocks[0], owner, at);
      say({ type: "getLock", locks: locks.all() });
    },
    release({ at, body }, member) {
      if (body.locks) release(member, at);
      if (body.settled) members.settle(member.clientId, body.settled);
      if (body.begins) members.begin(member.clientId);
    },
    changes(entry, member) {
      const { at, body } = entry;
      changed = entry.seq;
      const isMine = member.clientId === me && toEditor;
      if (isMine) sending--;
      const all = parts.add(member.clientId, body);
      const start = all && kept(member, all.cut);
      if (start === null) return isMine && behind();
      // The editor does not wait for an answer to this one, but it has to hear how many
      // changes there are now. With the old number it may never write again.
      const isAnswer = isMine && !body.unasked;
      const index = body.start && !isCut(body.cut) ? start : NOTHING;
      if (!body.end) {
        if (isAnswer)
          say({
            type: "savePartChanges",
            changesIndex: index,
            syncChangesIndex: start + all.changes.length,
          });
        return;
      }
      const user = editorUserId(member);
      const time = Math.floor(at / 1000) * 1000;
      const added = all.changes.map((change) => ({
        docid: "file",
        change: JSON.stringify(change),
        time,
        user,
        useridoriginal: plainUserId(member),
      }));
      changes.length = start;
      for (const one of added) changes.push(one);
      const total = changes.length;
      const released = body.locks ? locks.release(user, at) : [];
      if (body.settled) members.settle(member.clientId, body.settled);
      if (!isAnswer)
        return say({
          type: "saveChanges",
          changes: added,
          changesIndex: total,
          syncChangesIndex: total,
          endSaveChanges: true,
          locks: released,
          excelAdditionalInfo: body.sheet ?? undefined,
        });
      say({ type: "unSaveLock", index, time, syncChangesIndex: total });
    },
  };

  const letGo = () => {
    countedFrom = null;
    say({
      type: "unSaveLock",
      index: NOTHING,
      time: NOTHING,
      syncChangesIndex: changes.length,
    });
  };

  const sendChanges = (body) => {
    sending++;
    const seen = countedFrom ?? changed;
    if (body.end) countedFrom = null;
    hq.tell("send", { kind: "changes", seen, done: body.end, body });
  };

  // The editor tells its server something. What is not here needs no answer.
  const hear = {
    async isSaveLock({ syncChangesIndex = 0 }) {
      const from = changed;
      const isCurrent =
        syncChangesIndex === changes.length && self()?.canEdit && !lost;
      // Refused, it asks again by itself.
      const granted =
        isCurrent &&
        (await hq.ask("mayWrite", from).catch(() => false)) &&
        // The answer took so long that the turn is somebody else's by now.
        changed === from;
      countedFrom = granted ? from : null;
      say({ type: "saveLock", saveLock: !granted });
    },
    saveChanges(message) {
      // Sent again after a minute without an answer. HQ still has the first one.
      if (message.reSave) return;
      const end = Boolean(message.endSaveChanges);
      sendChanges({
        changes: JSON.parse(message.changes),
        start: Boolean(message.startSaveChanges),
        end,
        cut: message.deleteIndex ?? null,
        locks: Boolean(message.releaseLocks),
        sheet: message.excelAdditionalInfo ?? null,
        settled: message.unlock && end ? seq : null,
      });
    },
    getLock: ({ block }) =>
      hq.tell("send", { kind: "lock", body: { blocks: block } }),
    /** With a `deleteIndex` somebody comes just when the person here, who was alone, has
        taken back something that is in the list. That changes the file, so it goes the
        way of changes: HQ only has the file written again after those. */
    unLockDocument({ isSave, unlock, deleteIndex, releaseLocks }) {
      const locks = Boolean(releaseLocks);
      const settled = unlock ? seq : null;
      if (isCut(deleteIndex))
        sendChanges({
          changes: [],
          start: true,
          end: true,
          cut: deleteIndex,
          locks,
          sheet: null,
          settled,
          unasked: true,
        });
      else if (unlock || locks)
        hq.tell("send", { kind: "release", body: { locks, settled } });
      if (!isSave) return;
      hq.tell("doneWriting");
      letGo();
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
      try {
        if (entry.kind === "join" || member) take[entry.kind]?.(entry, member);
      } catch (err) {
        // Nothing an editor sends. The list keeps it, so it would keep everybody out of
        // the file. Now it counts for nothing, and all go on.
        console.error("[office]", err);
      }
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
    /** Whether something of ours is not in the list. It never will be once this tab is
        behind: a part of it may have come, and counts for nobody. */
    isSending: () => sending > 0 || lost,
  };
}
