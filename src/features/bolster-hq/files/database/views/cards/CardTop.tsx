import { useEffect, useRef } from "react";
import { cn } from "@/shared/lib/cn";
import { paperLines } from "../../../drive/paper";
import { useThumb } from "../../../drive/thumbs";
import { showPicture } from "../../../editors/page/features/inline/common/pictures";
import { readCover } from "../../../editors/page/header/cover/cover";
import { FileIcon } from "../../../FileIcon";
import type { HqFile } from "../../../types";
import { useFile } from "../../../useFiles";
import type { Column, World } from "../../model";
import "../../../editors/page/header/header.css";

/** What a card shows above its name: the cover of its page, how its text starts, or
    the first of its files. Empty when there is none, so that cards stay in line. */
export function CardTop({
  row,
  show,
  column,
  world,
}: {
  row: HqFile;
  show: string;
  /** The column with files, when it is one. */
  column: Column | undefined;
  world: World<HqFile>;
}) {
  const [first] = (column ? (world.value(row, column) ?? []) : []) as string[];
  return (
    <div className="b-db-card-top" aria-hidden="true">
      {show === "cover" && <Cover cover={row.cover} />}
      {show === "page" && <Paper file={row} />}
      {first && <Attached id={first} />}
    </div>
  );
}

function Cover({ cover }: { cover: string | null }) {
  const is = readCover(cover);
  if (!is) return null;
  if (is.is === "gradient")
    return <div className={cn("b-cover-choice h-full", `is-${is.name}`)} />;
  return <Picture src={is.src} y={is.y} />;
}

function Picture({ src, y }: { src: string; y: number }) {
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (img.current) return showPicture(img.current, src);
  }, [src]);
  return (
    <img
      ref={img}
      alt=""
      draggable={false}
      style={{ objectPosition: `50% ${y}%` }}
    />
  );
}

function Paper({ file }: { file: HqFile }) {
  const thumb = useThumb(file);
  if (!thumb || !("text" in thumb)) return null;
  return (
    <div className="b-db-paper">
      {paperLines(thumb.text).map((line, i) => (
        <p
          // biome-ignore lint/suspicious/noArrayIndexKey: lines of a picture of a page
          key={i}
          className={line.look === "heading" ? "font-medium" : undefined}
        >
          {line.text}
        </p>
      ))}
    </div>
  );
}

function Attached({ id }: { id: string }) {
  const file = useFile(id);
  return file ? <Thumb file={file} /> : null;
}

function Thumb({ file }: { file: HqFile }) {
  const thumb = useThumb(file);
  if (thumb && "image" in thumb)
    return <img src={thumb.image} alt="" draggable={false} />;
  return (
    <div className="grid h-full place-items-center">
      <FileIcon file={file} className="h-8 w-8 text-3xl" />
    </div>
  );
}
