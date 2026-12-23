import { ProductError } from "./errors.mjs";
import { holdsKey, isSecret, offLimits } from "./offLimits.mjs";
import { textsOf } from "./texts.mjs";

const MOST_CHARS = 60_000;
const MOST_LINES = 900;
const MOST_NAMES = 300;
/** A file larger than this is made by a program or is data, and neither helps. */
const MOST_BYTES = 1_000_000;
/** What one search looks through. */
const MOST_SEARCHED = 2_500;
const MOST_SEARCHED_BYTES = 200_000;
const MOST_FOUND = 40;
const NOT_CODE =
  /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|cargo\.lock)$|\.(png|jpe?g|gif|webp|avif|ico|svg|pdf|zip|gz|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|map|snap|min\.(js|css))$/i;

const plain = (path) =>
  String(path ?? "")
    .trim()
    .replace(/^\.?\/+|\/+$/g, "");

/** File lists of the last few commits read. One is megabytes for a large repo, and
    every question about a product needs it. */
const trees = new Map();
async function treeOf(github, sha) {
  const key = `${github.repo}@${sha}`;
  if (!trees.has(key)) {
    trees.set(key, await github.tree(sha));
    if (trees.size > 6) trees.delete(trees.keys().next().value);
  }
  return trees.get(key);
}

/**
 * One commit of a repo to read from, and changes to it that exist only here until they
 * are sent as a commit. Nothing is ever copied to the server's disk or run on it.
 */
