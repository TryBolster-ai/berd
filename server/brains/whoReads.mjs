import { canUserAccessThread, isOpenThread } from "../auth/auth.mjs";
import { brainIdsForAnswer } from "../shared/brains/forAnswer.mjs";
import { COLLECTIONS, loadCollection } from "../workspace/collections.mjs";

const PARTS = ["people", "channels", "agents", "connectedRepos"];

/**
 * Who can read a conversation, and with that where something from it may be saved.
 *
 * Two answers that are the same mean that nothing changed about that. It is asked
 * before a model thinks and once more after it, because people join and leave and
 * brains open and close in the meantime.
 *
 * @returns `open` when everyone in HQ can read it, `readers` with those who can when it is
 *   not, as `{ id, name }`, and `brains` as `{ id, name, open, readers }`. No brains when
 *   nobody can read it any more: its channel is gone, or its person may no longer use
 *   the agent. Nothing may be saved then, as nobody could be told.
 */
export async function whoReads(db, threadKey) {
  const parts = await Promise.all(
    PARTS.map((name) => loadCollection(db, COLLECTIONS[name])),
  );
  const workspace = Object.fromEntries(
    PARTS.map((name, i) => [name, parts[i]]),
  );
  const open = isOpenThread(workspace, threadKey);
  const readers = workspace.people
    .filter((p) => canUserAccessThread(workspace, threadKey, p.id))
    .map(({ id, name }) => ({ id, name }));
  // Those that all of them may read, as for an agent's answer there. Nobody finds out
  // here about a brain that is closed to them.
  const ids =
    readers.length > 0
      ? brainIdsForAnswer(workspace, readers[0].id, threadKey)
      : [];
  return {
    open,
    readers: open ? [] : readers,
    brains: workspace.connectedRepos
      .filter((r) => ids.includes(r.id))
      .map((r) => describe(r, workspace.people)),
  };
}

/** A brain in words that tell a model who would read a note in it. */
const describe = ({ id, name, private: isPrivate, memberIds }, people) => ({
  id,
  name,
  open: !isPrivate,
  readers: isPrivate
    ? `only ${people
        .filter((p) => memberIds.includes(p.id))
        .map((p) => `${p.name} (${p.role})`)
        .join(", ")}`
    : "everyone in the company",
});
