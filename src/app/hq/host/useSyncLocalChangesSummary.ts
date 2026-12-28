import { useEffect } from "react";
import {
  type LocalChangeAttention,
  type LocalChangeSummary,
  type LocalCiStatus,
  type LocalCommitState,
  useLocalChangesSummary,
} from "@/features/bolster-hq/store/localChangesSummary";
import { useProducts } from "@/features/bolster-hq/products/useProducts";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { usePermissionQuestionStore } from "@/features/chat/stores/permissionQuestionStore";
import { agentStateOf } from "../agents/agentState";
import { isSessionArchived, useLocalWork } from "../localWork";
import { useParcels } from "../sendWork";
import { usePreparing } from "../startWork";
import { whereItStands } from "../work/whereItStands";
import { statusWords } from "../work/words";

/** Keeps `useLocalChangesSummary` up to date with every active change on this computer so
    the sidebar, Cmd+K, shortcuts and update prompt always show who works, who waits, who
    was cut off and who finished without pulling the chat bundle into browser builds. */
export function useSyncLocalChangesSummary() {
  useEffect(() => {
    const requestedProducts = new Set<string>();

    const sync = () => {
      const { work } = useLocalWork.getState();
      const { details, refresh } = useProducts.getState();
      const preparingById = usePreparing.getState();
      const parcelsById = useParcels.getState();
      const chats = useChatStore.getState();
      const questions = usePermissionQuestionStore.getState();
      const me = useBolsterHqStore.getState().currentUserId;

      const entries: Array<LocalChangeSummary & { createdAt: string }> = [];

      for (const [changeId, one] of Object.entries(work)) {
        if (!details[one.productId] && !requestedProducts.has(one.productId)) {
          requestedProducts.add(one.productId);
          void refresh(one.productId).catch(() => {
            requestedProducts.delete(one.productId);
          });
        }
        const detail = details[one.productId];
        const change = detail?.changes.find((c) => c.id === changeId);
        const standing = change ? whereItStands(change, one, me) : null;
        const agent =
          (one.sessionId
            ? agentStateOf(one.sessionId, chats, questions)
            : null) ?? "idle";
        // Sessions stay persistent in the Stuff sidebar until manually archived or
        // auto-archived 10 days after merge (previously dropped as soon as merged).
        if (isSessionArchived(one, change)) continue;

        const preparing = preparingById[changeId];
        const parcel = parcelsById[changeId];
        const unread = Boolean(
          one.sessionId && chats.sessionStateById[one.sessionId]?.hasUnread,
        );
        const status = statusWords({
          work: one,
          preparing,
          parcel,
          agent,
          standing,
          unread,
        });
        const isWorking =
          agent === "working" ||
          Boolean(preparing && !preparing.failure) ||
          Boolean(parcel?.step);

        let commitState: LocalCommitState = "uncommitted";
        if (isWorking) {
          commitState = "in_progress";
        } else if (
          standing === "merged" ||
          standing === "live" ||
          standing === "tests" ||
          standing === "ready" ||
          (Boolean(one.sent) && standing !== "here")
        ) {
          commitState = "committed";
        }

        let attention: LocalChangeAttention = "idle";
        if (agent === "waiting" || preparing?.failure?.runs) {
          attention = "waiting";
        } else if (isWorking) {
          attention = "working";
        } else if (
          (one.wasAtIt && (standing === "here" || standing === null)) ||
          preparing?.failure ||
          (parcel?.failure && !parcel.isLost)
        ) {
          attention = "cutOff";
        } else if (standing === "problems") {
          attention = "problems";
        } else if (standing === "ready") {
          attention = "ready";
        } else if (unread) {
          attention = "finished";
        }

        let ciStatus: LocalCiStatus | undefined;
        let ciLabel: string | undefined;
        const checks = change?.checks ?? [];
        const hasWaitingCheck = checks.some((c) => c.state === "waiting");
        const hasProblemCheck = checks.some((c) => c.state === "problem");
        const hasOkCheck = checks.some((c) => c.state === "ok");
        if (parcel?.step) {
          ciStatus = "running";
          ciLabel = "Deploying";
        } else if (standing === "tests" || hasWaitingCheck) {
          ciStatus = "running";
          ciLabel = "CI checks running";
        } else if (standing === "problems" || hasProblemCheck) {
          ciStatus = "failed";
          ciLabel = "CI checks failed";
        } else if (
          standing === "live" ||
          standing === "ready" ||
          standing === "merged" ||
          hasOkCheck
        ) {
          ciStatus = "passed";
          ciLabel = standing === "live" ? "Deployed" : "CI passed";
        }

        entries.push({
          changeId,
          productId: one.productId,
          title: change?.title ?? one.branch ?? "Change",
          status,
          attention,
          commitState,
          isWorking,
          ciStatus,
          ciLabel,
          deployedBranch: change?.plan?.deployedBranch ?? one.deployedBranch,
          deployedTarget: change?.plan?.deployedTarget ?? one.deployedTarget,
          createdAt: change?.createdAt ?? "",
        });
      }

      entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const items: LocalChangeSummary[] = entries.map(
        ({ createdAt: _createdAt, ...rest }) => rest,
      );
      useLocalChangesSummary.setState({ items });
    };

    sync();
    const stops = [
      useLocalWork.subscribe(sync),
      useProducts.subscribe(sync),
      usePreparing.subscribe(sync),
      useParcels.subscribe(sync),
      useChatStore.subscribe(sync),
      usePermissionQuestionStore.subscribe(sync),
      useBolsterHqStore.subscribe(sync),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, []);
}
