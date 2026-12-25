import { lazy } from "react";
import { OpensLater } from "../../components/OpensLater";
import { loadTwice } from "../../lib/loadTwice";
import { isTauriRuntime } from "../../platform/bridge";
import { Empty } from "../parts";
import { useWhoDecides } from "../setup/pieces";
import type { ProductDetail } from "../types";
import { mayBeCoded, openProduct } from "../useProducts";
import { codedByPeople, openChange } from "../work/changes";
import { BeingCoded } from "./BeingCoded";

// The chat of the desktop app comes with it. It is asked for on a desktop and nowhere else,
// so a browser downloads nothing of that.
const CodingDesk = lazy(() => loadTwice(() => import("@/app/hq/CodingDesk")));

/** Where people change the code of a product themselves. That happens on their own
    computer, with the agent and the plan they have, so it needs the desktop app. Everywhere
    else, and for people who may not, this shows what others are at and says what is
    missing. A change that is open on the desk stays there when the right or the repo goes
    meanwhile, or what somebody is writing would be gone with it. */
export function CodeTab({
  detail,
  codingId,
}: {
  detail: ProductDetail;
  /** The change to code. Without one the desk begins with what is under way. */
  codingId?: string;
}) {
  const { product } = detail;
  const possible = mayBeCoded(product) && product.mayDecide;
  if (isTauriRuntime() && (possible || codingId))
    return (
      <div className="flex-1 min-h-0">
        <OpensLater>
          <CodingDesk detail={detail} codingId={codingId} />
        </OpensLater>
      </div>
    );
  return (
    <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-5 space-y-5">
      <BeingCoded changes={codedByPeople(detail.changes)} />
      <NotHere detail={detail} codingId={codingId} />
    </div>
  );
}

/** Why nobody can code here, and the way on. The first thing that is missing comes first:
    the desktop app is of no use to somebody who may not change the code. */
function NotHere({
  detail: { product, changes },
  codingId,
}: {
  detail: ProductDetail;
  codingId?: string;
}) {
  const who = useWhoDecides(product);
  const wanted = changes.find((c) => c.id === codingId);
  if (!mayBeCoded(product))
    return (
      <Empty
        action={
          product.mayDecide && (
            <button
              type="button"
              onClick={() => openProduct(product.id, { settings: true })}
              className="b-btn b-btn-secondary"
            >
              Open the settings
            </button>
          )
        }
      >
        None of its repos may be changed yet.{" "}
        {product.mayDecide
          ? "Add the one its code is in, under GitHub repos in the settings."
          : `Ask ${who} to add the one its code is in.`}
      </Empty>
    );
  if (!product.mayDecide) return <Empty>Only {who} can code here.</Empty>;
  return (
    <Empty
      action={
        wanted && (
          <button
            type="button"
            onClick={() => openChange(wanted)}
            className="b-btn b-btn-secondary"
          >
            Back to the change
          </button>
        )
      }
    >
      Coding needs the Bolster HQ app on your computer.{" "}
      {wanted
        ? `Open “${wanted.title}” there and press the same button.`
        : "Open this page there to change the code with an agent of your own."}
    </Empty>
  );
}
