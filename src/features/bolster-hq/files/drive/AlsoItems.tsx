import type { ReactNode } from "react";
import { COLUMNS } from "./FileRow";

/** Something in a folder that is not a file of it: a product, a channel, a page, a
    website or a file kept elsewhere, put there in Stuff. */
export interface AlsoItem {
  id: string;
  title: string;
  /** What it is, in words: "Product", "Channel" and so on. */
  kind: string;
  icon: ReactNode;
  unread: number;
  open?: () => void;
}

/**
 * What a folder holds besides its files, as lines of the same list, or as tiles above
 * the grid. They used to be small buttons above the list, which said "No files in this
 * folder" when a product was all that was in it.
 *
 * Not selectable and not moved with the keyboard: those act on files. A click opens it.
 */
export function AlsoItems({
  items,
  isGrid,
  rowHeight,
}: {
  items: AlsoItem[];
  isGrid: boolean;
  rowHeight: number;
}) {
  if (!items.length) return null;
  if (isGrid)
    return (
      <ul
        aria-label="Also in this folder"
        className="grid gap-3 pt-3 grid-cols-[repeat(auto-fill,minmax(168px,1fr))]"
      >
        {items.map((item) => (
          <li key={item.id} className="min-w-0">
            <button
              type="button"
              aria-label={item.title}
              title={item.kind}
              onClick={item.open}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-(--b-radius-card) text-sm text-left b-hover-btn"
              style={{
                border: "1px solid var(--b-line-card)",
                background: "var(--b-white)",
                color: "var(--b-pitch)",
              }}
            >
              <Tile>{item.icon}</Tile>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.title}</span>
                <span
                  className="block truncate text-xs"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  {item.kind}
                </span>
              </span>
              <Unread count={item.unread} />
            </button>
          </li>
        ))}
      </ul>
    );
  return (
    <ul aria-label="Also in this folder">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            aria-label={item.title}
            title={item.kind}
            onClick={item.open}
            className={`group w-full ${COLUMNS} text-sm text-left b-hover-btn`}
            style={{
              height: rowHeight,
              borderBottom: "1px solid var(--b-line-card)",
              color: "var(--b-pitch)",
            }}
          >
            {/* Where the tick box of a file is, so the columns stay in line. */}
            <span />
            <span className="flex items-center gap-3 min-w-0">
              <Tile>{item.icon}</Tile>
              <span className="truncate font-medium">{item.title}</span>
              <Unread count={item.unread} />
            </span>
            <span className="hidden @3xl:flex min-w-0">
              <span
                className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 truncate"
                style={{
                  background: "var(--b-cement-200)",
                  color: "var(--b-pitch-700)",
                }}
              >
                {item.kind}
              </span>
            </span>
            <Dash />
            <Dash wide />
            <Dash wide />
            <span />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Tile({ children }: { children: ReactNode }) {
  return (
    <span
      className="shrink-0 grid place-items-center w-9 h-9 rounded-lg [&_svg]:w-4 [&_svg]:h-4 [&_img]:w-5 [&_img]:h-5"
      style={{ background: "var(--b-cement-200)" }}
    >
      {children}
    </span>
  );
}

function Dash({ wide = false }: { wide?: boolean }) {
  return (
    <span
      className={wide ? "hidden @3xl:block" : ""}
      style={{ color: "var(--b-pitch-400)" }}
    >
      —
    </span>
  );
}

function Unread({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span
      className="shrink-0 text-[11px] leading-4 font-medium rounded-full px-1.5"
      style={{ background: "var(--b-yellow)", color: "#111" }}
    >
      {count}
    </span>
  );
}
