import type { ReactNode } from "react";
import { toast } from "sonner";
import { FaIcon } from "../components/FaIcon";
import { Pill } from "../components/Pill";
import { useMay } from "../lib/permissions";
import type { HqMod } from "../mods/types";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { useAddToSidebar } from "./AppDialog";
import { AppLogo } from "./AppLogo";
import { type MarketApp, stateOf } from "./market";
import { openApp, useApps } from "./useApps";

/** One app in the marketplace. All cards are the same: pressing one opens its window, and
    on the right is how it stands with HQ plus a one-click Pin button to add or remove its
    shortcut in everyone's sidebar. */
export function AppCard({ app }: { app: MarketApp }) {
  const mayConnect = useMay("admin");
  const mayEdit = useMay("sidebar");
  const add = useAddToSidebar();
  const remove = useBolsterHqStore((s) => s.removeSidebarItem);
  // Without the list, GitHub looks like any website. Adding that put a link in the sidebar
  // of somebody who thought that GitHub was connected.
  const unread = useApps((s) => s.failed && !s.loaded);
  const state = stateOf(app);
  const { name, outside, site, item } = app;
  const open = () => openApp(app.id);
  const canPin = Boolean(mayEdit && !unread && site);
  const pinned = Boolean(item);

  const togglePin = () => {
    if (!site) return;
    if (item) {
      remove(item.id);
      toast.message(`Removed ${name} from sidebar`);
    } else {
      add(site);
    }
  };

  return (
    <Card
      logo={<AppLogo appId={app.logo} name={name} />}
      name={name}
      detail={app.detail}
      onOpen={open}
    >
      <div className="relative z-1 flex shrink-0 items-center gap-1.5">
        {outside ? (
          <>
            {state ? (
              <Pill tone={state.tone} icon={state.icon}>
                {state.text}
              </Pill>
            ) : (
              mayConnect && (
                <CardButton label="Connect" of={name} onClick={open} />
              )
            )}
            {canPin && (
              <PinButton
                name={name}
                pinned={pinned}
                compact
                onToggle={togglePin}
              />
            )}
          </>
        ) : canPin ? (
          <PinButton name={name} pinned={pinned} onToggle={togglePin} />
        ) : (
          state && (
            <Pill tone={state.tone} icon={state.icon}>
              {state.text}
            </Pill>
          )
        )}
      </div>
    </Card>
  );
}

function PinButton({
  name,
  pinned,
  compact = false,
  onToggle,
}: {
  name: string;
  pinned: boolean;
  compact?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={
        pinned ? `Unpin ${name} from sidebar` : `Pin ${name} to sidebar`
      }
      title={
        pinned ? "Pinned to sidebar — click to unpin" : `Pin ${name} to sidebar`
      }
      onClick={onToggle}
      className={
        compact
          ? "b-icon-btn b-icon-btn-sm transition"
          : `b-btn transition ${pinned ? "b-btn-bolster" : "b-btn-secondary"}`
      }
      style={
        compact
          ? pinned
            ? {
                background: "var(--b-bolster)",
                color: "#111111",
              }
            : {
                color: "var(--b-pitch-500)",
                border: "1px solid var(--b-line-card)",
              }
          : undefined
      }
    >
      <FaIcon name="pin" className="w-3 h-3" />
      {!compact && <span>{pinned ? "Pinned" : "Pin"}</span>}
    </button>
  );
}

/**
 * A mod that somebody here published, among the apps because it adds to HQ as well.
 *
 * One that is on and still misses a key, or stopped by itself, needs somebody, like an
 * app whose key is refused. It used to say "On" with a check. Pressing the card opens
 * Mods in Settings, where both are put right.
 */
export function ModCard({ mod, onOpen }: { mod: HqMod; onOpen: () => void }) {
  const name = mod.live?.manifest.name ?? "Mod";
  const isStuck = Boolean(mod.paused || mod.missingKeys?.length);
  return (
    <Card
      logo={<AppLogo name={name} />}
      name={name}
      detail={mod.live?.manifest.description ?? ""}
      onOpen={onOpen}
    >
      {!mod.enabled ? (
        <Pill>Off</Pill>
      ) : isStuck ? (
        <Pill tone="warn" icon="warning">
          Needs attention
        </Pill>
      ) : (
        <Pill icon="check">On</Pill>
      )}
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
