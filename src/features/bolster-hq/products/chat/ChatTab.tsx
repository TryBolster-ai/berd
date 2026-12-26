import { useEffect, useRef } from "react";
import { ErrorText } from "../../workflows/fields";
import { Composer, type Outgoing } from "../Composer";
import { draftKey } from "../drafts";
import { day, Muted, Pill, plural, useAction } from "../parts";
import type { Product, ProductDetail } from "../types";
import { openProduct, productApi, useProducts } from "../useProducts";
import { openChange } from "../work/changes";
import { followNewest } from "./followNewest";
import { BusyLine, Message } from "./Message";

const QUESTIONS = [
  "What should we work on next?",
  "What are customers stuck on?",
  "What changed last month?",
];

/** The shared conversation with a product manager alongside a live context rail
    linking Master spec, Master design, and active triage items. */
export function ChatTab({ detail }: { detail: ProductDetail }) {
  const { product, messages, busy } = detail;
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
    <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_296px]">
      <section
        className="min-h-0 flex flex-col xl:border-r xl:border-(--b-line-card)"
        style={{ background: "var(--b-white)" }}
      >
        <div ref={box} className="flex-1 min-h-0 overflow-y-auto b-scroll">
          <div
            role="log"
            aria-label="Messages"
            className="p-4 sm:px-7 sm:py-5 space-y-4"
          >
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
        <div
          className="shrink-0 px-4 sm:px-7 py-3.5 space-y-2"
          style={{
            background: "var(--b-white)",
            borderTop: "1px solid var(--b-line-card)",
          }}
        >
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
      </section>

      <ContextRail detail={detail} />
    </div>
  );
}

function ContextRail({ detail }: { detail: ProductDetail }) {
  const { product, keeps = [], screens = [], changes = [] } = detail;
  const productKeeps = product.keeps ?? { confirmed: 0, unread: 0 };
  const systems = useProducts((s) => s.home?.systems) ?? [];
  const systemName =
    systems.find((s) => s.id === product.settings?.designSystemId)?.name ??
    "Bolster";
  const activeKeeps = keeps.filter((k) => !k.droppedAt);
  const totalKeeps =
    activeKeeps.length || productKeeps.confirmed + productKeeps.unread;
  const unreadKeeps =
    activeKeeps.filter((k) => !k.confirmedAt).length || productKeeps.unread;
  const waiting = changes.filter(
    (c) => c.status === "ready" || c.status === "plan" || c.status === "stuck",
  );

  return (
    <aside
      aria-label="Product context"
      className="hidden xl:flex flex-col gap-3.5 p-4.5 overflow-y-auto b-scroll"
      style={{ background: "var(--b-page)" }}
    >
      <div
        className="rounded-(--b-radius-card) p-3.5 space-y-2"
        style={{
          background: "var(--b-white)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        <Muted className="block">Master spec</Muted>
        <div
          className="text-sm font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          {totalKeeps > 0 ? plural(totalKeeps, "must-keep") : "No must-keeps"}
          {unreadKeeps > 0 ? ` · ${unreadKeeps} to confirm` : ""}
        </div>
        <button
          type="button"
          onClick={() => openProduct(product.id, { tab: "spec" })}
          className="b-btn b-btn-secondary w-full"
        >
          Open spec
        </button>
      </div>

      <div
        className="rounded-(--b-radius-card) p-3.5 space-y-2"
        style={{
          background: "var(--b-white)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        <Muted className="block">Master design</Muted>
        <div
          className="text-sm font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          {plural(screens.length, "screen")} · {systemName} system
        </div>
        <button
          type="button"
          onClick={() => openProduct(product.id, { tab: "design" })}
          className="b-btn b-btn-secondary w-full"
        >
          Open canvas
        </button>
      </div>

      {product.spec.goal && (
        <div
          className="rounded-(--b-radius-card) p-3.5 space-y-1.5"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          <Muted className="block">Goal right now</Muted>
          <p className="text-xs leading-5 break-words">{product.spec.goal}</p>
        </div>
      )}

      {waiting.length > 0 && (
        <div
          className="rounded-(--b-radius-card) p-3.5 space-y-2"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <Muted>Needs you</Muted>
            <Pill tone="info">{waiting.length}</Pill>
          </div>
          <ul className="divide-y divide-(--b-line-card)">
            {waiting.slice(0, 3).map((change) => (
              <li key={change.id} className="py-2 first:pt-0 last:pb-0">
                <button
                  type="button"
                  onClick={() => openChange(change)}
                  className="text-left text-xs font-medium hover:underline break-words"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {change.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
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
