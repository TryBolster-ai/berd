// @vitest-environment node
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { rewriteLinks, takeTitle } from "../import/links";
import { type Item, planImport } from "../import/plan";
import { readTable, withoutValues } from "../import/tables";
import { readZip, type ZipEntry } from "../import/zip";

const ID = (n: number) => String(n).repeat(32).slice(0, 32);
const entries = (...paths: string[]): ZipEntry[] =>
  paths.map((path) => ({
    path,
    size: 1,
    read: async () => new Blob([path]),
  }));
const tree = (items: Item[]) => {
  const where = (i: Item): string =>
    i.parent ? `${where(i.parent)} > ${i.title}` : i.title;
  return items.map((i) => `${i.kind}: ${where(i)}`).sort();
};

describe("reading a zip", () => {
  it("gives every file, packed or not", async () => {
    const long = "Hello ".repeat(400_000);
    const zip = zipSync({
      "a/Ünï.txt": strToU8(long),
      "b.txt": [strToU8("plain"), { level: 0 }],
      "empty.txt": strToU8(""),
    });
    const found = await readZip(new Blob([zip as Uint8Array<ArrayBuffer>]));
    expect(found.map((e) => e.path)).toEqual([
      "a/Ünï.txt",
      "b.txt",
      "empty.txt",
    ]);
    const [a, b, empty] = await Promise.all(
      found.map(async (e) => (await e.read()).text()),
    );
    expect(a === long).toBe(true);
    expect(b).toBe("plain");
    expect(empty).toBe("");
  });

  it("says so when it is something else", async () => {
    await expect(readZip(new Blob(["no zip at all"]))).rejects.toThrow(
      "not a zip",
    );
  });
});

describe("a Notion export", () => {
  const plan = planImport(
    entries(
      `Home ${ID(1)}.md`,
      `Home ${ID(1)}/Plan (old) ${ID(2)}.md`,
      `Home ${ID(1)}/Tasks ${ID(3)}.csv`,
      `Home ${ID(1)}/Tasks ${ID(3)}_all.csv`,
      `Home ${ID(1)}/Tasks ${ID(3)}/Paint ${ID(4)}.md`,
      `Home ${ID(1)}/Tasks ${ID(3)}/Paint/colour.png`,
      `Home ${ID(1)}/house.png`,
      "__MACOSX/Home.md",
    ),
  );

  it("puts pages in pages and rows in their database", () => {
    expect(plan.from).toBe("notion");
    expect(tree(plan.items)).toEqual([
      "database: Home > Tasks",
      "file: Home > Tasks > Paint > colour.png",
      "file: Home > house.png",
      "page: Home",
      "page: Home > Plan (old)",
      "page: Home > Tasks > Paint",
    ]);
    expect(plan.items.find((i) => i.kind === "database")?.entry?.path).toMatch(
      /_all\.csv$/,
    );
  });

  it("makes its links work in HQ", () => {
    const at = (title: string) =>
      plan.items.find((i) => i.title === title) as Item;
    const home = encodeURIComponent(`Home ${ID(1)}`);
    const { text, shown } = rewriteLinks(
      [
        `![house.png](${home}/house.png)`,
        `![Our house](${home}/house.png)`,
        `[Plan](${home}/Plan%20(old)%20${ID(2)}.md)`,
        `See [Plan](${home}/Plan%20(old)%20${ID(2)}.md) and [web](https://a.test/b).`,
        `[Tasks](${home}/Tasks%20${ID(3)}.csv)`,
        "`[x](y.md)`",
        "```",
        `[Plan](${home}/Plan%20(old)%20${ID(2)}.md)`,
        "```",
      ].join("\n"),
      (href) => plan.find(href, ""),
    );
    const plain = `[Plan](${home}/Plan%20(old)%20${ID(2)}.md)`;
    expect(text.split("\n")).toEqual([
      `![](hq-file:${at("house.png").key})`,
      `![Our house](hq-file:${at("house.png").key})`,
      `::page{id="${at("Plan (old)").key}"}`,
      `See [@Plan (old)](mention:file/${at("Plan (old)").key}) and [web](https://a.test/b).`,
      `::database{id="${at("Tasks").key}"}`,
      "`[x](y.md)`",
      "```",
      plain,
      "```",
    ]);
    expect([...shown]).toEqual([at("house.png")]);
  });

  it("finds what is in a folder without the id in its name", () => {
    const { items } = planImport(
      entries(`Home ${ID(1)}.md`, `Home/Sub ${ID(2)}.md`),
    );
    expect(tree(items)).toEqual(["page: Home", "page: Home > Sub"]);
  });
});

