import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { errorMessage } from "../../workflows/fields";
import { byName } from "../drive/tree";
import { companyTemplates } from "../drive/places";
import { type HqFile, titleOf } from "../types";
import { useFiles } from "../useFiles";
import { templateApi } from "./api";
import type { ReadyTemplate } from "./types";

const useReady = create<{
  list: ReadyTemplate[] | null;
  problem: string | null;
}>(() => ({ list: null, problem: null }));

/** They only change with a new HQ, so they are asked for once. */
let isAsked = false;
const load = () => {
  if (isAsked) return;
  isAsked = true;
  templateApi.ready().then(
    (list) => useReady.setState({ list, problem: null }),
    (err) => {
      isAsked = false;
      useReady.setState({ problem: errorMessage(err) });
    },
  );
};

/** Every word is somewhere in it, however short. */
const has = (text: string, words: string[]) => {
  const all = text.toLowerCase();
  return words.every((w) => all.includes(w));
};

export interface Templates {
  /** The company's own, by name. */
  own: HqFile[];
  /** Those that come with HQ. Null while they are on their way. */
  ready: ReadyTemplate[] | null;
  /** Why those did not arrive. */
  problem: string | null;
}

/** What someone can start from.
    @param query words to look for in the names and in what they are for
    @param onlyPages for filling a page, which cannot turn into a database */
export function useTemplates({
  query = "",
  onlyPages = false,
}: {
  query?: string;
  onlyPages?: boolean;
} = {}): Templates {
  const files = useFiles((s) => s.files);
  const { list, problem } = useReady();
  useEffect(load, []);
  return useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const fits = (kind: string, text: string) =>
      (!onlyPages || kind === "page") && has(text, words);
    return {
      own: companyTemplates(files)
        .filter((f) => fits(f.kind, titleOf(f)))
        .sort(byName),
      ready: list?.filter((t) => fits(t.kind, `${t.title} ${t.about}`)) ?? null,
      problem,
    };
  }, [files, list, problem, query, onlyPages]);
}
