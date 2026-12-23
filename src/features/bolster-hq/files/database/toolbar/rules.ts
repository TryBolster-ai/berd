import type { HqFile } from "../../types";
import {
  type Column,
  dateText,
  type Filter,
  isAbout,
  isComplete,
  isGroup,
  isTime,
  type Kind,
  newId,
  type Rule,
  RULES,
  type World,
} from "../model";

/* Filters in words, and small changes to them. */

const WORDS: Record<string, string> = {
  contains: "contains",
  lacks: "does not contain",
  is: "is",
  isNot: "is not",
  starts: "starts with",
  ends: "ends with",
  empty: "is empty",
  filled: "is not empty",
  above: "is more than",
  atLeast: "is at least",
  below: "is less than",
  atMost: "is at most",
  before: "is before",
  after: "is after",
  until: "is on or before",
  since: "is on or after",
  within: "is within",
};
export const ruleName = (is: string) => WORDS[is] ?? is;

export const DAY_NAMES: Record<string, string> = {
  today: "Today",
  tomorrow: "Tomorrow",
  yesterday: "Yesterday",
  weekAgo: "One week ago",
  weekAhead: "One week from now",
  monthAgo: "One month ago",
  monthAhead: "One month from now",
};
export const SPAN_NAMES: Record<string, string> = {
  pastWeek: "The past week",
  pastMonth: "The past month",
  pastYear: "The past year",
  thisWeek: "This week",
  thisMonth: "This month",
  thisYear: "This year",
  nextWeek: "The next week",
  nextMonth: "The next month",
  nextYear: "The next year",
};

export const needsValue = (is: string) => is !== "empty" && is !== "filled";

/** What a value has to be depends on what is asked: a day, or a span of days. */
const shapeOf = (kind: Kind, is: string) =>
  !needsValue(is) ? "none" : kind === "date" && is === "within" ? "span" : kind;

export const startOf = (kind: Kind): Pick<Rule, "is" | "value"> => ({
  is: RULES[kind][0],
  value: kind === "checkbox" ? true : null,
});

export const newRule = (column: Column, kind: Kind): Rule => ({
  id: newId(),
  column: column.id,
  ...startOf(kind),
});

/** The rule as someone sees it. When the column got another type since, what was asked
    makes no sense any more, so it starts again without a value. */
export const askedNow = (rule: Rule, kind: Kind): Rule => {
  const isAsking = rule.value === null && RULES[kind].includes(rule.is);
  return isAsking || isAbout(rule, kind)
    ? rule
    : { ...rule, is: RULES[kind][0], value: null };
};

/** Another question about the same column. The value stays when it still fits. */
export const asksOther = (rule: Rule, kind: Kind, is: string): Rule => ({
  ...rule,
  is,
  value:
    shapeOf(kind, rule.is) === shapeOf(kind, is) || !needsValue(is)
      ? rule.value
      : null,
});

export const emptyFilter = (): Filter => ({ id: newId(), all: true, of: [] });

/** The filter with one part of it changed, wherever that is. Null takes it out, and a
    group with nothing left in it goes too. */
export function changePart(
  filter: Filter,
  id: string,
  change: (part: Rule | Filter) => Rule | Filter | null,
): Filter | null {
  const visit = (part: Rule | Filter): Rule | Filter | null => {
    if (part.id === id) return change(part);
    if (!isGroup(part)) return part;
    const of = part.of.map(visit).filter((p) => p !== null);
    return of.length || part.id === filter.id ? { ...part, of } : null;
  };
  const next = visit(filter);
  return next && isGroup(next) && next.of.length ? next : null;
}

const optionNames = (column: Column, ids: string[]) =>
  ids.map((id) =>
    id.startsWith("group:")
      ? ({ todo: "To do", doing: "In progress", done: "Done" }[id.slice(6)] ??
        "")
      : (column.options?.find((o) => o.id === id)?.name ?? "deleted"),
  );

/** What a rule asks for, such as "Done" or "This week". */
export function valueWords(rule: Rule, column: Column, world: World<HqFile>) {
  const { value } = rule;
  if (typeof value === "boolean") return value ? "ticked" : "not ticked";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    const known = DAY_NAMES[value] ?? SPAN_NAMES[value];
    if (known) return known.toLowerCase();
    return isDayValue(value)
      ? dateText({ start: value }, { locale: world.names.locale })
      : value;
  }
  if (!value) return "";
  if (column.options) return optionNames(column, value).join(", ");
  return value
    .map((id) =>
      id === "me"
        ? "me"
        : column.type === "relation"
          ? world.names.file(id)
          : world.names.person(id),
    )
    .join(", ");
}
export const isDayValue = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) || isTime(value);

/** "Status: Done", for a filter on one line. */
export function ruleWords(
  made: Rule,
  column: Column,
  kind: Kind,
  world: World<HqFile>,
) {
  const rule = askedNow(made, kind);
  if (!isComplete(rule)) return column.name;
  if (!needsValue(rule.is)) return `${column.name} ${ruleName(rule.is)}`;
  const words = valueWords(rule, column, world);
  return ["is", "contains", "within"].includes(rule.is)
    ? `${column.name}: ${words}`
    : `${column.name} ${ruleName(rule.is)} ${words}`;
}
