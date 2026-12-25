import { useProducts } from "@/features/bolster-hq/products/useProducts";
import { useLocalWork } from "../../localWork";

/** Whose app runs in a folder, for a person who wants to see another one at the same address:
    the change, and its name with the product when that is not `productId`.

    HQ only knows the titles of products that were opened since it was started. For others it
    is the end of the folder, which was made from the title. */
export function whoRuns(folder: string, productId: string) {
  const { details, home } = useProducts.getState();
  const [changeId, work] =
    Object.entries(useLocalWork.getState().work).find(
      ([, one]) => one.folder === folder,
    ) ?? [];
  const title = Object.values(details)
    .flatMap(({ changes }) => changes)
    .find(({ id }) => id === changeId)?.title;
  const product =
    work && work.productId !== productId
      ? home?.products.find(({ id }) => id === work.productId)
      : undefined;
  return {
    changeId,
    name: `“${title ?? folder.split("/").at(-1)}”${product ? ` of ${product.name}` : ""}`,
  };
}
