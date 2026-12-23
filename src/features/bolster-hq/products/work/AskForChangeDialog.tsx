import { useState } from "react";
import { HqDialog } from "../../components/HqDialog";
import { ErrorText, INPUT_CLASS, Labelled } from "../../workflows/fields";
import { useAction } from "../parts";
import type { Product } from "../types";
import { openProduct, productApi } from "../useProducts";

/** Asks for a change in the person's own words. It is an ordinary chat message, so it
    ends in the chat, where the product manager answers with a plan or a question. */
export function AskForChangeDialog({
  product,
  onClose,
}: {
  product: Product;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const { busy, error, run } = useAction();
  const ask = () =>
    run(async () => {
      await productApi.say(product.id, { text: text.trim() });
      onClose();
      openProduct(product.id, { tab: "chat" });
    });
  return (
    <HqDialog
      title="Ask for a change"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="b-btn b-btn-ghost">
            Cancel
          </button>
          <button
            type="button"
            onClick={ask}
            disabled={busy || !text.trim()}
            className="b-btn b-btn-bolster"
          >
            Ask
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Labelled
          label="What should change?"
          help="Say what people cannot do today and why it matters. It answers in the chat, and nothing is built yet."
        >
          <textarea
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
