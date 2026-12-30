import { useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { Badge, Btn } from "../ui";
import { AddMarketingDialog } from "./AddMarketingDialog";
import { ChannelsTab, PartnersTab, SetupTab } from "./ChannelsAndPartnersTabs";
import { CreativeStudioModal } from "./CreativeStudioModal";
import { FactoryTab } from "./FactoryTab";
import { OverviewTab } from "./OverviewTab";
import type { AttributionModelId, MarketingTabId, TimeframeId } from "./types";
import { marketingApi, openMarketing, useMarketing } from "./useMarketing";

const PRIMARY_TABS: ReadonlyArray<{
  id: Exclude<MarketingTabId, "setup">;
  label: string;
}> = [
  { id: "overview", label: "Overview" },
  { id: "factory", label: "Factory" },
  { id: "channels", label: "Channels" },
  { id: "partners", label: "Partners" },
];

const TIMEFRAMES: readonly TimeframeId[] = ["7d", "14d", "30d", "90d"];

const ATTRIBUTION_MODELS: ReadonlyArray<{
  id: AttributionModelId;
  label: string;
}> = [
  { id: "first_party", label: "First-party" },
  { id: "platform", label: "Platform" },
  { id: "first_click", label: "First-click" },
  { id: "linear", label: "Linear" },
];

/**
 * First-class Marketing & Ad/Video Factory portal inside Stuff.
 * Four focused tabs + Setup gear, timeframe/attribution pills, zero superfluous prose.
 */
export function MarketingView() {
  const hubs = useMarketing((s) => s.hubs);
  const activeId = useMarketing((s) => s.activeId) ?? hubs[0]?.id ?? null;
  const activeTab = useMarketing((s) => s.activeTab);
  const timeframe = useMarketing((s) => s.timeframe);
  const attributionModel = useMarketing((s) => s.attributionModel);
  const hub = useMarketing((s) => (activeId ? s.details[activeId] : undefined));
  const loadHub = useMarketing((s) => s.loadHub);
  const loadEvents = useMarketing((s) => s.loadEvents);
  const setTab = useMarketing((s) => s.setTab);
  const setTimeframe = useMarketing((s) => s.setTimeframe);
  const setAttributionModel = useMarketing((s) => s.setAttributionModel);

  const [selectedCreativeId, setSelectedCreativeId] = useState<string | null>(
    null,
  );
  const [creatingCreative, setCreatingCreative] = useState(false);
  const [creatingHub, setCreatingHub] = useState(false);

  const openInFactory = (creativeId: string) => {
    setSelectedCreativeId(creativeId);
    setTab("factory");
  };

  useEffect(() => {
    if (activeId) {
      void loadHub(activeId);
      void loadEvents(activeId);
    }
  }, [activeId, loadHub, loadEvents]);

  if (!hub) {
    return (
      <div
        className="h-full flex flex-col items-center justify-center p-8 text-center gap-3"
        style={{ background: "var(--b-page)" }}
      >
        <div
          className="text-base font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          No marketing hub
        </div>
        <Btn
          severity="bolster"
          icon="plus"
          onClick={() => setCreatingHub(true)}
        >
          New marketing hub
        </Btn>
        {creatingHub && (
          <AddMarketingDialog onClose={() => setCreatingHub(false)} />
        )}
      </div>
    );
  }

  const connected = hub.accounts.filter((a) => a.status === "connected");
  const avgEmq = connected.length
    ? connected.reduce((s, a) => s + (a.emqScore ?? 8.6), 0) / connected.length
    : 0;

  return (
    <div
      className="h-full flex flex-col min-h-0"
      style={{ background: "var(--b-page)" }}
    >
      {/* Minimal Release 1010 Header */}
      <header
        className="px-4 sm:px-7 pt-3 sm:pt-3.5 pb-0 shrink-0"
        style={{
          background: "var(--b-white)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="b-h text-lg sm:text-xl truncate">{hub.name}</h1>
            <Badge tone={connected.length > 0 ? "success" : "plain"}>
              {connected.length} live
              {avgEmq > 0 ? ` · EMQ ${avgEmq.toFixed(1)}` : ""}
            </Badge>
            {hubs.length > 1 && (
              <div className="hidden md:flex items-center gap-1 ml-1">
                {hubs.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => openMarketing(h.id)}
                    className="px-2 py-0.5 rounded-full text-[11px] font-medium transition"
                    style={
                      h.id === hub.id
                        ? {
                            background: "var(--b-cement-200)",
                            color: "var(--b-pitch)",
                          }
                        : { color: "var(--b-pitch-500)" }
                    }
                  >
                    {h.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Btn
              size="sm"
              severity="secondary"
              action={() => marketingApi.syncAccounts(hub.id)}
              title="Sync connected ad accounts"
            >
              <FaIcon name="refresh" className="w-3 h-3" />
              Sync
            </Btn>
            <Btn
              size="sm"
              severity="secondary"
              action={() => marketingApi.evaluateRules(hub.id)}
              title="Run cross-channel rules now"
            >
              <FaIcon name="bolt" className="w-3 h-3" />
              Optimize
            </Btn>
            <Btn
              size="sm"
              severity="bolster"
              icon="plus"
              onClick={() => setCreatingCreative(true)}
            >
              New ad
            </Btn>
          </div>
        </div>

        {/* 4 Tabs + Compact Timeframe/Attribution Pills + Setup Gear */}
        <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
          <nav
            aria-label="Marketing sections"
            className="flex items-center gap-1 overflow-x-auto b-no-scrollbar"
          >
            {PRIMARY_TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className="px-3 py-2 text-xs font-medium whitespace-nowrap border-b-2 transition"
                  style={{
                    borderColor: active
                      ? "var(--b-blueprint-400)"
                      : "transparent",
                    color: active ? "var(--b-pitch)" : "var(--b-pitch-600)",
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 mb-1">
            {(activeTab === "overview" || activeTab === "channels") && (
              <>
                <div
                  className="inline-flex items-center p-0.5 rounded-full text-[11px]"
                  style={{
                    background: "var(--b-cement-100)",
                    border: "1px solid var(--b-line-card)",
                  }}
                >
                  {TIMEFRAMES.map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className="px-2 py-0.5 rounded-full font-medium tabular-nums transition"
                      style={
                        timeframe === tf
                          ? {
                              background: "var(--b-white)",
                              color: "var(--b-pitch)",
                            }
                          : { color: "var(--b-pitch-500)" }
                      }
                    >
                      {tf}
                    </button>
                  ))}
                </div>

                <div
                  className="hidden md:inline-flex items-center p-0.5 rounded-full text-[11px]"
                  style={{
                    background: "var(--b-cement-100)",
                    border: "1px solid var(--b-line-card)",
                  }}
                >
                  {ATTRIBUTION_MODELS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAttributionModel(m.id)}
                      className="px-2 py-0.5 rounded-full font-medium transition"
                      style={
                        attributionModel === m.id
                          ? {
                              background: "var(--b-white)",
                              color: "var(--b-pitch)",
                            }
                          : { color: "var(--b-pitch-500)" }
                      }
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </>
            )}

            <button
              type="button"
              onClick={() => setTab("setup")}
              aria-label="Setup"
              title="Connectors, pixel & automation"
              className="px-2.5 py-1 rounded-(--b-radius-control) inline-flex items-center gap-1.5 text-xs font-medium transition b-hover-btn"
              style={
                activeTab === "setup"
                  ? {
                      background: "var(--b-cement-200)",
                      color: "var(--b-pitch)",
                    }
                  : { color: "var(--b-pitch-600)" }
              }
            >
              <FaIcon name="settings" className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Setup</span>
            </button>
          </div>
        </div>
      </header>

      {/* Active Section */}
      {activeTab === "overview" && (
        <OverviewTab
          hub={hub}
          timeframe={timeframe}
          attributionModel={attributionModel}
          onSelectCreative={(c) => openInFactory(c.id)}
          onSwitchTab={(t) => setTab(t)}
        />
      )}
      {activeTab === "factory" && (
        <FactoryTab
          hub={hub}
          selectedCreativeId={selectedCreativeId}
          onSelectCreativeId={setSelectedCreativeId}
        />
      )}
      {activeTab === "channels" && (
        <ChannelsTab
          hub={hub}
          timeframe={timeframe}
          attributionModel={attributionModel}
          onSelectCreative={(cid) => openInFactory(cid)}
        />
      )}
      {activeTab === "partners" && <PartnersTab hub={hub} />}
      {activeTab === "setup" && <SetupTab hub={hub} />}

      {creatingCreative && (
        <CreativeStudioModal
          hub={hub}
          creative={null}
          onClose={() => setCreatingCreative(false)}
        />
      )}
      {creatingHub && (
        <AddMarketingDialog onClose={() => setCreatingHub(false)} />
      )}
    </div>
  );
}
