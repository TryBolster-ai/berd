import { useEffect, useRef } from "react";
import { cn } from "@/shared/lib/cn";
import { showPicture } from "../../../editors/page/features/inline/common/pictures";
import { readCover } from "../../../editors/page/header/cover/cover";
import { PageLook } from "../../../previews/looks/PageLook";
import { PreviewLook } from "../../../previews/PreviewLook";
import { usePreview } from "../../../previews/usePreview";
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

/** How the page begins. Its name is under it already. */
function Paper({ file }: { file: HqFile }) {
  const preview = usePreview(file);
  return preview?.is === "page" ? (
    <div className="b-look">
      <PageLook file={file} lines={preview.lines} onlyText />
    </div>
  ) : null;
}

function Attached({ id }: { id: string }) {
  const file = useFile(id);
  return file ? <PreviewLook file={file} /> : null;
}
