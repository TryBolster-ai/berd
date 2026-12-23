import type { ReactNode } from "react";
import { FileIcon } from "../FileIcon";
import { later } from "../later";
import type { HqFile } from "../types";
import { isTextTable } from "./kinds";
import { Drawn } from "./looks/Drawn";
import { PageLook } from "./looks/PageLook";
import { usePreview } from "./usePreview";
import "./previews.css";

const Icon = ({ file }: { file: HqFile }) => (
  <span className="b-look-icon">
    <FileIcon file={file} className="h-9 w-9 text-4xl" />
  </span>
);
/** Most previews are there at once, and an icon first would only flash. When one takes
    a moment, its icon comes in quietly. */
const Late = ({ file }: { file: HqFile }) => (
  <span className="b-look-late">
    <Icon file={file} />
  </span>
);

/* Tables need the code of databases, which a folder without one does not wait for. */
const TextTable = later(
  async () => (await import("./looks/TextTable")).TextTable,
  null,
  Icon,
);
const DatabaseLook = later(
  async () => (await import("./looks/DatabaseLook")).DatabaseLook,
  null,
  Icon,
);

/**
 * What is in a file, filling the box it is in: a picture of it, the start of its text or
 * its first rows, and otherwise its icon.
 *
 * Nobody can click in it or hear it read out. The name of the file is beside it.
 */
export function PreviewLook({ file }: { file: HqFile }) {
  return (
    <div className="b-look" aria-hidden="true" inert data-kind={file.kind}>
      {file.kind === "database" ? (
        <DatabaseLook file={file} empty={<Icon file={file} />} />
      ) : (
        <Loaded file={file} />
      )}
    </div>
  );
}

function Loaded({ file }: { file: HqFile }): ReactNode {
  const preview = usePreview(file);
  if (preview === undefined) return <Late file={file} />;
  if (preview === null && file.kind === "page" && file.cover)
    return <PageLook file={file} lines={[]} />;
  if (preview === null) return <Icon file={file} />;
  switch (preview.is) {
    case "page":
      return <PageLook file={file} lines={preview.lines} />;
    case "text":
      return isTextTable(file) ? (
        <TextTable file={file} text={preview.text} />
      ) : (
        <pre className="b-look-text">{preview.text}</pre>
      );
    case "picture":
      return (
        <>
          <Drawn data={preview.data} />
          {/* Or it would pass for a photo. */}
          {file.kind === "video" && <span className="b-look-play" />}
        </>
      );
  }
}
