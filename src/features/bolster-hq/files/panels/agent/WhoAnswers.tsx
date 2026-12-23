import { MiniAgentAvatar } from "../../../components/DollArtwork";
import { FaIcon } from "../../../components/FaIcon";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";

/** What the agent for files is called, which is there without choosing one. */
export const FILES_AGENT = "Files agent";

export function AgentFace({
  agentId,
  size = 18,
}: {
  agentId?: string | null;
  size?: number;
}) {
  const agent = useBolsterHqStore((s) =>
    s.agents.find((a) => a.id === agentId),
  );
  return agent ? (
    <MiniAgentAvatar agent={agent} size={size} />
  ) : (
    <span className="b-agent-face" style={{ width: size, height: size }}>
      <FaIcon name="sparkles" className="w-2.5 h-2.5" />
    </span>
  );
}

/** Above an answer: the agent that was asked. */
export function WhoAnswers({ agentId }: { agentId?: string }) {
  const agent = useBolsterHqStore((s) =>
    s.agents.find((a) => a.id === agentId),
  );
  return (
    <p className="flex items-center gap-1.5 text-xs font-medium">
      <AgentFace agentId={agentId} />
      {agent?.name ?? FILES_AGENT}
    </p>
  );
}
