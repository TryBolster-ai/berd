import { toast } from "sonner";
import { type HqFile, titleOf } from "../../types";
import { showSave, tellNotSaved } from "../saveState";
import { createSaver } from "../saving";
import type { OfficeFrame } from "./conversation";
import type { LiveList } from "./list";

/* What the header says about saving, and writing the file itself.

   What somebody types is safe as soon as it is in the server's list, a second or two
   later. That is what "Saved" means here. The file is written from that every now and
   then by one of the open editors, when the server asks. */

const NOT_WRITTEN =
  "HQ has your changes, but could not write them into the file yet. It tries again by itself.";
const ONLY_HERE =
  "This is in the open file, but HQ could not be reached to keep it yet. Do not do it again. Look at the file later.";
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
  let rescuing: Promise<void> | null = null;

  const isUnsent = () => isTyping || list.isUnsent();

  const show = () => {
    if (isUnsent() && !isReachable) showSave(file.id, "failed", UNREACHABLE);
    else if (isUnsent()) showSave(file.id, "saving");
    else if (isRefused) showSave(file.id, "failed", NOT_WRITTEN);
    else showSave(file.id, "saved");
  };

  const attempt = async () => {
    try {
      const { bytes, seq } = await frame.ask("exportFile");
      await list.putFile(seq, bytes);
      isRefused = false;
    } catch (err) {
      if (!list.isOver()) isRefused = true;
      throw err;
    } finally {
      show();
    }
  };

  const write = () => {
    writing ??= attempt().finally(() => {
      writing = null;
    });
    return writing;
  };

  /** @returns whether there was anything that only this tab had */
  const keepRest = async (isReplaced: boolean) => {
    const isLost = isReplaced && list.isOwnUnwritten();
    const rest = frame.ask("rescue", isLost);
    // It stays on screen until the new one is there, and typing in it would be for
    // nothing. Comes after the question, because the frame takes one after the other.
    frame.tell("setReadOnly", true);
    const bytes = await rest;
    if (!bytes) return false;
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
    return true;
  };

  /** Until the list has everything that was done in this tab up to now. The frame is
      asked, because what it says by itself comes a moment late. Somebody who typed a word
      and went elsewhere in that moment would lose it. */
  const handOver = () => frame.ask("handOver");

  return {
    show,
    isUnsent,
    handOver,
    /** What an agent hears about its steps, once HQ has them too. It used to hear that they
        were done as soon as they were on screen, and when the tab was closed in that
        moment, they were gone.
        @param said the answer to each step */
    async confirmed(said: string[]) {
      const isKept = await handOver().then(
        () => true,
        () => false,
      );
      return isKept ? said : [...said, ONLY_HERE];
    },
    /** The server asks for the file. The one that is on its way will do. */
    write,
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
      await handOver();
      // One that began before this may lack the last words.
      await writing?.catch(() => {});
      if (list.isUnwritten()) await write();
    },

    /** The list went on without this tab. What only this tab has becomes a file of its
        own, so that nothing anybody typed is ever lost. Throws when that cannot be, and
        then the editor has the only copy.
        @param isReplaced the list is gone, and what is in it and not in the file goes
        with it */
    async rescue(isReplaced = false) {
      // Somebody who loses their right to edit hears of it twice: the server says no to
      // the change, and the file gets another kind of editor. That made two copies.
      rescuing ??= keepRest(isReplaced).then(
        (isKept) => {
          if (!isKept) rescuing = null;
        },
        (err) => {
          rescuing = null;
          throw err;
        },
      );
      return rescuing;
    },
  };
}

export type OfficeSaver = ReturnType<typeof createOfficeSaver>;
