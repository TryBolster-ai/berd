import { type ReactNode, useRef } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../components/FaIcon";
import { ErrorText } from "../workflows/fields";
import { clearSent, editDraft, useDraft } from "./drafts";
import { Picture, useAction } from "./parts";
import { uploadPicture } from "./pictures";

/** What a person sends, before a page adds what it is about. */
export interface Outgoing {
  text: string;
  pictureIds: string[];
}

/** The box people write to a product manager in, with a picture if they want. */
export function Composer({
  draftKey,
  placeholder,
  onSend,
  attachment,
}: {
  draftKey: string;
  placeholder: string;
  onSend: (message: Outgoing) => Promise<unknown>;
  /** Shows the drawing that goes with the next message. */
  attachment?: ReactNode;
}) {
  const draft = useDraft(draftKey);
  const { text, pictureId, marks } = draft;
  const setPicture = (id: string | null) =>
    editDraft(draftKey, () => ({ pictureId: id }));
  const { busy, error, run } = useAction();
  const file = useRef<HTMLInputElement>(null);
  const ready = Boolean(text.trim() || pictureId || marks.length);

  const send = async () => {
    if (!ready) return;
    const sent = await run(() =>
      onSend({ text: text.trim(), pictureIds: pictureId ? [pictureId] : [] }),
    );
    // Kept when it did not go, so nothing has to be typed twice.
    if (sent) clearSent(draftKey, draft);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      // The box shows the focus, as in a channel. The field draws no ring of its own.
      className="b-composer p-3 space-y-2"
      style={marks.length ? { borderColor: "var(--b-focus)" } : undefined}
    >
      {attachment}
      {pictureId && (
        <div className="relative w-28">
          <Picture
            id={pictureId}
            alt="The picture you added"
            className="w-28 rounded-(--b-radius-control)"
          />
          <button
            type="button"
            onClick={() => setPicture(null)}
            aria-label="Remove the picture"
            className="absolute top-1 right-1 p-1 rounded-full"
            style={{ background: "var(--b-white)", color: "var(--b-pitch)" }}
          >
            <FaIcon name="x" className="w-3 h-3" />
          </button>
        </div>
      )}
      <textarea
        rows={2}
        value={text}
        onChange={(e) => {
          const { value } = e.target;
          editDraft(draftKey, () => ({ text: value }));
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
        aria-label={placeholder}
        placeholder={placeholder}
        className="focus-override w-full resize-none bg-transparent outline-none [box-shadow:none] text-sm"
        style={{ color: "var(--b-pitch)" }}
      />
      <ErrorText>{error}</ErrorText>
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => file.current?.click()}
          aria-label="Add a picture"
          title="Add a picture"
          className="b-icon-btn b-hover-btn"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <FaIcon name="image" className="w-4 h-4" />
        </button>
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = "";
            if (chosen)
              void run(async () =>
                setPicture(await uploadPicture(chosen, chosen.name)),
              );
          }}
        />
        <button
          type="submit"
          disabled={busy || !ready}
          aria-label="Send"
          className={cn("b-send", ready && !busy && "b-btn-bolster")}
          style={{ width: 36, padding: 0 }}
        >
          <FaIcon name="send" className="w-3.5 h-3.5" />
        </button>
      </div>
    </form>
  );
}
