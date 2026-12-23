import assert from "node:assert/strict";
import test from "node:test";
import {
  addDays,
  applyChange,
  cleanFilter,
  cleanView,
  convertColumn,
  createWorld,
  dayText,
  filterRows,
  groupRows,
  newId,
  planImport,
  readCsv,
  readDate,
  readNumber,
  readText,
  shiftDate,
  sortRows,
  startingProps,
  TODAY,
  toKept,
  toMarkdown,
  toShown,
  totalOf,
  totalText,
  treeOf,
  undoOf,
  valuesToFit,
  valueInGroup,
  withoutOthers,
  writeCsv,
} from "../files/database/shared/index.mjs";

const people = { ana: "Ana Torres", ben: "Ben Okafor" };
const find = {
  person: (name) =>
    Object.keys(people).find((id) => people[id] === name) ?? null,
  row: () => null,
  today: "2026-06-10",
};
const about = { me: "ana", today: "2026-06-10", weekStart: 1 };

const row = (id, title, values = {}, more = {}) => ({
  id,
  title,
  parentId: "db",
  position: 0,
  props: { values },
  createdAt: "2026-06-01T10:00:00.000Z",
  createdBy: "ana",
  updatedAt: "2026-06-02T10:00:00.000Z",
  updatedBy: "ben",
  ...more,
});
const worldOf = (columns, rows, others = []) =>
  createWorld({
    databases: new Map([["db", { columns, rows }], ...others]),
    people: (id) => people[id] ?? "",
    files: (id) =>
      [...rows, ...others.flatMap(([, d]) => d.rows)].find((r) => r.id === id)
        ?.title ?? "",
    now: "2026-06-10T12:00:00.000Z",
  });

const title = { id: "title", name: "Name", type: "title" };
const price = { id: "price", name: "Price", type: "number", format: "USD" };
const due = { id: "due", name: "Due", type: "date" };
const who = { id: "who", name: "Who", type: "person" };
const done = { id: "done", name: "Paid", type: "checkbox" };
const status = {
  id: "status",
  name: "Status",
  type: "status",
  options: [
    { id: "a", name: "To do", color: "gray", group: "todo" },
    { id: "b", name: "Doing", color: "blue", group: "doing" },
    { id: "c", name: "Done", color: "green", group: "done" },
  ],
};
const columns = [title, price, due, who, done, status];
const rows = [
  row("1", "Roof", {
    price: 1200,
    due: { start: "2026-06-12" },
    who: ["ana"],
    status: "b",
  }),
  row("2", "Windows", {
    price: 300,
    due: { start: "2026-05-01" },
    done: true,
    status: "c",
  }),
  row("3", "Paint", { who: ["ben"], status: "a" }),
];
const world = worldOf(columns, rows);
const ids = (list) => list.map((r) => r.id).join("");
const shows = (...of) =>
  ids(
    rows.filter(
      filterRows(cleanFilter({ all: true, of }, columns), world, "db", about),
    ),
  );

test("a filter asks each column in its own way", () => {
  assert.equal(shows({ column: "price", is: "above", value: 500 }), "1");
  assert.equal(shows({ column: "price", is: "empty" }), "3");
  assert.equal(shows({ column: "title", is: "contains", value: "ro" }), "1");
  assert.equal(shows({ column: "who", is: "contains", value: ["me"] }), "1");
  assert.equal(shows({ column: "done", is: "is", value: false }), "13");
  assert.equal(shows({ column: "due", is: "within", value: "thisWeek" }), "1");
  assert.equal(shows({ column: "due", is: "before", value: "today" }), "2");
  assert.equal(
    shows({ column: "status", is: "isNot", value: ["group:done"] }),
    "13",
  );
});

test("a rule that is not finished hides nothing", () => {
  assert.equal(shows({ column: "price", is: "above", value: null }), "123");
  assert.equal(shows({ column: "status", is: "is", value: [] }), "123");
});

test("a rule hides nothing once its column holds something else", () => {
  const rows = [row("a", "a", { x: 5 }), row("b", "b")];
  const left = (type, more = {}) => {
    const columns = [{ id: "x", name: "X", type, options: [], ...more }];
    const world = worldOf(columns, rows);
    return (is, value) => {
      const filter = {
        id: "f",
        all: true,
        of: [{ id: "r", column: "x", is, value }],
      };
      assert.deepEqual(valuesToFit(filter, columns, about), {});
      return rows.filter(filterRows(filter, world, "db", about)).length;
    };
  };
  // Made for a text, a number and options, and then asked of others.
  assert.equal(left("number")("contains", "roof"), 2);
  assert.equal(left("number")("is", ["o1"]), 2);
  assert.equal(left("select")("is", 12), 2);
  assert.equal(left("select")("is", "Open"), 2);
  assert.equal(left("person")("above", 3), 2);
  assert.equal(left("formula", { formula: "1" })("contains", "1"), 2);
});