describe("a database from Notion", () => {
  const home = `Work ${ID(1)}`;
  const plan = planImport(
    entries(
      `${home}/Tasks ${ID(2)}_all.csv`,
      `${home}/Tasks ${ID(2)}/Paint the wall ${ID(3)}.md`,
      `${home}/Tasks ${ID(2)}/Paint the wall ${ID(4)}.md`,
      `${home}/Tasks ${ID(2)}/A long name that Notion cuts off af ${ID(5)}.md`,
      `${home}/Tasks ${ID(2)}/plan, new.pdf`,
      `${home}/People ${ID(6)}.csv`,
      `${home}/People ${ID(6)}/Ann ${ID(7)}.md`,
    ),
  );
  const at = (path: string) =>
    plan.items.find((i) => i.path.includes(path)) as Item;
  const tasks = at("Tasks");
  const csv = [
    "\ufeffName,Cost,Who,Plans,Due,Asked by,Who",
    `Paint the wall,"1,200",Ann (People%20${ID(6)}/Ann%20${ID(7)}.md),Tasks%20${ID(2)}/plan%2C%20new.pdf,"December 1, 2026",Bob (https://www.notion.so/Bob-${ID(8)}?pvs=21),x`,
    `"A long name that Notion cuts off after some time",30,,,,,`,
    `Paint the wall,5,Ann (https://www.notion.so/Ann-${ID(7)}?pvs=21),,"December 3, 2026",,`,
    `,7,,,,,`,
    `Only here,,,,,,y`,
  ].join("\n");
  const table = readTable(csv, {
    pages: plan.items.filter((i) => i.parent === tasks && i.kind === "page"),
    find: (href) => plan.find(href, home),
  });

  it("finds out what each column is", () => {
    expect(table.props.columns.map((c) => [c.name, c.type])).toEqual([
      ["Name", "title"],
      ["Cost", "number"],
      ["Due", "date"],
      ["Asked by", "text"],
      ["Who", "text"],
    ]);
    const [, cost, due, asked, who] = table.props.columns;
    expect(table.rows[0].row.values).toEqual({
      [cost.id]: 1200,
      [due.id]: { start: "2026-12-01" },
      [asked.id]: "Bob",
      [who.id]: "x",
    });
  });

  it("links the columns that point to rows and files", () => {
    const [, , due] = table.props.columns;
    const ann = at("Ann");
    expect(table.links).toMatchObject([
      { name: "Who", to: at("People"), before: due.id },
      { name: "Plans", to: null, before: due.id },
    ]);
    expect(table.links[0].cells).toEqual([[ann], [], [ann], [], []]);
    expect(table.links[1].cells[0]).toEqual([at("plan, new.pdf")]);
  });

  it("knows which page is which row", () => {
    expect(table.rows.map((r) => r.page?.path.slice(-32))).toEqual([
      ID(3),
      ID(5),
      ID(4),
      undefined,
      undefined,
    ]);
    expect(table.rows.map((r) => r.row.title)).toEqual([
      "Paint the wall",
      "A long name that Notion cuts off after some time",
      "Paint the wall",
      "",
      "Only here",
    ]);
  });

  it("leaves out of a page what its row says", () => {
    expect(
      withoutValues("Cost: 1,200\nWho: Ann\n\nNote: call first", [
        "Cost",
        "Who",
      ]),
    ).toBe("Note: call first");
    expect(withoutValues("Note: call first", ["Cost"])).toBe(
      "Note: call first",
    );
  });
});

describe("any other export", () => {
  it("keeps folders and leaves out the one around everything", () => {
    const { from, items } = planImport(
      entries("Drive/Budget.xlsx", "Drive/Jobs/Plan.docx", "Drive/Jobs/a.csv"),
    );
    expect(from).toBe("files");
    expect(tree(items)).toEqual([
      "file: Budget.xlsx",
      "file: Jobs > Plan.docx",
      "file: Jobs > a.csv",
      "folder: Jobs",
    ]);
  });

  it("follows Obsidian's links by name", () => {
    const plan = planImport(
      entries("Notes/Today.md", "People/Ann.md", "img/cat.png"),
    );
    const { text } = rewriteLinks(
      "Met [[Ann|her]] today\n![[cat.png]]\n[[Nobody]]",
      (href) => plan.find(href, "Notes"),
    );
    const key = (title: string) =>
      plan.items.find((i) => i.title === title)?.key;
    expect(text).toBe(
      `Met [@Ann](mention:file/${key("Ann")}) today\n![](hq-file:${key("cat.png")})\n[[Nobody]]`,
    );
  });
});

describe("the name of a page", () => {
  it("comes from its first line, which knows more than the file name", () => {
    const long =
      "A very long name that Notion cuts off in the name of the file";
    expect(takeTitle(`# ${long}\n\nText`, long.slice(0, 50))).toEqual({
      title: long,
      text: "Text",
    });
    expect(takeTitle("# Another heading\n\nText", "Plan")).toEqual({
      title: "Plan",
      text: "# Another heading\n\nText",
    });
    expect(takeTitle("Text", "Plan")).toEqual({ title: "Plan", text: "Text" });
  });
});
