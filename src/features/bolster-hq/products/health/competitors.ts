import { webAddress } from "../../apps/webAddress";
import type { CompetitorAnswer, Competitors } from "../types";

/* The comparison with competitors, as numbers and as something people can edit. */

type Rows = Competitors["rows"];

export const NOT_SURE: CompetitorAnswer = {
  answer: "not_sure",
  url: "",
  note: "",
};

/** "We have 6, 2 on the way and 1 missing." Counted from the rows, so that it is never
    about another table than the one under it. */
export function standing(rows: Rows) {
  const ours = (answer: CompetitorAnswer["answer"]) =>
    rows.filter((r) => r.ours.answer === answer).length;
  const unsure = ours("not_sure");
  return `Best in class means yes to all ${rows.length}. We have ${ours("yes")}, ${ours("coming")} on the way and ${ours("no")} missing.${unsure ? ` We are not sure about ${unsure}.` : ""}`;
}

/** What at least one competitor has and we do not, the most common first. */
export const gapsOf = ({ names, rows }: Competitors) =>
  rows
    .filter((r) => r.ours.answer === "no")
    .map((r) => ({
      name: r.name,
      have: names.filter((n) => r.theirs[n]?.answer === "yes"),
    }))
    .filter((gap) => gap.have.length > 0)
    .sort((a, b) => b.have.length - a.have.length);

export type Draft = Pick<Competitors, "names" | "rows">;

export function addCompetitor({ names, rows }: Draft, name: string): Draft {
  return {
    names: [...names, name],
    rows: rows.map((r) => ({
      ...r,
      theirs: { ...r.theirs, [name]: NOT_SURE },
    })),
  };
}

export function removeCompetitor({ names, rows }: Draft, name: string): Draft {
  return {
    names: names.filter((n) => n !== name),
    rows: rows.map(({ theirs: { [name]: _gone, ...theirs }, ...r }) => ({
      ...r,
      theirs,
    })),
  };
}

export const addRow = ({ names, rows }: Draft): Draft => ({
  names,
  rows: [
    ...rows,
    {
      name: "",
      ours: NOT_SURE,
      theirs: Object.fromEntries(names.map((n) => [n, NOT_SURE])),
    },
  ],
});

/** What the server keeps. It leaves out the rest without a word. */
export const MOST_COMPETITORS = 6;
export const MOST_ROWS = 15;

/** What keeps a table from being saved, or "" when nothing does. An answer about a
    competitor has to name the page it was read on, or the server makes it "Not sure".
    What we have ourselves needs no page. */
export function problemWith({ names, rows }: Draft): string {
  if (rows.some((r) => !r.name.trim())) return "Every row needs a name";
  if (new Set(rows.map((r) => r.name.trim())).size < rows.length)
    return "Two rows have the same name";
  const unproven = rows.find((r) =>
    names.some((n) => {
      const { answer, url } = r.theirs[n] ?? NOT_SURE;
      return answer !== "not_sure" && !webAddress(url);
    }),
  );
  return unproven
    ? `Give each competitor's answer in "${unproven.name}" the page it was read on, or set it to Not sure`
    : "";
}
