import { BusyLine } from "@/features/bolster-hq/products/setup/pieces";
import { usePreparing } from "../startWork";
import { Message } from "./Message";

/** What stands in a tab that needs the files of the change while they are not here. */
export function NoFolder({ changeId }: { changeId: string }) {
  const isBeingMade = usePreparing(
    ({ [changeId]: preparing }) =>
      preparing !== undefined && !preparing.failure,
  );
  if (!isBeingMade)
    return <Message title="This change has no folder on this computer" />;
  return (
    <div className="flex-1 grid place-items-center">
      <BusyLine>Getting the folder ready</BusyLine>
    </div>
  );
}
