import { useRef, useState } from "react";
import { HqDialog } from "../../components/HqDialog";
import { useMay } from "../../lib/permissions";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { ErrorText } from "../../workflows/fields";
import { money, Muted, Pill, Section, useAction } from "../parts";
import type { Product, ProductDetail, ProductSettings } from "../types";
import { openAllProducts, productApi, useProducts } from "../useProducts";
import { AgentsCard } from "./AgentsCard";
import { DeploymentBranchesCard } from "./DeploymentBranchesCard";
import { SavedDollars, SavedSelect, SavedText } from "./fields";
import { Button, Choices } from "./pieces";
import { AddRepo, RepoList } from "./Repos";
import { RoutineCard } from "./RoutineCard";
import { SightCard } from "./SightCard";
import { UxTestingCard } from "./UxTestingCard";

type SettingsSection = "general" | "code" | "agents";

const SECTIONS: { id: SettingsSection; name: string }[] = [
  { id: "general", name: "General" },
  { id: "code", name: "Code & deploy" },
  { id: "agents", name: "Agents & limits" },
];

/** Everything about a product that people decide and rarely change. Two-column layout
    with a sticky left section rail on desktop and compact horizontal pills on mobile. */
export function SettingsPage({ detail }: { detail: ProductDetail }) {
  const { product } = detail;
  const mayRemove = useMay("admin") && product.stage !== "on";
  const [section, setSection] = useState<SettingsSection>("general");
  const scrollRef = useRef<HTMLDivElement>(null);
  const jumpTo = (id: SettingsSection) => {
    setSection(id);
    // Scroll only the local Settings pane — never use scrollIntoView(), which
    // also scrolls outer overflow-hidden app shell containers in WebKit/Tauri
    // and leaves dead space at the bottom of the viewport.
    const container = scrollRef.current;
    const target = document.getElementById(`settings-section-${id}`);
    if (!container || !target) return;
    const top =
      target.getBoundingClientRect().top -
      container.getBoundingClientRect().top +
      container.scrollTop -
      16;
    container.scrollTo?.({ top: Math.max(0, top), behavior: "smooth" });
  };
  return (
    <div
      ref={scrollRef}
      className="flex-1 min-h-0 overflow-y-auto b-scroll p-4 sm:px-7 sm:py-5"
    >
      <div className="max-w-5xl grid grid-cols-1 md:grid-cols-[200px_minmax(0,1fr)] gap-5 items-start">
        <nav
          aria-label="Settings section"
          className="flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0 md:sticky md:top-0"
        >
          {SECTIONS.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => jumpTo(item.id)}
                aria-current={active ? "page" : undefined}
                className="px-3 py-2 rounded-(--b-radius) text-xs sm:text-sm text-left whitespace-nowrap transition-colors"
                style={
                  active
                    ? {
                        background: "var(--b-white)",
                        color: "var(--b-pitch)",
                        border: "1px solid var(--b-line-card)",
                        fontWeight: 500,
                      }
                    : {
                        color: "var(--b-pitch-600)",
                        border: "1px solid transparent",
                      }
                }
              >
                {item.name}
              </button>
            );
          })}
        </nav>

        <div className="space-y-6 min-w-0">
          <div id="settings-section-general" className="space-y-4 scroll-mt-4">
            <OwnershipAndLook product={product} />
            <About product={product} />
            {mayRemove && <Remove product={product} />}
          </div>

          <div id="settings-section-code" className="space-y-4 scroll-mt-4">
            <Section title="GitHub repos" end={<AddRepo product={product} />}>
              <Muted className="block">
                Reads only these, and opens pull requests nowhere else.
              </Muted>
              <RepoList product={product} />
            </Section>
            <DeploymentBranchesCard product={product} />
            <UxTestingCard product={product} />
            <NeverTouches />
          </div>

          <div id="settings-section-agents" className="space-y-4 scroll-mt-4">
            <StartsWork product={product} />
            <AgentsCard product={product} />
            <Spending detail={detail} />
            <RoutineCard detail={detail} />
            <SightCard detail={detail} />
          </div>
        </div>
      </div>
    </div>
  );
}

const saveSettings = (
  product: Product,
  settings: Partial<Omit<ProductSettings, "agents">>,
) => productApi.update(product.id, { settings });

const STARTS: { id: ProductSettings["build"]; name: string; help: string }[] = [
  {
    id: "ask",
    name: "Ask me before building",
    help: "Writes a plan. Nothing is built until someone presses Build it.",
  },
  {
    id: "auto",
    name: "Build without asking",
    help: "Bug fixes and its own ideas start one at a time and arrive for review.",
  },
];

