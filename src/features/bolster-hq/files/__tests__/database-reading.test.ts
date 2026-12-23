import { describe, expect, it } from "vitest";
import {
  LEAVE_OUT,
  newTypeOf,
  readPlan,
  startPlan,
} from "../database/io/importPlan";
import { newRowsOf } from "../database/io/fromCells";
import type { Column, Filter, Find, Rule } from "../database/model";
import { shownProperties } from "../database/row/shownProperties";
import { asksOther, changePart, ruleWords } from "../database/toolbar/rules";
import { hiddenOn, layWeek } from "../database/views/calendar/weekLayout";
import {
  dayAt,
  DAY_WIDTH,
  leftOf,
  marksOf,
  scaleFor,
} from "../database/views/timeline/scale";
import { column, columns, DATABASE, row, worldOf } from "./databaseRows";

const find: Find = { today: "2026-12-16", person: () => null, row: () => null };

describe("importing a CSV file", () => {
  const text = [
    "Project,Stage,Start,Cost,Paid",
    'Roof,Done,24/12/2026,"$1,200",yes',
    "Shed,Waiting,03/01/2027,$90,no",
  ].join("\n");

  it("puts columns that are there where they belong and guesses the others", () => {
    const { columns: found } = startPlan(text, columns);
    expect(found.map((c) => [c.name, c.target])).toEqual([
      ["Project", "title"],
      ["Stage", "stage"],
      ["Start", "new:date"],
      ["Cost", "new:number"],
      ["Paid", "new:checkbox"],
    ]);
  });

  it("makes the columns, then the options, and reads the rows into them", () => {
    const plan = startPlan(text, columns);
    const { changes, rows, refused } = readPlan(plan, columns, find);
    expect(refused).toBe(0);
    expect(changes.map((c) => c.do)).toEqual([
      "column.add",
      "column.add",
      "column.add",
      "option.add",
    ]);
    const [start, cost, paid] = changes.flatMap((c) =>
      c.do === "column.add" ? [c.column.id ?? ""] : [],
    );
    // The first date can only be read with the day in front, so all are read that way.
    expect(rows[1].values?.[start]).toEqual({ start: "2027-01-03" });
    expect(rows[0]).toMatchObject({
      title: "Roof",
      values: { stage: "done", [cost]: 1200, [paid]: true },
    });
  });

  it("leaves out what someone does not want", () => {
    const plan = startPlan(text, columns);
    plan.columns[3].target = LEAVE_OUT;
    const { changes } = readPlan(plan, columns, find);
    const types = changes.flatMap((c) =>
      c.do === "column.add" ? [c.column.type] : [],
    );
    expect(types).toEqual(["date", "checkbox"]);
    expect(newTypeOf(LEAVE_OUT)).toBeNull();
  });
});

describe("turning a table into a database", () => {
  it("keeps its columns and rows, and adds nothing", () => {
    const { props, rows } = newRowsOf([
      ["Item", "Price"],
      ["Paint", "12.50"],
      ["Tape", ""],
    ]);
    expect(props.columns.map((c) => [c.name, c.type])).toEqual([
      ["Item", "title"],
      ["Price", "number"],
    ]);
    expect(rows.map((r) => r.title)).toEqual(["Paint", "Tape"]);
    expect(Object.values(rows[0].values ?? {})).toEqual([12.5]);
  });
});

