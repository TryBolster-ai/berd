import { type ReactNode, useEffect } from "react";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { cn } from "@/shared/lib/cn";
import "./berdInHq.css";

const LOOK = ["b-own-colors", "berd-in-hq"];

const useIsDark = () => useBolsterHqStore((s) => s.theme === "dark");

/** The menus and dialogs of the chat are drawn at the end of the page instead of where they
    belong. So the page itself has the look too while the desk is open. HQ around it sets
    its own colours and does not notice. */
export function useBerdLookOnPage() {
  const dark = useIsDark();
  useEffect(() => {
    const classes = dark ? [...LOOK, "bolster-dark"] : LOOK;
    document.body.classList.add(...classes);
    return () => document.body.classList.remove(...classes);
  }, [dark]);
}

/** Parts of Berd inside HQ, in HQ's look and out of reach of mods. */
export function BerdLook({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const dark = useIsDark();
  return (
    <div
      data-mod-safe
      className={cn(...LOOK, dark && "bolster-dark", className)}
    >
      {children}
    </div>
  );
}
