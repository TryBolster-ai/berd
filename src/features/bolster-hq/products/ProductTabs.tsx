import { Tabs } from "./parts";
import type { Product, ProductTab } from "./types";
import { openProduct } from "./useProducts";

/** The pages of a product. While its product manager is not on yet, the setup comes
    first, with the chat beside it: a question asked on Design is answered there. */
export function ProductTabs({
  product,
  tab,
}: {
  product: Product;
  /** null while something else is open over them, such as the settings. */
  tab: ProductTab | null;
}) {
  const tabs: { id: ProductTab; name: string }[] = [
    { id: "chat", name: "Chat" },
    { id: "design", name: "Design" },
    { id: "spec", name: "Spec" },
    {
      id: "work",
      name: product.needsYou ? `Work (${product.needsYou})` : "Work",
    },
    { id: "code", name: "Code" },
    { id: "health", name: "Health" },
  ];
  if (product.stage !== "on") tabs.unshift({ id: "setup", name: "Set up" });
  return (
    <Tabs
      label="Pages of this product"
      value={tab}
      onChange={(id) =>
        openProduct(product.id, {
          tab: id,
          changeId: undefined,
          settings: false,
          // Coming back to Code shows the conversation that was open there. Pressed while it
          // is open, the tab goes to everything that is being coded, like its arrow.
          ...(id === "code" && tab === "code" && { codingId: undefined }),
        })
      }
      tabs={tabs}
    />
  );
}
