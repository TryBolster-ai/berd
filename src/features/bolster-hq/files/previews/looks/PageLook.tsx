import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";
import { HQ_PICTURE } from "../../editors/page/features/inline/common/pictures";
import { readCover } from "../../editors/page/header/cover/cover";
import { FileIcon } from "../../FileIcon";
import { type HqFile, titleOf } from "../../types";
import { OwnIcon } from "../../ui/OwnIcon";
import { useFile } from "../../useFiles";
import type { PageLine } from "../types";
import { usePreview } from "../usePreview";
import { Drawn } from "./Drawn";
// For the colors of covers.
import "../../editors/page/header/header.css";

/**
 * The top of a page as whoever opens it sees it. Not the page editor, which would be far
 * too slow for a grid of them: only what can be told apart at this size.
 *
 * @param file a file, or a template that is not one yet
 * @param onlyText without its cover, icon and name, where those are beside it
 * @param children what is under the lines
 */
export function PageLook({
  file,
  lines,
  onlyText = false,
  children,
}: {
  file: Pick<HqFile, "cover" | "icon" | "title">;
  lines: PageLine[];
  onlyText?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="b-look-page">
      {!onlyText && <Cover cover={file.cover} />}
      <div className="b-look-paper">
        {!onlyText && file.icon && (
          <span className="b-look-emoji">
            <OwnIcon icon={file.icon} />
          </span>
        )}
        {!onlyText && file.title && (
          <p className="b-h b-look-title">{file.title}</p>
        )}
        {lines.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines have nothing else
          <Line key={i} line={line} />
        ))}
        {children}
      </div>
    </div>
  );
}

function Cover({ cover }: { cover: string | null }) {
  const is = readCover(cover);
  if (!is) return null;
  if (is.is === "gradient")
    return (
      <div className={cn("b-look-cover b-cover-choice", `is-${is.name}`)} />
    );
  return (
    <div className="b-look-cover">
      <Picture id={is.src.slice(HQ_PICTURE.length)} y={is.y} />
    </div>
  );
}

/** Another file in the page, in its own small picture. */
function Picture({ id, y = 50 }: { id: string; y?: number }) {
  const preview = usePreview(useFile(id));
  if (preview?.is !== "picture") return null;
  return <Drawn data={preview.data} style={{ objectPosition: `50% ${y}%` }} />;
}

function Attached({ id }: { id: string }) {
  const file = useFile(id);
  // Not shared with whoever looks, and nobody is told that here.
  if (!file) return null;
  return (
    <p className="b-look-item">
      <FileIcon file={file} className="h-[1em] w-[1em]" />
      <span>{titleOf(file)}</span>
    </p>
  );
}

const deep = (depth = 0) =>
  depth ? { paddingLeft: `${depth * 1.4}em` } : undefined;

function Line({ line }: { line: PageLine }): ReactNode {
  switch (line.look) {
    case "heading":
      return (
        <p className={cn("b-h b-look-heading", line.level > 2 && "is-small")}>
          {line.text}
        </p>
      );
    case "item":
      return (
        <p className="b-look-item" style={deep(line.depth)}>
          {line.done === undefined ? (
            <span className="b-look-mark">{line.mark}</span>
          ) : (
            <span className={cn("b-look-tick", line.done && "is-done")} />
          )}
          <span>{line.text}</span>
        </p>
      );
    case "cells":
      return (
        <div className={cn("b-look-cells", line.isHead && "is-head")}>
          {line.cells.map((cell, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: cells have nothing else
            <span key={i}>{cell}</span>
          ))}
        </div>
      );
    case "rule":
      return <hr />;
    case "picture":
      return (
        <div className="b-look-picture">
          <Picture id={line.id} />
        </div>
      );
    case "file":
      return <Attached id={line.id} />;
    default:
      return (
        <p className={`is-${line.look}`} style={deep(line.depth)}>
          {line.text}
        </p>
      );
  }
}
