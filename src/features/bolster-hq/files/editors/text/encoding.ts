/* Text files as bytes. HQ shows every one as plain lines and saves it back the way
   it was: with Windows line ends when it had those, and with the mark at the start
   that some programs need.

   Files in an old encoding are read, and become UTF-8 when someone changes them. */

export interface TextFormat {
  /** Windows ends lines with two characters. A text field only knows one. */
  crlf: boolean;
  /** The three bytes that tell Excel and others that a file is UTF-8. */
  mark: boolean;
}

function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // What Windows programs in the West wrote before UTF-8. Never fails.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function readText(bytes: Uint8Array): {
  text: string;
  format: TextFormat;
} {
  const text = decode(bytes);
  const count = (end: string) => text.split(end).length - 1;
  return {
    text: text.replace(/\r\n?/g, "\n"),
    format: {
      // A mix is made the same all through, the way most of it is.
      crlf: count("\r\n") > count("\n") / 2,
      mark: bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf,
    },
  };
}

export const writeText = (text: string, { crlf, mark }: TextFormat) =>
  new Blob([
    ...(mark ? [new Uint8Array([0xef, 0xbb, 0xbf])] : []),
    crlf ? text.replace(/\n/g, "\r\n") : text,
  ]);
