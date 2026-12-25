import { isTauriRuntime } from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { type ProductsPlace, useProducts } from "../useProducts";

/** A change opened to be coded on this computer, which only the desktop app can. */
const isOpenIn = (view: string, place: ProductsPlace) =>
  isTauriRuntime() &&
  view === "product" &&
  place.page === "product" &&
  place.tab === "code" &&
  Boolean(place.codingId) &&
  // These cover it.
  !place.changeId &&
  !place.settings;

export const isOnCodingPage = () =>
  isOpenIn(useBolsterHqStore.getState().view, useProducts.getState().place);

export function useOnCodingPage() {
  const view = useBolsterHqStore((s) => s.view);
  return useProducts(({ place }) => isOpenIn(view, place));
}
