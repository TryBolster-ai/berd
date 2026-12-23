import crypto from "node:crypto";
import { HQ_ITSELF } from "../files/brain.mjs";
import { FileError } from "../files/errors.mjs";

/* The page of a note is named after the message that tells people about it, and not
   after what it says. The history of a brain can be read by everyone who can read the
   brain, and names its documents, also those that are gone. A name with the title in
   it told them what someone had taken back.

   It also proves where a page is from. Anyone can post a message with a card for any
   page, but not one that this page is named after. */
const nameOf = (messageId) =>
  crypto.createHash("sha256").update(messageId).digest("hex").slice(0, 32);

/**
 * The pages that HQ makes of what people wrote.
 *
 * @param write puts a document in a brain, as `{ page }` with the id its page will have
 * @param erase takes a document out of a brain
 */
export function createSavedPages({ files, write, erase }) {
  const { tree, lookup } = files;

  const remove = async (fileId) => {
    const { trashed } = await lookup.open(HQ_ITSELF, fileId, "owner", {
      inTrash: true,
    });
    if (!trashed) await tree.trash(HQ_ITSELF, fileId);
    await tree.remove(HQ_ITSELF, fileId);
  };

  return {
    remove,

    /** Under HQ's own name, because the page is for others and the conversation was
        not. Always a new page: writing to one that is there replaces all it says. */
    async save({ messageId, brainId, title, text }) {
      const day = new Date().toISOString().slice(0, 10);
      const at = {
        repoId: brainId,
        relPath: `notes/${day}-${nameOf(messageId)}.md`,
      };
      try {
        const doc = { ...at, title, content: text, author: HQ_ITSELF };
        const fileId = await write(doc).page;
        if (!fileId) throw new Error("That brain is not connected any more");
        return fileId;
      } catch (err) {
        // Agents would find it, while nobody was told and no page could be deleted.
        erase(at);
        throw err;
      }
    },

    /**
     * Someone in a private conversation does not want others to know what was saved
     * from it. Deletes the page for everyone and for good, whoever changed it since.
     *
     * They used to be told to delete the page in Files. That only moved it to the
     * trash, where everyone who could read it still can, and only an admin could
     * delete it there. Copies that others made stay, and so does the git history on
     * the server's own disk, which nothing in HQ shows.
     *
     * @param message the row of HQ's message about it
     */
    async takeBack(message) {
      const fileId = JSON.parse(message.card_json || "null")?.fileId;
      if (!fileId) throw new FileError("There is no page in this message", 404);
      const contents = await lookup.withContents(fileId);
      const page = contents.find((f) => f.id === fileId);
      // Someone else was first.
      if (!page) return;
      if (!page.brain_path?.endsWith(`-${nameOf(message.id)}.md`))
        throw new FileError("Only an admin can delete this page for good", 403);
      // Others put them there, and they would go with it.
      if (contents.length > 1)
        throw new FileError(
          "There are other files in this page. Move them out of it first",
          409,
        );
      await remove(fileId);
    },
  };
}
