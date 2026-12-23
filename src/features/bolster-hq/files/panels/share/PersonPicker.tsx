import { useEffect, useId, useRef, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import type { HqPerson } from "../../../types";
import { Face } from "../people";
import { findPeople, readPeople } from "./findPeople";

/** Chooses people by typing their names, several one after another. Names or email
    addresses pasted from somewhere else work too. */
export function PersonPicker({
  people,
  chosen,
  onChange,
  onSubmit,
}: {
  /** Who can be chosen. */
  people: HqPerson[];
  chosen: string[];
  onChange: (ids: string[]) => void;
  /** Enter, when there is nothing left to choose. */
  onSubmit: () => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const left = people.filter((p) => !chosen.includes(p.id));
  const found = findPeople(left, query);
  const showing = open && (found.length > 0 || Boolean(query.trim()));

  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls when another one is chosen
  useEffect(() => {
    document
      .getElementById(`${listId}-${active}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const pick = (id: string) => {
    onChange([...chosen, id]);
    setQuery("");
    setActive(0);
    setOpen(false);
    input.current?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!showing) return setOpen(true);
      const by = e.key === "ArrowDown" ? 1 : found.length - 1;
      setActive((active + by) % Math.max(1, found.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (showing && found[active]) pick(found[active].id);
      else if (!query.trim() && chosen.length > 0) onSubmit();
    } else if (e.key === "Backspace" && !query && chosen.length > 0)
      onChange(chosen.slice(0, -1));
    else if (e.key === "Escape" && showing) {
      // Only the list, not the dialog around it.
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className="relative flex-1 min-w-0 max-sm:basis-full">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a larger place to click for the field in it */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the field takes the keys */}
      <div
        className="b-input flex flex-wrap items-center gap-1 px-1.5 py-1 min-h-9.5 cursor-text focus-within:border-(--b-focus) focus-within:shadow-[0_0_0_3px_var(--b-focus-glow)]"
        onClick={() => input.current?.focus()}
      >
        {chosen.map((id) => {
          const name = people.find((p) => p.id === id)?.name ?? id;
          return (
            <span
              key={id}
              className="inline-flex items-center gap-1.5 pl-1 pr-0.5 py-0.5 text-sm rounded-(--b-radius-control)"
              style={{ background: "var(--b-cement-200)" }}
            >
              <Face id={id} size={18} />
              {name}
              <button
                type="button"
                aria-label={`Leave out ${name}`}
                onClick={() => onChange(chosen.filter((c) => c !== id))}
                className="p-1 rounded-(--b-radius-control) b-hover-btn"
              >
                <FaIcon name="x" className="w-2.5 h-2.5" />
              </button>
            </span>
          );
        })}
        <input
          ref={input}
          data-start-here
          role="combobox"
          aria-expanded={showing}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            showing && found[active] ? `${listId}-${active}` : undefined
          }
          aria-label="Add people"
          placeholder={chosen.length === 0 ? "Add people by name" : ""}
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            const read = readPeople(left, e.clipboardData.getData("text"));
            if (read.ids.length === 0) return;
            e.preventDefault();
            onChange([...chosen, ...read.ids]);
            setQuery(read.rest);
          }}
          className="flex-1 min-w-24 px-1.5 py-1 bg-transparent text-sm"
          // The box around it shows the focus.
          style={{ outline: "none", boxShadow: "none" }}
        />
      </div>
      {showing && (
        <div
          id={listId}
          role="listbox"
          aria-label="People"
          className="absolute left-0 right-0 top-full mt-1 z-10 b-card p-1 max-h-56 overflow-y-auto b-scroll"
          style={{ boxShadow: "var(--b-shadow-md)" }}
        >
          {found.length === 0 && (
            <p
              className="px-2.5 py-2 text-sm"
              style={{ color: "var(--b-pitch-600)" }}
            >
              Nobody else by that name
            </p>
          )}
          {found.map((person, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the field has the keys
            // biome-ignore lint/a11y/useFocusableInteractive: the field has the focus
            <div
              key={person.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseMove={() => i !== active && setActive(i)}
              // Before the click, or the field would lose the focus.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(person.id)}
              className="b-suggestion"
            >
              <Face id={person.id} size={24} />
              <span className="font-medium shrink-0 max-w-[60%] truncate">
                {person.name}
              </span>
              <span
                className="truncate text-xs"
                style={{ color: "var(--b-pitch-600)" }}
              >
                {person.email ?? person.handle}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
