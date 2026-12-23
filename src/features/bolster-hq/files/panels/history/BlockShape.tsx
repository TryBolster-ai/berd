import type { CSSProperties, ReactNode } from "react";
import { Card, LinkedFile, Picture } from "./BlockCards";
import { blockName, labelOf } from "./blockLooks";
import { Formula } from "./Formula";
import type { ChangedBlock } from "./pageDiff";
import { PieceText } from "./PieceText";

export interface BlockMark {
  title?: string;
  style?: CSSProperties;
  "data-change"?: boolean;
}

/** The names the page's styles go by, see editors/page/features/blocks/looks. */
const lookOf = ({ attrs }: ChangedBlock) => ({
  "data-tint": attrs.tint ? String(attrs.tint) : undefined,
  "data-indent": attrs.indent ? Number(attrs.indent) : undefined,
});

/**
 * A block as people know it from the page, to read and not to edit. It has the
 * page's own names for its styles, so it looks the same. A kind it does not know
 * shows as the text or the blocks in it, or else by its name.
 */
export function BlockShape({
  block,
  mark,
  label,
  children,
}: {
  block: ChangedBlock;
  mark?: BlockMark;
  label?: ReactNode;
  /** The blocks in it, drawn. */
  children: ReactNode;
}) {
  const { type, attrs, pieces, blocks } = block;
  const text = pieces && <PieceText pieces={pieces} />;
  const inside = text ?? children;
  const look = lookOf(block);
  const aligned = {
    ...look,
    style: { textAlign: attrs.textAlign as CSSProperties["textAlign"] },
  };
  switch (type) {
    case "paragraph":
      return (
        <p {...aligned} className="min-h-[1lh]">
          {text}
        </p>
      );
    case "heading": {
      const Heading =
        `h${Math.min(Math.max(Number(attrs.level) || 1, 1), 6)}` as "h1";
      return <Heading {...aligned}>{text}</Heading>;
    }
    case "codeBlock":
      return (
        <pre {...look} className="b-scroll">
          <code>{text}</code>
        </pre>
      );
    case "blockquote":
      return <blockquote {...look}>{inside}</blockquote>;
    case "bulletList":
      return <ul {...look}>{inside}</ul>;
    case "orderedList":
      return (
        <ol {...look} start={Number(attrs.start) || 1}>
          {inside}
        </ol>
      );
    case "taskList":
      return (
        <ul {...look} data-type="taskList">
          {inside}
        </ul>
      );
    case "listItem":
      return (
        <li
          {...look}
          {...mark}
          className={mark && "pl-2"}
          // A deleted item has no number, so the others keep theirs.
          style={
            block.change === "removed"
              ? {
                  ...mark?.style,
                  counterIncrement: "list-item 0",
                  listStyle: "none",
                }
              : mark?.style
          }
        >
          {label}
          {inside}
        </li>
      );
    case "taskItem":
      return (
        <li
          {...look}
          {...mark}
          data-type="taskItem"
          data-checked={Boolean(attrs.checked)}
          className={mark && "pl-2"}
        >
          <label>
            <input
              type="checkbox"
              checked={Boolean(attrs.checked)}
              readOnly
              disabled
              aria-label={attrs.checked ? "Done" : "Not done"}
            />
          </label>
          <div>
            {label}
            {inside}
          </div>
        </li>
      );
    // Always open, because a change in a closed one would not be seen.
    case "details":
      return (
        <div
          {...look}
          data-type="details"
          data-level={attrs.level ? String(attrs.level) : undefined}
          className="is-open"
        >
          <button type="button" disabled aria-hidden="true" tabIndex={-1} />
          <div>{inside}</div>
        </div>
      );
    case "detailsSummary":
      return <summary>{text}</summary>;
    case "detailsContent":
      return (
        <div data-type="detailsContent" className="block!">
          {inside}
        </div>
      );
    case "table":
      return (
        <div {...look} className="overflow-x-auto b-scroll">
          <table className="border-collapse">
            <tbody>{inside}</tbody>
          </table>
        </div>
      );
    case "tableRow":
      return <tr {...mark}>{inside}</tr>;
    case "tableCell":
    case "tableHeader": {
      const Cell = type === "tableHeader" ? "th" : "td";
      return (
        <Cell
          {...look}
          {...mark}
          colSpan={Number(attrs.colspan) || 1}
          rowSpan={Number(attrs.rowspan) || 1}
          className="px-2.5 py-1.5 text-left align-top min-w-20"
          style={{
            ...mark?.style,
            border: "1px solid var(--b-line-card)",
            fontWeight: type === "tableHeader" ? 500 : undefined,
          }}
        >
          {label}
          {inside}
        </Cell>
      );
    }
    case "columns":
      return (
        <div {...look} data-type="columns">
          {inside}
        </div>
      );
    case "column":
      return (
        <div
          {...mark}
          data-type="column"
          className={mark && "pl-2"}
          style={
            {
              ...mark?.style,
              "--share": Number(attrs.width) || 1,
            } as CSSProperties
          }
        >
          {label}
          {inside}
        </div>
      );
    case "callout":
      return (
        <div
          {...look}
          data-type="callout"
          data-tone={attrs.tone ? String(attrs.tone) : undefined}
        >
          {Boolean(attrs.icon) && (
            <span className="b-callout-icon" aria-hidden="true">
              {String(attrs.icon)}
            </span>
          )}
          <div className="b-callout-body">{inside}</div>
        </div>
      );
    case "horizontalRule":
      return <hr />;
    case "blockMath":
      return <Formula latex={String(attrs.latex ?? "")} isBlock />;
    case "image":
      return <Picture block={block} />;
    case "fileBlock":
    case "pageLink":
    case "database":
      return <LinkedFile id={String(attrs.id)} />;
    default:
      if (text) return <div>{text}</div>;
      return blocks.length > 0 ? (
        <section aria-label={blockName(type)}>{inside}</section>
      ) : (
        <Card>{labelOf(block)}</Card>
      );
  }
}
