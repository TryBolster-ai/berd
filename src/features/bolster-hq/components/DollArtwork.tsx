import type { HqAgent, HqPerson, HqThemeMode } from "../types";

export function HumanDollSvg({ person }: { person: HqPerson }) {
  return (
    <svg width="82" height="90" viewBox="0 0 88 96" aria-hidden="true">
      <ellipse cx="44" cy="86" rx="24" ry="7" fill="rgba(28,26,27,0.14)" />
      {person.online && (
        <ellipse
          cx="44"
          cy="85"
          rx="22"
          ry="6"
          fill="none"
          stroke="#fbff00"
          strokeWidth="3"
        />
      )}
      <ellipse cx="37" cy="83" rx="6" ry="3.5" fill="#1c1a1b" />
      <ellipse cx="51" cy="83" rx="6" ry="3.5" fill="#1c1a1b" />
      <path
        d="M28 57c0-7 7-11 16-11s16 4 16 11l3 21c0 3-3 5-6 5H31c-3 0-6-2-6-5l3-21z"
        fill={person.shirt}
        stroke="#1c1a1b"
        strokeWidth="2"
      />
      <path
        d="M38 47l6 8 6-8"
        fill="none"
        stroke="#ffffff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M28 57c-6 3-8 10-5 14 2 2 5 1 6-2"
        fill={person.shirt}
        stroke="#1c1a1b"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M60 57c6 3 8 10 5 14-2 2-5 1-6-2"
        fill={person.shirt}
        stroke="#1c1a1b"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle
        cx="44"
        cy="32"
        r="16"
        fill={person.skin}
        stroke="#1c1a1b"
        strokeWidth="2"
      />
      {person.hairStyle === "bob" && (
        <path
          d="M26 30c0-13 8-20 18-20s18 7 18 20v12c-3-2-5-4-6-7H32c-1 3-3 5-6 7V30z"
          fill={person.hair}
        />
      )}
      {person.hairStyle === "short" && (
        <path
          d="M28 28c1-11 7-17 16-17s15 6 16 17c-4-4-10-6-16-6s-12 2-16 6z"
          fill={person.hair}
        />
      )}
      {person.hairStyle === "bun" && (
        <>
          <circle cx="44" cy="11" r="7" fill={person.hair} />
          <path
            d="M27 29c1-12 8-17 17-17s16 5 17 17c-5-4-11-5-17-5s-12 1-17 5z"
            fill={person.hair}
          />
        </>
      )}
      {person.hairStyle === "wavy" && (
        <path
          d="M25 32c0-14 8-21 19-21s19 7 19 21c0 6-2 10-5 12v-9c-4-3-9-5-14-5s-10 2-14 5v9c-3-2-5-6-5-12z"
          fill={person.hair}
        />
      )}
      {person.hairStyle === "cap" && (
        <>
          <path d="M27 26c1-10 8-15 17-15s16 5 17 15H27z" fill="#1c1a1b" />
          <rect x="24" y="23" width="42" height="4" rx="2" fill="#fbff00" />
        </>
      )}
      <circle cx="38.5" cy="33" r="2" fill="#1c1a1b" />
      <circle cx="49.5" cy="33" r="2" fill="#1c1a1b" />
      <path
        d="M40.5 39.5c2 2 5 2 7 0"
        fill="none"
        stroke="#1c1a1b"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      {person.glasses && (
        <g stroke="#1c1a1b" strokeWidth="1.6" fill="rgba(255,255,255,0.45)">
          <rect x="33" y="30" width="9" height="6" rx="2" />
          <rect x="46" y="30" width="9" height="6" rx="2" />
          <line x1="42" y1="33" x2="46" y2="33" />
        </g>
      )}
      <rect
        x="33"
        y="61"
        width="22"
        height="13"
        rx="2.5"
        fill="#ffffff"
        stroke="#1c1a1b"
        strokeWidth="1.8"
      />
      <rect
        x="41"
        y="65"
        width="6"
        height="5"
        rx="1"
        fill="#fbff00"
        stroke="#1c1a1b"
        strokeWidth="1"
      />
    </svg>
  );
}

