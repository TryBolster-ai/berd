import { atLeast } from "./access.mjs";
import { FileError } from "./errors.mjs";
import { createLiveLists, isSaved } from "./liveLists.mjs";
import { createLiveSaving } from "./liveSaving.mjs";

/* How long a tab keeps its turn to write without a word. Whoever's computer goes to sleep
   or loses its connection in the middle never says that it is done, and until then
   nobody else's changes get in. That used to take 30 seconds.

   It cannot simply be short. One part of a large change can be on its way for a minute on
   a slow connection, and HQ sees nothing of it before all of it is there. So a tab says
   every two seconds that it is still at it, see writingTurn.ts, and this only has to be
   long enough for some of that to come late or not at all.

   Somebody who comes back later than this may still go on, unless another tab has taken
   the turn since. */
const WRITING_MS = 8_000;
/* The first editor to arrive turns the file into the form everyone edits. */
const OPENING_MS = 60_000;

/* The list of a file that nobody has open is kept for a day. Somebody whose connection
   was lost, or whose computer slept over night, comes back to it and goes on, instead
   of finding what they typed last in a copy. */
const KEEP_MS = 24 * 60 * 60_000;
const LOOK_MS = 15_000;
const SENT_BY_TABS = new Set(["changes", "lock", "release"]);
const MEDIA_NAME = /^[\w-][\w.-]{0,119}$/;

/**
 * Several people in one office file at the same moment.
 *
 * The office editors send what someone types as small changes, in a form only they
 * understand. HQ keeps these in one list, in the same order for everyone, on top of
 * the file as it was when the first person opened it. The list is in the database, so
 * neither a crash nor a deploy loses a letter.
 *
 * Only an editor in a browser can write a real file again. So HQ asks one of the open
 * ones to do that after each pause, and saves the result in the history. Some time after
 * everyone has left, and when the next one comes, the list is thrown away.
 *
 * What someone who may only look sends is never used, and they are never asked to
 * write the file.
 */
