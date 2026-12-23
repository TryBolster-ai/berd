import { useEffect, useRef, useState } from "react";
import { FaIcon } from "../../../../../../components/FaIcon";
import {
  COMMON,
  type Language,
  loadLanguages,
  searchLanguages,
} from "./languages";
import { focusMenu } from "../ui";

const LIST = "b-languages";

interface LanguagePickerProps {
  now: string;
  onPick: (id: string) => void;
}

/** Search and pick the language of some code. */
export function LanguagePicker({ now, onPick }: LanguagePickerProps) {
  const [all, setAll] = useState<Language[]>(COMMON);
  const [query, setQuery] = useState("");
  const [picked, setActive] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const found = searchLanguages(all, query);
  // It starts at the language there is, so that Enter alone changes nothing.
  const active =
    picked ??
    Math.max(
      0,
      found.findIndex(({ id }) => id === now),
    );

  useEffect(() => {
    let isOpen = true;
    void loadLanguages().then((languages) => isOpen && setAll(languages));
    focusMenu(input.current, list.current);
    return () => {
      isOpen = false;
    };
  }, []);
  useEffect(() => {
    list.current
      ?.querySelector(`[id="${LIST}-${active}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const step = (by: number) =>
    found.length && setActive((active + by + found.length) % found.length);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") step(1);
    else if (e.key === "ArrowUp") step(-1);
    else if (e.key === "Enter") found[active] && onPick(found[active].id);
    else return;
    e.preventDefault();
  };

  return (
    <>
      <input
        ref={input}
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        placeholder="Search languages"
        aria-label="Search languages"
        role="combobox"
        aria-expanded="true"
        aria-controls={LIST}
        aria-activedescendant={`${LIST}-${active}`}
        className="b-handle-search"
      />
      <div
        ref={list}
        id={LIST}
        role="listbox"
        tabIndex={-1}
        aria-label="Languages"
        className="b-focus-holder"
      >
        {found.map(({ id, name }, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the search field has the keys
          // biome-ignore lint/a11y/useFocusableInteractive: the search field has the focus
          <div
            key={id}
            id={`${LIST}-${i}`}
            role="option"
            aria-selected={i === active}
            className="b-suggestion"
            onPointerMove={() => i !== active && setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(id)}
          >
            <span className="flex-1 truncate">{name}</span>
            {id === now && <FaIcon name="check" className="w-3.5 h-3.5" />}
          </div>
        ))}
        {found.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-(--b-pitch-600)">
            Nothing found
          </p>
        )}
      </div>
    </>
  );
}
