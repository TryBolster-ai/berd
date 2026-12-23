import { type RefObject, useEffect, useRef } from "react";

/** Puts the keyboard on a version, once the list is drawn again. What someone does
    with a version often takes away the button they pressed. */
export const focusVersion = (list: Element | null | undefined, id: string) =>
  requestAnimationFrame(() =>
    list?.querySelector<HTMLElement>(`[data-version="${id}"]`)?.focus(),
  );

/** After "Back to now" or restoring, the keyboard is on the version they looked at
    and not at the top of HQ. */
export function useFocusBack(
  versionId: string | null,
  list: RefObject<HTMLElement | null>,
) {
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!versionId && last.current && document.activeElement === document.body)
      focusVersion(list.current, last.current);
    last.current = versionId;
  }, [versionId, list]);
}
