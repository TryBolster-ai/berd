import { useEffect, useState } from "react";
import { PageNeeds } from "../apps/AppNeeds";
import { usePageMissing } from "../apps/needs";
import { FaIcon } from "../components/FaIcon";
import { Badge, Btn } from "../ui";
import { AddMarketingDialog } from "./AddMarketingDialog";
import { marketingApi } from "./api";
import { ChannelsTab } from "./campaigns/ChannelsTab";
import { FactoryTab } from "./factory/FactoryTab";
import { NewAdDialog } from "./factory/NewAdDialog";
import { counted } from "./format";
import { OverviewTab } from "./overview/OverviewTab";
import { PartnersTab } from "./partners/PartnersTab";
import { Pill, QUIET, Segmented, STRONG } from "./parts";
import { SampleBanner } from "./SampleBanner";
import { LinkAccountDialog } from "./setup/LinkAccountDialog";
import { SetupTab } from "./setup/SetupTab";
import { type MarketingHub, type MarketingTabId, TIMES } from "./types";
import { useCounting } from "./useCounting";
import { openMarketing, useMarketing } from "./useMarketing";

const TABS: { id: Exclude<MarketingTabId, "setup">; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "factory", label: "Factory" },
  { id: "channels", label: "Channels" },
  { id: "partners", label: "Partners" },
];

/** Marketing: what ads cost and bring in, making them, and the partners who sell. */
export function MarketingView() {
  const activeId = useMarketing((s) => s.activeId);
  const hub = useMarketing((s) => (activeId ? s.details[activeId] : undefined));

  // What was read before may be old by now.
  useEffect(() => {
    if (!activeId) return;
    const { loadHub, loadNumbers } = useMarketing.getState();
    void loadHub(activeId);
    void loadNumbers(activeId);
  }, [activeId]);

  return hub ? <Hub key={hub.id} hub={hub} /> : <NoHub />;
}