export async function openCode({ github, sha, folders = [] }) {
  const { tree: treeInfo } = await github.commitInfo(sha);
  const { tree, truncated } = await treeOf(github, treeInfo.sha);
  const files = new Map(
    tree.filter((e) => e.type === "blob").map((e) => [e.path, e]),
  );
  const read = new Map();
  /** path -> the text it has now */
  const changed = new Map();

  async function original(path) {
    if (!read.has(path)) read.set(path, await github.blob(files.get(path).sha));
    return read.get(path);
  }

  async function textOf(path) {
    if (isSecret(path))
      throw new ProductError(
        `${path} holds passwords or keys, so it stays shut`,
      );
    if (changed.has(path)) return changed.get(path);
    const file = files.get(path);
    if (!file) throw new ProductError(`There is no file ${path}`);
    if (file.size > MOST_BYTES)
      throw new ProductError(`${path} is too large to read`);
    const content = await original(path);
    if (content.includes("\0")) throw new ProductError(`${path} is not text`);
    if (holdsKey(content))
      throw new ProductError(`${path} has a key in it, so it stays shut`);
    return content;
  }

  /** How a change to a path is refused, before it is made and again before it goes. */
  function mayChange(path) {
    const why = offLimits(path, { isNew: !files.has(path) });
    if (why)
      throw new ProductError(
        `${path} is off limits for product managers. ${why}`,
        403,
      );
  }

  async function searchHere(wanted, readable, within) {
    const texts = await textsOf(
      github,
      readable.map((f) => f.sha),
    );
    const now = new Map(readable.map((f) => [f.path, texts.get(f.sha) ?? ""]));
    for (const [path, text] of changed) if (within(path)) now.set(path, text);
    return [...now].flatMap(([path, text]) => {
      if (!text.toLowerCase().includes(wanted) || holdsKey(text)) return [];
      const lines = text
        .split("\n")
        .flatMap((line, i) =>
          line.toLowerCase().includes(wanted)
            ? [`    ${i + 1}: ${line.trim().slice(0, 200)}`]
            : [],
        );
      return [
        [
          path,
          ...lines.slice(0, 4),
          ...(lines.length > 4 ? [`    …${lines.length - 4} more`] : []),
        ].join("\n"),
      ];
    });
  }

  async function searchOnGitHub(wanted) {
    const hint =
      'There is too much code here to look through all of it. Name a folder for an exact answer: <search path="src/schedule">words</search>';
    try {
      const { items } = await github.search(`"${wanted.replaceAll('"', "")}"`);
      return [
        hint,
        ...items
          .map(({ path }) => path)
          .filter((path) => files.has(path) && !isSecret(path)),
      ];
    } catch {
      // It allows ten searches a minute, and some tokens none.
      return [hint];
    }
  }

  return {
    /** All of a file, or null when there is none. Never shown to a model as it is. */
    whole: async (path) => (files.has(path) ? original(path) : null),
    modeOf: (path) => files.get(path)?.mode ?? "100644",

    repo: github.repo,
    sha,
    treeSha: treeInfo.sha,
    folders,

    async read(wanted, { from, to } = {}) {
      const path = plain(wanted);
      const lines = (await textOf(path)).split("\n");
      const first = Math.max(1, Number(from) || 1);
      const last = Math.min(
        lines.length,
        Number(to) || lines.length,
        first + MOST_LINES - 1,
      );
      const shown = lines
        .slice(first - 1, last)
        .join("\n")
        .slice(0, MOST_CHARS);
      const whole = first === 1 && last === lines.length;
      return `${path}${whole ? "" : `, lines ${first} to ${last} of ${lines.length}`}\n${shown}`;
    },

    /** Folders and files directly in a folder. */
    list(wanted) {
      const path = plain(wanted);
      const start = path ? `${path}/` : "";
      const names = new Set();
      for (const name of [...files.keys(), ...changed.keys()])
        if (name.startsWith(start)) {
          const [next, ...deeper] = name.slice(start.length).split("/");
          names.add(deeper.length ? `${next}/` : next);
        }
      if (!names.size) throw new ProductError(`There is no folder ${path}`);
      const sorted = [...names].sort();
      const more = sorted.length - MOST_NAMES;
      return [
        `${path || "The top folder"} of ${github.repo}`,
        ...sorted.slice(0, MOST_NAMES),
        ...(more > 0 ? [`…and ${more} more`] : []),
        ...(truncated
          ? ["This repo is so large that some files are not listed"]
          : []),
      ].join("\n");
    },

    /**
     * Where words are used, in this commit and with what was changed here. It looks
     * through the folders of the product, or the one in `path`. A repo with more code
     * than can be read at once is left to GitHub's own search, which is less exact.
     */
    async search(words, { path: wantedPath } = {}) {
      const wanted = words.trim().toLowerCase().slice(0, 200);
      if (!wanted) throw new ProductError("Say what to search for");
      const starts = (wantedPath ? [plain(wantedPath)] : folders).filter(
        Boolean,
      );
      const within = (path) =>
        !starts.length ||
        starts.some((s) => path === s || path.startsWith(`${s}/`));
      const inNames = [...files.keys()].filter((path) =>
        path.toLowerCase().includes(wanted),
      );
      const readable = [...files.values()].filter(
        (f) =>
          within(f.path) &&
          f.size <= MOST_SEARCHED_BYTES &&
          !NOT_CODE.test(f.path) &&
          !isSecret(f.path),
      );
      const inside =
        readable.length > MOST_SEARCHED
          ? await searchOnGitHub(wanted)
          : await searchHere(wanted, readable, within);
      return [
        `"${wanted}" in ${starts.join(", ") || github.repo}`,
        "In file names of the whole repo:",
        ...(inNames.length ? inNames.slice(0, 40) : ["nothing"]),
        "Inside files:",
        ...(inside.length ? inside.slice(0, MOST_FOUND) : ["nothing"]),
        ...(inside.length > MOST_FOUND
          ? [`…and ${inside.length - MOST_FOUND} more files`]
          : []),
      ].join("\n");
    },

    /** Replaces one piece of a file. It has to be there exactly once, because a guess
        about which one was meant would break something else. */
    async edit(wanted, find, replace) {
      const path = plain(wanted);
      mayChange(path);
      const current = await textOf(path);
      if (!find) throw new ProductError(`Say what to find in ${path}`);
      const count = current.split(find).length - 1;
      if (count !== 1)
        throw new ProductError(
          count
            ? `That text is in ${path} ${count} times. Add lines around it until it is there once`
            : `That text is not in ${path}. Read the file and copy it exactly`,
        );
      // A function, or "$&" in the new text would be filled in.
      changed.set(
        path,
        current.replace(find, () => replace),
      );
    },

    create(wanted, content) {
      const path = plain(wanted);
      if (!path) throw new ProductError("Say what to call the file");
      if (files.has(path) || changed.has(path))
        throw new ProductError(`${path} exists. Change it with <edit>`);
      mayChange(path);
      changed.set(path, content.endsWith("\n") ? content : `${content}\n`);
    },

    /** Everything that is different from the commit. */
    async changes() {
      const all = [];
      for (const [path, after] of changed) {
        const isNew = !files.has(path);
        const before = isNew ? "" : await original(path);
        if (after !== before)
          all.push({
            path,
            before,
            after,
            isNew,
            mode: files.get(path)?.mode ?? "100644",
          });
      }
      for (const { path } of all) mayChange(path);
      return all;
    },
  };
}
