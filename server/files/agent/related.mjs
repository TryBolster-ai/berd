import { isTemplate } from "../templates/marker.mjs";

const MIN_LETTERS = 4;
const MAX_WORDS = 12;
const SHOWN = 5;
const AROUND = 200;
/** Of a file that an agent opens. */
const MAX_READ = 40_000;

/* Say nothing about what a question is about. */
const COMMON = new Set(
  "about after again also anyone been before being both could does doing done each every from give have having here into just know like make many more most much need only other over please said same should some such tell than that their them then there these they thing this those through today tomorrow very want were what when where which while will with would write your yours".split(
    " ",
  ),
);

/**
 * Files for an agent to answer from.
 *
 * Only files that everyone who reads the answer can open. `readers` are their ids, see
 * readersOfAnswer in brains/forAnswer.mjs. Without them that is everyone in HQ:
 * most answers are posted where others read them, and an agent of a workflow answers for
 * whoever made the workflow, whoever wrote the message. It used to get the private files
 * of the person it answers for.
 *
 * What someone sees only because they are an admin does not count as theirs.
 *
 * Company brain documents are left out, because agents get those already, and so are
 * templates, which say nothing yet.
 */
export function createRelated({ db, lookup }) {
  /** The file, or null when one of the readers could not open it. */
  const openFor = async (readers, userId, id) => {
    const seen = await lookup.open(userId, id).catch(() => null);
    if (!seen || seen.trashed || seen.file.brain_path) return null;
    if (seen.parents.some(isTemplate)) return null;
    const { access } = seen;
    const isOpen =
      access.audience(id).everyone ||
      readers?.every((r) => access.canSee(id)(r) && !access.onlyAsAdmin(r, id));
    return isOpen ? seen.file : null;
  };

  /** What a file says, up to a length, by an id that `find` gave. Null when it is not
      for everyone who reads the answer. */
  const read = async (userId, id, readers = null) => {
    const file = await openFor(readers, userId, id);
    if (!file) return null;
    const row = await db.queryOne(
      "SELECT body FROM hq_file_text WHERE file_id = ?",
      [file.id],
    );
    const body = row?.body ?? "";
    return {
      title: file.title,
      text: body.slice(0, MAX_READ),
      cutOff: body.length > MAX_READ,
    };
  };

  /** Those that a question may be about. Unlike search, not every word has to be in
      them, as people write to agents in sentences. */
  const find = async (userId, question, readers = null) => {
    const words = [
      ...new Set(
        String(question ?? "")
          .toLowerCase()
          .match(/[\p{L}\p{N}]+/gu) ?? [],
      ),
    ]
      .filter((w) => w.length >= MIN_LETTERS && !COMMON.has(w))
      .slice(0, MAX_WORDS);
    if (words.length === 0) return [];
    const has = words
      .map(
        () => "(LOWER(f.title) LIKE ? OR LOWER(COALESCE(t.body, '')) LIKE ?)",
      )
      .join(" OR ");
    const rows = await db.queryAll(
      `SELECT f.id, f.title, t.body FROM hq_files f
       LEFT JOIN hq_file_text t ON t.file_id = f.id
       WHERE f.trashed_at IS NULL AND f.brain_path IS NULL AND (${has})`,
      words.flatMap((w) => [`%${w}%`, `%${w}%`]),
    );
    const score = (r) => {
      const title = r.title.toLowerCase();
      const body = (r.body ?? "").toLowerCase();
      return words.reduce(
        (n, w) => n + (title.includes(w) ? 3 : 0) + (body.includes(w) ? 1 : 0),
        0,
      );
    };
    const best = rows
      .map((r) => ({ ...r, score: score(r) }))
      // One word in passing says little when the question has several.
      .filter((r) => r.score >= Math.min(2, words.length))
      .sort((a, b) => b.score - a.score);
    const out = [];
    for (const r of best) {
      if (out.length === SHOWN) break;
      if (!(await openFor(readers, userId, r.id))) continue;
      const body = r.body ?? "";
      const at = Math.max(
        0,
        Math.min(
          ...words
            .map((w) => body.toLowerCase().indexOf(w))
            .map((i) => (i < 0 ? body.length : i)),
        ) - AROUND,
      );
      out.push({
        fileId: r.id,
        title: r.title,
        snippet: body
          .slice(at, at + AROUND * 3)
          .replace(/\s+/g, " ")
          .trim(),
      });
    }
    return out;
  };

  return { find, read };
}