function StartsWork({ product }: { product: Product }) {
  const { error, run } = useAction();
  const now = STARTS.find((s) => s.id === product.settings.build);
  return (
    <Section title="How it starts work">
      <Muted className="block">
        A person always merges, whichever you pick.
      </Muted>
      {product.mayDecide ? (
        <Choices
          label="How it starts work"
          hideLabel
          choices={STARTS}
          value={product.settings.build}
          onChange={(build) => void run(() => saveSettings(product, { build }))}
        />
      ) : (
        <div>
          <p
            className="text-sm font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            {now?.name}
          </p>
          <Muted className="block mt-0.5">{now?.help}</Muted>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      <Muted className="block">
        Anything that began with a customer's words or a GitHub issue always
        asks first.
      </Muted>
    </Section>
  );
}

function OwnershipAndLook({ product }: { product: Product }) {
  const people = useBolsterHqStore((s) => s.people);
  const systems = useProducts((s) => s.home?.systems) ?? [];
  return (
    <Section title="Ownership and look">
      <div>
        <SavedSelect
          label="Person responsible"
          help="Can press Build it and edit must-keeps. So can any admin."
          value={product.responsibleId ?? ""}
          options={[{ id: "", name: "Any admin" }, ...people]}
          missing="Someone who left"
          may={product.mayDecide}
          onSave={(id) =>
            productApi.update(product.id, { responsibleId: id || null })
          }
        />
        <SavedSelect
          label="Design system"
          help="Used for Master design and mock-ups. What customers have does not change."
          value={product.settings.designSystemId}
          options={systems}
          missing="None picked"
          may={product.mayDecide}
          onSave={(designSystemId) => saveSettings(product, { designSystemId })}
        />
      </div>
    </Section>
  );
}

function Spending({ detail }: { detail: ProductDetail }) {
  const { product, spentThisMonth } = detail;
  const { changeLimitUsd, deepLimitUsd, monthLimitUsd } = product.settings;
  const month = new Date().toLocaleDateString("en-GB", { month: "long" });
  return (
    <Section title="Spending limits">
      <div>
        <SavedDollars
          label="Each change pauses after"
          help="Asks before spending more. Counted from each time somebody presses a button for it."
          value={changeLimitUsd}
          may={product.mayDecide}
          onSave={(usd) => saveSettings(product, { changeLimitUsd: usd })}
        />
        <SavedDollars
          label="A deep change pauses after"
          help="Several agents plan and check it. Nothing becomes one by itself: you pick Deep under Options."
          value={deepLimitUsd}
          may={product.mayDecide}
          onSave={(usd) => saveSettings(product, { deepLimitUsd: usd })}
        />
        <SavedDollars
          label="Each month stops at"
          help={`${money(spentThisMonth)} used in ${month}`}
          value={monthLimitUsd}
          may={product.mayDecide}
          onSave={(usd) => saveSettings(product, { monthLimitUsd: usd })}
        />
      </div>
    </Section>
  );
}

/* The server holds the same list and refuses the change. Nobody can shorten it here,
   whatever they may do, because each of these can hurt every customer at once. */
const NEVER = [
  "Sign-in",
  "Moving money",
  "Releasing the app",
  "Checks and tests",
  "Packages",
];

function NeverTouches() {
  return (
    <Section title="Never touches">
      <Muted className="block">
        HQ refuses the change, whatever the plan says. A person builds these.
      </Muted>
      <div className="flex flex-wrap gap-1.5">
        {NEVER.map((name) => (
          <Pill key={name} icon="lock">
            {name}
          </Pill>
        ))}
      </div>
    </Section>
  );
}

function About({ product }: { product: Product }) {
  const save = (patch: Parameters<typeof productApi.update>[1]) =>
    productApi.update(product.id, patch);
  return (
    <Section title="The product">
      <div className="space-y-4">
        <SavedText
          label="Name"
          value={product.name}
          maxLength={60}
          required
          may={product.mayDecide}
          onSave={(name) => save({ name })}
        />
        <SavedText
          label="What it covers"
          help="The screens and jobs that belong to it."
          rows={3}
          maxLength={500}
          value={product.covers}
          may={product.mayDecide}
          onSave={(covers) => save({ covers })}
        />
        <SavedText
          label="Words that sort bugs to it"
          help="With a comma between them. A bug that has one of them comes here."
          rows={2}
          value={(product.words ?? []).join(", ")}
          may={product.mayDecide}
          onSave={(words) =>
            save({
              words: words
                .split(/[,\n]/)
                .map((w) => w.trim())
                .filter(Boolean),
            })
          }
        />
      </div>
    </Section>
  );
}

/** Only for a product nobody set up. One that has a product manager also has a spec,
    work and history that other people count on. */
function Remove({ product }: { product: Product }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const remove = () =>
    run(async () => {
      await productApi.remove(product.id);
      openAllProducts();
    });
  return (
    <Section title="Remove this product">
      <Muted className="block">
        It has no product manager, so it can still be removed.
      </Muted>
      <Button icon="trash" onClick={() => setAsking(true)}>
        Remove
      </Button>
      {asking && (
        <HqDialog
          title={`Remove ${product.name}`}
          onClose={() => setAsking(false)}
          footer={
            <>
              <Button kind="quiet" onClick={() => setAsking(false)}>
                Keep it
              </Button>
              <Button kind="main" disabled={busy} onClick={remove}>
                Remove it
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm">
            <p>
              It goes away for everyone, with its spec and its work. Its bugs
              wait to be sorted to another product. This cannot be undone.
            </p>
            <ErrorText>{error}</ErrorText>
          </div>
        </HqDialog>
      )}
    </Section>
  );
}
