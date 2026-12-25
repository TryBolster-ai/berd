import { BeingCoded } from "@/features/bolster-hq/products/code/BeingCoded";
import { CodeButton } from "@/features/bolster-hq/products/code/CodeButton";
import { mayBeCoded } from "@/features/bolster-hq/products/useProducts";
import type { ProductDetail } from "@/features/bolster-hq/products/types";
import { codedByPeople } from "@/features/bolster-hq/products/work/changes";
import { StartForm } from "./StartForm";
import { useWorkHere, WorkHere } from "./WorkHere";

/** Where coding begins: one question, and below it what is under way, on this computer and
    everywhere else. That is not only what somebody is coding: a merged change of HQ itself
    stays there until everybody can get it. */
export function StartPage({ detail }: { detail: ProductDetail }) {
  const { product, changes } = detail;
  const here = useWorkHere(detail);
  const others = codedByPeople(changes).filter(
    ({ id }) => !here.some(({ changeId }) => changeId === id),
  );
  return (
    <div className="h-full overflow-y-auto b-scroll">
      <div className="mx-auto max-w-2xl px-5 py-10 space-y-6">
        {mayBeCoded(product) && product.mayDecide && (
          <div className="space-y-4">
            <h2 className="b-h text-2xl">What should change?</h2>
            <StartForm
              product={product}
              change={null}
              placeholder="Say it in your own words. The first line is its title"
              label="Start"
            />
          </div>
        )}
        <WorkHere items={here} />
        <BeingCoded
          changes={others}
          title="Not on this computer"
          help="Coded by people in HQ, or by you somewhere else"
          actions={(change) => <CodeButton change={change} product={product} />}
        />
      </div>
    </div>
  );
}
