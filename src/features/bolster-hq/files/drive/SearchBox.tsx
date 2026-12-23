import { useMemo, useRef, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { titleOf } from "../types";
import { useFiles } from "../useFiles";
import { LineIcon } from "./LineIcon";
import { filesAt, type Place } from "./places";
import { driveActions, useDrive } from "./useDrive";
import { shortDate } from "./when";

export const SEARCH_ID = "drive-search";
const MOST_RECENT = 7;

/** What can be typed to narrow a search down. Clicking one types it. */
const OPERATORS: [string, string][] = [
  ["type:", "pdf, page, folder, image"],
  ["owner:", "me, or a name"],
  ["is:starred", "Your stars"],
  ["after:", "2026-01-31"],
  ["title:", "Only names"],
  ['"', "Exact words"],
  ["-", "Without a word"],
];

const NOBODY: ReadonlySet<string> = new Set();

/** One box for names and contents. The results take the place of the list, where
    they can be selected, moved and filtered like any file. Among the templates it looks
    for those, which no other search has.
    @param place the list that is open, or null for a folder */
export function SearchBox({ place }: { place: Place | null }) {
  const forTemplates = place === "templates";
  const query = useDrive((s) => s.query);
  const [focused, setFocused] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  /** From the box down to the recent files, and up again. */
  const goTo = (by: number) => {
    const stops = [
      ...(root.current?.querySelectorAll<HTMLElement>("input, [data-recent]") ??
        []),
    ];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    stops[at + by]?.focus();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: closes the list below when the keyboard leaves
    <div
      ref={root}
      className="relative flex-1 min-w-56 @3xl:flex-none @3xl:w-72"
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!root.current?.contains(e.relatedTarget)) setFocused(false);
      }}
      onKeyDown={(e) => {
        const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (by && !query) goTo(by);
        else if (e.key !== "Escape") return;
        else if (query) driveActions.search("");
        else (document.activeElement as HTMLElement | null)?.blur();
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <FaIcon
        name="search"
        className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
        style={{ color: "var(--b-pitch-500)" }}
      />
      <input
        ref={field}
        id={SEARCH_ID}
        type="search"
        value={query}
        onChange={(e) => driveActions.search(e.target.value)}
        placeholder={forTemplates ? "Search templates" : "Search files"}
        aria-label={
          forTemplates
            ? "Search templates"
            : "Search files, by name and by what is in them"
        }
        onKeyDown={(e) => {
          if (!query || !["ArrowDown", "Enter"].includes(e.key)) return;
          e.preventDefault();
          e.stopPropagation();
          driveActions.goToList();
        }}
        autoComplete="off"
        spellCheck={false}
        className="b-input w-full h-8 pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden"
      />
      {query ? (
        <button
          type="button"
          aria-label="Clear the search"
          onClick={() => {
            driveActions.search("");
            field.current?.focus();
          }}
          className="absolute right-1 inset-y-1 w-6 grid place-items-center rounded-(--b-radius-control) b-hover-btn"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <FaIcon name="x" className="w-3 h-3" />
        </button>
      ) : (
        <span
          aria-hidden="true"
          className="pointer-coarse:hidden absolute right-2 top-1/2 -translate-y-1/2 px-1.5 text-xs rounded-(--b-radius-control) pointer-events-none"
          style={{
            color: "var(--b-pitch-500)",
            border: "1px solid var(--b-line-card)",
            fontFamily: "var(--b-font-mono)",
          }}
        >
          /
        </span>
      )}
      {focused && !query && !forTemplates && (
        <BeforeTyping
          onType={(text) => {
            driveActions.search(text);
            field.current?.focus();
          }}
        />
      )}
    </div>
  );
}

/** The last files someone opened, which is what they mostly look for, and how to
    search closer. */
function BeforeTyping({ onType }: { onType: (text: string) => void }) {
  const files = useFiles((s) => s.files);
  const me = useBolsterHqStore((s) => s.currentUserId);
  const openFile = useBolsterHqStore((s) => s.openFile);
  const recent = useMemo(
    () =>
      filesAt("recent", files, { me, shared: NOBODY }).slice(0, MOST_RECENT),
    [files, me],
  );
  return (
    <div
      className="absolute right-0 left-0 @3xl:left-auto @3xl:w-96 top-full mt-1.5 z-30 b-card p-1.5"
      style={{ boxShadow: "var(--b-shadow-md)" }}
    >
      {recent.length > 0 && (
        <section aria-label="Recent files">
          <h2 className="b-eyebrow px-2.5 pt-1 pb-0.5">Recent</h2>
          {recent.map((f) => (
            <button
              key={f.id}
              type="button"
              data-recent
              onClick={() => openFile(f.id)}
              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-(--b-radius-control) text-sm text-left b-hover-btn"
              style={{ color: "var(--b-pitch)" }}
            >
              <LineIcon file={f} />
              <span className="flex-1 truncate">{titleOf(f)}</span>
              <span
                className="text-xs shrink-0"
                style={{ color: "var(--b-pitch-500)" }}
              >
                {shortDate(f.openedAt ?? f.updatedAt)}
              </span>
            </button>
          ))}
        </section>
      )}
      <section aria-label="Search closer" className="p-2.5 pb-1.5">
        <h2 className="b-eyebrow pb-2">Search closer</h2>
        <div className="flex flex-wrap gap-1.5">
          {OPERATORS.map(([text, help]) => (
            <button
              key={text}
              type="button"
              title={help}
              onClick={() => onType(text)}
              className="px-2 py-1 rounded-(--b-radius-control) text-xs b-hover-btn"
              style={{
                border: "1px solid var(--b-line-card)",
                color: "var(--b-pitch-700)",
              }}
            >
              <span style={{ fontFamily: "var(--b-font-mono)" }}>{text}</span>{" "}
              <span style={{ color: "var(--b-pitch-500)" }}>{help}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
