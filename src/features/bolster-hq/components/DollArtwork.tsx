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
  security: "gloopies-5",
  designer: "gloopies-8",
  marketing: "gloopies-21",
  "ads-optimizer": "gloopies-14",
  ceo: "gloopies-22",
  coo: "gloopies-13",
  finance: "gloopies-rusty",
  hr: "gloopies-6",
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

export function MiniPersonAvatar({
  person,
  size = 20,
  showOnlineDot = true,
}: {
  person: HqPerson;
  size?: number;
  showOnlineDot?: boolean;
}) {
  const gloopieId = resolveHumanGloopieId(person);
  return (
    <span
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: `${size}px`, height: `${size}px` }}
    >
      <span
        className="w-full h-full rounded-full overflow-hidden inline-flex items-center justify-center"
        style={{
          background: "var(--b-cement-200)",
          border: "1px solid var(--b-pitch-200)",
        }}
      >
        <img
          src={`/assets/gloopies/${gloopieId}.png`}
          alt=""
          aria-hidden="true"
          className="w-full h-full object-cover object-top scale-[1.85] origin-top select-none pointer-events-none"
        />
      </span>
      {showOnlineDot && person.online && (
        <span
          className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full"
          style={{
            background: "var(--b-yellow)",
            border: "1.5px solid var(--b-cement-100)",
          }}
        />
      )}
    </span>
  );
}

export function MiniAgentAvatar({
  agent,
  size = 20,
}: {
  agent: HqAgent;
  size?: number;
}) {
  const gloopieId = resolveAgentGloopieId(agent);
  return (
    <span
      className="w-full h-full rounded-full overflow-hidden inline-flex items-center justify-center shrink-0"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        background: "var(--b-cement-200)",
        border: "1px solid var(--b-pitch-200)",
      }}
    >
      <img
        src={`/assets/gloopies/${gloopieId}.png`}
        alt=""
        aria-hidden="true"
        className="w-full h-full object-contain scale-[1.18] select-none pointer-events-none"
      />
    </span>
  );
}