export function createLive({
  db,
  blobs,
  lookup,
  presence,
  clock = Date.now,
  pauseMs,
  longestMs,
}) {
  const lists = createLiveLists({ db, blobs, presence, clock });
  const { inOrder, load, add } = lists;
  const saving = createLiveSaving({ db, lists, clock, pauseMs, longestMs });

  const isBusy = (s, clientId, at = clock()) =>
    s.writer && s.writer.clientId !== clientId && s.writer.until > at;

  /** Nobody has the file open, and it has everything that is in the list. */
  const isUnused = (s) => s.members.size === 0 && isSaved(s);

  const leave = async (s, clientId) => {
    const member = s.members.get(clientId);
    if (!member) return;
    await add(s, { kind: "leave", clientId, userId: member.userId });
    if (s.opening?.clientId === clientId) s.opening = null;
    // The rest of what it was writing counts for nobody now, so nobody has to wait for it.
    if (s.writer?.clientId === clientId) s.writer = null;
    // It was asked for the file, and will not answer now.
    if (s.saving?.clientId === clientId) saving.ask(s);
  };

  /** Closes it for tabs that closed without a word. */
  const leaveForThem = async (
    s,
    isHere = (clientId) => presence.has(s.fileId, clientId),
  ) => {
    for (const clientId of [...s.members.keys()])
      if (!isHere(clientId)) await leave(s, clientId);
  };

  /** The session a tab is in, which it has to name: after the file was replaced, its
      changes belong to something that no longer exists. */
  const session = async (fileId, id) => {
    const s = await load(fileId);
    if (!s || s.id !== id)
      throw new FileError("This file was replaced. Open it again", 410);
    return s;
  };
  const memberOf = (s, clientId, userId) => {
    const member = s.members.get(clientId);
    if (member?.userId !== userId)
      throw new FileError("This tab has to join again", 409);
    return member;
  };

  const writersNow = (s, userId, { clientId, seq }) => {
    memberOf(s, clientId, userId);
    if (!Number.isInteger(seq) || seq > s.seq)
      throw new FileError("That is not in the list");
    return saving.writersOf(s, seq);
  };

  const live = {
    /**
     * A tab opens the file, or comes back after its connection was lost.
     *
     * @param after the last entry it has of `session`
     * @returns `base` says where the file to start from comes from: "ready" to load it,
     *   "make" when this tab has to make it, "wait" when another one is, and "alone"
     *   for someone who may only look while nobody edits. They read the file by
     *   itself, because everyone else would go on with whatever they made. `saved` is
     *   the newest entry that the stored file has. The live event says so too.
     */
    async open(userId, id, { clientId, session: known, after = 0 }) {
      const tab = String(clientId ?? "").slice(0, 80);
      if (!tab) throw new FileError("The browser did not say which tab it is");
      const { file, role, trashed } = await lookup.open(userId, id);
      const canEdit = !trashed && atLeast(role, "editor");
      return inOrder(file.id, async () => {
        let s = await load(file.id);
        if (s) {
          // This one is no longer counted when it starts from nothing, as after a
          // reload.
          await leaveForThem(s, (other) =>
            other === tab ? known === s.id : presence.has(file.id, other),
          );
          if (isUnused(s) && known !== s.id) {
            await lists.drop(s);
            s = null;
          }
        }
        s ??= await lists.start(file);
        presence.expect(userId, file.id, tab);
        const member = s.members.get(tab);
        if (member && member.userId !== userId)
          throw new FileError("That tab belongs to someone else", 403);
        if (member?.canEdit !== canEdit) {
          // A tab that starts from nothing gets a number nobody had. The editors build
          // the names of new things from it, and two with one name would mix them up.
          const index =
            (known === s.id && s.numbers.get(tab)) ||
            Math.max(0, ...s.numbers.values()) + 1;
          await add(s, {
            kind: "join",
            clientId: tab,
            userId,
            body: { index, canEdit },
          });
        }
        let base = s.base ? "ready" : canEdit ? "wait" : "alone";
        if (base === "wait") {
          const busy =
            s.opening &&
            s.opening.clientId !== tab &&
            s.opening.until > clock();
          if (!busy) {
            s.opening = { clientId: tab, until: clock() + OPENING_MS };
            base = "make";
          }
        }
        // Left behind by someone whose computer or connection stopped.
        saving.soon(s);
        return {
          session: s.id,
          base,
          canEdit,
          index: s.numbers.get(tab),
          saved: s.saved,
          entries: await lists.entries(
            file.id,
            known === s.id ? Number(after) : 0,
          ),
        };
      });
    },

    /** What everyone starts from. The first one counts, as the changes only fit the
        very same bytes.
        @returns whether it is this one */
    async putBase(userId, id, { session: known }, buffer) {
      const { file } = await lookup.open(userId, id, "editor");
      return inOrder(file.id, async () => {
        const s = await session(file.id, known);
        if (s.base) return { taken: false };
        if (buffer.length === 0) throw new FileError("There is nothing in it");
        const blob = await blobs.putBlob({
          filename: "base",
          contentBuffer: buffer,
          mimeType: "application/octet-stream",
          category: "file",
          uploadedBy: userId,
          metadata: {},
        });
        await db.exec(
          "UPDATE hq_live_sessions SET base_blob = ? WHERE file_id = ?",
          [blob.id, file.id],
        );
        s.base = blob.id;
        s.opening = null;
        lists.tell(s, { base: "ready" });
        return { taken: true };
      });
    },
    async readBase(userId, id, { session: known }) {
      const { file } = await lookup.open(userId, id);
      const s = await session(file.id, known);
      const blob = s.base && (await blobs.getBlob(s.base));
      if (!blob) throw new FileError("It is not ready yet", 409);
      return blob.data;
    },

    /** Pictures put in since the file was opened. They are in the file itself once it
        is written. */
    async putMedia(userId, id, { session: known, name }, buffer) {
      if (!MEDIA_NAME.test(name ?? "")) throw new FileError("Bad name");
      const { file } = await lookup.open(userId, id, "editor");
      return inOrder(file.id, async () => {
        await session(file.id, known);
        const had = await db.queryOne(
          "SELECT blob_id FROM hq_live_media WHERE file_id = ? AND name = ?",
          [file.id, name],
        );
        if (had) return;
        const blob = await blobs.putBlob({
          filename: name,
          contentBuffer: buffer,
          mimeType: "application/octet-stream",
          category: "file",
          uploadedBy: userId,
          metadata: {},
        });
        await db.exec(
          "INSERT INTO hq_live_media (file_id, name, blob_id) VALUES (?, ?, ?)",
          [file.id, name, blob.id],
        );
      });
    },
    async readMedia(userId, id, { session: known, name }) {
      const { file } = await lookup.open(userId, id);
      await session(file.id, known);
      const row = await db.queryOne(
        "SELECT blob_id FROM hq_live_media WHERE file_id = ? AND name = ?",
        [file.id, String(name ?? "")],
      );
      const blob = row && (await blobs.getBlob(row.blob_id));
      if (!blob) throw new FileError("That picture is not there", 404);
      return blob.data;
    },

    /**
     * Whether this tab may write now. One writes at a time, and only with everything
     * the others wrote on its screen, because a change says where it goes by counting
     * from there.
     *
     * @param seen the newest entry with changes that the tab has
     */
    async mayWrite(userId, id, { clientId, session: known, seen }) {
      // While the database does not answer, what the writer says waits here as well. Its
      // silence only counts up to when this tab asked.
      const asked = clock();
      const { file } = await lookup.open(userId, id, "editor");
      return inOrder(file.id, async () => {
        const s = await session(file.id, known);
        memberOf(s, clientId, userId);
        if (isBusy(s, clientId, asked) || seen !== s.changed)
          return { granted: false };
        s.writer = { clientId, until: clock() + WRITING_MS };
        return { granted: true };
      });
    },
    /** A tab that has its turn is still at it. This never gives anybody a turn: it can
        arrive after the last part, and then everybody would wait for nothing. */
    async stillWriting(userId, id, { clientId, session: known }) {
      const { file } = await lookup.open(userId, id, "editor");
      return inOrder(file.id, async () => {
        const s = await session(file.id, known);
        memberOf(s, clientId, userId);
        if (s.writer?.clientId === clientId)
          s.writer.until = clock() + WRITING_MS;
      });
    },
    async doneWriting(userId, id, { clientId, session: known }) {
      const { file } = await lookup.open(userId, id, "editor");
      return inOrder(file.id, async () => {
        const s = await session(file.id, known);
        memberOf(s, clientId, userId);
        if (s.writer?.clientId === clientId) s.writer = null;
      });
    },

    /**
     * Adds something to the list.
     *
     * @param n counts what this tab sent. After a lost connection it sends the last
     *   one again, without knowing whether it arrived.
     * @param seen for changes: the newest ones of others that they count from
     * @param done nothing more is coming, so the next one may write
     */
    async send(
      userId,
      id,
      { clientId, session: known, n, kind, seen, done, body },
    ) {
      if (!SENT_BY_TABS.has(kind) || !Number.isInteger(n))
        throw new FileError("That is not something to send");
      const { file } = await lookup.open(userId, id, "editor");
      return inOrder(file.id, async () => {
        const s = await session(file.id, known);
        memberOf(s, clientId, userId);
        if (n <= (s.heard.get(clientId) ?? 0)) return { seq: s.seq };
        if (kind === "changes") {
          const others = [...s.changedBy].some(
            ([tab, seq]) => tab !== clientId && !(seq <= seen),
          );
          // It took too long and someone else went on. Its counting is off now.
          if (others || isBusy(s, clientId))
            throw new FileError("This file was changed. Open it again", 410);
          s.writer = done ? null : { clientId, until: clock() + WRITING_MS };
        }
        const { seq } = await add(s, { kind, clientId, userId, n, body });
        if (kind === "changes") saving.soon(s);
        return { seq };
      });
    },

    /** Who wrote what is in a file that includes everything up to `seq`, or null when
        all of that is saved already. */
    async writersOf(userId, id, at) {
      const { file } = await lookup.open(userId, id, "editor");
      return writersNow(await session(file.id, at.session), userId, at);
    },

    /**
     * Puts the whole file in place that one of the tabs wrote.
     *
     * Two can be on their way at the same time, when the first tab took so long that
     * another one was asked. The older one used to be stored over the newer one, and
     * what was typed in between was gone. So was a file that somebody replaced in that
     * moment. Now the list is asked once more, and nothing else happens to it meanwhile.
     *
     * @param put stores the file. It gets who wrote what is new in it, and is not
     *   called when there is nothing new.
     */
    save: (userId, fileId, at, put) =>
      inOrder(fileId, async () => {
        const s = await session(fileId, at.session);
        const writers = writersNow(s, userId, at);
        if (!writers) return null;
        const done = await put(writers);
        await saving.done(s, at.seq);
        return done;
      }),
    /** See liveSaving.mjs. */
    settle: saving.settle,

    /** Something else takes the place of the file, or it is gone. Open tabs load it
        again.
        @param put stores the new one. When it throws, everything stays as it was. */
    replace: (fileId, put = async () => {}) =>
      inOrder(fileId, async () => {
        const done = await put();
        const s = await load(fileId);
        if (s) {
          lists.tell(s, { over: true });
          await lists.drop(s);
        }
        return done;
      }),

    /** A tab closed the file, may no longer see it, or did not say anything for long. */
    left: (fileId, clientId) =>
      inOrder(fileId, async () => {
        const s = lists.all().find((one) => one.fileId === fileId);
        if (s) await leave(s, clientId);
      }),

    /** Finds tabs that are gone without a word, whose places nobody else can edit, and
        lists that nobody comes back to. */
    async look() {
      try {
        for (const s of lists.all())
          await inOrder(s.fileId, async () => {
            if (lists.has(s)) await leaveForThem(s);
          });
        for (const fileId of await lists.quietSince(clock() - KEEP_MS))
          await inOrder(fileId, async () => {
            const s = await load(fileId);
            if (s && isUnused(s)) await lists.drop(s);
          });
      } catch (err) {
        console.error("[files]", err.message);
      }
    },
    LOOK_MS,

    async stop() {
      for (const s of lists.all()) clearTimeout(s.timer);
      await lists.idle();
    },
  };
  return live;
}
