import { createChanges } from "./agent/changes.mjs";
import { createFileChats } from "./agent/chat.mjs";
import { createRelated } from "./agent/related.mjs";
import { fileAgentTools } from "./agent/tools.mjs";
import { createBrain } from "./brain.mjs";
import { createComments } from "./comments.mjs";
import { createContent } from "./content.mjs";
import { createDatabases } from "./database/index.mjs";
import { createFilesForMods } from "./forMods.mjs";
import { createHistory } from "./history.mjs";
import { createLeaving } from "./leaving.mjs";
import { createLinks } from "./links.mjs";
import { createLive } from "./live.mjs";
import { createLookup } from "./lookup.mjs";
import { createNotices } from "./notices.mjs";
import { createPlaying } from "./playing.mjs";
import { createPages } from "./pages.mjs";
import { createPresence } from "./presence.mjs";
import { createSearch } from "./search.mjs";
import { createTree } from "./tree.mjs";
import { createVersions } from "./versions.mjs";

const SWEEP_MS = 5 * 60_000;

/**
 * Files: HQ's own Drive and Notion.
 *
 * @param admins async, gives a function that tells whether a person is an admin.
 *   Admins may do everything with every file. It gets the change it is asked in, if
 *   any, to read through that
 * @param git writes and deletes company brain documents
 * @param complete asks a model, for the chat beside a file
 * @param personaOf who a chosen agent is, or throws when this person may not use it
 */
export function createFiles({
  db,
  blobs,
  broadcast,
  admins,
  git,
  complete,
  personaOf,
}) {
  const now = () => new Date().toISOString();
  const lookup = createLookup({ db, admins });
  const presence = createPresence({
    broadcast,
    onGone: (fileId, clientId) =>
      void live
        .left(fileId, clientId)
        .catch((err) => console.error("[files]", err.message)),
  });
  const live = createLive({ db, blobs, lookup, presence });

  /**
   * Tells the browsers of everyone who can see a file that something about it
   * changed. They ask for it again, because what they may see of it differs.
   *
   * @param tree the change may also concern what is in the file, or who sees it
   * @param before who could see it until now, so that it disappears for them
   * @param within the ids of what it is in, and was in until now, when its name, its
   *   place or its people changed
   */
  const announce = async (
    fileId,
    { tree = false, before, within = [] } = {},
  ) => {
    const parents = await lookup.withParents(fileId);
    const access = parents.length ? await lookup.accessTo(parents) : null;
    const canSee = access ? access.canSee(fileId) : () => false;
    broadcast(
      "file_changed",
      { fileId, tree },
      (userId) => canSee(userId) || Boolean(before?.(userId)),
    );
    if (tree) await presence.recheck(lookup);
    for (const id of new Set(within.filter(Boolean)))
      await databases.rowsChanged(id, { atOnce: tree });
  };

  const versions = createVersions({ db, blobs });
  /** For what changed outside Files, or was left waiting: by a server that died, by the
      old one that goes on for some minutes after this one started, or by an error. */
  const catchUp = async () => {
    await pages.recover();
    // Before anyone opens Files. After the release that brings it, the first person used
    // to wait until every document of the brain was a page: 24 seconds for 1,200.
    await brain.adopt();
    await brain.takeOver();
    await brain.settle();
    await brain.recover();
  };
  // The brain writes pages, and pages save to the brain.
  const late = {};
  const brain = createBrain({ db, lookup, ...git, late });
  const search = createSearch({ db, lookup });
  const notices = createNotices({ db, broadcast, now, lookup });
  const links = createLinks({ db, lookup, notices });
  const tree = createTree({
    db,
    lookup,
    announce,
    versions,
    brain,
    live,
    notices,
    now,
  });
  const pages = createPages({
    db,
    lookup,
    versions,
    tree,
    search,
    links,
    brain,
    presence,
    announce,
    now,
  });
  late.pages = pages;
  const content = createContent({
    db,
    blobs,
    lookup,
    versions,
    tree,
    pages,
    live,
    search,
    announce,
  });

  const databases = createDatabases({
    db,
    lookup,
    versions,
    brain,
    live,
    notices,
    search,
    links,
    presence,
    pages,
    content,
    announce,
    now,
  });

  const chats = createFileChats({
    db,
    lookup,
    tree,
    pages,
    content,
    search,
    databases,
    changes: createChanges({ pages, content, versions, lookup, databases }),
    broadcast,
    complete,
    personaOf,
    now,
  });

  const playing = createPlaying({ lookup, versions, blobs });

  const timers = [];
  const failed = (err) => console.error("[files]", err.message);
  /** Reads every database, so nobody waits for it before HQ answers. */
  let searching = Promise.resolve();
  return {
    chats,
    related: createRelated({ db, lookup }),
    agentTools: fileAgentTools({
      tree,
      pages,
      content,
      search,
      lookup,
      databases,
    }),
    lookup,
    links,
    live,
    presence,
    versions,
    brain,
    search,
    tree,
    pages,
    content,
    databases,
    history: createHistory({ db, lookup, versions, databases }),
    comments: createComments({
      db,
      lookup,
      tellOpen: presence.tell,
      notices,
      now,
    }),
    notices,
    playing,
    /** Someone is no admin any more, or no longer in a brain: what they have open may
        not be theirs to see now. A change to a file itself comes by `announce`. */
    peopleChanged: () => presence.recheck(lookup),
    forgetPerson: createLeaving({
      db,
      lookup,
      presence,
      playing,
      chats,
      notices,
      settleBrain: () => brain.settle().catch(failed),
    }),
    forMods: createFilesForMods({
      db,
      lookup,
      tree,
      pages,
      content,
      databases,
      search,
    }),
    async start() {
      timers.push(
        setInterval(pages.sweep, SWEEP_MS),
        setInterval(() => catchUp().catch(failed), SWEEP_MS),
        setInterval(live.look, live.LOOK_MS),
      );
      for (const timer of timers) timer.unref?.();
      await catchUp().catch(failed);
      searching = databases.recover().catch(failed);
      await chats.start();
    },
    /** Saves what is waiting for a pause. */
    async stop() {
      for (const timer of timers) clearInterval(timer);
      await chats.idle();
      await live.stop();
      await pages.flush();
      await databases.flush();
      await searching;
      await brain.flush();
    },
  };
}
