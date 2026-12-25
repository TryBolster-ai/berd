import { useEffect } from "react";
import { toast } from "sonner";
import {
  OPEN_SETTINGS_EVENT,
  type OpenSettingsEventDetail,
} from "@/features/settings/lib/settingsEvents";

/** The chat asks for settings in several places, and in classic Berd its shell opens them.
    Those of the agents open right here. The others hardly concern the desk, so it only says
    where they are. Before, such a button would have done nothing. */
export function useSettingsRequests(onAgents: () => void) {
  useEffect(() => {
    const onRequest = (event: Event) => {
      const { detail } = event as CustomEvent<
        OpenSettingsEventDetail | undefined
      >;
      if (detail?.section === "providers") return onAgents();
      toast.message("This is set in the classic view", {
        description: "You can switch to it in Settings.",
      });
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onRequest);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onRequest);
  }, [onAgents]);
}
