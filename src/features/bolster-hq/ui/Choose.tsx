import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon, type FaIconName } from "../components/FaIcon";

export interface ChooseOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  icon?: FaIconName;
  disabled?: boolean;
}

export interface ChooseProps<T extends string = string> {
  options: readonly ChooseOption<T>[];
  value: T | null;
  onChange: (value: T | null) => void;
  label?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  searchable?: boolean;
  clearable?: boolean;
  disabled?: boolean;
  className?: string;
  renderOption?: (option: ChooseOption<T>, selected: boolean) => ReactNode;
}

/**
 * Port of Bolster's `Choose.vue` (Release 1010): searchable, keyboard-accessible picker
 * that replaces native `<select>` elements with Bolster's crisp popover and option rows.
 */
export function Choose<T extends string = string>({
  options,
  value,
  onChange,
  label,
  placeholder = "Choose…",
  searchPlaceholder = "Search…",
  emptyText = "No matching options",
  searchable = true,
  clearable = false,
  disabled = false,
  className,
  renderOption,
}: ChooseProps<T>) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.description?.toLowerCase().includes(q) ?? false),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
    if (searchable) {
      requestAnimationFrame(() => searchRef.current?.focus());
    }
    const onOutside = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open, searchable]);

  const pick = (opt: ChooseOption<T>) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    setQuery("");
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (!disabled) setOpen(true);
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      setQuery("");
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = filtered[activeIndex];
      if (hit) pick(hit);
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: container delegates keyboard navigation for the combobox trigger and listbox
    <div
      ref={rootRef}
      className={cn("relative", className)}
      onKeyDown={onKeyDown}
    >
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-medium mb-1"
          style={{ color: "var(--b-pitch)" }}
        >
          {label}
        </label>
      )}
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "w-full h-9 px-3 rounded-(--b-radius-control) text-sm flex items-center justify-between gap-2 text-left transition",
          "disabled:opacity-50 disabled:pointer-events-none",
        )}
        style={{
          background: "var(--b-white)",
          border: `1px solid ${open ? "var(--b-focus)" : "var(--b-line-input)"}`,
          color: selected ? "var(--b-pitch)" : "var(--b-pitch-500)",
        }}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {selected?.icon && (
            <FaIcon
              name={selected.icon}
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: "var(--b-pitch-600)" }}
            />
          )}
          <span className="truncate font-medium">
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {clearable && selected && !disabled && (
            // biome-ignore lint/a11y/useSemanticElements: nested inside the trigger button; a native button here would be invalid HTML
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onChange(null);
                }
              }}
              className="w-4 h-4 grid place-items-center rounded hover:bg-(--b-cement-200)"
              style={{ color: "var(--b-pitch-500)" }}
            >
              <FaIcon name="x" className="w-2.5 h-2.5" />
            </span>
          )}
          <FaIcon
            name="chevronRight"
            className={cn(
              "w-3 h-3 transition-transform duration-200 motion-reduce:transition-none",
              open ? "rotate-90" : "rotate-0",
            )}
            style={{ color: "var(--b-pitch-500)" }}
          />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={label ?? placeholder}
          className="absolute left-0 right-0 mt-1 z-50 rounded-(--b-radius-card) overflow-hidden"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
            boxShadow: "var(--b-shadow-md, 0 8px 24px rgba(0,0,0,0.16))",
          }}
        >
          {searchable && (
            <div
              className="p-1.5"
              style={{ borderBottom: "1px solid var(--b-line-card)" }}
            >
              <div className="relative flex items-center">
                <FaIcon
                  name="search"
                  className="w-3 h-3 absolute left-2.5 pointer-events-none"
                  style={{ color: "var(--b-pitch-500)" }}
                />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder={searchPlaceholder}
                  className="w-full h-8 pl-7 pr-2.5 rounded-(--b-radius-control) text-xs outline-none"
                  style={{
                    background: "var(--b-cement-100)",
                    color: "var(--b-pitch)",
                  }}
                />
              </div>
            </div>
          )}
          <div className="max-h-60 overflow-y-auto b-scroll p-1">
            {filtered.length === 0 ? (
              <div
                className="px-3 py-4 text-center text-xs"
                style={{ color: "var(--b-pitch-500)" }}
              >
                {emptyText}
              </div>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => pick(opt)}
                    className={cn(
                      "w-full px-2.5 py-1.5 rounded-(--b-radius-control) text-left text-sm flex items-center gap-2 transition",
                      "disabled:opacity-40 disabled:pointer-events-none",
                    )}
                    style={{
                      background: isSelected
                        ? "var(--b-selected-bg)"
                        : isActive
                          ? "var(--b-cement-100)"
                          : undefined,
                      color: "var(--b-pitch)",
                    }}
                  >
                    {renderOption ? (
                      renderOption(opt, isSelected)
                    ) : (
                      <>
                        {opt.icon && (
                          <FaIcon
                            name={opt.icon}
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: "var(--b-pitch-600)" }}
                          />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">
                            {opt.label}
                          </span>
                          {opt.description && (
                            <span
                              className="block truncate text-xs"
                              style={{ color: "var(--b-pitch-500)" }}
                            >
                              {opt.description}
                            </span>
                          )}
                        </span>
                        {isSelected && (
                          <FaIcon
                            name="check"
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: "var(--b-focus)" }}
                          />
                        )}
                      </>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