test("filters inside filters can ask for any of them", () => {
  const any = {
    all: false,
    of: [
      { column: "price", is: "atMost", value: 300 },
      { column: "who", is: "contains", value: ["ben"] },
    ],
  };
  assert.equal(shows(any), "23");
  assert.equal(shows(any, { column: "done", is: "is", value: true }), "2");
});

test("a new row fits the view it is made in", () => {
  const filter = cleanFilter(
    {
      all: true,
      of: [
        { column: "status", is: "is", value: ["group:doing"] },
        { column: "who", is: "contains", value: ["me"] },
        { column: "due", is: "after", value: "today" },
        { column: "price", is: "above", value: 5 },
      ],
    },
    columns,
  );
  assert.deepEqual(valuesToFit(filter, columns, about), {
    status: "b",
    who: ["ana"],
    due: { start: "2026-06-11" },
  });
});

test("options sort by their own order and empty cells come last", () => {
  const by = (column, down = false) =>
    ids(sortRows(rows, [{ column, down }], world, "db"));
  assert.equal(by("status"), "312");
  assert.equal(by("price"), "213");
  assert.equal(by("price", true), "123");
  assert.equal(by("title"), "312");
});

test("groups follow the options, with those without one first", () => {
  const groups = groupRows(rows, { column: "status" }, world, "db");
  assert.deepEqual(
    groups.map((g) => `${g.key}:${ids(g.rows)}`),
    [":", "a:3", "b:1", "c:2"],
  );
  const months = groupRows(rows, { column: "due", by: "month" }, world, "db");
  assert.deepEqual(
    months.map((g) => `${g.key}:${ids(g.rows)}`),
    [":3", "2026-05-01:2", "2026-06-01:1"],
  );
});

test("a card that is moved to another group loses only the one it came from", () => {
  const tags = { id: "tags", type: "multi", options: [] };
  assert.deepEqual(valueInGroup(tags, "x", ["y", "z"], "y"), ["z", "x"]);
  assert.deepEqual(
    valueInGroup(due, "2026-06-20", {
      start: "2026-06-10",
      end: "2026-06-12",
    }),
    { start: "2026-06-20", end: "2026-06-22" },
  );
  assert.equal(valueInGroup({ type: "formula" }, "x", null), undefined);
});

test("formulas work out what they are asked, and say what is wrong", () => {
  const calc = (formula) => {
    const f = {
      id: "f",
      name: "F",
      type: "formula",
      formula: toKept(formula, columns),
    };
    const w = worldOf([...columns, f], rows);
    return w.text(rows[0], f);
  };
  assert.equal(calc('prop("Price") * 2'), "2400");
  assert.equal(
    calc('if(prop("Price") > 1000, "Big", "Small") + " " + prop("Name")'),
    "Big Roof",
  );
  assert.equal(calc('dateBetween(prop("Due"), now(), "days")'), "2");
  assert.throws(() => calc('prop("Nope")'), /Nope/);
});

test("a formula cannot fill the memory", () => {
  const world = worldOf([], [row("a", "a")]);
  const run = (formula) =>
    world.value(row("a", "a"), { id: "f", type: "formula", formula });
  const double = (start, step) =>
    `lets(a0, ${start}, ${Array.from({ length: 60 }, (_, i) => `a${i + 1}, ${step.replaceAll("$", `a${i}`)}`).join(", ")}, 1)`;
  for (const formula of [
    double("[1]", "concat($, $)"),
    double("[1, 2]", "map($, $)"),
    double('"ab"', "$ + $"),
    double('["ab"]', "map($, join($, $) + join($, $))"),
  ])
    assert.match(run(formula).problem ?? "", /too much/, formula.slice(0, 60));
});

test("a formula keeps working when a column gets another name", () => {
  const kept = toKept('prop("Price") + 1', columns);
  const renamed = columns.map((c) =>
    c.id === "price" ? { ...c, name: "Cost" } : c,
  );
  assert.equal(toShown(kept, renamed), 'prop("Cost") + 1');
});

test("formulas that need each other say so instead of never ending", () => {
  const a = { id: "a1", name: "A", type: "formula", formula: 'prop("#b1")' };
  const b = { id: "b1", name: "B", type: "formula", formula: 'prop("#a1")' };
  const w = worldOf([title, a, b], rows);
  assert.ok(w.value(rows[0], a).problem);
});

test("a name nobody knows is found before the formula has any rows", () => {
  const problem = (formula) => treeOf(formula).problem;
  assert.match(problem("[Budget] + 1"), /Budget/);
  assert.match(problem("let(x, 2, x * y)"), /y/);
  assert.equal(problem("let(x, 2, x * 3)"), undefined);
  assert.equal(problem("map([1, 2], current + index)"), undefined);
  assert.match(problem("current + 1"), /current/);
});

