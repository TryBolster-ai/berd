import { Empty } from "@/features/bolster-hq/products/parts";
import type { ProductDetail } from "@/features/bolster-hq/products/types";
import { BerdLook, useBerdLookOnPage } from "./BerdLook";
import { useLocalWork } from "./localWork";
import { BackToStart } from "./start/BackToStart";
import { PickUpPage } from "./start/PickUpPage";
import { StartPage } from "./start/StartPage";
import { useWorkHere, WorkHere } from "./start/WorkHere";
import { WorkPage } from "./work/WorkPage";

/** Everything on the Code tab of a product in the desktop app. People code with an agent of
    their own, on their own computer and their own plan. HQ gives them a folder for each
    change, shows the conversation, and brings what comes of it to everybody.

    A change that is not on this computer is never taken by only opening it. */
export default function CodingDesk({
  detail,
  codingId,
}: {
  detail: ProductDetail;
  codingId?: string;
}) {
  useBerdLookOnPage();
  return (
    <BerdLook className="h-full">
      <Page key={codingId ?? "start"} detail={detail} codingId={codingId} />
    </BerdLook>
  );
}

function Page({
  detail,
  codingId,
}: {
  detail: ProductDetail;
  codingId?: string;
}) {
  const work = useLocalWork((s) => (codingId ? s.work[codingId] : undefined));
  const change = detail.changes.find(({ id }) => id === codingId);
  if (!codingId) return <StartPage detail={detail} />;
  if (!change) return <NotInHq detail={detail} codingId={codingId} />;
  if (!work) return <PickUpPage detail={detail} change={change} />;
  return <WorkPage product={detail.product} change={change} work={work} />;
}

/** Its folder can still be here, and then it can be taken away. */
function NotInHq({
  detail,
  codingId,
}: {
  detail: ProductDetail;
  codingId: string;
}) {
  const here = useWorkHere(detail).filter(
    ({ changeId }) => changeId === codingId,
  );
  return (
    <div className="p-5 space-y-5">
      <BackToStart productId={detail.product.id} />
      <Empty>HQ does not show this change any more.</Empty>
      <WorkHere items={here} />
    </div>
  );
}
