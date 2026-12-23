/**
 * Tells the browsers of everyone whom it concerns that something about a file changed.
 * They ask for it again, because what they may see of it differs.
 *
 * When a folder goes to the trash or is deleted, so does what is in it. Someone who was
 * only named on a file in there cannot see the folder. They hear of their own file
 * instead, and never of the folder. They used to hear nothing, and the file stayed in
 * their list until something else changed.
 *
 * @param recheck shuts out people who may no longer see what they have open
 * @param rowsChanged tells who has a database open that its rows are different
 */
export const createAnnounce =
  ({ lookup, broadcast, recheck, rowsChanged }) =>
  /**
   * @param tree the change may also concern what is in the file, or who sees it
   * @param before gives the id of what each person could see of it until now, or null,
   *   so that it disappears for them
   * @param within the ids of what it is in, and was in until now, when its name, its
   *   place or its people changed
   */
  async (fileId, { tree = false, before, within = [] } = {}) => {
    const [file, ...parents] = await lookup.withParents(fileId);
    const files =
      file && tree
        ? [
            file,
            ...(await lookup.withContents(fileId)).filter(
              (f) => f.id !== fileId,
            ),
          ]
        : [file].filter(Boolean);
    const access = await lookup.accessTo([...files, ...parents]);
    const seen = access.firstSeen(files.map((f) => f.id));
    const theirs = (userId) => seen(userId) ?? before?.(userId) ?? null;
    broadcast(
      "file_changed",
      (userId) => ({ fileId: theirs(userId), tree }),
      theirs,
    );
    if (tree) await recheck();
    for (const id of new Set(within.filter(Boolean)))
      await rowsChanged(id, { atOnce: tree });
  };
