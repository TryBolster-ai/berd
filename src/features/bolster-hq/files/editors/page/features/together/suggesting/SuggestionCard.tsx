import type { Editor } from "@tiptap/core";
import { useEffect, useRef } from "react";
import { FaIcon } from "../../../../../../components/FaIcon";
import { Face, useNames } from "../../../../../panels/people";
import { agoOf, exactly, useNow } from "../../../../../panels/when";
import { Floating, rectOfText } from "../../inline/common/Floating";
import type { OpenPage } from "../../types";
import { mayComment, startComment } from "../comments/startComment";
import { backToText } from "../backToText";
import type { Change } from "./changes";
import { saysOf } from "./looks";
import { mayOnlySuggest } from "./mode";
import { suggestedAt, whoOf } from "./piece";
import {
  chooseSuggestion,
  settleSuggestions,
  suggestionsIn,
} from "./ShowSuggestions";
import { useSuggestions } from "./useSuggestions";

/** Beside the suggestion someone clicked: whose it is, what it does, accepting or
    rejecting it, and saying something about it. People who may only comment can take
    back their own. */
export function SuggestionCard({
  editor,
  page,
}: {
  editor: Editor;
  page: OpenPage;
}) {
  const { active, changes } = useSuggestions(editor);
  if (!active) return null;
  const same = changes.filter(
    (c) => c.id === active.id && c.user === active.user,
  );
  return (
    <Floating
      editor={editor}
      anchor={() => rectOfText(editor, active.from, active.to)}
      onClose={() => chooseSuggestion(editor, null)}
      label="Suggestion"
      className="b-suggestion-card"
      room={150}
    >
      <Card
        key={`${active.id}:${active.from}`}
        editor={editor}
        page={page}
        change={active}
        others={same.length}
      />
    </Floating>
  );
}

function Card({
  editor,
  page,
  change,
  others,
}: {
  editor: Editor;
  page: OpenPage;
  change: Change;
  others: number;
}) {
  const { me, nameOf } = useNames();
  const now = useNow();
  const first = useRef<HTMLButtonElement>(null);
  const { personId, isAgent } = whoOf(change.user);
  const at = suggestedAt(change.id);
  const mayDecide = !page.readOnly && !mayOnlySuggest(page);
  const mayTakeBack = !page.readOnly && change.user === me;
  const discuss = () => {
    const { gone, come } = saysOf(editor.state.doc, change.from, change.to);
    chooseSuggestion(editor, null);
    // What stays or comes, and not the old and the new words in one.
    startComment(editor, page, change, come.text || gone.text);
  };
  const decide = (accept: boolean, which: Change | { id: string } = change) => {
    const keyboard = focusedByKeyboard();
    settleSuggestions(editor, accept, which);
    const { changes } = suggestionsIn(editor);
    // With the keyboard it goes on to the next one, so that a whole page can be
    // gone through with one key.
    const next = keyboard && changes.find((c) => c.from >= change.from);
    if (next) chooseSuggestion(editor, next);
    else backToText(editor);
  };

  useEffect(() => {
    if (focusedByKeyboard()) first.current?.focus();
  }, []);

  return (
    <div className="p-3 space-y-2.5 text-sm">
      <div className="flex items-center gap-2">
        <Face id={personId} size={24} />
        <span className="flex-1 min-w-0">
          <span className="block truncate font-medium leading-tight">
            {isAgent ? `Agent, for ${nameOf(personId)}` : nameOf(personId)}
          </span>
          {at && (
            <time
              className="block text-xs"
              dateTime={at.toISOString()}
              title={exactly(at.toISOString())}
              style={{ color: "var(--b-pitch-600)" }}
            >
              {agoOf(at.toISOString(), now)}
            </time>
          )}
        </span>
        {mayComment(page) && (
          <button
            type="button"
            aria-label="Comment"
            title="Comment"
            className="b-suggestion-say"
            onClick={discuss}
          >
            <FaIcon name="message" className="w-3.5 h-3.5" />
          </button>
        )}
        {mayDecide && (
          <span className="flex gap-1">
            <button
              ref={first}
              type="button"
              aria-label="Accept"
              title="Accept"
              className="b-suggestion-yes"
              onClick={() => decide(true)}
            >
              <FaIcon name="check" className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reject"
              title="Reject"
              className="b-suggestion-no"
              onClick={() => decide(false)}
            >
              <FaIcon name="x" className="w-3.5 h-3.5" />
            </button>
          </span>
        )}
      </div>
      <Says editor={editor} change={change} />
      {mayDecide && others > 1 && (
        <div
          className="flex items-center gap-1 -mb-1 text-xs"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <span className="flex-1">
            One of {others} {isAgent ? "from this request" : "made together"}
          </span>
          <button
            type="button"
            className="b-btn b-btn-ghost px-2"
            onClick={() => decide(true, { id: change.id })}
          >
            Accept {others}
          </button>
          <button
            type="button"
            className="b-btn b-btn-ghost px-2"
            onClick={() => decide(false, { id: change.id })}
          >
            Reject {others}
          </button>
        </div>
      )}
      {!mayDecide && mayTakeBack && (
        <button
          ref={first}
          type="button"
          className="b-btn b-btn-secondary w-full"
          onClick={() => decide(false)}
        >
          Take back
        </button>
      )}
    </div>
  );
}

/** Whether a button was reached with Tab or Enter and not with the mouse. */
const focusedByKeyboard = () =>
  Boolean(document.activeElement?.matches("button:focus-visible"));

const inWords = (names: string[]) => names.join(" and ");

/** "Replace this with that", for someone who cannot see the colours too. */
function Says({ editor, change }: { editor: Editor; change: Change }) {
  const { gone, come } = saysOf(editor.state.doc, change.from, change.to);
  const deletes = change.kinds.has("deletion");
  const adds = change.kinds.has("insertion");
  const sameText = deletes && adds && gone.text === come.text;
  const text = (words: typeof gone) =>
    words.text ? <q>{words.text}</q> : `a ${inWords(words.blocks) || "space"}`;
  return (
    <p className="b-suggestion-says">
      {sameText ? (
        <>
          <b>Change</b>{" "}
          {come.blocks.length > 0 && gone.blocks[0] !== come.blocks[0]
            ? `to a ${inWords(come.blocks)}`
            : "how this looks"}
        </>
      ) : deletes && adds ? (
        <>
          <b>Replace</b> {text(gone)} <b>with</b> {text(come)}
        </>
      ) : deletes ? (
        <>
          <b>Delete</b> {text(gone)}
        </>
      ) : (
        <>
          <b>Add</b> {text(come)}
        </>
      )}
    </p>
  );
}
