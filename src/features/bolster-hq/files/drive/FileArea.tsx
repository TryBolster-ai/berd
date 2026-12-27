import { useVirtualizer } from "@tanstack/react-virtual";
import {
  memo,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type HqFile, titleOf } from "../types";
import { RightClickMenu } from "../ui/Menu";
import type { Destination } from "./actions";
import { type AlsoItem, AlsoItems } from "./AlsoItems";
import { fileEntries } from "./fileEntries";
import { ColumnNames, FileRow } from "./FileRow";
import { FileTile } from "./FileTile";
import {
  COMPACT_ROW,
  GAP,
  gridLayout,
  LIST_ROW,
  listLayout,
  RESULT_ROW,
} from "./layout";
import { newEntries } from "./NewMenu";
import { SEARCH_ID } from "./SearchBox";
import { only } from "./selection";
import type { Moment, Sort } from "./sorting";
import { driveActions, useDrive, useLooks } from "./useDrive";
import { useDriveKeys } from "./useDriveKeys";
import { useFilePointer } from "./useFilePointer";
import { itemId, useItem } from "./useItem";
import type { SearchResults } from "./useSearch";

/** Drawn above and below what is on the screen, so that scrolling shows no gaps. */
const EXTRA_ROWS = 6;
const PADDING = 12;
const HEADER = 36;

/**
 * The files themselves, as a list or a grid. Only those on the screen are drawn, so
 * ten thousand scroll as smoothly as ten.
 *
 * Holds what is the same in both: selecting, dragging, the keyboard and the right
 * click.
 */
