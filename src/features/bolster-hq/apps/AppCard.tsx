import type { ReactNode } from "react";
import { Pill } from "../components/Pill";
import { useMay } from "../lib/permissions";
import type { HqMod } from "../mods/types";
import { useAddToSidebar } from "./AppDialog";
import { AppLogo } from "./AppLogo";
import { type MarketApp, stateOf } from "./market";
import { openApp } from "./useApps";

/** One app in the marketplace. All cards are the same: pressing one opens its window, and
    on the right is how it stands with HQ, or the one thing to do about it. */
export function AppCard({ app }: { app: MarketApp }) {
  const mayConnect = useMay("admin");
  const mayEdit = useMay("sidebar");
  const add = useAddToSidebar();
  const state = stateOf(app);
  const { name, outside, site } = app;
  const open = () => openApp(app.id);
  return (
    <Card
      logo={<AppLogo appId={app.logo} name={name} />}
      name={name}
      detail={app.detail}
      onOpen={open}
    >
      {state ? (
        <Pill tone={state.tone} icon={state.icon}>
          {state.text}
        </Pill>
      ) : outside ? (
        mayConnect && <CardButton label="Connect" of={name} onClick={open} />
      ) : (
        mayEdit &&
        site && <CardButton label="Add" of={name} onClick={() => add(site)} />
      )}
    </Card>
  );
}

/** A mod that somebody here published, among the apps because it adds to HQ as well. */
export function ModCard({ mod, onOpen }: { mod: HqMod; onOpen: () => void }) {
  const name = mod.live?.manifest.name ?? "Mod";
  return (
    <Card
      logo={<AppLogo name={name} />}
      name={name}
      detail={mod.live?.manifest.description ?? ""}
      onOpen={onOpen}
    >
      {mod.enabled ? <Pill icon="check">On</Pill> : <Pill>Off</Pill>}
    </Card>
  );
}

function Card({
  logo,
  name,
  detail,
  onOpen,
  children,
}: {
  logo: ReactNode;
  name: string;
  detail: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <article className="b-card relative h-[76px] px-4 flex items-center gap-3 hover:bg-(--b-cement-50)">
      {logo}
      <div className="flex-1 min-w-0">
        <h3 className="text-sm font-medium truncate">
          {/* It covers the whole card, so there is one thing to reach with the
              keyboard. */}
          <button
            type="button"
            onClick={onOpen}
            className="after:absolute after:inset-0"
            style={{ color: "var(--b-pitch)" }}
          >
            {name}
          </button>
        </h3>
        <p
          className="text-xs truncate"
          title={detail}
          style={{ color: "var(--b-pitch-600)" }}
        >
          {detail}
        </p>
      </div>
      {children}
    </article>
  );
}

const CardButton = ({
  label,
  of,
  onClick,
}: {
  label: string;
  of: string;
  onClick: () => void;
}) => (
  <button
    type="button"
    aria-label={`${label} ${of}`}
    onClick={onClick}
    // Above the button that covers the card.
    className="b-btn b-btn-secondary relative z-1"
  >
    {label}
  </button>
);