test("what a formula gives is known without a row", () => {
  const w = worldOf(columns, rows);
  const kind = (formula) =>
    w.kindOf("db", { id: "f", name: "F", type: "formula", formula });
  assert.equal(kind('round(prop("price") * 1.13)'), "number");
  assert.equal(kind('if(prop("done"), 1, length(prop("title")))'), "number");
  assert.equal(kind('dateAdd(prop("due"), 1, "days")'), "date");
  assert.equal(kind('let(x, prop("title"), upper(x))'), "text");
  assert.equal(kind('contains(prop("title"), "a")'), "checkbox");
  // Not one that is written wrong, which says so in its cells.
  assert.equal(kind("nope(1)"), kind("1 +"));
});

test("a formula's number looks the way its column says", () => {
  const twice = {
    id: "twice",
    name: "Twice",
    type: "formula",
    formula: 'prop("price") * 2',
    format: "EUR",
    decimals: 0,
  };
  const paid = row("p", "Paid", { price: 1200 });
  const w = worldOf([...columns, twice], [paid]);
  assert.equal(w.text(paid, twice), "€2,400");
  assert.deepEqual(w.formatOf("db", twice), { format: "EUR", decimals: 0 });
});

test("a rollup adds up what is linked, and the other side sees the link", () => {
  const jobs = { id: "jobs", name: "Jobs", type: "relation", databaseId: "db" };
  const sum = {
    id: "sum",
    name: "Total",
    type: "rollup",
    relation: "jobs",
    column: "price",
    show: "sum",
  };
  const client = row(
    "c1",
    "Miller",
    { jobs: ["1", "2"] },
    { parentId: "clients" },
  );
  const back = {
    id: "back",
    name: "Client",
    type: "relation",
    databaseId: "clients",
    mirrorOf: "jobs",
  };
  const w = worldOf([...columns, back], rows, [
    ["clients", { columns: [title, jobs, sum], rows: [client] }],
  ]);
  assert.equal(w.value(client, sum), 1500);
  assert.equal(w.text(client, sum), "$1,500.00");
  assert.deepEqual(w.value(rows[0], back), ["c1"]);
  assert.equal(w.text(rows[2], back), "");
  // Nothing linked is not the same as things that cost nothing.
  const newer = row("c2", "Chen", {}, { parentId: "clients" });
  assert.equal(w.text(newer, sum), "");
});

test("totals at the bottom", () => {
  const values = rows.map((r) => world.value(r, price));
  assert.equal(totalOf(values, "sum"), 1500);
  assert.equal(totalOf(values, "partFilled") > 0.6, true);
  assert.equal(
    totalText(totalOf(values, "average"), "average", price, world.names),
    "$750.00",
  );
});

test("another type keeps what has a form in it and names what is lost", () => {
  const words = { id: "w", name: "W", type: "text" };
  const list = [
    row("1", "a", { w: "12 kg" }),
    row("2", "b", { w: "1,200.50" }),
    row("3", "c", { w: "Red, Blue" }),
  ];
  const w = worldOf([title, words], list);
  const number = convertColumn(words, { type: "number" }, list, w, find);
  assert.equal(number.values.get("2"), 1200.5);
  assert.deepEqual(number.lost.includes("3"), true);
  const multi = convertColumn(words, { type: "multi" }, list, w, find);
  assert.deepEqual(
    multi.values
      .get("3")
      .map((id) => multi.column.options.find((o) => o.id === id).name),
    ["Red", "Blue"],
  );
  const dates = convertColumn(due, { type: "text" }, rows, world, find);
  assert.equal(dates.lost.length, 0);
});

test("every change can be taken back without touching anything else", () => {
  const start = startingProps("board");
  const back = (props, change) =>
    undoOf(props, change).reduce(applyChange, applyChange(props, change));
  const view = start.views[0].id;
  const changes = [
    {
      do: "column.add",
      column: { id: newId(), name: "Price", type: "number" },
    },
    { do: "column.change", id: "status", set: { name: "Stage" } },
    { do: "column.remove", id: "status" },
    {
      do: "option.remove",
      column: "status",
      id: start.columns[1].options[0].id,
    },
    { do: "view.change", id: view, set: { name: "Mine", wrap: true } },
    { do: "view.column", id: view, column: "status", set: { width: 300 } },
  ];
  for (const change of changes) {
    const after = back(start, change);
    assert.deepEqual(
      { columns: after.columns, views: after.views },
      { columns: start.columns, views: start.views },
      change.do,
    );
  }
});

