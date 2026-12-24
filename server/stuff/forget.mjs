/**
 * Forgets where things were put in "Stuff", once they are deleted for good. Called from
 * the change that deletes them.
 *
 * An id can come back: a new channel can have the name of an old one, and a folder that
 * is in the company's brain has the same id again when something is written to it. What was
 * left would then show to whoever may open the new one, with the names of folders that
 * people made while the old one was private.
 *
 * What was in a folder of Files goes back to where it comes from, and the folders that
 * were made in it are gone with it. What people put in a section stays there.
 *
 * @param ids such as "channel:bugs"
 */
export function forgetPlaces(tx, ids) {
  const list = ids.map(() => "?").join(",");
  // UNION and not UNION ALL, so that a loop in the data ends.
  return tx.exec(
    `WITH RECURSIVE gone AS (
       SELECT id FROM stuff_places WHERE id IN (${list}) OR parent_id IN (${list})
       UNION
       SELECT p.id FROM stuff_places p JOIN gone g ON p.parent_id = g.id
       WHERE g.id LIKE 'folder:%'
     ) DELETE FROM stuff_places WHERE id IN (SELECT id FROM gone)`,
    [...ids, ...ids],
  );
}
