import { type ReactNode, useId, useState } from "react";
import { ErrorText, INPUT_CLASS, Labelled } from "../../workflows/fields";
import { Muted, useAction } from "../parts";
import { Row } from "./pieces";

/* Settings save themselves, one at a time: a list when another answer is picked, a box
   when the person leaves it or presses Enter. There is no save button to forget. When
   the server refuses, what was typed stays, with the reason under it.

   People who may not change a setting see its value as plain text. */

function useSavedText(value: string, save: (text: string) => Promise<unknown>) {
  // null while nobody is typing, so that a change made elsewhere shows at once.
  const [draft, setDraft] = useState<string | null>(null);
  const { error, run } = useAction();
  const leave = async () => {
    if (draft === null) return;
    const saved =
      draft.trim() === value || (await run(() => save(draft.trim())));
    // Someone may have gone on typing while it was saved.
    if (saved) setDraft((now) => (now === draft ? null : now));
  };
  return {
    error,
    box: {
      value: draft ?? value,
      onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
      onBlur: () => void leave(),
    },
  };
}

const leaveOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
};

export function SavedSelect({
  label,
  help,
  value,
  options,
  missing,
  may,
  onSave,
}: {
  label: string;
  help: ReactNode;
  value: string;
  options: { id: string; name: string }[];
  /** What to call a value that is no longer one of the options. */
  missing: string;
  may: boolean;
  onSave: (id: string) => Promise<unknown>;
}) {
  const id = useId();
  const { error, run } = useAction();
  const known = options.find((o) => o.id === value);
  return (
    <Row
      title={may ? <label htmlFor={id}>{label}</label> : label}
      help={help}
      end={
        may ? (
          <select
            id={id}
            value={value}
            onChange={(e) => {
              const picked = e.target.value;
              void run(() => onSave(picked));
            }}
            className="b-input max-w-full px-3 py-2"
          >
            {!known && <option value={value}>{missing}</option>}
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-sm">{known?.name ?? missing}</span>
        )
      }
    >
      <ErrorText>{error}</ErrorText>
    </Row>
  );
}

/** A limit in dollars. Zero is refused, because it would stop all work without saying
    so. Pausing the product is the way to do that. */
export function SavedDollars({
  label,
  help,
  value,
  may,
  onSave,
}: {
  label: string;
  help?: ReactNode;
  value: number;
  may: boolean;
  onSave: (usd: number) => Promise<unknown>;
}) {
  const id = useId();
  const { error, box } = useSavedText(String(value), async (typed) => {
    const usd = Number(typed.replace(/[$,\s]/g, ""));
    if (!(usd > 0 && Number.isFinite(usd)))
      throw new Error("Use a number above 0");
    await onSave(usd);
  });
  return (
    <Row
      title={may ? <label htmlFor={id}>{label}</label> : label}
      help={help}
      end={
        may ? (
          <>
            <span aria-hidden className="text-sm">
              $
            </span>
            <input
              id={id}
              inputMode="decimal"
              {...box}
              onKeyDown={leaveOnEnter}
              className="b-input w-24 px-3 py-2"
            />
          </>
        ) : (
          <span className="text-sm">${value}</span>
        )
      }
    >
      <ErrorText>{error}</ErrorText>
    </Row>
  );
}

/** The time of day a routine runs at, on the quarter hour. The server moves any other
    minute back to the last quarter, and that is then what shows. */
export function SavedTime({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave: (time: string) => Promise<unknown>;
}) {
  const { error, box } = useSavedText(value, async (time) => {
    if (!time) throw new Error("Pick a time");
    await onSave(time);
  });
  return (
    <span className="space-y-1">
      <input
        type="time"
        step={900}
        aria-label={label}
        {...box}
        onKeyDown={leaveOnEnter}
        className="b-input px-3 py-2"
      />
      <ErrorText>{error}</ErrorText>
    </span>
  );
}

export function SavedText({
  label,
  help,
  value,
  rows,
  maxLength,
  required = false,
  may,
  onSave,
}: {
  label: string;
  help?: string;
  value: string;
  /** More than one makes it a larger box, where Enter starts a new line. */
  rows?: number;
  maxLength?: number;
  required?: boolean;
  may: boolean;
  onSave: (text: string) => Promise<unknown>;
}) {
  const { error, box } = useSavedText(value, async (text) => {
    if (required && !text) throw new Error("This cannot be empty");
    await onSave(text);
  });
  if (!may)
    return (
      <div>
        <div
          className="text-sm font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          {label}
        </div>
        <Muted className="block break-words">
          {value || "Nothing written yet"}
        </Muted>
      </div>
    );
  return (
    <div className="space-y-1.5">
      <Labelled label={label} help={help}>
        {rows ? (
          <textarea
            rows={rows}
            maxLength={maxLength}
            {...box}
            className={INPUT_CLASS}
          />
        ) : (
          <input
            maxLength={maxLength}
            {...box}
            onKeyDown={leaveOnEnter}
            className={INPUT_CLASS}
          />
        )}
      </Labelled>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
