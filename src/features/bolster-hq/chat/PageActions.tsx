import { useState } from "react";
import { toast } from "sonner";
import { ask } from "../files/drive/dialogs";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { ChatMessage } from "../types";

/**
 * What someone can do with the page that a message is about: open it and, when HQ saved
 * it from this private conversation, delete it again for everyone.
 *
 * It said to delete the page and left people to find out how. In Files a page only goes
 * to the trash, where everyone who could read it still can.
 */
export function PageActions({
  threadKey,
  message: { id, card },
}: {
  threadKey: string;
  message: ChatMessage;
}) {
  const openFile = useBolsterHqStore((s) => s.openFile);
  const deleteSavedPage = useBolsterHqStore((s) => s.deleteSavedPage);
  const [deleting, setDeleting] = useState(false);
  if (!card?.fileId) return null;

  const remove = async () => {
    const yes = await ask({
      title: "Delete this page?",
      text: [
        `"${card.title}" goes away for everyone, with what others added to it. This cannot be undone.`,
        "What you wrote here stays.",
      ],
      confirm: "Delete page",
      danger: true,
    });
    if (!yes) return;
    setDeleting(true);
    try {
      await deleteSavedPage(threadKey, id);
      toast.message("Page deleted");
    } catch (err) {
      toast.error((err as Error).message);
      setDeleting(false);
    }
  };

  return (
    <div className="flex gap-2 shrink-0">
      {card.canTakeBack && (
        <button
          type="button"
          onClick={() => void remove()}
          disabled={deleting}
          className="b-btn b-btn-ghost"
        >
          {deleting ? "Deleting…" : "Delete page"}
        </button>
      )}
      <button
        type="button"
        onClick={() => openFile(card.fileId ?? null)}
        className="b-btn b-btn-info-soft"
      >
        Open page
      </button>
    </div>
  );
}
