import { pack, unpack } from "../src/files/zip.js";

/** Parts of an office file from plain text, for the tests. */
export async function partsOf(texts) {
  const parts = new Map();
  for (const [name, text] of Object.entries(texts))
    parts.set(
      name,
      await pack(
        typeof text === "string" ? new TextEncoder().encode(text) : text,
      ),
    );
  return parts;
}
export const textIn = async (parts, name) =>
  new TextDecoder().decode(await unpack(parts.get(name)));