describe("filters", () => {
  const rule = (id: string, change: Partial<Rule> = {}): Rule => ({
    id,
    column: "stage",
    is: "is",
    value: ["done"],
    ...change,
  });

  it("say in words what they ask for", () => {
    const world = worldOf([]);
    const say = (id: string, change: Partial<Rule>) =>
      ruleWords(
        rule("r", { column: id, ...change }),
        column(id),
        world.kindOf(DATABASE, column(id)),
        world,
      );
    expect(say("stage", {})).toBe("Stage: Done");
    expect(say("stage", { is: "isNot", value: ["group:doing"] })).toBe(
      "Stage is not In progress",
    );
    expect(say("day", { is: "within", value: "thisWeek" })).toBe(
      "Day: this week",
    );
    expect(say("lead", { value: ["me"], is: "contains" })).toBe("Lead: me");
    expect(say("budget", { is: "empty", value: null })).toBe("Budget is empty");
    // Nothing to ask for yet.
    expect(say("budget", { is: "above", value: null })).toBe("Budget");
    // The column was a status when someone made this.
    expect(say("budget", { is: "is", value: ["done"] })).toBe("Budget");
  });

  it("keep their value when another question can use it", () => {
    expect(asksOther(rule("r"), "option", "isNot").value).toEqual(["done"]);
    const day = rule("r", { is: "is", value: "today" });
    expect(asksOther(day, "date", "before").value).toBe("today");
    expect(asksOther(day, "date", "within").value).toBeNull();
  });

  it("lose a group with its last rule, and are gone without any", () => {
    const filter: Filter = {
      id: "top",
      all: true,
      of: [rule("a"), { id: "group", all: false, of: [rule("b")] }],
    };
    const less = changePart(filter, "b", () => null);
    expect(less?.of.map((p) => p.id)).toEqual(["a"]);
    expect(less && changePart(less, "a", () => null)).toBeNull();
  });
});

describe("a week of the calendar", () => {
  const week = [14, 15, 16, 17, 18, 19, 20].map((d) => `2026-12-${d}`);
  const span = (from: number, to = from) => ({
    from: `2026-12-${String(from).padStart(2, "0")}`,
    to: `2026-12-${to}`,
  });

  it("puts nothing over anything else", () => {
    const placed = layWeek(week, [
      span(16),
      span(14, 17),
      span(18, 19),
      span(10, 14),
    ]);
    expect(placed.map((p) => [p.first, p.last, p.lane])).toEqual([
      [0, 0, 0],
      [0, 3, 1],
      [2, 2, 0],
      [4, 5, 0],
    ]);
    expect(placed[0].isCutLeft).toBe(true);
  });

  it("counts what does not fit in a day", () => {
    const placed = layWeek(week, [span(14, 16), span(15), span(15), span(20)]);
    expect(hiddenOn(placed, 1)).toEqual([0, 2, 0, 0, 0, 0, 0]);
  });
});

describe("a timeline", () => {
  const spans = [{ from: "2026-12-01", to: "2027-02-10" }];

  it("has room for everything on it, and today", () => {
    const scale = scaleFor(spans, "2026-12-16", "month");
    expect(leftOf(scale, "2026-12-01")).toBeGreaterThan(0);
    expect(scale.days * DAY_WIDTH.month).toBeGreaterThan(
      leftOf(scale, "2027-02-10"),
    );
    expect(dayAt(scale, leftOf(scale, "2026-12-16") + 5)).toBe("2026-12-16");
  });

  it("is not made a mile wide by a wrong year", () => {
    const wrong = [...spans, { from: "1920-01-01", to: "1920-01-02" }];
    const [some, all] = [spans, wrong].map((s) =>
      scaleFor(s, "2026-12-16", "month"),
    );
    expect(all).toEqual(some);
  });

  it("names its months and days", () => {
    const scale = scaleFor(spans, "2026-12-16", "month");
    const { large, small } = marksOf(
      scale,
      "2026-12-30",
      "2027-01-02",
      "en-US",
    );
    expect(large.map((m) => m.text)).toEqual(["December 2026", "January 2027"]);
    expect(small.map((m) => m.text)).toEqual(["30", "31", "1", "2"]);
  });
});

describe("the columns above the text of a row", () => {
  const many: Column[] = [
    ...columns,
    ...["a", "b", "c", "d"].map(
      (id): Column => ({ id, name: id, type: "text" }),
    ),
  ];

  it("are all there in a small database", () => {
    const { shown, empty } = shownProperties(row("x"), columns, worldOf([]));
    expect(shown.map((c) => c.id)).not.toContain("title");
    expect(shown).toHaveLength(columns.length - 1);
    expect(empty).toEqual([]);
  });

  it("keep those with something in them, and their order, when there are many", () => {
    const x = row("x", { d: "Here" });
    const { shown, empty } = shownProperties(x, many, worldOf([x]));
    expect(shown).toHaveLength(8);
    expect(shown.at(-1)?.id).toBe("d");
    expect(empty.map((c) => c.id)).toEqual(["b", "c"]);
  });
});
