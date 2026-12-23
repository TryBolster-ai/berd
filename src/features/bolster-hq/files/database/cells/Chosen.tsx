import type { ReactNode } from "react";
import { FaIcon } from "../../../components/FaIcon";

/** Something that is chosen, with a button that takes it out again. */
export function Chosen({
  name,
  onRemove,
  children,
}: {
  name: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex min-w-0 max-w-full items-center">
      {children}
      <button
        type="button"
        // The field beside it takes Backspace for the same.
        tabIndex={-1}
        aria-label={`Take out ${name}`}
        className="b-db-out"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onRemove}
      >
        <FaIcon name="x" className="h-2.5 w-2.5" />
      </button>
    </span>
  );
}
