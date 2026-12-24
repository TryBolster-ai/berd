import { useMay } from "../lib/permissions";
import { AppLogo } from "./AppLogo";
import { logoOf } from "./market";
import { type Need, PAGES, type PageKind, useMissing } from "./needs";
import { openApp, useApps } from "./useApps";

/**
 * What a page still needs before it can work, and nothing once it has it. Every page says
 * it this way. They used to send people to three different pages of Settings, each in its
 * own words and some without a button.
 */
export function PageNeeds({ page }: { page: PageKind }) {
  return <AppNeeds needs={PAGES[page].needs} />;
}

/** The same for something that is not a page, such as a step of a workflow. */
export function AppNeeds({ needs }: { needs: Need[] }) {
  const missing = useMissing(needs);
  if (!missing.length) return null;
  return (
    <ul
      aria-label="Connect these first"
      className="rounded-(--b-radius-card) divide-y divide-(--b-line-card) text-left"
      style={{
        background: "var(--b-white)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      {missing.map((need) => (
        <NeedRow key={need.apps.join()} need={need} />
      ))}
    </ul>
  );
}

function NeedRow({ need }: { need: Need }) {
  const mayConnect = useMay("admin");
  const apps = useApps((s) => s.apps).filter((a) => need.apps.includes(a.id));
  // Of an app that was connected and stopped, the reason is what helps.
  const broken = apps.find((a) => a.connections.length > 0);
  const name = broken?.name ?? need.name ?? apps[0]?.name ?? "it";
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <span className="flex gap-1.5">
        {(broken ? [broken] : apps).map((a) => (
          <AppLogo key={a.id} appId={logoOf(a.id)} name={a.name} size={32} />
        ))}
      </span>
      <div className="flex-1 min-w-48">
        <p className="text-sm font-medium" style={{ color: "var(--b-pitch)" }}>
          {broken ? `${name} needs attention` : `Connect ${name}`}
        </p>
        <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
          {broken?.connections[0].note ?? need.why}
        </p>
      </div>
      {mayConnect ? (
        <button
          type="button"
          onClick={() => openApp(...(broken ? [broken.id] : need.apps))}
          aria-label={`${broken ? "Fix" : "Connect"} ${name}`}
          className="b-btn b-btn-bolster"
        >
          {broken ? "Fix it" : "Connect"}
        </button>
      ) : (
        <span className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
          Ask an admin to connect it
        </span>
      )}
    </li>
  );
}
