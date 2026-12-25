import { AppNeeds } from "../apps/AppNeeds";
import { type Need, PAGES } from "../apps/needs";
import type { Product } from "./types";

/** What one product still needs. Each of its repos is read with one GitHub connection, so
    it is those that have to work. Any other one used to count, and a product whose own had
    stopped said nothing while its product manager could not read the code. The Code tab
    asks for less: no AI account, and only the repos that may be changed. */
export function ProductNeeds({
  product,
  page = "product",
}: {
  product: Product;
  page?: "product" | "coding";
}) {
  const ids = product.repos
    .filter((r) => page === "product" || r.access === "change")
    .map((r) => r.connectionId);
  const uses = {
    ids,
    instead:
      "A repo of this product was read with it. Choose another one for the repo, in the settings of this product.",
  };
  const needs = PAGES[page].needs.map(
    (need): Need =>
      ids.length && need.apps.includes("github") ? { ...need, uses } : need,
  );
  return <AppNeeds needs={needs} />;
}
