import { toast } from "sonner";
import { type HqFile, titleOf } from "../../types";
import { showSave, tellNotSaved } from "../saveState";
import { createSaver } from "../saving";
import type { OfficeFrame, WhatToWrite } from "./conversation";
import type { LiveList } from "./list";

/* What the header says about saving, and writing the file itself.

   What somebody types is safe as soon as it is in the server's list, a second or two
   later. That is what "Saved" means here. The file is written from that every now and
   then by one of the open editors, when the server asks. */

const NOT_WRITTEN =
  "HQ has your changes, but could not write them into the file yet. It tries again by itself.";
const UNREACHABLE =
  "HQ cannot be reached. Keep this tab open until your last changes have arrived.";

export function createOfficeSaver({
  file,
  list,
  frame,
}: {
  file: HqFile;
  list: LiveList;
  frame: OfficeFrame;
}) {
  let isTyping = false;
  let isReachable = true;
  let isRefused = false;
  let writing: Promise<void> | null = null;

  const isUnsent = () => isTyping || list.isUnsent();

  const show = () => {
    if (isUnsent() && !isReachable) showSave(file.id, "failed", UNREACHABLE);
    else if (isUnsent()) showSave(file.id, "saving");
    else if (isRefused) showSave(file.id, "failed", NOT_WRITTEN);
    else showSave(file.id, "saved");
  };

  const attempt = async (what: WhatToWrite) => {
    try {
      const { bytes, seq } = await frame.ask("exportFile", what);
      await list.putFile(seq, bytes);
      isRefused = false;
    } catch (err) {
      if (!list.isOver()) isRefused = true;
      throw err;
    } finally {
      show();
    }
  };

  const write = (what: WhatToWrite) => {
    writing = attempt(what).finally(() => {
      writing = null;
    });
    return writing;
  };

  return {
    show,
    isUnsent,
    /** The server asks for the file. The one that is on its way will do. */
    write: () => writing ?? write("listed"),
    /** The person changed something that the frame still has, or no longer has. */
    typing(on: boolean) {
      isTyping = on;
      show();
    },
    async send(sending: Promise<void>) {
      show();
      await sending.catch(() => {});
      show();
    },
    reachable(on: boolean) {
      isReachable = on;
      show();
    },

    /** Until the file has everything that was typed up to now. */
    async flush() {
      // One that began before this may lack the last words.
      await writing?.catch(() => {});
      if (isUnsent() || list.isUnwritten()) await write("typed");
    },

    /** The list went on without this tab. What only this tab has becomes a file of its
        own, so that nothing anybody typed is ever lost. Throws when that cannot be, and
        then the editor has the only copy. */
    async rescue() {
      if (!isUnsent()) return;
      const { bytes } = await frame.ask("exportFile", "shown");
      const saver = createSaver({
        file,
        read: () => bytes,
        onConflict: () => {},
      });
      try {
        const mine = await saver.keepAsCopy();
        toast(`Your last changes are in ${titleOf(mine)}`, {
          description: `They came too late for ${titleOf(file)}.`,
        });
      } catch (err) {
        tellNotSaved(file, new Blob([bytes]), err);
      } finally {
        void saver.close();
      }
    },
  };
}

export type OfficeSaver = ReturnType<typeof createOfficeSaver>;
