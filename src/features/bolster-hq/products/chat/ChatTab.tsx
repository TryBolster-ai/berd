import { useEffect, useRef } from "react";
import { ErrorText } from "../../workflows/fields";
import { Composer, type Outgoing } from "../Composer";
import { draftKey } from "../drafts";
import { day, Muted, useAction } from "../parts";
import type { Product, ProductDetail } from "../types";
import { productApi, useProducts } from "../useProducts";
import { followNewest } from "./followNewest";
import { BusyLine, Message } from "./Message";

const QUESTIONS = [
  "What should we work on next?",
  "What are customers stuck on?",
  "What changed last month?",
];

/** The conversation with a product manager. Everyone in the company sees the same one,
    so a plan and who agreed to it are never in somebody's private messages. */
export function ChatTab({ detail }: { detail: ProductDetail }) {
  const { product, messages, busy } = detail;
  const cannotThink = useProducts((s) => s.home?.aiConnected === false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => followNewest(box.current), []);
  // Later ones win, so this ends as the newest message about each change.
  const newestAbout = new Map(messages.map((m) => [m.changeId, m.id]));

  const send = async (message: Outgoing) => {
    await productApi.say(product.id, message);
    // People who write want to see their own message, even after scrolling up to read.
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col"
      style={{ background: "var(--b-white)" }}
    >
      <div ref={box} className="flex-1 min-h-0 overflow-y-auto b-scroll">
        <div role="log" aria-label="Messages" className="p-5 space-y-4">
          {!messages.length && !busy && (
            <EmptyChat product={product} onSend={send} />
          )}
          {messages.map((message, i) => {
            const date = new Date(message.createdAt).toDateString();
            const before = messages[i - 1];
            const newDay =
              !before || new Date(before.createdAt).toDateString() !== date;
            return (
              <div key={message.id} className="space-y-4">
                {newDay && <DayLine iso={message.createdAt} />}
                <Message
                  message={message}
                  detail={detail}
                  past={newestAbout.get(message.changeId) !== message.id}
                />
              </div>
            );
          })}
          {busy && <BusyLine handle={product.handle} busy={busy} />}
        </div>
      </div>
      <div className="shrink-0 px-5 pb-5 space-y-2">
        {cannotThink && (
          <Muted className="block">
            It cannot answer until an admin adds an AI key in Settings
          </Muted>
        )}
        {product.stage !== "on" && (
          <Muted className="block">
            It answers here already, and builds nothing you ask for until its
            setup is done
          </Muted>
        )}
        <Composer
          draftKey={draftKey(product.id, "chat")}
          placeholder={`Ask @${product.handle} anything, or tell it what to change`}
          onSend={send}
        />
      </div>
    </div>
  );
}

function DayLine({ iso }: { iso: string }) {
  const line = (
    <span
      className="flex-1 h-px"
      style={{ background: "var(--b-line-card)" }}
    />
  );
  return (
    <div className="flex items-center gap-3">
      {line}
      <Muted>{dayName(iso)}</Muted>
      {line}
    </div>
  );
}

function dayName(iso: string) {
  const that = new Date(iso).toDateString();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (that === new Date().toDateString()) return "Today";
  return that === yesterday.toDateString() ? "Yesterday" : day(iso);
}

/** Shows what can be asked by asking it, because an empty box tells nobody. */
function EmptyChat({
  product,
  onSend,
}: {
  product: Product;
  onSend: (message: Outgoing) => Promise<unknown>;
}) {
  const { busy, error, run } = useAction();
  return (
    <div className="py-8 space-y-4 text-center">
      <p className="text-sm">
        Ask @{product.handle} how {product.name} is doing, what to do next, or
        for a change.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {QUESTIONS.map((text) => (
          <button
            key={text}
            type="button"
            disabled={busy}
            onClick={() => run(() => onSend({ text, pictureIds: [] }))}
            className="b-btn b-btn-secondary"
          >
            {text}
          </button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
