import type { FaIconName } from "../../../../../../components/FaIcon";
import { rankOf } from "../../blocks/slash/lines";
import { type Order, translateTo } from "./orders";

/** One line of the list in the box. */
export interface Line {
  key: string;
  label: string;
  icon: FaIconName;
  group?: string;
  /** Has a list of its own. */
  more?: true;
  keys?: string;
  danger?: true;
  run: () => void;
}

/** Orders that fit what was typed, best first. Also those inside a list, so that
    "dutch" finds the translation without looking for it. */
export function ordersNamed(orders: Order[], typed: string): Order[] {
  if (!typed.trim()) return orders;
  const all = orders.flatMap((o) => [o, ...(o.choices ?? [])]);
  return all
    .flatMap((order) => {
      const rank = rankOf(
        { label: order.label, aliases: order.aliases ?? [] },
        typed,
      );
      return rank === null ? [] : [{ order, rank }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ order }) => order);
}

/** In the list of languages every other language can be typed as well. */
export function choicesNamed(order: Order, typed: string): Order[] {
  const found = ordersNamed(order.choices ?? [], typed);
  const name = typed.trim();
  return found.length === 0 && order.key === "translate" && name
    ? [translateTo(name.charAt(0).toUpperCase() + name.slice(1))]
    : found;
}
