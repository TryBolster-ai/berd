import { type ReactNode, useContext } from "react";
import { titleOf } from "../../types";
import { useFile } from "../../useFiles";
import { labelOf } from "./blockLooks";
import { Formula } from "./Formula";
import { inkOf, Marked, wash } from "./marks";
import type { PageMark } from "./pageTree";
import type { Piece } from "./wordDiff";
import { useWriterName } from "./writers";

const DEEDS = {
  added: "Added",
  removed: "Deleted",
  restyled: "Looks different",
} as const;

/** Text with what was added underlined and what was deleted struck through, both
    in the colour of who did it. */
export function PieceText({ pieces }: { pieces: Piece[] }) {
  const marked = useContext(Marked);
  const nameOf = useWriterName();
  return pieces
    .filter((p) => marked || p.change !== "removed")
    .map((piece, i, all) => {
      const { change, author } = piece;
      const text = dressed(piece);
      if (!marked || change === "same")
        // biome-ignore lint/suspicious/noArrayIndexKey: a comparison never changes
        return <span key={i}>{text}</span>;
      const Tag = change === "removed" ? "del" : "ins";
      // "3" and "4" side by side would read as 34.
      const touches = change === "added" && all[i - 1]?.change === "removed";
      return (
        <Tag
          // biome-ignore lint/suspicious/noArrayIndexKey: a comparison never changes
          key={i}
          data-change={piece.starts || undefined}
          title={
            author ? `${DEEDS[change]} by ${nameOf(author)}` : DEEDS[change]
          }
          className={`rounded-[3px] box-decoration-clone ${touches ? "ml-0.5" : ""}`}
          style={{
            background: change === "restyled" ? undefined : wash(author, 14),
            textDecoration:
              change === "removed"
                ? "line-through"
                : `underline ${change === "restyled" ? "dotted" : "solid"}`,
            textDecorationColor: inkOf(author),
            textDecorationThickness: "1.5px",
            textUnderlineOffset: "3px",
            color: change === "removed" ? "var(--b-pitch-600)" : undefined,
          }}
        >
          {text}
        </Tag>
      );
    });
}

function dressed(piece: Piece): ReactNode {
  const { atom, change } = piece;
  if (atom?.type === "hardBreak")
    return (
      <>
        {/* A line break cannot be seen, so a new or deleted one gets a sign. */}
        {change !== "same" && "↵"}
        <br />
      </>
    );
  if (atom?.type === "mention") return <Mention attrs={atom.attrs ?? {}} />;
  if (atom?.type === "inlineMath")
    return <Formula latex={String(atom.attrs?.latex ?? "")} />;
  if (atom)
    return <span style={{ color: "var(--b-pitch-600)" }}>{labelOf(atom)}</span>;
  return piece.marks.reduce<ReactNode>(dress, piece.text);
}

/** A file shows its own title, and only to those who may open it. */
function Mention({ attrs }: { attrs: Record<string, unknown> }) {
  const isFile = attrs.kind === "file";
  const file = useFile(isFile ? String(attrs.id) : null);
  const name = isFile
    ? file
      ? titleOf(file)
      : "A file you cannot open"
    : `@${attrs.label ?? ""}`;
  return <span className="b-mention">{name}</span>;
}

function dress(text: ReactNode, { type, attrs = {} }: PageMark): ReactNode {
  switch (type) {
    case "bold":
      return <strong>{text}</strong>;
    case "italic":
      return <em>{text}</em>;
    case "underline":
      return <u>{text}</u>;
    case "strike":
      return <s>{text}</s>;
    case "code":
      return <code>{text}</code>;
    // What someone proposes. Nothing of it has happened yet.
    case "insertion":
      return <SuggestedText kind="add">{text}</SuggestedText>;
    case "deletion":
      return <SuggestedText kind="delete">{text}</SuggestedText>;
    case "highlight":
      return <mark>{text}</mark>;
    case "tint":
      return <span data-color={String(attrs.color)}>{text}</span>;
    case "link": {
      const href = String(attrs.href ?? "");
      return /^(https?|mailto):/i.test(href) ? (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {text}
        </a>
      ) : (
        <u>{text}</u>
      );
    }
    default:
      return text;
  }
}

function SuggestedText({
  kind,
  children,
}: {
  kind: "add" | "delete";
  children: ReactNode;
}) {
  return (
    <span
      title={`Suggested to ${kind}`}
      style={{
        borderBottom: kind === "add" ? "1.5px dashed" : undefined,
        textDecoration: kind === "delete" ? "line-through dashed" : undefined,
        color: "var(--b-pitch-600)",
      }}
    >
      {children}
    </span>
  );
}
