import { isTemplate } from "../templates/marker.mjs";

const MIN_LETTERS = 4;
const MAX_WORDS = 12;
const SHOWN = 5;
const AROUND = 200;

/* Say nothing about what a question is about. */
const COMMON = new Set(
  "about after again also anyone been before being both could does doing done each every from give have having here into just know like make many more most much need only other over please said same should some such tell than that their them then there these they thing this those through today tomorrow very want were what when where which while will with would write your yours".split(
    " ",
  ),
);

/**
 * Files that a question may be about, for an agent to start from. Unlike search, not
 * every word has to be in them, as people write to agents in sentences.
 *
 * Only files that everyone in HQ can open. An answer is posted where others read it: in
 * a channel, or in the chat with an agent, which everyone who may use that agent can
 * open. An agent of a workflow answers for whoever made the workflow, whoever wrote the
 * message. It used to get the private files of the person it answers for.
 *
 * Company brain documents are left out, because agents get those already, and so are
 * templates, which say nothing yet.
 */
export function createRelated({ db, lookup }) {
  return async (userId, question) => {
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
      const seen = await lookup.open(userId, r.id).catch(() => null);
      if (!seen || seen.trashed || !seen.access.audience(r.id).everyone)
        continue;
      if (seen.parents.some(isTemplate)) continue;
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
}
