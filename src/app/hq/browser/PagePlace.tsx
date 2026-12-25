import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Page, pageName } from "./page";
import { wake } from "./pages";
import { giveKeyboard } from "./spots";
import { useCover } from "./useCover";
import { usePlace } from "./usePlace";

/** The empty place in HQ that a page lies over. HQ's own screen has nothing in it but the
    picture of a page that is covered.

    It can be reached with Tab like a field, under the name of the page, and passes the
    keyboard on to it. HQ's keys lead out again, because Tab belongs to the page then. */
export function PagePlace({ page }: { page: Page }) {
  const { id, isWide } = page;
  const place = useRef<HTMLDivElement>(null);
  // One that slept loads again when it is shown.
  useLayoutEffect(() => wake(id), [id]);
  const { picture, isHidden, onPictureShown } = useCover(id, place);
  usePlace(id, place, { isWide, isHidden });

  return (
    <div
      ref={place}
      role="application"
      aria-label={pageName(page)}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a page takes keys, but HQ cannot see its fields
      tabIndex={0}
      onFocus={() => giveKeyboard(id)}
      // A menu of HQ that is open switches pointing off for everything around it. What lies
      // behind this place would then be taken for something over it.
      className="flex-1 min-h-0 overflow-hidden pointer-events-auto"
    >
      {picture && <Picture of={picture} onShown={onPictureShown} />}
    </div>
  );
}

/** Not read out: the place has the name of the page already. */
function Picture({ of, onShown }: { of: Blob; onShown: () => void }) {
  const [address, setAddress] = useState("");
  useEffect(() => {
    const made = URL.createObjectURL(of);
    setAddress(made);
    return () => URL.revokeObjectURL(made);
  }, [of]);
  if (!address) return null;
  return (
    <img
      src={address}
      alt=""
      onLoad={() => requestAnimationFrame(onShown)}
      className="w-full h-full object-cover object-left-top"
    />
  );
}
