import { standIn } from "./standIns.js";
import { pack, unpack } from "./zip.js";

/* Pictures that a file only links to: they are on the web, or were on the computer of
   whoever made it. Text that was copied from a web page is full of them.

   The converter wants to fetch each one, cannot do that here, and never comes to an end.
   HQ does not fetch them either: a file could tell its maker that way who opens it, and
   when. So a box is shown in the place of each, and the link stays in the file, see
   putBack.js. */

const LINKS = /\.rels$/;
const LINK = /<Relationship\b[^>]*>/g;
const isLinkedPicture = (link) =>
  /\bType="[^"]*\/image"/.test(link) && /\bTargetMode="External"/i.test(link);

/** What a picture has as its `original` when the file only links to it. */
export const LINKED = "link";

/** For a file that is about to be opened.
    @param parts of the file, see zip.js. Changed in place.
    @returns the links by the label of what stands for them. None when every picture is
    in the file. */
export async function hideLinked(parts) {
  const hidden = new Map();
  for (const [name, part] of [...parts]) {
    if (!LINKS.test(name)) continue;
    const links = new TextDecoder().decode(await unpack(part));
    const folder = name.replace(/_rels\/[^/]+$/, "");
    const pictures = [];
    const changed = links.replace(LINK, (link) => {
      if (!isLinkedPicture(link)) return link;
      const label = `linked-${hidden.size + 1}.png`;
      hidden.set(label, {
        ext: LINKED,
        // As it is written there, with its marks for special signs.
        bytes: new TextEncoder().encode(/\bTarget="([^"]*)"/.exec(link)?.[1]),
      });
      pictures.push(label);
      return link
        .replace(/\s*\bTargetMode="[^"]*"/i, "")
        .replace(/\bTarget="[^"]*"/, `Target="media/${label}"`);
    });
    if (pictures.length === 0) continue;
    parts.set(name, await pack(new TextEncoder().encode(changed)));
    for (const label of pictures)
      parts.set(
        `${folder}media/${label}`,
        await pack(standIn(label), { store: true }),
      );
  }
  return hidden;
}
