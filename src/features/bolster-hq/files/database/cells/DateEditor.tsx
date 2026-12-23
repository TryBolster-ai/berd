import { useState } from "react";
import { isComposing } from "../../../chat/composing";
import { STAND_INS } from "../../templates/standIns";
import { useInTemplate } from "../../templates/useInTemplate";
import {
  asDate,
  atClock,
  type DateValue,
  dateText,
  dayOf,
  isTime,
  readDate,
  TODAY,
} from "../model";
import { locale, today } from "../store/clock";
import { MonthGrid } from "../ui/MonthGrid";
import { Switch } from "../ui/Switch";
import type { CellEditorProps } from "./types";

const clockOf = (at: string) => {
  const d = asDate(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
const at = (day: string, clock: string) =>
  atClock(day, clock.split(":").map(Number) as [number, number]);

/** A day, with a time or an end when someone wants one. Can be typed the way people say
    it: "tomorrow", "24 dec 14:30". In a template it can also be the day the template is
    used, which has no time or end. */
export function DateEditor({
  column,
  row,
  value,
  start,
  isOver,
  onSave,
  onClose,
}: CellEditorProps) {
  const now = value as DateValue | null;
  const [typed, setTyped] = useState(start ?? "");
  const [spans, setSpans] = useState(Boolean(now?.end));
  /** The first day of a span was picked and the last one comes next. */
  const [isOpenEnded, setOpenEnded] = useState(false);
  const hasClock = Boolean(now && isTime(now.start));
  const inTemplate = useInTemplate(row);
  const isDayOfUse = now?.start === TODAY;

  const withClock = (day: string, from?: string) =>
    from && isTime(from) ? at(day, clockOf(from)) : day;

  const pick = (day: string) => {
    setTyped("");
    if (!spans) {
      onSave({ start: withClock(day, now?.start) });
      return;
    }
    if (isOpenEnded && now && day >= dayOf(now.start)) {
      onSave({ start: now.start, end: withClock(day, now.end ?? now.start) });
      setOpenEnded(false);
    } else {
      onSave({ start: withClock(day, now?.start) });
      setOpenEnded(true);
    }
  };

  // The day it is written says nothing in a template, so "today" is the day it is used.
  const said =
    inTemplate && typed.trim().toLowerCase() === "today"
      ? { start: TODAY }
      : typed
        ? readDate(typed, { today: today() })
        : null;
  const save = () => {
    if (said) onSave(said);
    return Boolean(said) || !typed;
  };
  const shown = said ?? now;

  return (
    <div className="w-66 p-2">
      <input
        // biome-ignore lint/a11y/noAutofocus: opened to change the day
        autoFocus
        aria-label={column.name}
        className="b-input mb-2 w-full px-2.5 py-1.5"
        placeholder={
          now
            ? dateText(now, { format: "full", locale: locale(), clock: true })
            : "Type a day, or pick one"
        }
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => !isOver.current && save()}
        onKeyDown={(e) => {
          if (isComposing(e)) return;
          if (e.key === "Enter" && save()) {
            e.preventDefault();
            onClose("down");
          } else if (e.key === "Tab" && !e.shiftKey && save() && typed) {
            e.preventDefault();
            onClose("right");
          }
        }}
      />
      {typed && !said && (
        <p role="status" className="b-db-quiet px-1 pb-2 text-xs">
          Try "tomorrow", "24 dec" or "24 dec 14:30"
        </p>
      )}
      <MonthGrid
        from={shown && shown.start !== TODAY ? dayOf(shown.start) : null}
        to={shown?.end ? dayOf(shown.end) : null}
        onPick={pick}
      />
      {now && hasClock && (
        <div className="mt-2 flex items-center gap-2">
          <Clock
            label="Time"
            at={now.start}
            onSave={(next) => onSave({ ...now, start: next })}
          />
          {now.end && (
            <>
              <span className="b-db-quiet">to</span>
              <Clock
                label="Time at the end"
                at={now.end}
                onSave={(end) => onSave({ ...now, end })}
              />
            </>
          )}
        </div>
      )}
      <div
        className="mt-2 space-y-0.5 pt-1.5"
        style={{ borderTop: "1px solid var(--b-line-card)" }}
      >
        {inTemplate && (
          <Switch
            label={STAND_INS.today.about}
            on={isDayOfUse}
            onChange={(on) => {
              setTyped("");
              setSpans(false);
              setOpenEnded(false);
              onSave(on ? { start: TODAY } : null);
            }}
          />
        )}
        <Switch
          label="End date"
          disabled={isDayOfUse}
          on={spans}
          onChange={(on) => {
            setSpans(on);
            setOpenEnded(on && Boolean(now));
            if (!on && now) onSave({ start: now.start });
          }}
        />
        <Switch
          label="Time"
          on={hasClock}
          disabled={!now || isDayOfUse}
          onChange={(on) => {
            if (!now) return;
            const change = (moment: string) =>
              on ? at(dayOf(moment), "09:00") : dayOf(moment);
            onSave({
              start: change(now.start),
              ...(now.end && {
                end: on ? at(dayOf(now.end), "17:00") : dayOf(now.end),
              }),
            });
          }}
        />
        <button
          type="button"
          className="b-db-line w-full"
          disabled={!now}
          onClick={() => {
            onSave(null);
            onClose(null);
          }}
        >
          Clear
        </button>
      </div>
    </div>
  );
}

function Clock({
  label,
  at: moment,
  onSave,
}: {
  label: string;
  at: string;
  onSave: (at: string) => void;
}) {
  return (
    <input
      type="time"
      aria-label={label}
      className="b-input min-w-0 flex-1 px-2 py-1"
      value={clockOf(moment)}
      onChange={(e) =>
        e.target.value && onSave(at(dayOf(moment), e.target.value))
      }
    />
  );
}