export function FileArea({
  files,
  sort,
  onSort,
  moment,
  results,
  to,
  goUp,
  empty,
  also = [],
}: {
  files: HqFile[];
  sort: Sort;
  onSort: (sort: Sort) => void;
  moment: Moment;
  results: SearchResults | null;
  to: Destination | null;
  /** Goes to what the open folder is in. Null at the top. */
  goUp: (() => void) | null;
  empty: ReactNode;
  /** What the folder holds besides its files, shown first. */
  also?: AlsoItem[];
}) {
  const { view, compact } = useLooks();
  const selection = useDrive((s) => s.selection);
  const area = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const width = useWidth(content);
  const isGrid = view === "grid";
  const layout = isGrid
    ? gridLayout(width)
    : listLayout(
        width,
        results ? RESULT_ROW : compact ? COMPACT_ROW : LIST_ROW,
      );
  const order = useMemo(() => files.map((f) => f.id), [files]);
  const { columns, rowHeight } = layout;
  const hasColumns = !isGrid && !results;
  const alsoBox = useRef<HTMLDivElement>(null);
  const alsoHeight = useHeight(alsoBox, also.length);
  // The files start below the names of the columns and below what else is in the folder.
  const above = (hasColumns ? HEADER : PADDING / 2) + alsoHeight;

  const rows = useVirtualizer({
    count: Math.ceil(files.length / columns),
    getScrollElement: () => area.current,
    estimateSize: () => rowHeight,
    overscan: EXTRA_ROWS,
    paddingEnd: PADDING * 2,
    // The names of the columns stay on top of the list.
    scrollMargin: above,
    scrollPaddingStart: above,
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rows have another height now
  useEffect(() => rows.measure(), [rowHeight]);

  const visit = useDrive((s) => s.visit);
  const query = useDrive((s) => s.query);
  const filters = useDrive((s) => s.filters);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another list starts at its top
  useEffect(() => {
    area.current?.scrollTo({ top: 0 });
  }, [visit, query, filters, sort.by, sort.down]);

  const { active } = selection;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the keyboard moves, not when others change the list
  useEffect(() => {
    const at = active === null ? -1 : order.indexOf(active);
    if (at >= 0) rows.scrollToIndex(Math.floor(at / columns));
  }, [active]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each time a list opens
  useEffect(() => {
    const from = document.activeElement;
    const searched = from?.id === SEARCH_ID;
    // From the button that opened it, so that arrows and "/" work right away. Not
    // when HQ opens, where nobody chose the list yet.
    if (!searched && !from?.closest("button")) return;
    area.current?.focus({ preventScroll: true });
    if (searched && files[0]) driveActions.select(only(files[0].id));
  }, [visit]);
  const renaming = useDrive((s) => s.renaming !== null);
  const renamed = useRef(false);
  useEffect(() => {
    // The field for the new name is gone, and the keyboard with it. Not when the list
    // opens: that marked the whole list as if someone had gone there with a key.
    if (
      renamed.current &&
      !renaming &&
      document.activeElement === document.body
    )
      area.current?.focus({ preventScroll: true });
    renamed.current = renaming;
  }, [renaming]);

  const pointer = useFilePointer(content, layout, files, order, to !== null);
  useDriveKeys({ files, columns, goUp, to });

  const chosen = files.filter((f) => selection.ids.has(f.id));
  const entries = chosen.length
    ? fileEntries(chosen, {
        onRename: (f) => driveActions.rename(f.id),
        onPreview: () => driveActions.preview(true),
        hasKeys: true,
      })
    : to
      ? newEntries(to)
      : [];

  return (
    <div className="@container relative flex-1 min-h-0 flex flex-col">
      <RightClickMenu entries={entries} onOpen={pointer.beforeMenu}>
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: a listbox and a grid both have a label */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a listbox and a grid are not static */}
        <div
          ref={area}
          role={isGrid ? "listbox" : "grid"}
          aria-label="Files"
          aria-multiselectable="true"
          aria-rowcount={isGrid ? undefined : files.length}
          aria-activedescendant={active ? itemId(active) : undefined}
          tabIndex={0}
          {...pointer.handlers}
          // Clicking a line gives it the keyboard, but the list is what a screen
          // reader follows to the active file.
          onFocus={(e) => {
            if (!(e.target as Element).closest("button, input"))
              area.current?.focus({ preventScroll: true });
          }}
          // Inside the list's card the lines go from edge to edge, as in Bolster's lists.
          // Tiles keep a margin. The list used to sit on the page with the page's margin.
          className={`peer focus-override isolate flex-1 min-h-0 overflow-y-auto b-scroll ${isGrid ? "px-3" : ""} [box-shadow:none] outline-none`}
        >
          {hasColumns && (files.length > 0 || also.length > 0) && (
            <div className="sticky top-0 z-10">
              <ColumnNames
                sort={sort}
                onSort={onSort}
                moment={moment}
                order={order}
              />
            </div>
          )}
          <div ref={alsoBox}>
            <AlsoItems
              items={also}
              isGrid={isGrid}
              rowHeight={compact ? COMPACT_ROW : LIST_ROW}
            />
          </div>
          {files.length === 0 && also.length === 0 && empty}
          <div
            ref={content}
            className="relative"
            style={{
              height: files.length ? rows.getTotalSize() : 0,
              marginTop: hasColumns ? 0 : PADDING / 2,
            }}
          >
            {width > 0 &&
              rows.getVirtualItems().map((row) => (
                <div
                  key={row.key}
                  role="presentation"
                  className={`absolute inset-x-0 top-0 ${isGrid ? "grid" : ""}`}
                  style={{
                    height: rowHeight - (isGrid ? GAP : 0),
                    transform: `translateY(${row.start - above}px)`,
                    ...(isGrid
                      ? {
                          gap: GAP,
                          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                        }
                      : {}),
                  }}
                >
                  {files
                    .slice(row.index * columns, (row.index + 1) * columns)
                    .map((file, i) => (
                      <Item
                        key={file.id}
                        file={file}
                        index={row.index * columns + i}
                        isGrid={isGrid}
                        compact={compact}
                        moment={moment}
                        results={results}
                      />
                    ))}
                </div>
              ))}
            {pointer.box && (
              <div
                aria-hidden="true"
                className="absolute rounded-sm pointer-events-none"
                style={{
                  left: pointer.box.left,
                  top: pointer.box.top,
                  width: pointer.box.right - pointer.box.left,
                  height: pointer.box.bottom - pointer.box.top,
                  background: "var(--b-selected-bg)",
                  border: "1px solid var(--b-focus)",
                }}
              />
            )}
          </div>
        </div>
      </RightClickMenu>
      {/* Once a file has the keyboard, that file shows it. This lies over the list,
          because the names of the columns cover the edge of the list itself. */}
      {!active && (
        <span
          aria-hidden="true"
          className="hidden peer-focus-visible:block absolute inset-0 pointer-events-none border-2 border-(--b-focus)"
        />
      )}
      <p className="sr-only" role="status">
        {selection.ids.size > 1
          ? `${selection.ids.size} files selected`
          : chosen[0]
            ? titleOf(chosen[0])
            : ""}
      </p>
    </div>
  );
}

/** Drawn again only when this file changes. Moving thousands gives a change for each,
    and drawing the whole list each time took longer than the moving. */
const Item = memo(function Item({
  file,
  index,
  isGrid,
  compact,
  moment,
  results,
}: {
  file: HqFile;
  index: number;
  isGrid: boolean;
  compact: boolean;
  moment: Moment;
  results: SearchResults | null;
}) {
  const props = useItem(file, index, {
    moment,
    words: results?.words,
    snippet: results?.snippets.get(file.id),
  });
  return isGrid ? (
    <FileTile {...props} />
  ) : (
    <FileRow {...props} compact={compact && !results} />
  );
});

function useHeight(ref: React.RefObject<HTMLElement | null>, count: number) {
  const [height, setHeight] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when what is in it changes
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref, count]);
  return height;
}

function useWidth(ref: React.RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return width;
}
