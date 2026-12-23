import {
  canUserSeeAgent,
  useBolsterHqStore,
} from "../../store/useBolsterHqStore";
import { MiniAgentAvatar, MiniPersonAvatar } from "../DollArtwork";
import { FaIcon } from "../FaIcon";
import { NavRow } from "./NavRow";
import { SidebarSection } from "./SidebarSection";

/* Each person's own list, always last. It is not part of the company's sidebar
   and cannot be moved or hidden there. */
export function DirectMessages() {
  const people = useBolsterHqStore((s) => s.people);
  const agents = useBolsterHqStore((s) => s.agents);
  const currentUserId = useBolsterHqStore((s) => s.currentUserId);
  const activeDm = useBolsterHqStore((s) =>
    s.view === "dm" ? s.activeDmId : null,
  );
  const openDm = useBolsterHqStore((s) => s.openDm);

  return (
    <SidebarSection id="direct-messages" title="Direct messages">
      {people
        .filter((p) => p.id !== currentUserId)
        .map((p) => (
          <NavRow
            key={p.id}
            quiet
            icon={<MiniPersonAvatar person={p} size={20} />}
            label={p.name}
            active={activeDm === `person:${p.id}`}
            onClick={() => openDm(`person:${p.id}`)}
          />
        ))}
      {agents
        .filter((a) => canUserSeeAgent(a, currentUserId))
        .map((a) => (
          <NavRow
            key={a.id}
            quiet
            icon={<MiniAgentAvatar agent={a} size={20} />}
            label={a.handle}
            active={activeDm === `agent:${a.id}`}
            onClick={() => openDm(`agent:${a.id}`)}
            end={
              a.private && (
                <FaIcon name="lock" className="w-3.5 h-3.5 shrink-0" />
              )
            }
          />
        ))}
    </SidebarSection>
  );
}
