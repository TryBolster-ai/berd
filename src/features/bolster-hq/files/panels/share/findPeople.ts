import type { HqPerson } from "../../../types";

const wordsOf = (p: HqPerson) =>
  [p.name, p.handle.slice(1), p.email ?? ""].map((w) => w.toLowerCase());

/** People by a part of their name, those it starts with first. */
export function findPeople(people: HqPerson[], query: string): HqPerson[] {
  const q = query.trim().toLowerCase().replace(/^@/, "");
  const rank = (p: HqPerson) => {
    const words = wordsOf(p);
    if (words.some((w) => w.startsWith(q))) return 0;
    if (
      p.name
        .toLowerCase()
        .split(/\s+/)
        .some((w) => w.startsWith(q))
    )
      return 1;
    return words.some((w) => w.includes(q)) ? 2 : 3;
  };
  return people
    .filter((p) => rank(p) < 3)
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** The people in a pasted list of names or addresses, and what was not a person. */
export function readPeople(people: HqPerson[], text: string) {
  const ids: string[] = [];
  const rest: string[] = [];
  for (const part of text.split(/[,;\n\t]+/)) {
    // "Ben Okafor <ben@example.com>", as mail programs write it.
    const names = [part.replace(/<.*>/, ""), /<(.+)>/.exec(part)?.[1] ?? ""]
      .map((n) => n.trim().toLowerCase().replace(/^@/, ""))
      .filter(Boolean);
    const person = people.find(
      (p) => !ids.includes(p.id) && wordsOf(p).some((w) => names.includes(w)),
    );
    if (person) ids.push(person.id);
    else if (part.trim()) rest.push(part.trim());
  }
  return { ids, rest: rest.join(", ") };
}
