import {
  type FileSearch,
  fitsSearch,
  hasWords,
  isEmptySearch,
  nameScore,
  plain,
  readSearch,
  searchName,
} from "@hq-shared/search/query.mjs";
import { useEffect, useMemo, useState } from "react";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { errorMessage } from "../../workflows/fields";
import { fileApi } from "../api";
import type { FileHit, HqFile } from "../types";
import { useFiles } from "../useFiles";
import { type Files, isListed } from "./tree";

/** After the last key. Names are there at once, so nobody waits for this. */
const PAUSE_MS = 180;
const MOST_NAMES = 200;

type People = readonly { id: string; name: string; handle: string }[];

/** Files with the words in their name, the best first. */
export function findNames(
  files: Files,
  search: FileSearch,
  who: { me: string; people: People },
): HqFile[] {
  const score = new Map<HqFile, number>();
  for (const file of Object.values(files)) {
    const about = { ...file, starred: Boolean(file.starredAt) };
    if (!isListed(files, file) || !fitsSearch(search, about, who)) continue;
    const name = searchName(file);
    if (hasWords(search, name)) score.set(file, nameScore(search, name));
  }
  return [...score.keys()]
    .sort(
      (a, b) =>
        (score.get(b) ?? 0) - (score.get(a) ?? 0) ||
        b.updatedAt.localeCompare(a.updatedAt),
    )
    .slice(0, MOST_NAMES);
}

/**
 * Puts what the server found behind the names that were there already, so that
 * nothing moves away from under the pointer.
 *
 * Only the server knows whether a file with the right name has a word in it that
 * the person wants to leave out. So with a minus, its answer is the whole answer.
 */
export function joinResults(
  names: HqFile[],
  hits: FileHit[] | null,
  search: FileSearch,
  files: Files,
): HqFile[] {
  if (!hits) return names;
  const found = hits.flatMap((h) => files[h.fileId] ?? []);
  if (search.without.length) return found;
  const had = new Set(names.map((f) => f.id));
  return [...names, ...found.filter((f) => !had.has(f.id))];
}

/** The words to mark in what was found. */
export const wordsOf = (search: FileSearch) => [
  ...search.terms,
  ...search.title,
];

/** Cuts text into pieces with and without the words, whatever their accents and
    capitals. */
export function markParts(
  text: string,
  words: string[],
): { text: string; hit: boolean; at: number }[] {
  const letters = [...text];
  const lower = letters.map((c) => plain(c)[0] ?? c).join("");
  const parts: { text: string; hit: boolean; at: number }[] = [];
  let at = 0;
  const cut = (to: number, hit: boolean) => {
    if (to > at) parts.push({ text: letters.slice(at, to).join(""), hit, at });
    at = to;
  };
  // Letters outside the usual ones take two places, and then nothing is marked.
  if (lower.length === letters.length)
    for (;;) {
      const next = words
        .map((w) => ({ w, i: lower.indexOf(w, at) }))
        .filter(({ w, i }) => w && i >= 0)
        .sort((a, b) => a.i - b.i || b.w.length - a.w.length)[0];
      if (!next) break;
      cut(next.i, false);
      cut(next.i + next.w.length, true);
    }
  cut(letters.length, false);
  return parts;
}

export interface SearchResults {
  files: HqFile[];
  /** The part of the content that has the words, by file. */
  snippets: ReadonlyMap<string, string>;
  words: string[];
  /** Contents are still being looked through. */
  searching: boolean;
  problem: string | null;
}

/** Everything that fits what someone types: names at once, contents a moment
    later. Null while there is nothing to look for. */
export function useSearch(query: string): SearchResults | null {
  const files = useFiles((s) => s.files);
  const me = useBolsterHqStore((s) => s.currentUserId);
  const people = useBolsterHqStore((s) => s.people);
  const [answer, setAnswer] = useState<{
    query: string;
    hits: FileHit[];
    problem: string | null;
  } | null>(null);
  const search = useMemo(() => readSearch(query), [query]);
  const empty = isEmptySearch(search);

  useEffect(() => {
    if (empty) {
      setAnswer(null);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      fileApi.search(query).then(
        (hits) => current && setAnswer({ query, hits, problem: null }),
        (err) =>
          current && setAnswer({ query, hits: [], problem: errorMessage(err) }),
      );
    }, PAUSE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, empty]);

  return useMemo(() => {
    if (empty) return null;
    // Someone who types on only narrows it down, so the last answer stays until
    // the next one and the list does not jump.
    const hits =
      answer && !answer.problem && query.startsWith(answer.query)
        ? answer.hits
        : null;
    return {
      files: joinResults(
        findNames(files, search, { me, people }),
        hits,
        search,
        files,
      ),
      snippets: new Map((hits ?? []).map((h) => [h.fileId, h.snippet])),
      words: wordsOf(search),
      searching: answer?.query !== query,
      problem: answer?.query === query ? answer.problem : null,
    };
  }, [answer, empty, files, me, people, query, search]);
}
