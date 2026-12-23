import type { Editor, Range } from "@tiptap/core";
import { KIND_LOOKS } from "@/features/bolster-hq/files/kinds";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { templateOf } from "@/features/bolster-hq/files/drive/tree";
import { STAND_INS } from "@/features/bolster-hq/files/templates/standIns";
import {
  fileActions,
  fileOf,
  useFiles,
} from "@/features/bolster-hq/files/useFiles";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import type { HqPerson } from "@/features/bolster-hq/types";
import type { OpenPage } from "../../types";
import { ownSpace } from "../common/afterSpace";
import { NO_ACCESS } from "../common/files";
import { keepPlace } from "../common/held";
import { type Day, dayOf, dayText } from "./dates";

export interface MentionAttrs {
  kind: "person" | "file" | "date";
  id: string;
  /** What it was called then, for where only the text goes, such as a download. */
  label: string;
}

/**
 * The name is saved with the page, where everyone who can open the page could find it.
 * So of a file that is not open to the whole company only its kind is saved.
 */
export const mentionOfFile = (file: HqFile): MentionAttrs => ({
  kind: "file",
  id: file.id,
  label: file.everyone ? file.title || "Untitled" : KIND_LOOKS[file.kind].name,
});
export const mentionOfPerson = (person: HqPerson): MentionAttrs => ({
  kind: "person",
  id: person.id,
  label: person.name,
});
export const mentionOfDay = (day: Day): MentionAttrs => ({
  kind: "date",
  id: day,
  // "Tomorrow" would be wrong the day after.
  label: dayText(day, "0000-01-01"),
});

/** Puts a mention in the text, and a space to go on writing after. */
export function insertMention(
  editor: Editor,
  range: Range,
  attrs: MentionAttrs,
) {
  const { doc } = editor.state;
  const next = doc.textBetween(
    range.to,
    Math.min(range.to + 1, doc.resolve(range.to).end()),
  );
  editor
    .chain()
    .focus()
    .insertContentAt(range, [
      { type: "mention", attrs },
      ...(next.startsWith(" ") ? [] : [{ type: "text", text: " " }]),
    ])
    .run();
  if (!next.startsWith(" ")) ownSpace(editor);
}

/** Whoever uses the template and the day they do, in its text. */
export const mentionInTemplate = (which: "me" | "today"): MentionAttrs => ({
  kind: which === "me" ? "person" : "date",
  id: STAND_INS[which].id,
  label: STAND_INS[which].name,
});

/** In a template it is the day someone uses it: the day it was written says nothing. */
export function insertToday(editor: Editor, page: OpenPage) {
  const { from, to } = editor.state.selection;
  insertMention(
    editor,
    { from, to },
    isInTemplate(page)
      ? mentionInTemplate("today")
      : mentionOfDay(dayOf(new Date())),
  );
}

export const isInTemplate = (page: OpenPage) =>
  templateOf(useFiles.getState().files, page.file()) !== null;

/** Makes a page inside this one and mentions it here. They go on writing meanwhile.
    When that fails, for example without a connection, what they typed is put back. */
export async function mentionNewPage(
  editor: Editor,
  range: Range,
  page: OpenPage,
  title: string,
) {
  const typed = editor.state.doc.textBetween(range.from, range.to);
  editor.chain().focus().deleteRange(range).run();
  const place = keepPlace(editor, range.from);
  try {
    const file = await fileActions.create({
      kind: "page",
      title,
      parentId: page.id,
    });
    const pos = place();
    if (pos !== null)
      insertMention(editor, { from: pos, to: pos }, mentionOfFile(file));
  } catch (err) {
    const pos = place();
    if (pos !== null)
      editor.view.dispatch(editor.state.tr.insertText(typed, pos));
    throw err;
  }
}

/** What a mention is called now, for whoever copies it. */
export function nameOfMention({ kind, id, label }: Partial<MentionAttrs>) {
  if (kind === "file") {
    const file = fileOf(id ?? "");
    return file ? file.title || "Untitled" : NO_ACCESS;
  }
  if (kind === "date") return label ?? "";
  const { people } = useBolsterHqStore.getState();
  return `@${people.find((p) => p.id === id)?.name ?? label}`;
}
