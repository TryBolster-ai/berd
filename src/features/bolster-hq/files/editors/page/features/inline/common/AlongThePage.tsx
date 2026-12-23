import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

/** A place as long as the whole page, its title and cover included. What is in it can
    use `position: sticky` to stay in sight while the page scrolls. */
export function AlongThePage({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(0);
  useLayoutEffect(() => {
    const box = root.current?.offsetParent;
    const scroller = box?.closest(".b-page-scroll");
    const header = box?.previousElementSibling;
    if (!box || !scroller) return;
    const measure = () =>
      setAbove(
        Math.round(
          box.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top +
            scroller.scrollTop,
        ),
      );
    measure();
    // The title gets another line, or a cover is added.
    const watch = new ResizeObserver(measure);
    if (header) watch.observe(header);
    return () => watch.disconnect();
  }, []);
  return (
    <div
      ref={root}
      className={`b-along-page ${className ?? ""}`}
      style={{ top: -above }}
    >
      {children}
    </div>
  );
}