const AGENT_GLYPHS: Record<string, string> = {
  ceo: "Ceo",
  coo: "Ops",
  coder: "</>",
  designer: "Ui",
  security: "Sec",
  finance: "Fin",
  hr: "Hr",
  marketing: "Ads",
  "ads-optimizer": "Opt",
};

export function AgentDollSvg({
  agent,
  theme,
}: {
  agent: HqAgent;
  theme: HqThemeMode;
}) {
  return (
    <svg width="78" height="86" viewBox="0 0 88 94" aria-hidden="true">
      <ellipse cx="44" cy="84" rx="21" ry="6" fill="rgba(28,26,27,0.16)" />
      <rect x="31" y="75" width="9" height="8" rx="4" fill="#1c1a1b" />
      <rect x="48" y="75" width="9" height="8" rx="4" fill="#1c1a1b" />
      <path
        d="M24 44c0-14 8-24 20-24s20 10 20 24v21c0 8-6 13-14 13H38c-8 0-14-5-14-13V44z"
        fill="#1c1a1b"
        stroke={theme === "dark" ? "rgba(245,242,237,0.34)" : "#1c1a1b"}
        strokeWidth="2"
      />
      <rect x="29" y="28" width="30" height="20" rx="8" fill="#f7f6f3" />
      <circle cx="38" cy="37" r="2.7" fill="#1c1a1b" />
      <circle cx="50" cy="37" r="2.7" fill="#1c1a1b" />
      <circle cx="39" cy="36" r="0.9" fill="#fbff00" />
      <circle cx="51" cy="36" r="0.9" fill="#fbff00" />
      <path
        d="M40.5 42.5c1.8 1.6 5.2 1.6 7 0"
        fill="none"
        stroke="#1c1a1b"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <rect x="32" y="54" width="24" height="12" rx="3" fill="#fbff00" />
      <text
        x="44"
        y="63"
        textAnchor="middle"
        fontSize="7.5"
        fontWeight="700"
        fill="#1c1a1b"
      >
        {AGENT_GLYPHS[agent.id] ?? "Ai"}
      </text>
      <ellipse
        cx="22"
        cy="56"
        rx="4"
        ry="7"
        fill="#353133"
        stroke="#1c1a1b"
        strokeWidth="1.6"
        transform="rotate(14 22 56)"
      />
      <ellipse
        cx="66"
        cy="56"
        rx="4"
        ry="7"
        fill="#353133"
        stroke="#1c1a1b"
        strokeWidth="1.6"
        transform="rotate(-14 66 56)"
      />
      {agent.id === "ceo" && (
        <path
          d="M34 15l4-7 6 5 6-5 4 7H34z"
          fill="#fbff00"
          stroke="#1c1a1b"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      )}
      {agent.id === "coder" && (
        <>
          <path
            d="M25 35v-4a19 19 0 0 1 38 0v4"
            fill="none"
            stroke="#1c1a1b"
            strokeWidth="3"
          />
          <rect
            x="21"
            y="32"
            width="6"
            height="12"
            rx="3"
            fill="#fbff00"
            stroke="#1c1a1b"
            strokeWidth="1.8"
          />
          <rect
            x="61"
            y="32"
            width="6"
            height="12"
            rx="3"
            fill="#fbff00"
            stroke="#1c1a1b"
            strokeWidth="1.8"
          />
        </>
      )}
      {agent.id === "designer" && (
        <>
          <path
            d="M27 22c4-8 26-10 34-2-5 3-12 4-17 4s-12-1-17-2z"
            fill="#084bff"
            stroke="#1c1a1b"
            strokeWidth="1.8"
          />
          <circle cx="44" cy="13" r="2.5" fill="#fbff00" />
        </>
      )}
      {agent.id === "ads-optimizer" && (
        <>
          <polyline
            points="32 16 39 11 45 14 55 6"
            fill="none"
            stroke="#fbff00"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polyline
            points="49 6 55 6 55 12"
            fill="none"
            stroke="#fbff00"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  );
}
