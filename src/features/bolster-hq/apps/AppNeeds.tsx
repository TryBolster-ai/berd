import { useState } from "react";
import { useMay } from "../lib/permissions";
import { AppLogo } from "./AppLogo";
import { logoOf } from "./market";
import { type Need, PAGES, type PageKind, useMissing } from "./needs";
import { openApp, refreshApps, useApps, works } from "./useApps";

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
  if (!missing.length) return <AppsUnread />;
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

/** Said where something needs an app and HQ could never read what it is connected to, as
    during an update of its server. Nothing used to be said, so a form had no field for the
    connection and a dialog was empty. Quiet as soon as it was read once. */
export function AppsUnread() {
  const unread = useApps((s) => s.failed && !s.loaded);
  const [trying, setTrying] = useState(false);
  if (!unread) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-left">
      <p role="alert" className="flex-1 min-w-48">
        HQ could not load what it is connected to.
      </p>
      <button
        type="button"
        disabled={trying}
        onClick={async () => {
          setTrying(true);
          await refreshApps();
          setTrying(false);
        }}
        className="b-btn b-btn-secondary"
      >
        Try again
      </button>
    </div>
  );
}

/** What to do about one need: connect the app, repair the connection that stopped, or
    choose another where the chosen one is gone. The last is done in the form that chose
    it, so it has no button here. */
function NeedRow({ need }: { need: Need }) {
  const mayConnect = useMay("admin");
  const apps = useApps((s) => s.apps).filter((a) => need.apps.includes(a.id));
  const { uses } = need;
  // Of an app that was connected and stopped, the reason is what helps.
  const stopped = apps
    .flatMap((app) => app.connections.map((c) => ({ ...c, app })))
    .find((c) => !works(c) && (!uses || uses.ids.includes(c.id)));
  const broken = stopped?.app;
  const name = broken?.name ?? need.name ?? apps[0]?.name ?? "it";
  const instead =
    !broken && apps.some((a) => a.connections.length) && uses?.instead;
  // One that is set where the server was started can be looked at here, not repaired.
  const verb = !broken ? "Connect" : stopped?.fixed ? "Open" : "Fix";
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <span className="flex gap-1.5">
        {(broken ? [broken] : apps).map((a) => (
          <AppLogo key={a.id} appId={logoOf(a.id)} name={a.name} size={32} />
        ))}
      </span>
      <div className="flex-1 min-w-48">
        <p className="text-sm font-medium" style={{ color: "var(--b-pitch)" }}>
          {instead
            ? `The ${name} connection is gone`
            : broken
              ? `${name} needs attention`
              : `Connect ${name}`}
        </p>
        <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
          {instead || (stopped?.note ?? need.why)}
        </p>
      </div>
      {instead ? null : mayConnect ? (
        <button
          type="button"
          onClick={() => openApp(...(broken ? [broken.id] : need.apps))}
          aria-label={`${verb} ${name}`}
          className="b-btn b-btn-bolster"
        >
          {verb === "Fix" ? "Fix it" : verb}
        </button>
      ) : (
        <span className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
          Ask an admin to connect it
        </span>
      )}
    </li>
  );
}
