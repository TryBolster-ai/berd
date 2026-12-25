import { type ReactNode, useRef, useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { ClearDataDialog } from "./ClearDataDialog";

/** What is not needed on every page. `children` are items of the same menu from whoever shows
    the page. */
export function MoreMenu({ children }: { children?: ReactNode }) {
  const [isClearing, setClearing] = useState(false);
  const wasPicked = useRef(false);
  // The menu gives the keyboard back to its button only when it has faded out. The dialog
  // opens after that, so that closing it leads back to the button and not to nowhere.
  const goOn = () => {
    if (wasPicked.current) setClearing(true);
    wasPicked.current = false;
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="More"
            title="More"
            className="b-icon-btn b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <FaIcon name="ellipsis" className="w-4 h-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onCloseAutoFocus={goOn}>
          {children}
          <DropdownMenuItem
            onSelect={() => {
              wasPicked.current = true;
            }}
          >
            Clear browsing data
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {isClearing && <ClearDataDialog onClose={() => setClearing(false)} />}
    </>
  );
}
