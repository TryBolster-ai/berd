import { createChanges } from "./agent/changes.mjs";
import { createFileChats } from "./agent/chat.mjs";
import { createRelated } from "./agent/related.mjs";
import { fileAgentTools } from "./agent/tools.mjs";
import { createAnnounce } from "./announcing.mjs";
import { createBrain } from "./brain.mjs";
import { createComments } from "./comments.mjs";
import { createContent } from "./content.mjs";
import { createCopying } from "./copying.mjs";
import { createDatabases } from "./database/index.mjs";
import { createSteps } from "./database/steps.mjs";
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
import { createPreviews } from "./previews/index.mjs";
import { createPreviewStore } from "./previews/store.mjs";
import { createSearch } from "./search.mjs";
import { createTemplates } from "./templates/index.mjs";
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

  /** People may no longer see what they have open, or what an agent does for them. */
  const recheck = async () => {
    await presence.recheck(lookup);
    await chats.recheck();
  };
  const announce = createAnnounce({
    lookup,
    broadcast,
    recheck,
    rowsChanged: (...change) => databases.rowsChanged(...change),
  });

  const pictures = createPreviewStore({ db, blobs, now });
  const versions = createVersions({ db, blobs, previews: pictures });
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
  const steps = createSteps({ now });
  const tree = createTree({
    db,
    lookup,
    announce,
    versions,
    previews: pictures,
    brain,
    live,
    notices,
    steps,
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
    previews: pictures,
    tree,
    pages,
    live,
    search,
    announce,
  });
  const copying = createCopying({ lookup, tree, pages, content });
  const templates = createTemplates({
    db,
    lookup,
    copying,
    tree,
    pages,
    links,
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
    copying,
    announce,
    steps,
    now,
  });

  const changes = createChanges({
    pages,
    content,
    versions,
    lookup,
    databases,
    templates,
  });
  const chats = createFileChats({
    db,
    lookup,
    tree,
    pages,
    content,
    search,
    databases,
    changes,
    templates,
    broadcast,
    complete,
    personaOf,
    now,
  });

  const playing = createPlaying({ lookup, versions, blobs });
  const related = createRelated({ db, lookup });

  const timers = [];
  const failed = (err) => console.error("[files]", err.message);
  /** Reads every database, so nobody waits for it before HQ answers. */
  let searching = Promise.resolve();
  return {
    chats,
    changes,
    related: related.find,
    readForAnswer: related.read,
    agentTools: fileAgentTools({
      tree,
      pages,
      content,
      search,
      lookup,
      databases,
      templates,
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
    copying,
    templates,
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
    previews: createPreviews({
      db,
      blobs,
      lookup,
      versions,
      store: pictures,
      announce,
    }),
    /** Someone is no admin any more, or no longer in a brain: what they have open may
        not be theirs to see now. A change to a file itself comes by `announce`. */
    peopleChanged: recheck,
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
