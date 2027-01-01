import { useEffect, useState } from "react";
import { PAGES } from "../../apps/needs";
import { openApp, useApps, works } from "../../apps/useApps";
import { HqDialog } from "../../components/HqDialog";
import { Badge, Btn, Choose } from "../../ui";
import { marketingApi } from "../api";
import { Help, Problem, QUIET, ROW, STRONG } from "../parts";
import type { AvailableAccount, MarketingHub } from "../types";
import { wordsOf } from "../useMarketing";

const AD_APPS = PAGES.marketing.needs.flatMap((need) => need.apps);

/** Chooses which accounts of a connected ad app this hub reads. The key is entered in
    Apps. It used to be typed in here, where it was stored readable for everyone. */
export function LinkAccountDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const apps = useApps((s) => s.apps).filter((a) => AD_APPS.includes(a.id));
  const connections = apps.flatMap((app) =>
    app.connections.map((c) => ({ ...c, app })),
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const connectionId =
    chosen ?? connections.find(works)?.id ?? connections[0]?.id ?? null;
  const [found, setFound] = useState<{
    of: string;
    accounts?: AvailableAccount[];
    error?: string;
  }>();

  useEffect(() => {
    if (!connectionId) return;
    let gone = false;
    marketingApi
      .availableAccounts(hub.id, connectionId)
      .then((accounts) => !gone && setFound({ of: connectionId, accounts }))
      .catch(
        (err) => !gone && setFound({ of: connectionId, error: wordsOf(err) }),
      );
    return () => {
      gone = true;
    };
  }, [hub.id, connectionId]);

  const here = found?.of === connectionId ? found : undefined;
  const linked = new Set(hub.accounts.map((a) => a.accountId));

  return (
    <HqDialog
      title="Link an ad account"
      onClose={onClose}
      footer={
        <>
          <Btn
            severity="tertiary-borderless"
            onClick={() => openApp(...AD_APPS)}
          >
            Connect another
          </Btn>
          <Btn onClick={onClose}>Done</Btn>
        </>
      }
    >
      <div className="space-y-3">
        {hub.sample && (
          <Help>
            The sample data is deleted when you link the first one. What people
            added themselves stays.
          </Help>
        )}
        <Choose
          label="Connection"
          value={connectionId}
          onChange={setChosen}
          options={connections.map((c) => ({
            value: c.id,
            label: c.name === c.app.name ? c.name : `${c.app.name}: ${c.name}`,
            description: works(c) ? undefined : (c.note ?? "Needs attention"),
          }))}
        />
        {!here ? (
          <p className="text-sm py-3" style={QUIET}>
            Reading its ad accounts
          </p>
        ) : here.error ? (
          <Problem>{here.error}</Problem>
        ) : here.accounts?.length ? (
          <ul>
            {here.accounts.map((a) => (
              <li
                key={a.accountId}
                className="py-2.5 flex items-center justify-between gap-3"
                style={ROW}
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate" style={STRONG}>
                    {a.name}
                  </div>
                  <div className="text-[11px] tabular-nums" style={QUIET}>
                    {a.accountId} · {a.currency}
                  </div>
                </div>
                {linked.has(a.accountId) && !hub.sample ? (
                  <Badge tone="success">Linked</Badge>
                ) : (
                  <Btn
                    aria-label={`Link ${a.name}`}
                    action={() =>
                      connectionId &&
                      marketingApi.linkAccount(
                        hub.id,
                        connectionId,
                        a.accountId,
                      )
                    }
                  >
                    Link
                  </Btn>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Help>This connection can see no ad account.</Help>
        )}
      </div>
    </HqDialog>
  );
}
