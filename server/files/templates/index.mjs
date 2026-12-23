import { emptyPage, isEmptyPage, settle } from "../../shared/page/format.mjs";
import { FileError } from "../errors.mjs";
import { isPage } from "../kinds.mjs";
import { accessIn } from "../madeFrom.mjs";
import { fillParts, userNow } from "./fill.mjs";
import { isTemplate } from "./marker.mjs";
import { readyParts, readyTemplates } from "./ready.mjs";

const notThere = () =>
  new FileError("That template is not there any more", 404);

/** What a proposal would change is not part of what someone keeps. */
const asWritten = (part) => ({
  ...part,
  read: async () => {
    const { doc, ...rest } = await part.read();
    if (!doc) return rest;
    const settled = settle(doc, false);
    return { doc: settled.content.length ? settled : emptyPage() };
  },
});

/** Without the marker of a template. What new rows of a database start from keeps it. */
const unmarked = (part, parts) => {
  const isIn = parts.find((p) => p.id === part.parentId);
  if (!part.props?.template || isIn?.kind === "database") return part;
  const { template, ...props } = part.props;
  return { ...part, props };
};

/**
 * The parts with these settings for the first one, and nothing of where that file was:
 * what it said as the row of a database, or that it was a picture in a page.
 *
 * Only the whole is a template. A page in it that was one too used to stay one, also in
 * every file made from it, and was never filled in.
 */
const dressed = (parts, props) => {
  const [first, ...rest] = parts.map((part) => unmarked(part, parts));
  const { values, number, inPage, ...looks } = first.props ?? {};
  return [{ ...first, props: { ...looks, ...props } }, ...rest];
};

/**
 * Templates: pages and databases, with everything in them, that others are made from.
 *
 * There are those that come with HQ, see ready.mjs, and those of the company, which are
 * files with a marker, see marker.mjs. The rights of files hold for the latter, so a
 * public one is for everyone and a private one for those who may see it. What someone
 * makes from either is theirs and knows nothing of the template: changing or deleting
 * that later does nothing to it.
 */
export function createTemplates({ db, lookup, copying, tree, pages, links }) {
  /** The parts of a template, and the file it is, if it is one. */
  const open = async (userId, id) => {
    const ready = readyParts(id);
    if (ready) return { parts: ready, file: null };
    const { file, parents, trashed } = await lookup.open(userId, id);
    // What new rows start from is used by its database, which knows its columns.
    const isOfRows = parents[1]?.kind === "database";
    if (trashed || !isTemplate(file) || isOfRows) throw notThere();
    const parts = await copying.partsOf(userId, file.id);
    return { parts: parts.map(asWritten), file };
  };

  /** The template as it is for this person today. */
  const filled = async (userId, { parts }, today) =>
    fillParts(dressed(parts), await userNow(db, userId, today));

  return {
    /** Those that come with HQ, to choose from. The company's own are in the list of
        files. */
    ready: readyTemplates,

    /** All that this person can choose from, for an agent: `{ id, kind, title, about }`.
        Those of the company first, as they say how this company does it. */
    async all(userId) {
      const { files, access, inTrash } = await lookup.all();
      const databases = new Set(
        files.filter((f) => f.kind === "database").map((f) => f.id),
      );
      const own = files.filter(
        (f) =>
          isTemplate(f) &&
          !databases.has(f.parent_id) &&
          !inTrash(f) &&
          access.canSee(f.id)(userId) &&
          !access.onlyAsAdmin(userId, f.id),
      );
      return [...own, ...readyTemplates()].map(
        ({ id, kind, title, about = "" }) => ({ id, kind, title, about }),
      );
    },

    /**
     * Keeps a page or database as a template, with what is in it. It is a copy, because
     * the page goes on being used. For the people who could see the first one or fewer:
     * only for this person when that was private, and for everyone when it was public.
     * They can share it from there like any file.
     */
    async save(userId, id) {
      const { file } = await lookup.open(userId, id);
      if (!isPage(file.kind) && file.kind !== "database")
        throw new FileError("Only pages and databases can be templates");
      const parts = (await copying.partsOf(userId, id)).map(asWritten);
      return copying.make(userId, dressed(parts, { template: true }), {
        access: await accessIn(lookup, userId, file, null),
      });
    },

    /**
     * Makes a new file from a template.
     *
     * @param parentId what it goes in, which also says who it is for. When more people
     *   can see that than the template, the file is only for this person
     * @param access "private" to keep it to themselves at the top
     * @param title instead of the one the template has
     * @param today the day it is for the person, which the server cannot know
     */
    async use(userId, id, { parentId = null, access, title, today }) {
      const template = await open(userId, id);
      const [first, ...rest] = await filled(userId, template, today);
      const named = { ...first, title: title || first.title };
      const wide =
        template.file &&
        (await accessIn(lookup, userId, template.file, parentId));
      return copying.make(userId, [named, ...rest], {
        parentId,
        access: access ?? wide,
      });
    },

    /**
     * Fills a page that is still empty from a template, so that someone who made one
     * and then thinks of a template stays where they are. The page keeps its address,
     * its place, its people and a name it already has.
     *
     * Refused when there is something in it, also what someone else typed a moment ago.
     *
     * @returns the history entries `before` and `after` it, as `pages.replace`, and what
     *   else was `started` with it, for `takeBack`
     */
    async start(userId, pageId, { template: id, today }) {
      const { file: page } = await lookup.open(userId, pageId, "editor");
      const template = await open(userId, id);
      const [first] = template.parts;
      if (!isPage(page.kind) || !isPage(first.kind))
        throw new FileError("Only an empty page can start from a template");
      const check = (doc) => {
        if (!isEmptyPage(doc))
          throw new FileError("There is something in this page by now", 409);
      };
      check(await pages.json(page.id));
      const [top, ...rest] = await filled(userId, template, today);
      const ids = copying.idsFor(template.parts);
      ids.set(top.id, page.id);
      const { doc, props, icon, cover } = await copying.read(top, ids);
      const made = rest
        .filter((p) => p.parentId === top.id)
        .map((p) => ids.get(p.id));
      // First, so that everything the text shows is there.
      await copying.make(userId, rest, {}, { ids });
      // Whoever the template names was not mentioned by the person who uses it.
      await links.record(page.id, doc);
      const change = (now) => {
        check(now);
        return doc;
      };
      const done = await pages
        .replace(userId, page.id, change, { kind: "template" })
        .catch(async (err) => {
          // Nothing shows them now, and nobody asked for them.
          for (const childId of made) await tree.trash(userId, childId);
          throw err;
        });
      const looks = {
        ...(!page.title && { title: top.title }),
        ...(!page.icon && { icon }),
        ...(!page.cover && { cover }),
      };
      await tree.update(userId, page.id, {
        ...looks,
        props: { ...JSON.parse(page.props_json ?? "{}"), ...props },
      });
      return { ...done, started: { made, looks } };
    },

    /** Takes back what `start` did besides the text, unless someone changed it since:
        the name, icon and cover, and the files in the page, which go to the trash. */
    async takeBack(userId, pageId, { made, looks }) {
      const { file } = await lookup.open(userId, pageId, "editor");
      const same = Object.keys(looks).filter((k) => file[k] === looks[k]);
      await tree.update(
        userId,
        pageId,
        Object.fromEntries(same.map((k) => [k, k === "title" ? "" : null])),
      );
      for (const id of made) {
        const [child] = await lookup.withParents(id);
        if (child?.parent_id === pageId && !child.trashed_at)
          await tree.trash(userId, id);
      }
    },
  };
}
