import { useEffect, useRef, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { Popup } from "../../ui/Menu";
import {
  type Column,
  type Option,
  type OptionColor,
  OPTION_COLORS,
  STATUS_GROUPS,
} from "../model";
import { databaseActions } from "../store/actions";
import { GROUP_NAMES } from "./OptionsEditor";

const COLOR_NAMES: Record<OptionColor, string> = {
  gray: "Grey",
  brown: "Brown",
  orange: "Orange",
  yellow: "Yellow",
  green: "Green",
  blue: "Blue",
  purple: "Purple",
  pink: "Pink",
  red: "Red",
};

/** What an option is called, its colour, and for a status which group it is in. A
    change shows in every row that has it. */
export function OptionMenu({
  databaseId,
  column,
  option,
}: {
  databaseId: string;
  column: Column;
  option: Option;
}) {
  const [open, setOpen] = useState(false);
  const change = (set: Partial<Option>) =>
    databaseActions.change(databaseId, {
      do: "option.change",
      column: column.id,
      id: option.id,
      set,
    });
  return (
    <Popup
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Change ${option.name}`}
          className="b-db-more"
        >
          <FaIcon name="ellipsis" className="h-3.5 w-3.5" />
        </button>
      }
    >
      <div className="w-52">
        <NameField
          name={option.name}
          onSave={(name) => change({ name })}
          onEnter={() => setOpen(false)}
        />
        {column.type === "status" && (
          <Choices
            heading="Counts as"
            items={STATUS_GROUPS.map((g) => ({ id: g, name: GROUP_NAMES[g] }))}
            chosen={option.group}
            onPick={(group) => change({ group })}
          />
        )}
        <Choices
          heading="Colour"
          items={OPTION_COLORS.map((c) => ({
            id: c,
            name: COLOR_NAMES[c],
            color: c,
          }))}
          chosen={option.color}
          onPick={(color) => change({ color })}
        />
        <div
          className="my-1 h-px"
          style={{ background: "var(--b-line-card)" }}
        />
        <button
          type="button"
          className="b-db-line w-full"
          style={{ color: "var(--b-danger-ink)" }}
          onClick={() => {
            setOpen(false);
            void databaseActions.change(databaseId, {
              do: "option.remove",
              column: column.id,
              id: option.id,
            });
          }}
        >
          <FaIcon name="trash" className="h-3.5 w-3.5" />
          Delete
        </button>
      </div>
    </Popup>
  );
}

/** Saves when someone is done with it, and not with every letter. */
export function NameField({
  name,
  label = "Name",
  isNew = false,
  onSave,
  onEnter,
}: {
  name: string;
  label?: string;
  /** Takes the keyboard, with the name it has for now selected to type over. */
  isNew?: boolean;
  onSave: (name: string) => void;
  onEnter: () => void;
}) {
  const [text, setText] = useState(name);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!isNew) return;
    field.current?.focus();
    field.current?.select();
  }, [isNew]);
  const save = () => {
    const next = text.trim();
    if (next && next !== name) onSave(next);
  };
  return (
    <input
      ref={field}
      aria-label={label}
      className="b-input mb-1 w-full px-2 py-1"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        save();
        onEnter();
      }}
    />
  );
}

function Choices<T extends string>({
  heading,
  items,
  chosen,
  onPick,
}: {
  heading: string;
  items: { id: T; name: string; color?: OptionColor }[];
  chosen: T | undefined;
  onPick: (id: T) => void;
}) {
  return (
    <fieldset>
      <legend className="b-db-quiet px-2.5 pt-1.5 pb-1 text-xs">
        {heading}
      </legend>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={item.id === chosen}
          className="b-db-line w-full"
          onClick={() => onPick(item.id)}
        >
          {item.color && (
            <span
              aria-hidden="true"
              className="b-db-swatch"
              style={{ background: `var(--b-tint-${item.color}-bg)` }}
            />
          )}
          <span className="flex-1 text-left">{item.name}</span>
          {item.id === chosen && <FaIcon name="check" className="h-3 w-3" />}
        </button>
      ))}
    </fieldset>
  );
}
