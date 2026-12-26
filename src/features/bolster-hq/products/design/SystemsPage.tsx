import { useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { HqDialog } from "../../components/HqDialog";
import { useMay } from "../../lib/permissions";
import { ErrorText } from "../../workflows/fields";
import { Muted, Section, Tabs, useAction } from "../parts";
import type { DesignSystem, Product } from "../types";
import { openSystems, productApi, useProducts } from "../useProducts";
import { OneFieldDialog } from "./OneFieldDialog";
import { ColourEditor } from "./systems/ColourEditor";
import { ColoursCard } from "./systems/ColoursCard";
import { NewSystemDialog } from "./systems/NewSystemDialog";
import { RulesCard } from "./systems/RulesCard";
import { PartsSample } from "./systems/Samples";
import { SystemsList, usedByWords } from "./systems/SystemsList";
import { ValuesCard } from "./systems/ValuesCard";

/** The looks that products are drawn in. They belong to the whole company, because one
    look is used by many products, and live under Settings -> Design systems. */
export function SystemsPage({
  systemId,
  inSettings = false,
}: {
  systemId?: string;
  inSettings?: boolean;
}) {
  const home = useProducts((s) => s.home);
  const error = useProducts((s) => s.error);
  const isAdmin = useMay("admin");
  const [adding, setAdding] = useState(false);
  if (!home)
    return (
      <div
        className={inSettings ? "py-4 text-sm" : "p-8 text-sm"}
        style={{ color: "var(--b-pitch-600)" }}
      >
        {error || "Loading…"}
      </div>
    );
  const { systems, products } = home;
  const open = systems.find((s) => s.id === systemId) ?? systems[0];
  return (
    <div
      className={
        inSettings
          ? "space-y-5"
          : "flex-1 h-full min-h-0 overflow-y-auto b-scroll p-5 space-y-5"
      }
    >
      <header>
        <h1
          className={
            inSettings
              ? "b-h text-2xl flex items-center gap-2"
              : "b-h text-xl flex items-center gap-2"
          }
        >
          <FaIcon
            name="brush"
            className="w-4 h-4 shrink-0"
            style={{ color: "var(--b-pitch-600)" }}
          />
          Design systems
        </h1>
        <Muted className="block mt-1">
          Have as many as you want. Each product uses one, and so do its
          mock-ups.
        </Muted>
        <Muted className="block">
          Changing a value here changes mock-ups and what product managers draw
          with. The live app does not change until a change is built.
        </Muted>
      </header>
      <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)] items-start">
        <SystemsList
          systems={systems}
          openId={open?.id ?? ""}
          onOpen={openSystems}
          onAdd={isAdmin ? () => setAdding(true) : undefined}
        />
        {open && (
          <OpenSystem
            key={open.id}
            system={open}
            systems={systems}
            mayChange={isAdmin || decidesFor(products, open)}
            isAdmin={isAdmin}
          />
        )}
      </div>
      {adding && (
        <NewSystemDialog systems={systems} onClose={() => setAdding(false)} />
      )}
    </div>
  );
}

/** People who decide on a product may change the look it is drawn in. */
const decidesFor = (products: Product[], system: DesignSystem) =>
  products.some((p) => p.mayDecide && p.settings.designSystemId === system.id);

type Part = "all" | "colours" | "type" | "spacing" | "parts" | "rules";

function OpenSystem({
  system,
  systems,
  mayChange,
  isAdmin,
}: {
  system: DesignSystem;
  systems: DesignSystem[];
  mayChange: boolean;
  isAdmin: boolean;
}) {
  const [part, setPart] = useState<Part>("all");
  const [colour, setColour] = useState<string | null>(null);
  const [asking, setAsking] = useState<"name" | "remove" | null>(null);
  const parent = systems.find((s) => s.id === system.parentId);
  const shows = (one: Part) => part === "all" || part === one;
  const editing =
    mayChange && shows("colours") && colour && colour in system.values.colours;
  const mayRemove =
    isAdmin &&
    !system.isDefault &&
    !system.usedBy.length &&
    !systems.some((s) => s.parentId === system.id);
  const values = { system, parent, mayChange };

  return (
    <div className="min-w-0 space-y-4 @container">
      <div className="space-y-3">
        <div className="flex flex-wrap items-start gap-2">
          <div className="flex-1 min-w-40">
            <h2 className="b-h text-base break-words">{system.name}</h2>
            <Muted>
              {usedByWords(system)}
              {parent && `. Follows ${parent.name}`}
            </Muted>
          </div>
          {mayChange && (
            <button
              type="button"
              onClick={() => setAsking("name")}
              className="b-btn b-btn-secondary"
            >
              Rename
            </button>
          )}
          {mayRemove && (
            <button
              type="button"
              onClick={() => setAsking("remove")}
              className="b-btn b-btn-ghost"
            >
              Remove
            </button>
          )}
        </div>
        <Tabs
          label="Parts of this design system"
          value={part}
          onChange={setPart}
          tabs={[
            { id: "all", name: "Everything" },
            { id: "colours", name: "Colours" },
            { id: "type", name: "Type" },
            { id: "spacing", name: "Corners and spacing" },
            { id: "parts", name: "Parts" },
            { id: "rules", name: "Rules" },
          ]}
        />
      </div>
      {/* The colour being changed stands next to the rest where there is room, and right
          under the colours where there is not. */}
      <div
        className={`grid gap-4 ${editing ? "@3xl:grid-cols-[minmax(0,1fr)_320px]" : ""}`}
      >
        {shows("colours") && (
          <ColoursCard
            system={system}
            parent={parent}
            openName={colour}
            onOpen={
              mayChange
                ? (name) => setColour(name === colour ? null : name)
                : undefined
            }
          />
        )}
        {editing && (
          <div className="min-w-0 @3xl:col-start-2 @3xl:row-start-1 @3xl:row-span-2">
            <ColourEditor
              key={colour}
              {...{ system, parent, systems, name: colour }}
            />
          </div>
        )}
        <div className="min-w-0 @3xl:col-start-1 space-y-4 empty:hidden">
          {shows("type") && (
            <ValuesCard title="Type" group="type" {...values} />
          )}
          {shows("spacing") && (
            <ValuesCard title="Corners and spacing" group="shape" {...values} />
          )}
          {shows("parts") && (
            <Section
              title="Parts"
              help="Drawn with these values, in light and in dark"
            >
              <PartsSample values={system.values} />
            </Section>
          )}
          {shows("rules") && (
            <RulesCard system={system} mayChange={mayChange} />
          )}
        </div>
      </div>
      {asking === "name" && (
        <OneFieldDialog
          title="Rename this design system"
          label="Name"
          start={system.name}
          button="Save"
          onAnswer={(name) => productApi.updateSystem(system.id, { name })}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === "remove" && (
        <RemoveSystem system={system} onClose={() => setAsking(null)} />
      )}
    </div>
  );
}

function RemoveSystem({
  system,
  onClose,
}: {
  system: DesignSystem;
  onClose: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
    <HqDialog
      title={`Remove ${system.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="b-btn b-btn-ghost">
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await productApi.removeSystem(system.id);
                onClose();
              })
            }
            className="b-btn b-btn-bolster"
          >
            Remove
          </button>
        </>
      }
    >
      <p className="text-sm" style={{ color: "var(--b-body)" }}>
        No product uses it. Its values and rules go for everyone and do not come
        back.
      </p>
      <ErrorText>{error}</ErrorText>
    </HqDialog>
  );
}
