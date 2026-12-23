import { markdownToPage } from "../../shared/page/format.mjs";
import { cleanColumn, cleanView, TITLE } from "../database/shared/index.mjs";
import { pageStart } from "../previews/pageStart.mjs";
import bugTriage from "./ready/bugTriage.mjs";
import clientOnboarding from "./ready/clientOnboarding.mjs";
import decisionRecord from "./ready/decisionRecord.mjs";
import hiringScorecard from "./ready/hiringScorecard.mjs";
import meetingNotes from "./ready/meetingNotes.mjs";
import productSpec from "./ready/productSpec.mjs";
import projectBrief from "./ready/projectBrief.mjs";
import weeklyUpdate from "./ready/weeklyUpdate.mjs";

/* The templates that come with HQ. They are data in this folder and not files, so no
   list has them until someone uses one, a new version of HQ can improve them, and a
   company that wants one another way uses it and saves that as its own.

   Each is written the way an agent would write it: a page in Markdown and a database
   with its columns, views and rows. `inside` is what the page or database has in it.
   The text names those by "ready-<template>-<key>". */

const TEMPLATES = [
  meetingNotes,
  projectBrief,
  productSpec,
  decisionRecord,
  weeklyUpdate,
  bugTriage,
  clientOnboarding,
  hiringScorecard,
];

/** Before every id, so that none is ever that of a file. */
const READY = "ready-";

/** @param rowName what one row is, over the column with the names */
function databaseProps({ rowName = "Name", columns, views, next = 1 }) {
  const all = [{ id: TITLE, name: rowName, type: "title" }, ...columns].map(
    cleanColumn,
  );
  return {
    columns: all,
    removed: [],
    views: views.map((v) => cleanView(v, all)),
    next,
  };
}

/** A template as the parts that copying.mjs makes files of. */
function partsOf(made, id = READY + made.id, parentId = null) {
  const { values, number } = made;
  const props = made.database
    ? databaseProps(made.database)
    : { ...(values && { values }), ...(number && { number }) };
  return [
    {
      id,
      parentId,
      kind: made.database ? "database" : "page",
      title: made.title,
      icon: made.icon ?? null,
      cover: made.cover ?? null,
      ext: "",
      mime: "",
      props: made.isForRows ? { ...props, template: true } : props,
      isPrivate: false,
      read: async () =>
        made.database ? {} : { doc: markdownToPage(made.page?.trim() ?? "") },
    },
    ...(made.inside ?? []).flatMap((part, i) =>
      partsOf(part, `${id}-${part.key ?? i + 1}`, id),
    ),
  ];
}

const parts = new Map();

/** The parts of one, or undefined when none is called that. Read when it is first
    used, because most are not on most days. */
export function readyParts(id) {
  const made = TEMPLATES.find((t) => READY + t.id === id);
  if (!made) return undefined;
  if (!parts.has(id)) parts.set(id, partsOf(made));
  return parts.get(id);
}

let list;

/** All of them, to choose from: how each looks, what it is for, and for a small picture
    of it the `lines` a page begins with, as in previews/, or the columns in the `props`
    of a database. */
export function readyTemplates() {
  list ??= TEMPLATES.map((made) => {
    const [{ id, kind, title, icon, cover, props }] = partsOf(made);
    const { about, page = "" } = made;
    return {
      id,
      kind,
      title,
      icon,
      cover,
      props,
      about,
      lines: made.database ? [] : pageStart(markdownToPage(page.trim())),
    };
  });
  return list;
}
