import { type CSSProperties, useLayoutEffect, useRef } from "react";
import { showIn } from "../showIn";

/** The small picture that a browser drew of a file. */
export function Drawn({ data, style }: { data: Blob; style?: CSSProperties }) {
  const ref = useRef<HTMLImageElement>(null);
  // Before the browser paints, so that a preview the tab has already is there at once.
  useLayoutEffect(
    () => (ref.current ? showIn(ref.current, data) : undefined),
    [data],
  );
  return <img ref={ref} alt="" draggable={false} style={style} />;
}
