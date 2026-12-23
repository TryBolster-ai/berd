import { describe, expect, it } from "vitest";
import {
  type Above,
  foldersAbove,
  membersOf,
  reasonOf,
  settingOf,
  undoOf,
} from "../panels/share/audience";
import { findPeople, readPeople } from "../panels/share/findPeople";
import { changeWords } from "../panels/share/words";
import type { FilePeople, FileRole, HqFile } from "../types";
import type { HqPerson } from "../../types";

const file = (id: string, change: Partial<HqFile> = {}) =>
  ({
    id,
    title: id,
    parentId: null,
    access: null,
    accessFrom: null,
    everyone: null,
    ownerId: "ana",
    brain: null,
    ...change,
  }) as HqFile;
const audience = (people: Record<string, FileRole>) =>
  ({
    access: null,
    everyone: null,
    from: "",
    people: Object.entries(people).map(([personId, role]) => ({
      personId,
      role,
    })),
  }) as FilePeople;
const same = (id: string) => id;

const top = file("Company", { access: "private", ownerId: "ben" });
const folder = file("Finance", { parentId: "Company" });
const budget = file("Budget", { parentId: "Finance" });
const files = { Company: top, Finance: folder, Budget: budget };
const above: Above[] = [
  {
    file: folder,
    audience: audience({
      ana: "owner",
      ben: "owner",
      cleo: "viewer",
      dev: "editor",
    }),
  },
  { file: top, audience: audience({ ben: "owner", cleo: "viewer" }) },
];
const members = (people: Record<string, FileRole>) =>
  membersOf(budget, audience(people), above, same);

describe("who can use a file and why", () => {
  it("looks up to the folder that has people of its own", () => {
    expect(foldersAbove(budget, files).map((f) => f.id)).toEqual([
      "Finance",
      "Company",
    ]);
    // Its own setting ends that, and so does a folder they cannot see.
    expect(foldersAbove({ ...budget, access: "private" }, files)).toEqual([]);
    expect(foldersAbove(budget, { Budget: budget })).toEqual([]);
  });

  it("tells those added here from those the folder brings", () => {
    const list = members({
      ana: "owner",
      ben: "owner",
      cleo: "editor",
      dev: "editor",
      eva: "viewer",
    });
    expect(
      list.map((m) => [
        m.personId,
        m.own,
        m.inherited,
        reasonOf(m, budget, () => null),
      ]),
    ).toEqual([
      ["ana", null, "owner", null],
      ["ben", null, "owner", "Owns Company"],
      ["cleo", "editor", "viewer", null],
      ["dev", null, "editor", "From Finance"],
      ["eva", "viewer", null, null],
    ]);
  });

  it("says when a company brain brings them", () => {
    const [, cleo] = members({ ana: "owner", cleo: "viewer" });
    const brain = () => ({ name: "Handbook", memberIds: ["cleo"] });
    expect(reasonOf(cleo, budget, brain)).toBe(
      "From the company brain Handbook",
    );
  });
});

describe("the setting of a file", () => {
  it("is public at the top and the same as its folder inside one", () => {
    expect(settingOf(file("Plan"))).toBe("public");
    expect(settingOf(budget)).toBe("same");
    expect(settingOf(top)).toBe("private");
  });

  it("goes back to what it was", () => {
    const list = members({ ana: "owner", cleo: "editor", dev: "editor" });
    expect(undoOf({ access: "public" }, budget, list)).toEqual({
      access: null,
    });
    const people = { cleo: null, dev: null, eva: "viewer" as const };
    expect(undoOf({ people }, budget, list)).toEqual({
      people: { cleo: "editor", dev: null, eva: null },
    });
    const open = file("Plan", { access: "public", everyone: "viewer" });
    expect(undoOf({ access: "private" }, open, [])).toEqual({
      access: "public",
      everyone: "viewer",
    });
    // Someone else may have changed who it is for since.
    expect(undoOf({ people: { eva: "viewer" } }, open, [])).toEqual({
      people: { eva: null },
    });
  });

  it("is said in words", () => {
    const say = (change: Parameters<typeof changeWords>[0]) =>
      changeWords(change, budget, "Finance", same);
    expect(say({ access: null })).toBe("Same as Finance again");
    expect(say({ access: "public", everyone: "commenter" })).toBe(
      "Everyone in the company can comment on it",
    );
    expect(say({ people: { Cleo: "viewer", Dev: "viewer" } })).toBe(
      "Cleo and Dev can view it",
    );
    expect(say({ people: { Cleo: null } })).toBe("Cleo was taken off");
  });
});

describe("finding people", () => {
  const person = (name: string, handle: string) =>
    ({
      id: handle,
      name,
      handle: `@${handle}`,
      email: `${handle}@example.test`,
    }) as HqPerson;
  const people = [
    person("Dora Ben", "dora"),
    person("Ben Okafor", "ben"),
    person("Ruben Diaz", "rdiaz"),
    person("Cleo Marsh", "cleo"),
  ];

  it("puts names that start with it first", () => {
    expect(findPeople(people, "ben").map((p) => p.id)).toEqual([
      "ben",
      "dora",
      "rdiaz",
    ]);
    expect(findPeople(people, "@cl").map((p) => p.id)).toEqual(["cleo"]);
    expect(findPeople(people, "").length).toBe(4);
  });

  it("reads a pasted list and gives back what is nobody", () => {
    expect(
      readPeople(
        people,
        "Ben Okafor <ben@example.test>, cleo@example.test; @dora\nsomeone@else.test, ben@example.test",
      ),
    ).toEqual({
      ids: ["ben", "cleo", "dora"],
      rest: "someone@else.test, ben@example.test",
    });
  });
});
