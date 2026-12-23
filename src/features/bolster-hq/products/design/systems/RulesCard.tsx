import { useState } from "react";
import { ErrorText, INPUT_CLASS } from "../../../workflows/fields";
import { Empty, Section, useAction } from "../../parts";
import type { DesignSystem } from "../../types";
import { productApi } from "../../useProducts";

/** What values alone cannot say. Product managers read it before they draw. */
export function RulesCard({
  system,
  mayChange,
}: {
  system: DesignSystem;
  mayChange: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const save = async () => {
    if (
      await run(() =>
        productApi.updateSystem(system.id, { rules: (draft ?? "").trim() }),
      )
    )
      setDraft(null);
  };
  return (
    <Section
      title="Rules"
      help="Product managers keep to these when they draw"
      end={
        mayChange &&
        draft === null && (
          <button
            type="button"
            onClick={() => setDraft(system.rules)}
            className="b-btn b-btn-secondary"
          >
            Edit rules
          </button>
        )
      }
    >
      {draft !== null ? (
        <div className="space-y-2">
          <textarea
            rows={8}
            aria-label="Rules"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className={INPUT_CLASS}
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={save}
              className="b-btn b-btn-primary"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="b-btn b-btn-ghost"
            >
              Cancel
            </button>
          </div>
          <ErrorText>{error}</ErrorText>
        </div>
      ) : system.rules ? (
        <p
          className="text-sm whitespace-pre-wrap break-words"
          style={{ color: "var(--b-body)" }}
        >
          {system.rules}
        </p>
      ) : (
        <Empty>
          No rules yet. Write what every screen has to keep to, such as one main
          button on each.
        </Empty>
      )}
    </Section>
  );
}
