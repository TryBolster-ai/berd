import type { FaIconName } from "../components/FaIcon";
import type { FileKind, HqFile } from "./types";

/** How each kind is shown. The colours are the ones people know these files by. */
export const KIND_LOOKS: Record<
  FileKind,
  { name: string; icon: FaIconName; color: string }
> = {
  folder: { name: "Folder", icon: "folder", color: "var(--b-pitch-600)" },
  page: { name: "Page", icon: "fileText", color: "var(--b-pitch-600)" },
  database: { name: "Database", icon: "table", color: "var(--b-pitch-600)" },
  document: { name: "Document", icon: "fileWord", color: "#3b78e7" },
  sheet: { name: "Spreadsheet", icon: "fileExcel", color: "#1e9e5a" },
  slides: { name: "Slides", icon: "filePowerpoint", color: "#e08600" },
  pdf: { name: "PDF", icon: "filePdf", color: "#de3f3f" },
  image: { name: "Image", icon: "image", color: "#8b5cf6" },
  video: { name: "Video", icon: "video", color: "#8b5cf6" },
  audio: { name: "Audio", icon: "music", color: "#8b5cf6" },
  text: { name: "Text", icon: "codeBlock", color: "var(--b-pitch-600)" },
  other: { name: "File", icon: "file", color: "var(--b-pitch-600)" },
};

/** Other files can go inside these. Pages hold pages, as in Notion. */
export const holdsFiles = (file: Pick<HqFile, "kind">) =>
  file.kind === "folder" || file.kind === "page" || file.kind === "database";

const UNITS = ["B", "KB", "MB", "GB"];
export function sizeText(bytes: number) {
  let n = bytes;
  let unit = 0;
  while (n >= 1000 && unit < UNITS.length - 1) {
    n /= 1000;
    unit += 1;
  }
  return `${n < 10 && unit > 0 ? n.toFixed(1) : Math.round(n)} ${UNITS[unit]}`;
}
