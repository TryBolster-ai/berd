/**
 * What becomes of files when someone is removed from HQ.
 *
 * What they made stays for the company: their files, what they wrote in those of others,
 * the history of it and their comments, under their name as "Someone who left". Files
 * that only they could open are an admin's to see and to give to someone else.
 *
 * What was theirs alone goes: what they were let into, their favourites, their inbox, and
 * what they asked an agent about a file, which nobody else could ever read or delete.
 */
export const createLeaving =
  ({ db, lookup, presence, playing, chats, notices, settleBrain }) =>
  async (userId) => {
    presence.forgetPerson(userId);
    playing.forgetPerson(userId);
    await chats.forgetPerson(userId);
    await db.exec("DELETE FROM hq_file_members WHERE user_id = ?", [userId]);
    await db.exec("DELETE FROM hq_file_marks WHERE user_id = ?", [userId]);
    const waiting = await db.queryAll(
      "SELECT * FROM hq_file_notices WHERE user_id = ? AND kind = 'request' AND read_at IS NULL",
      [userId],
    );
    await notices.forgetPerson(userId);
    // Someone still waits to be let into these. Whoever decides now is asked instead, but
    // nobody a second time. Where all admins decide, all of them were asked, and they
    // used to get it again, also after they had turned it down.
    for (const { file_id, from_id, detail_json } of waiting) {
      const parents = await lookup.withParents(file_id);
      if (parents.length === 0) continue;
      const asked = await db.queryAll(
        "SELECT user_id FROM hq_file_notices WHERE file_id = ? AND from_id = ? AND kind = 'request'",
        [file_id, from_id],
      );
      const deciders = await lookup.decidersOf(
        parents[0],
        await lookup.accessTo(parents),
      );
      await notices.send(
        from_id,
        file_id,
        deciders.filter((id) => !asked.some((r) => r.user_id === id)),
        "request",
        JSON.parse(detail_json),
      );
    }
    // A page may have been kept out of the company brain only because of them.
    await settleBrain();
  };
