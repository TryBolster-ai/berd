import { useMemo, useState } from "react";
import { Btn } from "../../ui";
import { marketingApi } from "../api";
import { adsIn, isHiddenGem } from "../creatives";
import { counted } from "../format";
import { Field, FormDialog, Help, QUIET, SelectionBar } from "../parts";
import type { AdCreative, MarketingHub } from "../types";
import { CutList } from "./CutList";
import { GROUPS, sortByGroup } from "./groups";
import { Ideas } from "./Ideas";
import { Studio } from "./studio/Studio";

/** Making ads: a list on the left, the one that is worked on beside it, and the ideas that
    new ones come from. */
export function FactoryTab({
  hub,
  openId,
  onOpen,
}: {
  hub: MarketingHub;
  openId: string | null;
  onOpen: (id: string) => void;
}) {
  const [queue, setQueue] = useState("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [planning, setPlanning] = useState(false);

  const { inOrder, killed, of } = useMemo(
    () => sortByGroup(hub.creatives),
    [hub.creatives],
  );
  const ads = inOrder.reduce((n, c) => n + adsIn(c), 0);
  const gems = inOrder.filter(isHiddenGem);
  const shown = queue === "gems" ? gems : (of.get(queue) ?? inOrder);
  const open = hub.creatives.find((c) => c.id === openId) ?? shown[0] ?? null;
  const chosen = hub.creatives.filter((c) => selected.includes(c.id));

  const openMade = (id: string) => {
    setQueue("all");
    onOpen(id);
  };
  const forAll = (action: "approve" | "kill" | "clone_v2") => async () => {
    if (
      await marketingApi.bulkCreatives(
        hub.id,
        chosen.map((c) => c.id),
        action,
      )
    )
      setSelected([]);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div
        className="px-4 sm:px-6 min-h-11 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{
          background: "var(--b-white)",
          borderBottom: "1px solid var(--b-line-card)",
        }}
      >
        <nav aria-label="Ads" className="flex flex-wrap items-center gap-1">
          {[
            { id: "all", label: "All", size: inOrder.length },
            ...GROUPS.map((g) => ({
              id: g.id,
              label: g.label,
              size: of.get(g.id)?.length ?? 0,
            })),
            ...(gems.length
              ? [{ id: "gems", label: "Need a new hook", size: gems.length }]
              : []),
            {
              id: "ideas",
              label: "Ideas",
              size: hub.swipes.length + hub.objections.length,
            },
          ].map(({ id, label, size }) => (
            <button
              key={id}
              type="button"
              aria-current={queue === id ? "page" : undefined}
              onClick={() => setQueue(id)}
              className="px-2.5 py-1 rounded-full text-xs font-medium tabular-nums transition"
              style={
                queue === id
                  ? {
                      background: "var(--b-cement-200)",
                      color: "var(--b-pitch)",
                    }
                  : { color: "var(--b-pitch-600)" }
              }
            >
              {label} ({size})
            </button>
          ))}
        </nav>
        {queue !== "ideas" && (
          <span
            className="hidden md:block text-[11px] tabular-nums"
            title="Each hook in each shape is one ad"
            style={QUIET}
          >
            {counted(ads, "ad")} from {counted(inOrder.length, "cut")}
          </span>
        )}
      </div>

      {queue === "ideas" ? (
        <Ideas hub={hub} onMade={openMade} />
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          <CutList
            hub={hub}
            creatives={shown}
            killed={queue === "all" ? killed : []}
            openId={open?.id ?? null}
            onOpen={onOpen}
            selected={selected}
            onSelect={setSelected}
          />
          {open ? (
            <Studio key={open.id} hub={hub} creative={open} onMade={openMade} />
          ) : (
            <p
              className="flex-1 flex items-center justify-center p-8 text-sm"
              style={QUIET}
            >
              No ads here yet
            </p>
          )}
        </div>
      )}

      {queue !== "ideas" && (
        <SelectionBar count={chosen.length} onClear={() => setSelected([])}>
          <Btn action={forAll("approve")}>Next stage</Btn>
          <Btn severity="bolster" onClick={() => setPlanning(true)}>
            Plan campaigns
          </Btn>
          <Btn action={forAll("clone_v2")}>New hooks</Btn>
          <Btn action={forAll("kill")}>Kill</Btn>
        </SelectionBar>
      )}
      {planning && (
        <PlanManyDialog
          hub={hub}
          creatives={chosen}
          onDone={() => setSelected([])}
          onClose={() => setPlanning(false)}
        />
      )}
    </div>
  );
}

/** One campaign for each cut on each of its networks, with the same budget. */
function PlanManyDialog({
  hub,
  creatives,
  onDone,
  onClose,
}: {
  hub: MarketingHub;
  creatives: AdCreative[];
  onDone: () => void;
  onClose: () => void;
}) {
  const [budget, setBudget] = useState("50");
  const campaigns = creatives.reduce((n, c) => n + c.platforms.length, 0);
  return (
    <FormDialog
      title="Plan campaigns"
      action={`Plan ${campaigns}`}
      disabled={!(Number(budget) >= 1)}
      onDo={async () => {
        const done = await marketingApi.planMany(
          hub.id,
          creatives.map((c) => c.id),
          Number(budget),
        );
        if (done) onDone();
        return done;
      }}
      onClose={onClose}
    >
      <Help>
        One for each ad on each of its networks. They are in Channels then, with
        a name and a link for every version. You create them in the ad network.
      </Help>
      <Field
        label={`${hub.currency} a day for each campaign`}
        type="number"
        min="1"
        value={budget}
        onChange={(e) => setBudget(e.target.value)}
      />
    </FormDialog>
  );
}
