import { useRef, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";

/** A glass that opens into a field, and closes again when nothing is in it. */
export function SearchField({
  text,
  onChange,
}: {
  text: string;
  onChange: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  if (!open && !text)
    return (
      <button
        type="button"
        className="b-tool"
        aria-label="Search"
        title="Search"
        onClick={() => setOpen(true)}
      >
        <FaIcon name="search" className="h-3.5 w-3.5" />
      </button>
    );
  return (
    <label className="b-db-search">
      <FaIcon name="search" className="h-3.5 w-3.5 shrink-0" />
      <input
        ref={field}
        // biome-ignore lint/a11y/noAutofocus: they pressed the glass to type here
        autoFocus
        type="search"
        aria-label="Search in this view"
        placeholder="Search"
        value={text}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onChange("");
          setOpen(false);
        }}
      />
    </label>
  );
}
