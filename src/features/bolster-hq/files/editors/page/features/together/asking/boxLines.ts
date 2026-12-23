import type { Editor } from "@tiptap/core";
import { toast } from "sonner";
import type { OpenPage } from "../../types";
import { acceptAnswer, type Asking, askAgain, closeAsking } from "./asking";
import { choicesNamed, type Line, ordersNamed } from "./lines";
import type { Order, Wish } from "./orders";
import { isTheirText } from "./wishes";

interface Then {
  onAsk: (wish: Wish) => void;
  /** Opens the list of an order that has one. */
  onList: (order: Order) => void;
  /** Puts the beginning of a request in the box. */
  onStart: (text: string) => void;
}

/** What can be asked for, or what fits the words that were typed. */
export function orderLines(
  orders: Order[],
  typed: string,
  list: Order | null,
  { onAsk, onList, onStart }: Then,
): Line[] {
  const found = list ? choicesNamed(list, typed) : ordersNamed(orders, typed);
  return found.map((order) => ({
    key: order.key,
    label: order.label,
    icon: order.icon,
    group: typed.trim() && !list ? undefined : order.group,
    ...(order.choices && { more: true }),
    run: () => {
      if (order.choices) onList(order);
      else if (order.wish) onAsk(order.wish);
      else onStart(order.start ?? "");
    },
  }));
}

/** What can be done with an answer. The first is what most people want. */
export function answerLines(
  editor: Editor,
  page: OpenPage,
  { about, asked, text, answer }: Asking,
): Line[] {
  const isLine = about?.is === "line";
  const replace: Line = {
    key: "replace",
    label: isLine ? "Insert" : "Replace",
    icon: "check",
    run: () => acceptAnswer(editor, "replace"),
  };
  const below: Line = {
    key: "below",
    label: "Insert below",
    icon: "arrowDown",
    run: () => acceptAnswer(editor, "below"),
  };
  const copy: Line = {
    key: "copy",
    label: "Copy",
    icon: "copy",
    run: () =>
      void navigator.clipboard.writeText(answer).then(
        () => toast("Copied"),
        () => toast.error("This could not be copied"),
      ),
  };
  const use = isLine
    ? [replace]
    : asked && isTheirText(asked, text, answer)
      ? [replace, below]
      : [below, replace];
  return [
    ...(answer.trim() ? [...use, copy] : []),
    ...(asked
      ? [
          {
            key: "again",
            label: "Try again",
            icon: "refresh" as const,
            run: () => askAgain(editor, page),
          },
        ]
      : []),
    {
      key: "discard",
      label: answer.trim() ? "Discard" : "Close",
      icon: "x",
      keys: "Esc",
      run: () => {
        closeAsking(editor);
        editor.view.focus();
      },
    },
  ];
}
