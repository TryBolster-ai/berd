import { nameScore, readSearch } from "@hq-shared/search/query.mjs";
import { describe, expect, it } from "vitest";
import { findNames, joinResults, markParts } from "../drive/useSearch";
import { byId, fileWith, ids } from "./driveFiles";

const people = [
  { id: "ben", name: "Ben Okafor", handle: "@ben" },
  { id: "ana", name: "Ana Torres", handle: "@ana" },
];
const files = byId(
  fileWith({ id: "budget", title: "Budget", kind: "sheet", ext: "xlsx" }),
  fileWith({ id: "old", title: "Old budget", ownerId: "ana" }),
  fileWith({ id: "gone", title: "Budget 2019", trashed: true }),
  fileWith({ id: "secret", title: "Budget of Cleo", onlyAsAdmin: true }),
  fileWith({ id: "cafe", title: "Café", starredAt: "2026-12-01" }),
);
const find = (text: string) =>
  ids(findNames(files, readSearch(text), { me: "ben", people }));
const hit = (fileId: string) => ({
  fileId,
  title: "",
  kind: "page" as const,
  snippet: "",
});

describe("finding files by name", () => {
  it("leaves out the trash and what only an admin sees", () => {
    expect(find("budget")).toEqual(["budget", "old"]);
  });

  it("narrows down by kind, person and star", () => {
    expect(find("type:spreadsheet budget")).toEqual(["budget"]);
    expect(find("owner:torres")).toEqual(["old"]);
    expect(find("owner:me type:page")).toEqual(["cafe"]);
    expect(find("is:starred cafe")).toEqual(["cafe"]);
  });

  it("puts the name that was typed before names that only have the words", () => {
    const score = (name: string) => nameScore(readSearch("plan 4"), name);
    const best = ["plan 4", "plan 40", "my plan 4", "4 plans", "4 explanation"];
    const scores = best.map(score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expect(score("plan 4")).toBeGreaterThan(score("plan 40"));
  });
});

describe("adding what the server found", () => {
  it("puts it behind the names, without files that are not in the list", () => {
    const joined = joinResults(
      [files.budget],
      [hit("cafe"), hit("budget"), hit("not-mine")],
      readSearch("budget"),
      files,
    );
    expect(ids(joined)).toEqual(["budget", "cafe"]);
  });

  it("believes only the server when a word must not be in it", () => {
    const search = readSearch("budget -draft");
    expect(
      ids(joinResults([files.budget], [hit("old")], search, files)),
    ).toEqual(["old"]);
  });
});

describe("marking words", () => {
  const marked = (text: string, words: string[]) =>
    markParts(text, words)
      .map((p) => (p.hit ? `[${p.text}]` : p.text))
      .join("");
  it("ignores capitals and accents and keeps the text as it was", () => {
    expect(marked("Café au CAFE", ["cafe"])).toBe("[Café] au [CAFE]");
    expect(marked("Budget", ["bud", "budget"])).toBe("[Budget]");
    expect(marked("Nothing", ["x"])).toBe("Nothing");
  });
});
