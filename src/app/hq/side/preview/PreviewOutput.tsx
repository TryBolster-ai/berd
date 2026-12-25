import { useLayoutEffect, useRef } from "react";

/** What the app printed. It stays in sight, because that is where it says what it works with,
    such as real data or an empty copy, and why it stopped. It follows the end until somebody
    scrolls up to read. */
export function PreviewOutput({ log }: { log: string }) {
  const box = useRef<HTMLElement>(null);
  const isAtEnd = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: with every new line
  useLayoutEffect(() => {
    if (box.current && isAtEnd.current)
      box.current.scrollTop = box.current.scrollHeight;
  }, [log]);
  return (
    <section
      ref={box}
      aria-label="Output of the app"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, also without a mouse
      tabIndex={0}
      onScroll={({
        currentTarget: { scrollTop, scrollHeight, clientHeight },
      }) => {
        isAtEnd.current = scrollHeight - scrollTop - clientHeight < 24;
      }}
      className="flex-1 min-h-0 overflow-auto b-scroll"
      style={{
        background: "var(--b-page)",
        borderTop: "1px solid var(--b-line-card)",
      }}
    >
      <pre
        className="px-4 py-3 text-xs leading-5 whitespace-pre-wrap break-words"
        style={{
          color: "var(--b-pitch)",
          fontFamily: "var(--b-font-mono)",
        }}
      >
        {log || "It has not printed anything yet"}
      </pre>
    </section>
  );
}
