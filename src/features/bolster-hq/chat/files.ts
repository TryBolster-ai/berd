/* Files on a message are kept in its text, one Markdown link per line at the end:
     [Plan.pdf](brain-blob://blob_12ab "application/pdf 20480")
   So they work wherever text does (replies, edits, drafts, offline) and an agent
   that reads the message sees what was attached. The title holds the type and
   size, which the card shows without a request. */
export interface MessageFile {
  id: string;
  name: string;
  type: string;
  size: number;
}

/** The server takes files as text inside a 16 MB request, which leaves this much. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const FILE_LINE =
  /^\[([^\]\n]+)\]\(brain-blob:\/\/(blob_[0-9a-f]+) "([^"\s]+) (\d+)"\)$/;

export function splitFiles(text: string): {
  body: string;
  files: MessageFile[];
} {
  const lines = text.split("\n");
  const files: MessageFile[] = [];
  while (lines.length > 0) {
    const match = lines[lines.length - 1].match(FILE_LINE);
    if (!match) break;
    files.unshift({
      id: match[2],
      name: match[1],
      type: match[3],
      size: Number(match[4]),
    });
    lines.pop();
  }
  return {
    body: files.length > 0 ? lines.join("\n").trimEnd() : text,
    files,
  };
}

export function joinFiles(body: string, files: MessageFile[]): string {
  if (files.length === 0) return body;
  const lines = files.map(
    (f) =>
      `[${f.name.replace(/[[\]\r\n]/g, " ").trim() || "File"}](brain-blob://${f.id} "${f.type.replace(/["\s]/g, "") || "application/octet-stream"} ${f.size}")`,
  );
  return [body.trimEnd(), lines.join("\n")].filter(Boolean).join("\n\n");
}

/** Pictures a browser can show. Others, SVG included, are offered as downloads. */
export const isPicture = (file: Pick<MessageFile, "type">) =>
  /^image\/(png|jpe?g|gif|webp|avif)$/.test(file.type);

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${Number((kb / 1024).toFixed(1))} MB`;
}
