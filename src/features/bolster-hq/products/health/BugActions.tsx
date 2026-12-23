import { useState } from "react";
import { ErrorText } from "../../workflows/fields";
import { Muted, useAction } from "../parts";
import type { Bug, Change, Product } from "../types";
import { openProduct, productApi, useProducts } from "../useProducts";

/** What can be done about a bug. Everyone may, because putting bugs in order builds
    nothing: a fix still waits for the person who decides to press Build it. */
export function BugActions({
  bug,
  product,
  change,
}: {
  bug: Bug;
  product: Product;
  change: Change | undefined;
}) {
  const [moving, setMoving] = useState(false);
  const { busy, error, run } = useAction();
  const update = (patch: Parameters<typeof productApi.updateBug>[1]) =>
    run(() => productApi.updateBug(bug, patch));
  const open = bug.status === "open";
  const fix = change?.status === "dropped" ? undefined : change;
  const mayPlan = open && !fix && product.stage === "on";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {fix && (
          <button
            type="button"
            onClick={() =>
              openProduct(product.id, { tab: "work", changeId: fix.id })
            }
            className="b-btn b-btn-bolster"
          >
            {fix.status === "plan" ? "See the plan" : "See its fix"}
          </button>
        )}
        {mayPlan && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => productApi.planFix(product.id, bug.id))}
            className="b-btn b-btn-bolster"
          >
            Plan the fix
          </button>
        )}
        {open ? (
          <>
            <button
              type="button"
              disabled={busy}
              aria-pressed={bug.first}
              onClick={() => update({ first: !bug.first })}
              className={`b-btn ${bug.first ? "b-btn-selected" : "b-btn-secondary"}`}
            >
              Fix it first
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => update({ status: "fixed" })}
              className="b-btn b-btn-ghost"
            >
              Fixed
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => update({ status: "not_a_bug" })}
              className="b-btn b-btn-ghost"
            >
              Not a bug
            </button>
            <button
              type="button"
              aria-expanded={moving}
              onClick={() => setMoving(!moving)}
              className="b-btn b-btn-ghost"
            >
              Belongs to another product
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => update({ status: "open" })}
            className="b-btn b-btn-secondary"
          >
            Open it again
          </button>
        )}
      </div>
      {open && moving && (
        <MoveBug
          from={product.id}
          busy={busy}
          onMove={(productId) => update({ productId })}
        />
      )}
      {open && (
        <label
          className="flex items-center gap-2 text-sm"
          style={{ color: "var(--b-pitch)" }}
        >
          <input
            type="checkbox"
            checked={bug.stopsWork}
            disabled={busy}
            onChange={(e) => update({ stopsWork: e.target.checked })}
            style={{ accentColor: "var(--b-check)" }}
          />
          Stops people working
        </label>
      )}
      {open && !fix && !mayPlan && (
        <Muted className="block">
          A fix can be planned once {product.name} has its product manager.
        </Muted>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

/** Moves only when the button is pressed. Going through the list with the arrow keys
    would otherwise send the bug to the first product on the way. */
function MoveBug({
  from,
  busy,
  onMove,
}: {
  from: string;
  busy: boolean;
  onMove: (productId: string) => void;
}) {
  const products = useProducts((s) => s.home?.products) ?? [];
  const others = products.filter((p) => p.id !== from);
  const [to, setTo] = useState("");
  if (!others.length)
    return <Muted className="block">There is no other product yet.</Muted>;
  return (
    <div className="flex gap-2">
      <select
        value={to}
        onChange={(e) => setTo(e.target.value)}
        aria-label="The product it belongs to"
        className="b-input flex-1 min-w-0 px-2 py-1.5 text-sm"
      >
        <option value="">Pick a product</option>
        {others.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={busy || !to}
        onClick={() => onMove(to)}
        className="b-btn b-btn-secondary"
      >
        Move it
      </button>
    </div>
  );
}
