import { type HqFile, titleOf } from "../types";

/** "Budget.final.XLSX" is "Budget.final" and "xlsx", as on the server. */
export function splitName(name: string): { title: string; ext: string } {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return /^[a-z0-9]{1,10}$/.test(ext)
    ? { title: name.slice(0, dot), ext }
    : { title: name, ext: "" };
}

export const joinName = ({ title, ext }: { title: string; ext: string }) =>
  ext ? `${title}.${ext}` : title;

/** The name, or the same with a number behind it when it is taken: "Plan (2)".
    Capitals do not count, because they do not on Windows and macOS either. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  const { title, ext } = splitName(name);
  let free = name;
  for (let n = 2; taken.has(free.toLowerCase()); n += 1)
    free = joinName({ title: `${title} (${n})`, ext });
  return free;
}

/** One file by its name, several by how many there are. */
export const nameThem = (files: Pick<HqFile, "title">[]) =>
  files.length === 1 ? `“${titleOf(files[0])}”` : `${files.length} files`;

/** What someone typed as a new name. An extension typed out of habit is dropped,
    because the file keeps its own. */
export function cleanName(typed: string, file: Pick<HqFile, "ext">): string {
  const name = typed.trim();
  const end = `.${file.ext}`;
  return file.ext && name.toLowerCase().endsWith(end)
    ? name.slice(0, -end.length).trim()
    : name;
}