test("taking something back leaves alone what someone else set since", () => {
  const props = startingProps("board");
  const change = {
    do: "view.change",
    id: "first",
    set: { name: "Mine", wrap: true },
  };
  const back = undoOf(props, change);
  const left = applyChange(props, change);
  const now = applyChange(left, { ...change, set: { name: "Theirs" } });
  const { views } = withoutOthers(back, left, now).reduce(applyChange, now);
  assert.equal(views[0].name, "Theirs");
  assert.equal(views[0].wrap, false);
  assert.deepEqual(
    withoutOthers([{ ...change, set: { name: "x" } }], left, now),
    [],
  );
});

test("a view lets go of a column that has another type, until it is taken back", () => {
  const props = startingProps("calendar");
  assert.equal(props.views[0].date, "date");
  const change = {
    do: "column.put",
    column: { id: "date", name: "Date", type: "text" },
  };
  const next = applyChange(props, change);
  assert.equal(next.views[0].date, null);
  assert.deepEqual(undoOf(props, change).reduce(applyChange, next), props);
});

test("a column that is deleted leaves the views and can come back", () => {
  const start = startingProps("board");
  const gone = applyChange(start, { do: "column.remove", id: "status" });
  assert.equal(gone.views[0].group, null);
  assert.throws(() => applyChange(start, { do: "column.remove", id: "title" }));
  assert.equal(
    applyChange(gone, { do: "column.restore", id: "status" }).columns[1].name,
    "Status",
  );
});

test("a view only keeps what it knows", () => {
  const view = cleanView(
    {
      type: "table",
      sorts: [{ column: "nope" }],
      columns: { price: { width: 5, total: "sum", x: 1 } },
      junk: 1,
    },
    columns,
  );
  assert.deepEqual(view.sorts, []);
  assert.deepEqual(view.columns, { price: { width: 60, total: "sum" } });
  assert.equal("junk" in view, false);
});

test("CSV with quotes, line breaks and other separators", () => {
  assert.deepEqual(readCsv('a,"b ""c""\nd"\r\n1,2'), [
    ["a", 'b "c"\nd'],
    ["1", "2"],
  ]);
  assert.deepEqual(readCsv("a;b\n1,5;2"), [
    ["a", "b"],
    ["1,5", "2"],
  ]);
  const table = [
    ["x, y", 'say "hi"'],
    ["=1+1", "-5"],
  ];
  assert.deepEqual(readCsv(writeCsv(table)), table);
  // Nothing that someone typed here runs in a spreadsheet program.
  assert.equal(writeCsv([["=1+1", "-5"]], { safe: true }), "'=1+1,-5");
});

test("an import guesses what the columns hold", () => {
  const plan = planImport(
    readCsv(
      [
        "Client,Amount,Due,Code,State,Mail",
        'Miller,"$1,200.00",2026-05-01,007,Open,a@b.co',
        "Smith,$90.00,2026-05-20,012,Closed,c@d.co",
        "Jones,$5.00,2026-06-01,013,Open,e@f.co",
        "Baker,$7.00,,014,Closed,g@h.co",
      ].join("\n"),
    ),
  );
  assert.deepEqual(
    plan.columns.map((c) => [c.name, c.type]),
    [
      ["Client", "title"],
      ["Amount", "number"],
      ["Due", "date"],
      ["Code", "text"],
      ["State", "select"],
      ["Mail", "email"],
    ],
  );
  assert.equal(plan.columns[1].format, "USD");
  assert.equal(plan.body.length, 4);
});

test("the day a template is used counts as today until it is", () => {
  const today = dayText(new Date());
  const due = [
    row("1", "Next week", { due: { start: addDays(today, 7) } }),
    row("2", "When it is used", { due: { start: TODAY } }),
    row("3", "Last week", { due: { start: addDays(today, -7) } }),
  ];
  const columns = [title, { id: "due", name: "Due", type: "date" }];
  const sorted = sortRows(
    due,
    [{ column: "due" }],
    worldOf(columns, due),
    "db",
  );
  assert.equal(ids(sorted), "321");
  // On another day of a calendar it is that day, and no time.
  assert.deepEqual(shiftDate({ start: TODAY }, 1), {
    start: addDays(today, 1),
  });
});

test("text for the name of a row becomes one line", () => {
  assert.deepEqual(readText(title, "  Roof\n repair ", find), {
    value: "Roof repair",
  });
});

test("reads numbers and dates as people write them", () => {
  assert.equal(readNumber("1.234,56"), 1234.56);
  assert.equal(readNumber("(12)"), -12);
  assert.deepEqual(readDate("24.12.2026"), { start: "2026-12-24" });
  assert.equal(readDate("31/2/2026"), null);
});

test("as Markdown it is one table, whatever is in the cells", () => {
  const list = [row("1", "a|b", { price: 2 })];
  const text = toMarkdown([title, price], list, worldOf([title, price], list));
  assert.equal(text, "| Name | Price |\n| --- | --- |\n| a\\|b | $2.00 |");
});
