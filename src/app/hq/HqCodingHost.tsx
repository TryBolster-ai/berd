import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { openProduct } from "@/features/bolster-hq/products/useProducts";
import { useQuestionToasts } from "@/features/chat/hooks/useQuestionToasts";
import { useSessionHost } from "@/features/chat/hooks/useSessionHost";
import { useCompletionNotifications } from "@/shared/hooks/useCompletionNotifications";
import { useShellTheme } from "@/shared/theme/ThemeProvider";
import { AgentSetupDialog } from "./agents/AgentSetup";
import { syncHqHarnessAuth } from "./agents/syncHqHarnessAuth";
import { ClosingGuard } from "./host/ClosingGuard";
import { openWork } from "./host/openWork";
import { StartQuestion } from "./host/StartQuestion";
import { useSettingsRequests } from "./host/useSettingsRequests";
import { useSyncLocalChangesSummary } from "./host/useSyncLocalChangesSummary";
import { sayStillAtIt } from "./stillAtIt";

/** What agents on this computer need for as long as HQ is open, whatever the person looks
    at: that somebody hears when they are done or wait for an answer, that the others in HQ
    see that they are still at it, that none starts beside files that run commands by
    themselves before the person saw them, and that HQ is not closed while something is
    being sent. Leaving the Code tab ends none of it.

    Classic Berd's own shell calls the person, too. The rest is only there in HQ. */
export default function HqCodingHost() {
  useSessionHost();
  // The parts that come from Berd are light or dark as HQ is, not as Berd was set.
  useShellTheme(useBolsterHqStore((s) => s.theme));
  useCompletionNotifications(openWork);
  useQuestionToasts(openWork);
  useSyncLocalChangesSummary();

  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const controlPlaneUrl = useBolsterHqStore((s) => s.controlPlaneUrl);
  useEffect(() => {
    void currentUserId;
    void controlPlaneUrl;
    void syncHqHarnessAuth();
  }, [currentUserId, controlPlaneUrl]);

  const [settingUp, setSettingUp] = useState(false);
  useSettingsRequests(useCallback(() => setSettingUp(true), []));

  useEffect(
    () =>
      sayStillAtIt((changeId, { productId }, why) =>
        toast.warning("The agent was stopped", {
          description: why,
          duration: Number.POSITIVE_INFINITY,
          action: {
            label: "Look at it",
            onClick: () =>
              openProduct(productId, { tab: "code", codingId: changeId }),
          },
        }),
      ),
    [],
  );

  return (
    <>
      <ClosingGuard />
      <StartQuestion />
      {settingUp && <AgentSetupDialog onClose={() => setSettingUp(false)} />}
    </>
  );
}
