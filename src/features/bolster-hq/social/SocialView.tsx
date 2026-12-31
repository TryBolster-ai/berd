import { useEffect } from "react";
import { FaIcon, type FaIconName } from "../components/FaIcon";
import { Btn } from "../ui";
import {
  CalendarView,
  RosterView,
  RoutinesView,
} from "./CalendarRoutinesRosterViews";
import { MySocialsView } from "./MySocialsView";
import { ResearchAndMixerView } from "./ResearchAndMixerView";
import type { SocialTabId } from "./types";
import { useSocial } from "./useSocial";

const TABS: ReadonlyArray<{
  id: SocialTabId;
  label: string;
  icon: FaIconName;
}> = [
  { id: "my-socials", label: "My socials", icon: "send" },
  { id: "research", label: "Research", icon: "sparkles" },
  { id: "calendar", label: "Calendar", icon: "calendar" },
  { id: "routines", label: "Routines", icon: "clock" },
  { id: "roster", label: "Roster", icon: "users" },
];

export function SocialView() {
  const hubs = useSocial((s) => s.hubs);
  const activeId = useSocial((s) => s.activeId) ?? hubs[0]?.id ?? null;
  const activeTab = useSocial((s) => s.activeTab);
  const setActiveTab = useSocial((s) => s.setActiveTab);
  const hub = useSocial((s) => (activeId ? s.hubById[activeId] : undefined));
  const roster = useSocial((s) =>
    activeId ? (s.rosterById[activeId] ?? []) : [],
  );
  const myProfile = useSocial((s) => s.myProfile);
  const loading = useSocial((s) => s.loading);
  const loadHub = useSocial((s) => s.loadHub);
  const loadMe = useSocial((s) => s.loadMe);
  const refreshList = useSocial((s) => s.refreshList);
  const setAddDialogOpen = useSocial((s) => s.setAddDialogOpen);

  useEffect(() => {
    void loadMe();
    if (activeId) {
      if (!hub) void loadHub(activeId);
    } else {
      void refreshList();
    }
  }, [activeId, hub, loadHub, loadMe, refreshList]);

  if (!hub) {
    return (
      <div
        className="h-full flex flex-col items-center justify-center p-8 text-center gap-3"
        style={{ background: "var(--b-page)" }}
      >
        {loading ? (
          <FaIcon
            name="refresh"
            spin
            className="w-5 h-5"
            style={{ color: "var(--b-pitch-500)" }}
          />
        ) : (
          <>
            <div className="b-h text-lg">Social</div>
            <Btn
              severity="bolster"
              icon="plus"
              onClick={() => setAddDialogOpen(true)}
            >
              Create social workspace
            </Btn>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      className="h-full flex flex-col min-h-0 overflow-hidden"
      style={{ background: "var(--b-page)" }}
    >
      {/* Clean Release 1010 Top Header + 5 Tabs */}
      <header
        className="h-12 px-4 flex items-center justify-between gap-4 shrink-0"
        style={{
          background: "var(--b-white)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <FaIcon
              name="send"
              className="w-4 h-4"
              style={{ color: "var(--b-blueprint)" }}
            />
            <h1 className="b-h text-base truncate">{hub.name}</h1>
          </div>

          <nav
            aria-label="Social sections"
            className="flex items-center gap-1 overflow-x-auto"
          >
            {TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-(--b-radius-control) text-xs font-medium whitespace-nowrap transition"
                  style={
                    active
                      ? {
                          background: "var(--b-selected-bg)",
                          color: "var(--b-blueprint)",
                        }
                      : { color: "var(--b-pitch-600)" }
                  }
                >
                  <FaIcon name={t.icon} className="w-3.5 h-3.5 shrink-0" />
                  {t.label}
                </button>
              );
            })}
          </nav>
        </div>

        <span
          className="text-xs hidden md:inline shrink-0"
          style={{ color: "var(--b-pitch-500)" }}
        >
          {hub.brandHandle}
        </span>
      </header>

      {activeTab === "my-socials" && (
        <MySocialsView hub={hub} profile={myProfile} />
      )}
      {activeTab === "research" && (
        <ResearchAndMixerView hub={hub} roster={roster} />
      )}
      {activeTab === "calendar" && <CalendarView hub={hub} roster={roster} />}
      {activeTab === "routines" && <RoutinesView hub={hub} />}
      {activeTab === "roster" && <RosterView roster={roster} />}
    </div>
  );
}
