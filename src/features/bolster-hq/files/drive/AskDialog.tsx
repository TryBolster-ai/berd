import { useState } from "react";
import { HqDialog } from "../../components/HqDialog";
import type { Question } from "./dialogs";

/** Asks before something that cannot be undone, or that changes who sees a file. */
export function AskDialog({
  question: { title, text, choices, confirm, danger },
  onAnswer,
}: {
  question: Question;
  onAnswer: (id: string | null) => void;
}) {
  const [chosen, setChosen] = useState(choices?.[0].id ?? "yes");
  return (
    <HqDialog
      title={title}
      onClose={() => onAnswer(null)}
      footer={
        <>
          <button
            type="button"
            className="b-btn b-btn-ghost"
            onClick={() => onAnswer(null)}
          >
            Cancel
          </button>
          <button
            type="button"
            // With nothing to choose, Enter confirms. Not what cannot be undone.
            data-start-here={danger || choices ? undefined : ""}
            className={`b-btn ${danger ? "" : "b-btn-bolster"}`}
            style={
              danger
                ? { background: "var(--b-red)", color: "var(--b-fixed-white)" }
                : undefined
            }
            onClick={() => onAnswer(chosen)}
          >
            {confirm}
          </button>
        </>
      }
    >
      <div className="space-y-2 text-sm">
        {text.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {choices && (
          <fieldset className="space-y-1">
            <legend className="sr-only">{title}</legend>
            {choices.map((c) => (
              <label
                key={c.id}
                className="flex items-start gap-3 p-3 rounded-(--b-radius) cursor-pointer b-hover-btn"
                style={{
                  background:
                    chosen === c.id ? "var(--b-selected-bg)" : undefined,
                }}
              >
                <input
                  type="radio"
                  name="choice"
                  checked={chosen === c.id}
                  onChange={() => setChosen(c.id)}
                  className="mt-0.5"
                  style={{ accentColor: "var(--b-check)" }}
                />
                <span>
                  <span
                    className="block font-medium"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {c.label}
                  </span>
                  {c.help && (
                    <span
                      className="block text-xs mt-0.5"
                      style={{ color: "var(--b-pitch-600)" }}
                    >
                      {c.help}
                    </span>
                  )}
                </span>
              </label>
            ))}
          </fieldset>
        )}
      </div>
    </HqDialog>
  );
}
