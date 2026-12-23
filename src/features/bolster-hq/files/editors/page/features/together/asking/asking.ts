import type { Editor } from "@tiptap/core";
import { fileApi } from "../../../../../api";
import { newUndoStep } from "../../blocks/keys/step";
import { perEditor } from "../../inline/common/perEditor";
import type { OpenPage } from "../../types";
import {
  type About,
  aboutHere,
  isInLine,
  pageAround,
  rangeOfAbout,
  textOfAbout,
} from "./about";
import { putBelow, replaceAbout } from "./accept";
import type { Wish } from "./orders";
import { type Asked, instructionFor } from "./wishes";

export interface Asking {
  /** Null while the box is closed. */
  about: About | null;
  /** The text as it was when they began. */
  text: string;
  /** What was asked last, to ask it again or to go on from it. */
  asked: Asked | null;
  /** All the agent was given to read, but not what it answered. */
  given: string[];
  writing: boolean;
  answer: string;
  problem: string | null;
}

const CLOSED: Asking = {
  about: null,
  text: "",
  asked: null,
  given: [],
  writing: false,
  answer: "",
  problem: null,
};

const states = perEditor<Asking>(() => CLOSED);
const requests = new WeakMap<Editor, AbortController>();

export const askingOf = states.get;
export const useAsking = (editor: Editor) => states.use(editor, (s) => s);

/** Drawn in the page, so the page has to be drawn again. */
const redraw = (editor: Editor) =>
  editor.view.dispatch(editor.state.tr.setMeta("asking", true));

/** Opens the box for what is selected, or for the line someone is on. */
export function openAsking(
  editor: Editor,
  page: OpenPage,
  about = aboutHere(editor.state),
): boolean {
  if (page.readOnly || !about) return false;
  requests.get(editor)?.abort();
  states.set(editor, {
    ...CLOSED,
    about,
    text: textOfAbout(editor.state, about),
  });
  redraw(editor);
  return true;
}

/** Closes the box and lets go of an answer that was not used. */
export function closeAsking(editor: Editor) {
  requests.get(editor)?.abort();
  if (!askingOf(editor).about) return;
  states.set(editor, CLOSED);
  if (editor.isDestroyed) return;
  redraw(editor);
}

/** Asks, and shows the answer while it is written. The page stays as it is. */
export async function ask(editor: Editor, page: OpenPage, asked: Asked) {
  const { about, text, given } = askingOf(editor);
  if (!about) return;
  const around = pageAround(editor.state, about);
  requests.get(editor)?.abort();
  const request = new AbortController();
  requests.set(editor, request);
  const isMine = () => requests.get(editor) === request;
  states.set(editor, {
    asked,
    given: [
      ...new Set([
        ...given,
        around,
        text,
        asked.wish.text,
        asked.after?.change ?? "",
      ]),
    ],
    writing: true,
    answer: "",
    problem: null,
  });
  try {
    let answer = "";
    const parts = fileApi.suggest(
      page.id,
      {
        instruction: instructionFor(asked),
        around,
        ...(text && { text }),
      },
      request.signal,
    );
    for await (const part of parts) {
      if (!isMine() || request.signal.aborted) return;
      answer += part;
      states.set(editor, { answer });
    }
    if (isMine() && !answer.trim())
      states.set(editor, { problem: "There was no answer. Try again" });
  } catch (err) {
    if (isMine() && !request.signal.aborted)
      states.set(editor, { problem: (err as Error).message });
  } finally {
    if (isMine()) states.set(editor, { writing: false });
  }
}

/** Something chosen from the list or written by hand. Once there is an answer it is
    about that answer. */
export function askFor(editor: Editor, page: OpenPage, wish: Wish) {
  const { about, asked, answer } = askingOf(editor);
  if (!about) return;
  if (asked && answer)
    return ask(editor, page, {
      ...asked,
      after: { answer, change: wish.text },
    });
  return ask(editor, page, { wish, inLine: isInLine(editor.state, about) });
}

export function askAgain(editor: Editor, page: OpenPage) {
  const { asked } = askingOf(editor);
  if (asked) void ask(editor, page, asked);
}

/** Keeps what was written so far, which may be enough. */
export function stopWriting(editor: Editor) {
  requests.get(editor)?.abort();
  requests.delete(editor);
  states.set(editor, { writing: false });
}

const CHANGED =
  "Someone changed this text in the meantime. Press Replace again to use the answer anyway.";
const GONE =
  "The text this was about is no longer in the page. You can still copy the answer.";

/** Puts the answer in the page. Everything until then was only shown. */
export function acceptAnswer(editor: Editor, how: "replace" | "below") {
  const { about, answer, given, text, problem } = askingOf(editor);
  if (!about || !answer.trim()) return;
  const { state } = editor;
  if (!rangeOfAbout(state, about)) return states.set(editor, { problem: GONE });
  const changed = textOfAbout(state, about) !== text;
  if (how === "replace" && changed && problem !== CHANGED)
    return states.set(editor, { problem: CHANGED });
  const { tr } = state;
  const put = how === "replace" ? replaceAbout : putBelow;
  if (!put(tr, state, { about, answer, given }))
    return states.set(editor, { problem: GONE });
  // Alone, so that one undo takes back this and nothing typed around it.
  newUndoStep(state);
  editor.view.dispatch(tr.scrollIntoView());
  newUndoStep(editor.state);
  closeAsking(editor);
  editor.view.focus();
}
