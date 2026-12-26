import { toast } from "sonner";
import { isWorthRetrying } from "@/features/bolster-hq/platform/bridge";
import {
  productApi,
  useProducts,
} from "@/features/bolster-hq/products/useProducts";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { stopSession } from "@/features/chat/lib/stopSession";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { hqRemoveWorkspace } from "@/shared/api/hqWorkspace";
import { pathExists } from "@/shared/api/system";
import { stopTryout } from "@/shared/api/tryout";
import { PEOPLE_READ } from "./agents/whatPeopleRead";
import { changeWork, forgetWork, type LocalWork, workOn } from "./localWork";
import { forgetSide } from "./side/side";
import { stopShowing, whenPrepared } from "./startWork";
import { clearUnsentAttachments } from "./unsentAttachments";
import { whereItStands } from "./work/whereItStands";
import { copyOf, isManagedWork, removeWorkFolder } from "./workFolder";

/**
 * Takes a change away from this computer: the others see that nobody goes on with it, the
 * agent and what is being tried out end, the folder goes, and the conversation goes to the
 * archive.
 *
 * The branch stays in the person's own copy of the repo, so what was saved on it can still
 * be found with Git. Everything else in the folder is gone, which is why the person is told
 * first how many lines were never sent.
 *
 * It is only forgotten once the folder is gone, so that it can be tried again. A folder whose
 * copy of the repo is gone is left where it is, because Git no longer knows it, and the
 * person is told where. The change used to stay in the list for good then.
 */
export async function cleanUp(changeId: string): Promise<void> {
  // A folder that is just being made would stay behind, and nobody would know of it.
  await whenPrepared(changeId);
  const work = workOn(changeId);
  if (!work) return;
  await letGo(changeId, work);
  const { sessionId, folder } = work;
  // An agent that is still at it would write into a folder that is being removed.
  if (sessionId) await stopSession(sessionId);
  if (folder) {
    await stopTryout(folder);
    if (isManagedWork(work)) {
      await hqRemoveWorkspace(changeId, folder);
    } else {
      const place = await copyOf(work).catch(() => null);
      if (place) await removeWorkFolder(place, changeId);
      else if (await pathExists(folder)) sayWhatIsLeft(work);
    }
  }
  clearUnsentAttachments(changeId);
  forgetWork(changeId);
  forgetSide(changeId);
  stopShowing(changeId);
  if (sessionId)
    await useChatSessionStore
      .getState()
      .archiveSession(sessionId)
      // It is only a conversation without a folder then, among the others.
      .catch((error) =>
        console.warn("The conversation was not archived:", error),
      );
}

/**
 * Stops a change that is still being coded here. The others would otherwise go on reading
 * that this person codes it, and the person that they do so on another computer. One that
 * was sent goes on without this computer, and is left alone.
 *
 * Throws when the server cannot be reached or nobody is signed in any more, before anything
 * is taken away. A sign-in that had ended used to count as a no: the folder went, and the
 * others read for good that this person codes the change.
 */
async function letGo(changeId: string, work: LocalWork) {
  const change = useProducts
    .getState()
    .details[work.productId]?.changes.find(({ id }) => id === changeId);
  const me = useBolsterHqStore.getState().currentUserId;
  if (!change || whereItStands(change, work, me) !== "here") return;
  try {
    // They may have gone on with it on another computer, and that one is not to be stopped.
    await productApi.codeStep(changeId, {
      claim: work.claim,
      text: PEOPLE_READ.idle,
    });
    await productApi.stop(change);
  } catch (error) {
    if (isWorthRetrying(error)) throw error;
    // A no means that it is not for this computer to stop, and the folder can go.
  }
  changeWork(changeId, { claim: "" });
}

const sayWhatIsLeft = ({ repo, folder }: LocalWork) =>
  toast.message("Its folder is still on this computer", {
    description: `It belongs to a copy of ${repo} that is no longer there, so HQ cannot take it away. You can delete it yourself: ${folder}`,
    duration: Number.POSITIVE_INFINITY,
    closeButton: true,
  });
