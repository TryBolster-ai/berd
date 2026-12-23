import { pageSchema, readPage } from "../shared/page/format.mjs";

const { nodes: N, marks: M } = pageSchema;

/* Text that Markdown could take for something else. */
const WORDS =
  'alpha|beta|$5|#x|a_b|*|2.|-|(c)|[x]|Zoë|<b>|&|::|`tick`|~|\\|!|\\x|x^2|10%|"q"|don\'t'.split(
    "|",
  );
const MARKS = ["bold", "italic", "strike", "underline", "highlight", "code"];
const CODE = ["let a = 1", "```\n:::", "# x\n\n:::callout\n:::", "a\n\n\nb"];

/**
 * Pages with random blocks in each other, the same ones each time for a seed.
 *
 * Leaves out what Markdown cannot tell apart: two lists right after each other.
 */
export function* randomPages(seed, count) {
  let state = seed;
  const random = () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
  const from = (list) => list[Math.floor(random() * list.length)];
  const between = (a, b) => a + Math.floor(random() * (b - a + 1));
  const times = (a, b, make) =>
    Array.from({ length: between(a, b) }, () => make());
  const chance = (part) => random() < part;

  const text = () =>
    times(1, 4, () =>
      pageSchema.text(
        times(1, 3, () => from(WORDS)).join(" "),
        chance(0.35) ? [M[from(MARKS)].create()] : [],
      ),
    ).flatMap((t, i) => (i ? [pageSchema.text(" "), t] : [t]));
  const inline = () => [
    ...text(),
    ...(chance(0.15)
      ? [
          pageSchema.text(" "),
          N.mention.create({ kind: "person", id: "u 1", label: "Ann [x]" }),
        ]
      : []),
    ...(chance(0.1)
      ? [pageSchema.text(" "), N.inlineMath.create({ latex: "x^2" })]
      : []),
  ];
  const paragraph = () => N.paragraph.create(null, inline());
  const list = () =>
    N.bulletList.create(null, [N.listItem.create(null, [paragraph()])]);
  const cells = (type) =>
    N.tableRow.create(null, [
      N[type].create(null, paragraph()),
      N[type].create(null, paragraph()),
    ]);

  const FLAT = {
    paragraph,
    heading: () => N.heading.create({ level: between(1, 3) }, inline()),
    bookmark: () =>
      N.bookmark.create({
        url: 'https://a.co/{x}?a="1"&b=2',
        title: 'T } "q"',
      }),
    pageLink: () => N.pageLink.create({ id: "p1" }),
  };
  const DEEP = {
    horizontalRule: () => N.horizontalRule.create(),
    contents: () => N.contents.create(),
    codeBlock: () =>
      N.codeBlock.create({ language: "js" }, pageSchema.text(from(CODE))),
    bulletList: () =>
      N.bulletList.create(
        null,
        times(1, 3, () =>
          N.listItem.create(null, [
            paragraph(),
            ...(chance(0.3) ? [list()] : []),
          ]),
        ),
      ),
    orderedList: () =>
      N.orderedList.create(
        null,
        times(1, 3, () => N.listItem.create(null, [paragraph()])),
      ),
    taskList: () =>
      N.taskList.create(
        null,
        times(1, 3, () =>
          N.taskItem.create({ checked: chance(0.5) }, [paragraph()]),
        ),
      ),
    table: () =>
      N.table.create(null, [cells("tableHeader"), cells("tableCell")]),
    blockquote: (d) => N.blockquote.create(null, blocks(d, 1, 2)),
    callout: (d) => N.callout.create({ icon: "💡" }, blocks(d, 1, 3)),
    columns: (d) =>
      N.columns.create(
        null,
        times(2, 3, () => N.column.create(null, blocks(d, 1, 2))),
      ),
    details: (d) =>
      N.details.create({ level: chance(0.3) ? "2" : null }, [
        N.detailsSummary.create(null, inline()),
        N.detailsContent.create(null, blocks(d, 1, 3)),
      ]),
  };
  const isList = (node) => /List$/.test(node?.type.name);
  const blocks = (depth, least, most) => {
    const out = [];
    for (const kind of times(least, most, () =>
      from(Object.keys(depth > 0 ? { ...FLAT, ...DEEP } : FLAT)),
    )) {
      const block = (FLAT[kind] ?? DEEP[kind])(depth - 1);
      if (!(isList(block) && isList(out.at(-1)))) out.push(block);
    }
    return out;
  };

  for (let i = 0; i < count; i += 1)
    yield readPage(N.doc.create(null, blocks(2, 1, 4)).toJSON());
}
