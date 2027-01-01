import { AppNeeds } from "../../../apps/AppNeeds";
import { PAGES, usePageMissing } from "../../../apps/needs";
import { Btn } from "../../../ui";
import { marketingApi } from "../../api";
import { QUIET, SavedField } from "../../parts";
import type { AdCreative, CreativeHook, MarketingHub } from "../../types";
import { newKey } from "./newKey";

/** The ways that an ad can begin. Each one becomes an ad of its own in each shape. */
export function Hooks({
  hub,
  creative: { id, hooks },
  onSave,
}: {
  hub: MarketingHub;
  creative: AdCreative;
  onSave: (patch: Partial<AdCreative>) => void;
}) {
  const noAi = usePageMissing("marketingHooks").length > 0;
  const change = (hook: string, patch: Partial<CreativeHook>) =>
    onSave({
      hooks: hooks.map((h) => (h.id === hook ? { ...h, ...patch } : h)),
    });
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Btn
          icon="plus"
          onClick={() =>
            onSave({
              hooks: [
                ...hooks,
                {
                  id: newKey("h"),
                  label: `Hook ${hooks.length + 1}`,
                  line: "",
                  visual: "",
                  overlay: "",
                },
              ],
            })
          }
        >
          Add a hook
        </Btn>
        {!noAi && (
          <Btn
            icon="sparkles"
            title="From the angle of this ad and what buyers say"
            action={() => marketingApi.writeHooks(hub.id, id)}
          >
            Write three with AI
          </Btn>
        )}
      </div>
      {hooks.length === 0 && (
        <p className="text-xs" style={QUIET}>
          No hooks yet. They are the first three seconds: what is said, seen and
          written on the screen.
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {hooks.map((h) => (
          <div key={h.id} className="b-card p-3 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <div className="flex-1">
                <SavedField
                  aria-label="Name of the hook"
                  value={h.label}
                  onSave={(label) => change(h.id, { label })}
                  className="font-medium"
                />
              </div>
              <Btn
                size="xs"
                square
                icon="trash"
                aria-label={`Delete ${h.label}`}
                onClick={() =>
                  onSave({ hooks: hooks.filter((x) => x.id !== h.id) })
                }
              />
            </div>
            <SavedField
              aria-label={`What is said in ${h.label}`}
              value={h.line}
              onSave={(line) => change(h.id, { line })}
              placeholder="What is said"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <SavedField
                aria-label={`What is seen in ${h.label}`}
                value={h.visual}
                onSave={(visual) => change(h.id, { visual })}
                placeholder="What is seen"
              />
              <SavedField
                aria-label={`Text on the screen in ${h.label}`}
                value={h.overlay}
                onSave={(overlay) => change(h.id, { overlay })}
                placeholder="Text on the screen"
              />
            </div>
          </div>
        ))}
      </div>
      {noAi && <AppNeeds needs={PAGES.marketingHooks.needs} />}
    </div>
  );
}
