import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { MiniPersonAvatar } from "@/features/bolster-hq/components/DollArtwork";
import { FileIcon } from "@/features/bolster-hq/files/FileIcon";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { STAND_INS } from "@/features/bolster-hq/files/templates/standIns";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import type { HqPerson } from "@/features/bolster-hq/types";
import { tellProblem } from "@/features/bolster-hq/files/drive/tell";
import type { OpenPage } from "../../types";
import { findFiles, whereIs } from "../common/files";
import {
  afterSpace,
  type Suggestion,
  type SuggestSource,
} from "../suggest/types";
import {
  type Day,
  dayText,
  fullDayText,
  plusDays,
  dayOf,
  findDays,
} from "./dates";
import {
  insertMention,
  isInTemplate,
  mentionInTemplate,
  mentionNewPage,
  mentionOfDay,
  mentionOfFile,
  mentionOfPerson,
} from "./mentions";

const PEOPLE = 5;

/** People whose name, or one of its words, starts with what was typed. */
export function findPeople(query: string, most = PEOPLE): HqPerson[] {
  const { people, currentUserId } = useBolsterHqStore.getState();
  const q = query.toLowerCase().trim();
  const fits = (p: HqPerson) =>
    [p.name, ...p.name.split(/\s+/), p.handle.replace(/^@/, "")].some((n) =>
      n.toLowerCase().startsWith(q),
    );
  return (
    people
      .filter(fits)
      // Rarely themselves, but a to-do can be their own.
      .sort(
        (a, b) =>
          Number(a.id === currentUserId) - Number(b.id === currentUserId),
      )
      .slice(0, most)
  );
}

const personLine = (person: HqPerson): Suggestion => ({
  key: `person:${person.id}`,
  group: "People",
  label: person.name,
  detail: person.role,
  icon: <MiniPersonAvatar person={person} size={22} showOnlineDot={false} />,
  run: (editor, range) => insertMention(editor, range, mentionOfPerson(person)),
});

const dayLine = (day: Day): Suggestion => ({
  key: `day:${day}`,
  group: "Dates",
  label: dayText(day),
  detail: fullDayText(day),
  icon: <FaIcon name="calendar" className="mx-0.5 h-4 w-4 shrink-0" />,
  run: (editor, range) => insertMention(editor, range, mentionOfDay(day)),
});

const fileLine = (file: HqFile): Suggestion => ({
  key: `file:${file.id}`,
  group: "Pages and files",
  label: file.title || "Untitled",
  detail: whereIs(file),
  icon: <FileIcon file={file} className="mx-0.5 h-4 w-4" />,
  run: (editor, range) => insertMention(editor, range, mentionOfFile(file)),
});

const newPageLine = (title: string, page: OpenPage): Suggestion => ({
  key: "new",
  group: "New",
  label: title ? `New page “${title}”` : "New page",
  detail: "Inside this page",
  icon: <FaIcon name="plus" className="mx-0.5 h-4 w-4 shrink-0" />,
  makes: true,
  run: (editor, range) =>
    void mentionNewPage(editor, range, page, title).catch(tellProblem),
});

const files = (query: string, page: OpenPage, most: number) =>
  findFiles(query, { most: most + 1, from: page.id })
    .filter((f) => f.id !== page.id)
    .slice(0, most)
    .map(fileLine);

const standInLine = (which: "me" | "today"): Suggestion => ({
  key: `stand-in:${which}`,
  group: "Filled in when it is used",
  label: STAND_INS[which].name,
  detail: STAND_INS[which].about,
  icon: (
    <FaIcon
      name={which === "me" ? "user" : "calendar"}
      className="mx-0.5 h-4 w-4 shrink-0"
    />
  ),
  run: (editor, range) =>
    insertMention(editor, range, mentionInTemplate(which)),
});
/** First in a template, because the day it is written and whoever writes it are not what
    anyone wants in every copy. So that day is not offered there: two lines would say
    "Today". */
const standIns = (query: string, page: OpenPage) =>
  isInTemplate(page)
    ? (["today", "me"] as const)
        .filter((w) => STAND_INS[w].name.toLowerCase().startsWith(query))
        .map(standInLine)
    : [];

/** "@" for people, days, pages and files, as in Notion. */
const atSource: SuggestSource = {
  trigger: "@",
  label: "Mention",
  // An @ inside a word is an email address.
  after: afterSpace,
  spaces: true,
  find(query, page) {
    const today = dayOf(new Date());
    const days = (
      query ? findDays(query, today) : [today, plusDays(today, 1)]
    ).filter((day) => day !== today || !isInTemplate(page));
    return [
      ...standIns(query.trim().toLowerCase(), page),
      ...findPeople(query, query ? 8 : PEOPLE).map(personLine),
      ...days.map(dayLine),
      ...files(query, page, query ? 8 : 4),
      ...(query ? [newPageLine(query.trim(), page)] : []),
    ];
  },
};

/** "[[" and "+" are for pages and files only. */
const pageSource = (trigger: string): SuggestSource => ({
  trigger,
  label: "Link to a page",
  after: trigger === "+" ? (before) => /^$|\s/.test(before) : () => true,
  spaces: true,
  isMeant: trigger === "[[",
  // "+ " starts a list and "2 + 2" is a sum.
  least: trigger === "+" ? 1 : 0,
  find: (query, page) => [
    ...files(query, page, 8),
    ...(trigger === "[[" || query.length > 1
      ? [newPageLine(query.trim().replace(/\]+$/, ""), page)]
      : []),
  ],
});

export const mentionSources = [atSource, pageSource("[["), pageSource("+")];
