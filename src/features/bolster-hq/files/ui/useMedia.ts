import { useCallback, useSyncExternalStore } from "react";

/** Whether a media query is true, for what styles alone cannot do: put something in
    another place. */
export function useMedia(query: string) {
  const watch = useCallback(
    (tell: () => void) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener("change", tell);
      return () => list?.removeEventListener("change", tell);
    },
    [query],
  );
  return useSyncExternalStore(
    watch,
    () => window.matchMedia?.(query).matches ?? false,
  );
}
