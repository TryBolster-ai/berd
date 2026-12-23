import {
  type Column,
  cleanView,
  createWorld,
  type DatabaseProps,
  type NewView,
  startingProps,
  type Values,
  type View,
  type World,
} from "../database/model";
import type { HqFile } from "../types";
import { fileWith } from "./driveFiles";

/* A small database for tests: projects with a stage, a budget, tags, a day and a lead. */

export const DATABASE = "projects";

export const columns: Column[] = [
  { id: "title", name: "Name", type: "title" },
  {
    id: "stage",
    name: "Stage",
    type: "status",
    options: [
      { id: "todo", name: "Not started", color: "gray", group: "todo" },
      { id: "doing", name: "In progress", color: "blue", group: "doing" },
      { id: "done", name: "Done", color: "green", group: "done" },
    ],
  },
  { id: "budget", name: "Budget", type: "number", format: "USD" },
  {
    id: "tags",
    name: "Tags",
    type: "multi",
    options: [
      { id: "roof", name: "Roof", color: "red" },
      { id: "wall", name: "Wall", color: "blue" },
    ],
  },
  { id: "day", name: "Day", type: "date" },
  { id: "lead", name: "Lead", type: "person" },
  {
    id: "twice",
    name: "Twice",
    type: "formula",
    formula: 'prop("budget") * 2',
  },
];

export const column = (id: string): Column => {
  const found = columns.find((c) => c.id === id);
  if (!found) throw new Error(`There is no column ${id}`);
  return found;
};

export const row = (
  id: string,
  values: Values = {},
  more: Partial<HqFile> = {},
): HqFile => fileWith({ id, parentId: DATABASE, props: { values }, ...more });

export const databaseFile = (props: Partial<DatabaseProps> = {}): HqFile =>
  fileWith({
    id: DATABASE,
    kind: "database",
    props: { ...startingProps(), columns, ...props },
  });

export const worldOf = (rows: HqFile[]): World<HqFile> =>
  createWorld<HqFile>({
    databases: new Map([[DATABASE, { columns, rows }]]),
    people: (id) => id[0].toUpperCase() + id.slice(1),
    files: (id) => id,
    locale: "en-US",
    now: "2026-12-16T12:00:00.000Z",
  });

export const viewWith = (change: Partial<NewView> = {}): View =>
  cleanView({ id: "all", type: "table", ...change }, columns);

export const ABOUT = { me: "ben", today: "2026-12-16", weekStart: 1 };
