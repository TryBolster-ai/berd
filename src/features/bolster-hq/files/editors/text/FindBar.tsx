import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { IconButton } from "../../screen/FileHeader";
import { MOST_FOUND } from "./finding";
import type { Find } from "./useFind";

/** Words to find and, for people who may change the file, what to put there. */
export function FindBar({ find, readOnly }: { find: Find; readOnly: boolean }) {
  const field = useRef<HTMLInputElement>(null);
  const [other, setOther] = useState("");
  const { words, found, index } = find;
  const none = Boolean(words) && found.length === 0;
  const count = `${found.length}${found.length === MOST_FOUND ? "+" : ""}`;

  useEffect(() => field.current?.select(), []);

  const onEnter = (work: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    work(e);
  };

  return (
    <search
      className="shrink-0 flex flex-wrap items-center gap-x-0.5 sm:gap-x-1 gap-y-2 px-3 py-2"
      style={{ borderBottom: "1px solid var(--b-line-card)" }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        find.close();
      }}
    >
      <input
        ref={field}
        value={words ?? ""}
        onChange={(e) => find.look(e.target.value)}
        onKeyDown={onEnter((e) => find.step(e.shiftKey ? -1 : 1))}
        placeholder="Find"
        aria-label="Find"
        className="b-input px-2.5 py-1 w-24 sm:w-44 grow sm:grow-0"
      />
      <span
        role="status"
        className="text-xs px-1.5 min-w-16 tabular-nums whitespace-nowrap"
        style={{ color: none ? "var(--b-danger-ink)" : "var(--b-pitch-600)" }}
      >
        {none ? "Not found" : words ? `${index + 1} of ${count}` : ""}
      </span>
      <IconButton
        icon="arrowUp"
        label="Previous"
        onClick={() => find.step(-1)}
      />
      <IconButton icon="arrowDown" label="Next" onClick={() => find.step(1)} />
      {!readOnly && (
        <div className="flex items-center gap-2 order-last sm:order-none basis-full sm:basis-auto sm:ml-2">
          <input
            value={other}
            onChange={(e) => setOther(e.target.value)}
            onKeyDown={onEnter(() => find.replace(other))}
            placeholder="Replace with"
            aria-label="Replace with"
            className="b-input px-2.5 py-1 w-36 min-w-0 grow"
          />
          <button
            type="button"
            className="b-btn b-btn-secondary"
            disabled={found.length === 0}
            onClick={() => find.replace(other)}
          >
            Replace
          </button>
          <button
            type="button"
            className="b-btn b-btn-secondary"
            disabled={found.length === 0}
            onClick={() => find.replaceAll(other)}
          >
            Replace all
          </button>
        </div>
      )}
      <span className="hidden sm:block flex-1" />
      <IconButton icon="x" label="Close find" onClick={find.close} />
    </search>
  );
}