/** Nothing to show: because there is none, or because it could not be read. */
function NoHub() {
  const { hubs, loaded, failed, activeId } = useMarketing();
  const [adding, setAdding] = useState(false);
  const isEmpty = loaded && !failed && hubs.length === 0;
  return (
    <div
      className="h-full flex flex-col items-center justify-center p-8 text-center gap-3"
      style={{ background: "var(--b-page)" }}
    >
      {failed ? (
        <>
          <p role="alert" className="text-sm" style={STRONG}>
            {failed}
          </p>
          <Btn
            action={async () => {
              const s = useMarketing.getState();
              await s.refresh();
              if (activeId) await s.loadHub(activeId);
            }}
          >
            Try again
          </Btn>
        </>
      ) : isEmpty ? (
        <>
          <h1 className="text-base font-medium" style={STRONG}>
            No marketing hub yet
          </h1>
          <p className="text-sm max-w-md" style={QUIET}>
            A hub shows what the ads of a brand cost and bring in, and is where
            you make new ones.
          </p>
          <Btn severity="bolster" icon="plus" onClick={() => setAdding(true)}>
            New marketing hub
          </Btn>
        </>
      ) : (
        <p className="text-sm" style={QUIET}>
          Loading
        </p>
      )}
      {adding && <AddMarketingDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

function Hub({ hub }: { hub: MarketingHub }) {
  const hubs = useMarketing((s) => s.hubs);
  const tab = useMarketing((s) => s.activeTab);
  const setTab = useMarketing((s) => s.setTab);
  const [creativeId, setCreativeId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const openAd = (id: string) => {
    setCreativeId(id);
    setTab("factory");
  };
  const toSetup = () => setTab("setup");

  return (
    <div
      className="h-full flex flex-col min-h-0"
      style={{ background: "var(--b-page)" }}
    >
      <header
        className="px-4 sm:px-7 pt-3 sm:pt-3.5 shrink-0"
        style={{
          background: "var(--b-white)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <h1 className="b-h text-lg sm:text-xl truncate">{hub.name}</h1>
            <HubState hub={hub} />
            {hubs.length > 1 && (
              <nav
                aria-label="Marketing hubs"
                className="hidden md:flex items-center gap-1 ml-1"
              >
                {hubs
                  .filter((h) => h.id !== hub.id)
                  .map((h) => (
                    <Pill
                      key={h.id}
                      on={false}
                      onClick={() => openMarketing(h.id)}
                    >
                      {h.name}
                    </Pill>
                  ))}
              </nav>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {!hub.sample && hub.accounts.length > 0 && (
              <Btn
                icon="refresh"
                action={() => marketingApi.sync(hub.id)}
                title="Read the newest numbers of the ad accounts"
              >
                Sync
              </Btn>
            )}
            <Btn severity="bolster" icon="plus" onClick={() => setAdding(true)}>
              New ad
            </Btn>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
          <nav
            aria-label="Marketing sections"
            className="flex items-center gap-1 overflow-x-auto b-no-scrollbar"
          >
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-current={tab === t.id ? "page" : undefined}
                onClick={() => setTab(t.id)}
                className="px-3 py-2 text-xs font-medium whitespace-nowrap border-b-2 transition"
                style={{
                  borderColor:
                    tab === t.id ? "var(--b-blueprint-400)" : "transparent",
                  color: tab === t.id ? "var(--b-pitch)" : "var(--b-pitch-600)",
                }}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <div className="flex items-center gap-2 mb-1">
            {(tab === "overview" || tab === "channels") && (
              <WhatCounts hub={hub} />
            )}
            <button
              type="button"
              aria-current={tab === "setup" ? "page" : undefined}
              onClick={toSetup}
              className="px-2.5 py-1 rounded-(--b-radius-control) inline-flex items-center gap-1.5 text-xs font-medium transition b-hover-btn"
              style={
                tab === "setup"
                  ? { background: "var(--b-cement-200)", ...STRONG }
                  : { color: "var(--b-pitch-600)" }
              }
            >
              <FaIcon name="settings" className="w-3.5 h-3.5" />
              Setup
            </button>
          </div>
        </div>
      </header>

      {hub.sample && <SampleBanner hub={hub} onConnect={toSetup} />}

      {tab === "overview" &&
        (hub.accounts.length ? (
          <OverviewTab hub={hub} onOpenAd={openAd} onGoTo={setTab} />
        ) : (
          <NoAccounts hub={hub} />
        ))}
      {tab === "factory" && (
        <FactoryTab hub={hub} openId={creativeId} onOpen={setCreativeId} />
      )}
      {tab === "channels" && (
        <ChannelsTab hub={hub} onOpenAd={openAd} onSetup={toSetup} />
      )}
      {tab === "partners" && <PartnersTab hub={hub} onSetup={toSetup} />}
      {tab === "setup" && <SetupTab hub={hub} />}

      {adding && (
        <NewAdDialog
          hub={hub}
          onAdded={openAd}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}

function HubState({ hub }: { hub: MarketingHub }) {
  if (hub.sample) return <Badge tone="warn">Sample data</Badge>;
  if (hub.status === "paused") return <Badge>Paused</Badge>;
  const stopped = hub.accounts.filter((a) => a.syncError).length;
  if (stopped) return <Badge tone="danger">{stopped} not reading</Badge>;
  const n = hub.accounts.length;
  return n ? <Badge tone="success">{counted(n, "ad account")}</Badge> : null;
}

/** Of which days the numbers are, and who counted the sales. */
function WhatCounts({ hub }: { hub: MarketingHub }) {
  const days = useMarketing((s) => s.days);
  const { setDays, setCounting } = useMarketing.getState();
  const { count, canCount } = useCounting(hub);
  return (
    <>
      <Segmented
        label="Days"
        options={TIMES.map((d) => ({ value: d, label: `${d}d` }))}
        value={days}
        onChange={setDays}
      />
      {canCount && (
        <Segmented
          label="Who counts the sales"
          className="hidden md:inline-flex"
          options={[
            {
              value: "hq",
              label: "Counted by HQ",
              help: "Payments whose buyer came from an ad. Each counts once.",
            },
            {
              value: "networks",
              label: "Said by networks",
              help: "What each ad network counts for itself, also when somebody only saw the ad.",
            },
          ]}
          value={count.counting}
          onChange={setCounting}
        />
      )}
    </>
  );
}

/** Before there is anything to show. First the app, then which of its accounts. */
function NoAccounts({ hub }: { hub: MarketingHub }) {
  const [linking, setLinking] = useState(false);
  const missing = usePageMissing("marketing");
  return (
    <div className="flex-1 overflow-y-auto b-scroll p-4 sm:p-6">
      <div className="max-w-xl mx-auto mt-6 space-y-4 text-center">
        <h2 className="text-base font-medium" style={STRONG}>
          No ad account is linked yet
        </h2>
        <p className="text-sm" style={QUIET}>
          Once one is, this shows what your ads cost and bring in, which ones
          work, and what to do next. Until then you can already make ads in the
          Factory.
        </p>
        <PageNeeds page="marketing" />
        {!hub.can.connect ? (
          <p className="text-xs" style={QUIET}>
            An admin can link one in Setup.
          </p>
        ) : (
          missing.length === 0 && (
            <Btn severity="bolster" onClick={() => setLinking(true)}>
              Link an ad account
            </Btn>
          )
        )}
        {linking && (
          <LinkAccountDialog hub={hub} onClose={() => setLinking(false)} />
        )}
      </div>
    </div>
  );
}
