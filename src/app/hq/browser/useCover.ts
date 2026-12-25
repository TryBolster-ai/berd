import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { takePicture } from "@/shared/api/browser";
import { isCovered } from "./isCovered";
import { whenPlaced } from "./spots";

/** How often it is looked for, in milliseconds. */
const LOOK_EVERY = 100;
/** A page that hangs never gives a picture, and HQ's menu would stay invisible under it. So
    this is as long as it is waited for. */
const WAIT_FOR_PICTURE = 150;

/** `covering`: the picture is on its way and the page still lies on top. `returning`: the page
    is on its way, and the picture stays until it is there, or the place would flash. */
type Phase = "clear" | "covering" | "hidden" | "returning";

/** The pictures that stand in the place of pages just now. */
const pictures = new Map<string, Blob>();

/** What the person sees of a page that is covered. */
export const pictureInPlaceOf = (id: string) => pictures.get(id);

/** Pages always lie on top of HQ. When something of HQ has to be seen over one, a picture of
    the page takes its place and the page itself is hidden, and back afterwards. In the page
    everything goes on meanwhile. When no picture comes in time, the place is empty in HQ's
    colour. */
export function useCover(id: string, place: RefObject<HTMLElement | null>) {
  const [phase, setPhase] = useState<Phase>("clear");
  const [picture, setPicture] = useState<Blob | null>(null);

  useLayoutEffect(() => {
    let isOver = false;
    /** Goes up with every change, so that a picture for an older one is left alone. */
    let turn = 0;
    let hiding: ReturnType<typeof setTimeout> | undefined;

    const isNow = () => Boolean(place.current && isCovered(place.current));
    const look = () => {
      const now = isNow();
      if (now === isOver) return;
      isOver = now;
      const mine = ++turn;
      clearTimeout(hiding);
      if (!now) return setPhase("returning");
      setPhase("covering");
      hiding = setTimeout(() => setPhase("hidden"), WAIT_FOR_PICTURE);
      // Without one, because it hangs or was closed, the place stays empty.
      takePicture({ page: id }).then(
        (taken) => mine === turn && setPicture(taken),
        () => {},
      );
    };

    // It comes under something that is open already, so there is nothing to take a picture
    // of. It would lie on top until the first look.
    if (isNow()) {
      isOver = true;
      setPhase("hidden");
    }
    const looking = setInterval(look, LOOK_EVERY);
    return () => {
      turn++;
      clearInterval(looking);
      clearTimeout(hiding);
      setPhase("clear");
      setPicture(null);
    };
  }, [id, place]);

  // After `usePlace` has asked for the page to come back.
  useEffect(() => {
    if (phase !== "returning") return;
    let isOld = false;
    void whenPlaced(id).then(() => {
      if (isOld) return;
      setPhase("clear");
      setPicture(null);
    });
    return () => {
      isOld = true;
    };
  }, [id, phase]);

  useEffect(() => {
    if (!picture) return;
    pictures.set(id, picture);
    return () => void pictures.delete(id);
  }, [id, picture]);

  return {
    picture,
    isHidden: phase === "hidden",
    /** The picture can be seen, so the page can go. */
    onPictureShown: useCallback(
      () => setPhase((now) => (now === "covering" ? "hidden" : now)),
      [],
    ),
  };
}
