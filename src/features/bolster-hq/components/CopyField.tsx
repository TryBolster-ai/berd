import { useState } from "react";
import { copyToClipboard } from "../platform/bridge";

/** Something to take to another tool, such as an address or a key. */
export function CopyField({ label, value }: { label: string; value: string }) {
  const [said, setSaid] = useState("Copy");
  return (
    <div className="flex items-center gap-2">
      <input
        type="text"
        readOnly
        value={value}
        aria-label={label}
        onFocus={(e) => e.target.select()}
        className="b-input flex-1 min-w-0 px-3 py-1.5 text-xs"
        style={{ fontFamily: "var(--b-font-mono)" }}
      />
      <button
        type="button"
        onClick={async () =>
          setSaid((await copyToClipboard(value)) ? "Copied" : "Could not copy")
        }
        onBlur={() => setSaid("Copy")}
        aria-label={`${said} ${label}`}
        className="b-btn b-btn-secondary"
      >
        <span aria-live="polite">{said}</span>
      </button>
    </div>
  );
}
