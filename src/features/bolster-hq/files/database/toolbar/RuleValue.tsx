import { useEffect, useRef, useState } from "react";
import { Face } from "../../panels/people";
import { titleOf } from "../../types";
import { Popup } from "../../ui/Menu";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import {
  type Column,
  DAYS,
  dayOf,
  type Kind,
  ME,
  type Rule,
  readNumber,
  SPANS,
  STATUS_GROUPS,
} from "../model";
import { useDatabase } from "../store/useDatabase";
import { Choice } from "../ui/Choice";
import { ListPicker, type PickItem } from "../ui/ListPicker";
import { MonthGrid } from "../ui/MonthGrid";
import { Pill } from "../ui/Pill";
import { DAY_NAMES, isDayValue, SPAN_NAMES } from "./rules";

const SAVE_AFTER_MS = 250;

/** What a rule compares with, asked in the way that fits the column. */
export function RuleValue({
  rule,
  column,
  kind,
  words,
  startOpen = false,
  onChange,
}: {
  rule: Rule;
  column: Column;
  kind: Kind;
  /** What it says now. */
  words: string;
  /** For a rule that was just added: what it compares with is asked right away. */
  startOpen?: boolean;
  onChange: (value: Rule["value"]) => void;
}) {
  if (kind === "checkbox")
    return (
      <Choice
        label="Value"
        items={[
          { id: "yes", name: "Ticked" },
          { id: "no", name: "Not ticked" },
        ]}
        value={rule.value === null ? null : rule.value ? "yes" : "no"}
        onChange={(id) => onChange(id === "yes")}
      />
    );
  if (kind === "date")
    return rule.is === "within" ? (
      <Choice
        label="When"
        items={SPANS.map((id) => ({ id, name: SPAN_NAMES[id] }))}
        value={rule.value as string | null}
        onChange={onChange}
      />
    ) : (
      <DayChoice
        value={rule.value as string | null}
        words={words}
        startOpen={startOpen}
        onChange={onChange}
      />
    );
  if (
    kind === "option" ||
    kind === "options" ||
    kind === "people" ||
    kind === "rows"
  )
    return (
      <Several
        column={column}
        chosen={(rule.value ?? []) as string[]}
        words={words}
        startOpen={startOpen}
        onChange={onChange}
      />
    );
  return (
    <WordsField
      isNumber={kind === "number"}
      startOpen={startOpen}
      value={rule.value === null ? "" : String(rule.value)}
      onChange={(text) =>
        onChange(kind === "number" ? readNumber(text) : text || null)
      }
    />
  );
}

/** The rows follow what is typed, with a short pause so that a long table does not
    jump with every letter. */
function WordsField({
  value,
  isNumber,
  startOpen,
  onChange,
}: {
  value: string;
  isNumber: boolean;
  startOpen: boolean;
  onChange: (text: string) => void;
}) {
  const [text, setText] = useState(value);
  const latest = useRef(onChange);
  latest.current = onChange;
  const typed = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (startOpen) field.current?.focus();
  }, [startOpen]);
  useEffect(() => {
    if (!typed.current) return;
    const timer = setTimeout(() => latest.current(text), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <input
      ref={field}
      aria-label="Value"
      placeholder="Value"
      inputMode={isNumber ? "decimal" : undefined}
      className="b-input w-full min-w-0 px-2 py-1"
      value={text}
      onChange={(e) => {
        typed.current = true;
        setText(e.target.value);
      }}
    />
  );
}

/** A button with what is chosen, that opens something to choose from. */
function Opener({
  words,
  startOpen,
  children,
}: {
  words: string;
  startOpen: boolean;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // Once the window around it has the focus, which would close this one again.
    if (!startOpen) return;
    const soon = setTimeout(() => setOpen(true));
    return () => clearTimeout(soon);
  }, [startOpen]);
  return (
    <Popup
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          className="b-db-choice"
          aria-label={`Value: ${words || "none"}`}
        >
          <span className="min-w-0 flex-1 truncate text-left">
            {words || <span className="b-db-quiet">Choose</span>}
          </span>
        </button>
      }
    >
      {children(() => setOpen(false))}
    </Popup>
  );
}

function DayChoice({
  value,
  words,
  startOpen,
  onChange,
}: {
  value: string | null;
  words: string;
  startOpen: boolean;
  onChange: (value: string) => void;
}) {
  const day = value && isDayValue(value) ? dayOf(value) : null;
  return (
    <Opener words={words} startOpen={startOpen}>
      {(close) => (
        <div className="w-60 p-1">
          {DAYS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={value === id}
              className="b-db-line w-full"
              onClick={() => {
                onChange(id);
                close();
              }}
            >
              {DAY_NAMES[id]}
            </button>
          ))}
          <div
            className="my-1 h-px"
            style={{ background: "var(--b-line-card)" }}
          />
          <MonthGrid
            from={day}
            to={day}
            onPick={(d) => {
              onChange(d);
              close();
            }}
          />
        </div>
      )}
    </Opener>
  );
}

/** Rows that have one of these fit. */
function Several({
  column,
  chosen,
  words,
  startOpen,
  onChange,
}: {
  column: Column;
  chosen: string[];
  words: string;
  startOpen: boolean;
  onChange: (value: string[] | null) => void;
}) {
  const items = useItems(column);
  return (
    <Opener words={words} startOpen={startOpen}>
      {() => (
        <div className="w-60">
          <ListPicker
            label={column.name}
            items={items}
            chosen={chosen}
            onPick={(id) => {
              const next = chosen.includes(id)
                ? chosen.filter((c) => c !== id)
                : [...chosen, id];
              onChange(next.length ? next : null);
            }}
          />
        </div>
      )}
    </Opener>
  );
}

function useItems(column: Column): PickItem[] {
  const people = useBolsterHqStore((s) => s.people);
  const other = useDatabase(column.databaseId ?? "");
  if (column.options) {
    const groups =
      column.type === "status"
        ? STATUS_GROUPS.map((g) => ({
            id: `group:${g}`,
            text: `All that are ${{ todo: "to do", doing: "in progress", done: "done" }[g]}`,
          }))
        : [];
    return [
      ...groups,
      ...column.options.map((o) => ({
        id: o.id,
        text: o.name,
        look: <Pill option={o} />,
      })),
    ];
  }
  if (column.type === "relation")
    return (other?.rows ?? []).map((r) => ({ id: r.id, text: titleOf(r) }));
  return [
    // Whoever looks, so one view fits everyone.
    { id: ME, text: "Me" },
    ...people.map((p) => ({
      id: p.id,
      text: p.name,
      look: (
        <>
          <Face id={p.id} size={18} />
          <span className="truncate">{p.name}</span>
        </>
      ),
    })),
  ];
}
