import { FaIcon } from "../../../components/FaIcon";
import {
  canUserSeeAgent,
  useBolsterHqStore,
} from "../../../store/useBolsterHqStore";
import { DropMenu } from "../../ui/Menu";
import { useDrafts } from "./drafts";
import { AgentFace, FILES_AGENT } from "./WhoAnswers";

/** Which agent answers. Only those this person may use, as everywhere in HQ. */
export function AgentPicker() {
  const agents = useBolsterHqStore((s) => s.agents);
  const me = useBolsterHqStore((s) => s.currentUserId);
  const chosen = useDrafts((s) => s.agentId);
  const mine = agents.filter((a) => canUserSeeAgent(a, me));
  const agent = mine.find((a) => a.id === chosen);
  const pick = (agentId: string | null) => useDrafts.setState({ agentId });
  if (mine.length === 0) return null;
  return (
    <DropMenu
      align="start"
      entries={[
        {
          label: FILES_AGENT,
          checked: !agent,
          onSelect: () => pick(null),
        },
        "line",
        ...mine.map((a) => ({
          label: a.name,
          checked: a.id === agent?.id,
          onSelect: () => pick(a.id),
        })),
      ]}
    >
      <button
        type="button"
        className="b-agent-toggle"
        aria-label={`${agent?.name ?? FILES_AGENT} answers. Choose another agent`}
        title="Who answers"
      >
        <AgentFace agentId={agent?.id} size={16} />
        <span className="truncate max-w-24">{agent?.name ?? FILES_AGENT}</span>
        <FaIcon name="chevronDown" className="w-2 h-2" />
      </button>
    </DropMenu>
  );
}
