import {
  fitsSearch,
  hasWords,
  isEmptySearch,
  nameScore,
  plain,
  readSearch,
  searchName,
} from "../shared/search/query.mjs";

const MAX_TEXT = 500_000;
const AROUND = 90;

const like = (word) => `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** The part of a term that a database can look for. SQLite only knows the small
    letters of plain English, and a phrase may be split over two lines. */
const lookFor = (term) =>
  term.split(/[^\u0021-\u007f]+/).sort((a, b) => b.length - a.length)[0];

/** A picture or file in the text of a page. Lists never show those by themselves. */
const isInPage = (f) =>
  Boolean(f.props_json?.includes("inPage")) &&
  Boolean(JSON.parse(f.props_json).inPage);

/** Finds files by the words in their name and in them. */
export function createSearch({ db, lookup }) {
  const snippet = (body, terms) => {
    const lower = plain(body);
    // As long as `lower`, so that a place in one is the same place in the other.
    const text = body.normalize("NFC").replace(/\s+/g, " ");
    const at = terms.map((t) => lower.indexOf(t)).find((i) => i >= 0);
    if (at === undefined) return "";
    const start = Math.max(0, at - AROUND);
    const cut = text.slice(start, at + AROUND * 2).trim();
    return `${start > 0 ? "…" : ""}${cut}${at + AROUND * 2 < text.length ? "…" : ""}`;
  };

  /**
   * What is in the files that have one of the words, by file. Someone who types
   * "cafe" finds "Café" in names but not in contents, which are saved with accents.
   */
  const bodiesWith = async (query) => {
    const typed = readSearch(query, (t) => t.toLowerCase());
    const wanted = [...typed.terms, ...typed.without].map(lookFor);
    if (wanted.length === 0) return new Map();
    const where = wanted.every(Boolean)
      ? `WHERE ${wanted.map(() => "LOWER(body) LIKE ? ESCAPE '\\'").join(" OR ")}`
      : "";
    const rows = await db.queryAll(
      `SELECT file_id, body FROM hq_file_text ${where}`,
      where ? wanted.map(like) : [],
    );
    return new Map(rows.map((r) => [r.file_id, r.body]));
  };

  /** Files this person finds in their own lists, so not the trash and not what
      they see only as an admin. */
  const mine = async (userId) => {
    const { files, access } = await lookup.all();
    const byId = new Map(files.map((f) => [f.id, f]));
    const inTrash = (f, seen = new Set()) =>
      Boolean(f) &&
      !seen.has(f.id) &&
      (Boolean(f.trashed_at) || inTrash(byId.get(f.parent_id), seen.add(f.id)));
    return files.filter(
      (f) =>
        access.canSee(f.id)(userId) &&
        !access.onlyAsAdmin(userId, f.id) &&
        !inTrash(f),
    );
  };

  return {
    index: (fileId, text) =>
      db.exec(
        `INSERT INTO hq_file_text (file_id, body) VALUES (?, ?)
         ON CONFLICT(file_id) DO UPDATE SET body = excluded.body`,
        // Postgres cannot store a zero character.
        [
          fileId,
          String(text ?? "")
            .replaceAll("\0", "")
            .slice(0, MAX_TEXT),
        ],
      ),

    text: async (fileId) =>
      (
        await db.queryOne("SELECT body FROM hq_file_text WHERE file_id = ?", [
          fileId,
        ])
      )?.body ?? "",

    /**
     * Files that fit a search as people type it, see shared/search/query.mjs.
     * Those with the words in their name come first, then the ones changed last.
     */
    async find(userId, query, { limit = 50 } = {}) {
      const search = readSearch(query);
      if (isEmptySearch(search)) return [];
      const people = search.owners.length
        ? await db.queryAll("SELECT id, name, handle FROM users")
        : [];
      const starred = new Set(
        search.starred
          ? (
              await db.queryAll(
                "SELECT file_id FROM hq_file_marks WHERE user_id = ? AND starred_at IS NOT NULL",
                [userId],
              )
            ).map((m) => m.file_id)
          : [],
      );
      const bodies = await bodiesWith(query);
      const all = await mine(userId);
      // What is in a page's pictures and files counts as text of the page, which is
      // where people see them. They used to be found themselves, and as no list has
      // them, nothing showed.
      const texts = new Map(
        all.map((f) => [f.id, [bodies.get(f.id) ?? ""].filter(Boolean)]),
      );
      for (const f of all.filter(isInPage))
        texts.get(f.parent_id)?.push(searchName(f), ...(texts.get(f.id) ?? []));
      const textOf = (f) => texts.get(f.id).join(" ");
      const hits = [];
      for (const f of all) {
        if (isInPage(f)) continue;
        const about = {
          kind: f.kind,
          ext: f.ext,
          ownerId: f.owner_id,
          updatedAt: f.updated_at,
          starred: starred.has(f.id),
        };
        if (!fitsSearch(search, about, { me: userId, people })) continue;
        const name = searchName(f);
        if (hasWords(search, name, plain(textOf(f)))) hits.push(f);
      }
      const score = new Map(
        hits.map((f) => [f.id, nameScore(search, searchName(f))]),
      );
      return hits
        .sort(
          (a, b) =>
            score.get(b.id) - score.get(a.id) ||
            b.updated_at.localeCompare(a.updated_at),
        )
        .slice(0, limit)
        .map((f) => ({
          fileId: f.id,
          title: f.title,
          kind: f.kind,
          snippet: snippet(textOf(f), search.terms),
        }));
    },
  };
}
