import { toast } from "sonner";
import { openProduct } from "@/features/bolster-hq/products/useProducts";
import { workOfSession } from "../localWork";

/** Goes to the change that a conversation is about. Classic Berd's own chats end up here
    too, because they go on while HQ is open. HQ cannot show those and says where they are. */
export function openWork(sessionId: string) {
  const work = workOfSession(sessionId);
  if (work)
    openProduct(work.productId, { tab: "code", codingId: work.changeId });
  else
    toast.message("This chat is in the classic view", {
      description: "You can switch to it in Settings.",
    });
}
