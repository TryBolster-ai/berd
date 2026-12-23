import { useEffect, useMemo, useRef, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import type { JSONContent } from "@tiptap/core";
import { fileApi } from "../../api";
import { StillPage } from "../../editors/page/version/StillPage";
import { Notice } from "../../FilesView";
import { type FileVersion, type HqFile, titleOf } from "../../types";
import { listOf } from "../people";
import { ChangedBlocks } from "./ChangedBlocks";
import { inkOf, Marked } from "./marks";
import { diffPages, type PageContent } from "./pageDiff";
import { useHistory } from "./useHistory";
import { useWriterName, writersIn } from "./writers";
import "../../editors/page/page.css";

const pageAt = async (fileId: string, versionId: string) =>
  (await fileApi.page(fileId, versionId)) as PageContent;

/**
 * A version of a page, with what changed since the one before it: what was added,
 * deleted or moved, by whom. The page editor shows it in place of the page.
 */
export function PageChanges({
  file,
  version,
}: {
  file: HqFile;
  version: FileVersion;
}) {
  const { history, problem: noHistory } = useHistory(file.id);
  const previous = history?.versions.find((v) => v.seq < version.seq);
  const ready = Boolean(history);
  const previousId = previous?.id ?? null;
  const [pages, setPages] = useState<[PageContent | null, PageContent]>();
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    let left = false;
    Promise.all([
      previousId ? pageAt(file.id, previousId) : null,
      pageAt(file.id, version.id),
    ]).then(
      (loaded) => !left && setPages(loaded),
      (err: Error) => !left && setProblem(err.message),
    );
    return () => {
      left = true;
    };
  }, [ready, file.id, previousId, version.id]);

  const diff = useMemo(
    () => pages && diffPages(pages[0], pages[1], writersIn(version)),
    [pages, version],
  );
  const failed = problem ?? (ready ? null : noHistory);
  if (failed) return <Notice title="This version did not open" text={failed} />;
  if (!diff || !pages)
    return (
      <div className="h-full grid place-items-center" role="status">
        <FaIcon
          name="refresh"
          spin
          className="w-4 h-4"
          style={{ color: "var(--b-pitch-500)" }}
        />
        <span className="sr-only">Opening</span>
      </div>
    );
  return (
    <Reader file={file} doc={pages[1].doc} diff={diff} first={!previousId} />
  );
}

function Reader({
  file,
  doc,
  diff,
  first,
}: {
  file: HqFile;
  doc: PageContent["doc"];
  diff: ReturnType<typeof diffPages>;
  first: boolean;
}) {
  const [marked, setMarked] = useState(true);
  const page = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(-1);
  const go = (to: number) => {
    const places =
      page.current?.querySelectorAll<HTMLElement>("[data-change]") ?? [];
    if (places.length === 0) return;
    const next = (to + places.length) % places.length;
    setAt(next);
    places[next].scrollIntoView({ block: "center", behavior: "smooth" });
    places[next].classList.remove("is-lit");
    // Asked for the size, so that the same place can light up twice.
    void places[next].offsetWidth;
    places[next].classList.add("is-lit");
  };
  return (
    <Marked value={marked}>
      <div className="h-full flex flex-col min-h-0">
        <Summary
          diff={diff}
          first={first}
          marked={marked}
          onMark={setMarked}
          at={at}
          onStep={(by) => go(at < 0 && by < 0 ? -1 : at + by)}
        />
        <div ref={page} className="flex-1 min-h-0 overflow-y-auto b-scroll">
          <div className="b-page-sheet">
            <h1 className="b-page-title">{titleOf(file)}</h1>
            {marked ? (
              <div className="b-page">
                <ChangedBlocks blocks={diff.blocks} />
              </div>
            ) : (
              <StillPage
                file={file}
                doc={doc as JSONContent}
                label="This version"
              />
            )}
          </div>
        </div>
      </div>
    </Marked>
  );
}

/** How much changed and whose colours are whose, with a way from one change to the
    next. */
function Summary({
  diff,
  first,
  marked,
  onMark,
  at,
  onStep,
}: {
  diff: ReturnType<typeof diffPages>;
  first: boolean;
  marked: boolean;
  onMark: (on: boolean) => void;
  at: number;
  onStep: (by: number) => void;
}) {
  const nameOf = useWriterName();
  const { changes, authors } = diff;
  return (
    <div
      className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 min-h-11 text-xs"
      style={{
        borderBottom: "1px solid var(--b-line-card)",
        color: "var(--b-pitch-600)",
      }}
    >
      <span role="status">
        {first
          ? "The first version of this page"
          : changes === 0
            ? "Nothing changed that can be seen"
            : at >= 0 && marked
              ? `Change ${at + 1} of ${changes}`
              : `${changes} ${changes === 1 ? "change" : "changes"}`}
      </span>
      {changes > 0 && (
        <>
          <ul
            className="flex flex-wrap gap-x-3"
            aria-label={`By ${listOf(authors.map(nameOf))}`}
          >
            {authors.map((id) => (
              <li key={id} className="flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ background: inkOf(id) }}
                />
                <span className="first-letter:uppercase inline-block">
                  {nameOf(id)}
                </span>
              </li>
            ))}
          </ul>
          <span className="flex-1" />
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={marked}
              onChange={(e) => onMark(e.target.checked)}
              style={{ accentColor: "var(--b-check)" }}
            />
            Show changes
          </label>
          <span className="flex">
            <Arrow
              icon="arrowUp"
              label="Change before"
              disabled={!marked}
              onClick={() => onStep(-1)}
            />
            <Arrow
              icon="arrowDown"
              label="Next change"
              disabled={!marked}
              onClick={() => onStep(1)}
            />
          </span>
        </>
      )}
    </div>
  );
}

function Arrow({
  icon,
  label,
  ...props
}: {
  icon: "arrowUp" | "arrowDown";
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className="p-2 rounded-(--b-radius) b-hover-btn disabled:opacity-40"
      {...props}
    >
      <FaIcon name={icon} className="w-3.5 h-3.5" />
    </button>
  );
}
