import { HqDialog } from "@/features/bolster-hq/components/HqDialog";
import { Muted } from "@/features/bolster-hq/products/parts";
import { useAgentProviderStatus } from "@/features/providers/hooks/useAgentProviderStatus";
import { getAgentProvidersFromEntries } from "@/features/providers/providerCatalog";
import { useProviderCatalogStore } from "@/features/providers/stores/providerCatalogStore";
import { AgentProviderCard } from "@/features/settings/ui/AgentProviderCard";
import {
  useDoctorReport,
  useDoctorReportFreshnessFetching,
} from "@/shared/api/useDoctorReport";
import { BerdLook } from "../BerdLook";
import { BOLSTER_HQ, CLAUDE_CODE } from "./howItWorks";
import { useSignInsReadAgain } from "./useSignInsReadAgain";

/** Where people sign in to optional personal agents on this computer, Claude Code first. The
    agent's own program does that, in the browser, and HQ is not told how.

    Bolster HQ's built-in harness needs no separate install or personal AI sign-in, and Goose
    is left out because its models are set up in classic Berd. */
export function AgentSetup() {
  const entries = useProviderCatalogStore((s) => s.entries);
  const { agentReadiness, agentChecks } = useAgentProviderStatus();
  useSignInsReadAgain();
  // Until the answers are there, no card says what was true before.
  const isRead = useDoctorReport().isFetching;
  const isReadInFull = useDoctorReportFreshnessFetching();
  const agents = getAgentProvidersFromEntries(entries).filter(
    ({ id }) => id !== "goose" && id !== BOLSTER_HQ,
  );
  const first = agents.find(({ id }) => id === CLAUDE_CODE);
  const others = agents.filter((agent) => agent !== first);
  const card = (agent: (typeof agents)[number]) => (
    <AgentProviderCard
      key={agent.id}
      provider={{
        ...agent,
        status: agent.setupMethod === "none" ? "built_in" : "not_installed",
      }}
      readiness={agentReadiness.get(agent.id)}
      versionCheck={agentChecks.get(agent.id)}
      statusLoading={isRead || isReadInFull}
    />
  );
  return (
    <div className="space-y-5">
      {first && (
        <section>
          <h3 className="b-h text-base">Sign in to Claude Code</h3>
          <Muted className="block">
            It uses your own Claude plan. HQ never sees your sign-in.
          </Muted>
          {card(first)}
        </section>
      )}
      <section>
        <h3 className="b-h text-base">Or use another agent</h3>
        <Muted className="block">Each with your own account there</Muted>
        <div className="divide-y divide-border">{others.map(card)}</div>
      </section>
    </div>
  );
}

export function AgentSetupDialog({ onClose }: { onClose: () => void }) {
  return (
    <BerdLook>
      <HqDialog title="Your agents" onClose={onClose} wide>
        <AgentSetup />
      </HqDialog>
    </BerdLook>
  );
}
