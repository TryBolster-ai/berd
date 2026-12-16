import type { HqAgent, HqPerson, HqThemeMode } from "../types";

export const HUMAN_GLOOPIE_OPTIONS = [
  { id: "gloopies-sam", label: "Sam" },
  { id: "gloopies-theo", label: "Theo" },
  { id: "gloopies-alex", label: "Alex" },
  { id: "gloopies-casey", label: "Casey" },
  { id: "gloopies-morgan", label: "Morgan" },
  { id: "gloopies-brock", label: "Brock" },
  { id: "gloopies-max", label: "Max" },
] as const;

const AGENT_GLOOPIE_MAP: Record<string, string> = {
  coder: "gloopies-sparky",
  security: "gloopies-brock",
  designer: "gloopies-8",
  marketing: "gloopies-morgan",
  "ads-optimizer": "gloopies-14",
  ceo: "gloopies-max",
  coo: "gloopies-casey",
  finance: "gloopies-rusty",
  hr: "gloopies-alex",
};

const HUMAN_HAIR_TO_GLOOPIE: Record<string, string> = {
  bob: "gloopies-alex",
  short: "gloopies-theo",
  cap: "gloopies-sam",
  wavy: "gloopies-morgan",
  bun: "gloopies-casey",
};

function hashIndex(seed: string, length: number): number {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return h % length;
}

export function resolveHumanGloopieId(person: HqPerson): string {
  if (person.avatarId?.startsWith("gloopies-")) return person.avatarId;
  if (person.hairStyle && HUMAN_HAIR_TO_GLOOPIE[person.hairStyle]) {
    return HUMAN_HAIR_TO_GLOOPIE[person.hairStyle];
  }
  return HUMAN_GLOOPIE_OPTIONS[
    hashIndex(person.id || person.name, HUMAN_GLOOPIE_OPTIONS.length)
  ].id;
}

export function resolveAgentGloopieId(agent: HqAgent): string {
  if (agent.avatarId?.startsWith("gloopies-")) return agent.avatarId;
  return AGENT_GLOOPIE_MAP[agent.id] ?? "gloopies-3";
}

function AnimatedGloopie({
  gloopieId,
  alt,
  size,
  shadowDark = true,
}: {
  gloopieId: string;
  alt: string;
  size: number;
  shadowDark?: boolean;
}) {
  const videoSrc = `/assets/gloopies/${gloopieId}.webm`;
  const posterSrc = `/assets/gloopies/${gloopieId}.png`;

  return (
    <div
      className="relative flex items-center justify-center select-none pointer-events-none"
      style={{ width: `${size}px`, height: `${size}px` }}
    >
      <div
        className="absolute bottom-0.5 rounded-full pointer-events-none"
        style={{
          width: `${Math.round(size * 0.56)}px`,
          height: `${Math.round(size * 0.12)}px`,
          background: shadowDark ? "rgba(0,0,0,0.44)" : "rgba(28,26,27,0.22)",
          filter: "blur(4px)",
        }}
      />
      <video
        key={gloopieId}
        src={videoSrc}
        poster={posterSrc}
        autoPlay
        loop
        muted
        playsInline
        aria-label={alt}
        className="relative w-full h-full object-contain pointer-events-none drop-shadow-[0_6px_10px_rgba(0,0,0,0.38)]"
      />
    </div>
  );
}

export function HumanDollSvg({
  person,
  size = 94,
}: {
  person: HqPerson;
  size?: number;
}) {
  const gloopieId = resolveHumanGloopieId(person);
  return (
    <AnimatedGloopie gloopieId={gloopieId} alt={person.name} size={size} />
  );
}

export function AgentDollSvg({
  agent,
  theme,
  size = 94,
}: {
  agent: HqAgent;
  theme: HqThemeMode;
  size?: number;
}) {
  const gloopieId = resolveAgentGloopieId(agent);
  return (
    <AnimatedGloopie
      gloopieId={gloopieId}
      alt={agent.name}
      size={size}
      shadowDark={theme === "dark"}
    />
  );
}
