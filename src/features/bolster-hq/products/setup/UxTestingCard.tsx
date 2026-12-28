import { useState } from "react";
import { ErrorText, INPUT_CLASS } from "../../workflows/fields";
import { Muted, Section, useAction } from "../parts";
import type { Product, ProductUxTestingConfig, UxCaptureMode } from "../types";
import { productApi } from "../useProducts";
import { Button } from "./pieces";

const DEFAULT_RULES = [
  "Walk through every affected User Flow in the live preview as a first-time user.",
  "1. User confusion: flag unclear labels, ambiguous states, hidden primary actions, dead ends, or missing feedback.",
  "2. Design consistency: check spacing, typography, color tokens, alignment, and component hierarchy against the rest of the app and its Design System.",
  "3. Functional bugs: check interactive states, empty/loading/error states, broken links, console/network errors, and responsive layout (desktop & narrow/phone).",
  "4. Visual clutter & overstimulation: flag unnecessary copy, redundant badges/controls, cramped density, or competing primary buttons.",
  "Record a video walkthrough plus annotated key-frame screenshots for every flow step and finding.",
].join("\n");

const DEFAULT_UX: ProductUxTestingConfig = {
  enabledByDefault: false,
  autoHealByDefault: false,
  captureMode: "video_and_screenshots",
  rules: DEFAULT_RULES,
};

/** Product Settings card for automated UX evaluation rules, default deploy toggles, and
    video + screenshot capture format. */
export function UxTestingCard({ product }: { product: Product }) {
  const cfg: ProductUxTestingConfig = {
    ...DEFAULT_UX,
    ...product.settings.uxTesting,
  };
  const [rules, setRules] = useState(cfg.rules);
  const { busy, error, run } = useAction();

  const saveUx = (patch: Partial<ProductUxTestingConfig>) =>
    run(() =>
      productApi.update(product.id, {
        settings: {
          uxTesting: {
            ...cfg,
            ...patch,
          },
        },
      }),
    );

  const rulesDirty = rules.trim() !== cfg.rules.trim();

  return (
    <Section
      title="Automated UX testing"
      help="After tests pass, an agent diffs the deploy against its target branch and evaluates every materially affected screen in the live preview."
    >
      <label className="flex items-start gap-2.5 text-sm cursor-pointer">
        <input
          type="checkbox"
          checked={cfg.enabledByDefault}
          disabled={!product.mayDecide || busy}
          onChange={(e) => void saveUx({ enabledByDefault: e.target.checked })}
          className="mt-0.5"
        />
        <span>
          <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
            Run UX review on deploy by default
          </span>
          <Muted className="block mt-0.5">
            Can still be toggled on or off per deploy in the Deploy dialog.
          </Muted>
        </span>
      </label>

      <label className="flex items-start gap-2.5 text-sm cursor-pointer">
        <input
          type="checkbox"
          checked={cfg.autoHealByDefault}
          disabled={!product.mayDecide || busy}
          onChange={(e) => void saveUx({ autoHealByDefault: e.target.checked })}
          className="mt-0.5"
        />
        <span>
          <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
            Auto-heal discovered UX issues by default
          </span>
          <Muted className="block mt-0.5">
            When enabled, the agent fixes confusion, bugs, inconsistency, or
            clutter it finds and re-verifies in the live preview.
          </Muted>
        </span>
      </label>

      <label className="block space-y-1">
        <span
          className="text-xs font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          Visual capture format
        </span>
        <select
          value={cfg.captureMode}
          disabled={!product.mayDecide || busy}
          onChange={(e) =>
            void saveUx({ captureMode: e.target.value as UxCaptureMode })
          }
          className={INPUT_CLASS}
        >
          <option value="video_and_screenshots">
            Video walkthrough + annotated screenshots (Recommended)
          </option>
          <option value="video">Video walkthrough only</option>
          <option value="screenshots">Annotated screenshots only</option>
        </select>
      </label>

      <label className="block space-y-1">
        <span
          className="text-xs font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          UX evaluation rules (instructions for the agent)
        </span>
        <textarea
          rows={6}
          value={rules}
          disabled={!product.mayDecide}
          onChange={(e) => setRules(e.target.value)}
          className={INPUT_CLASS}
        />
      </label>

      {product.mayDecide && rulesDirty && (
        <div className="flex items-center gap-2">
          <Button
            kind="main"
            disabled={busy}
            onClick={() =>
              void saveUx({ rules: rules.trim() || DEFAULT_RULES })
            }
          >
            Save UX rules
          </Button>
          <Button
            kind="quiet"
            disabled={busy}
            onClick={() => setRules(cfg.rules)}
          >
            Reset
          </Button>
        </div>
      )}

      <ErrorText>{error}</ErrorText>
    </Section>
  );
}
