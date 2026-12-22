export interface PickedElement {
  /** Shown to the person, such as `the "Send" button`. */
  label: string;
  /** Sent to the agent, so it can find the same thing. */
  part: string | null;
  tag: string;
  classes: string;
  text: string;
}

/* Lets the person point at something instead of describing it. The next click is
   caught before HQ sees it, so pointing at a button does not press it. Escape
   gives up. */
export function pickElement(root: HTMLElement): {
  picked: Promise<PickedElement | null>;
  cancel: () => void;
} {
  const outline = document.createElement("div");
  Object.assign(outline.style, {
    position: "fixed",
    pointerEvents: "none",
    zIndex: "60",
    border: "2px solid var(--b-focus)",
    borderRadius: "var(--b-radius)",
    background: "var(--b-focus-glow)",
  });
  let cancel = () => {};
  const picked = new Promise<PickedElement | null>((resolve) => {
    const targetOf = (e: Event) => {
      const el = e.target instanceof Element ? e.target : null;
      return el && root.contains(el) && !el.closest("[data-mod-safe]")
        ? (el.closest("button, a, input, textarea, select") ?? el)
        : null;
    };
    const finish = (value: PickedElement | null) => {
      outline.remove();
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerdown", block, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
      resolve(value);
    };
    const block = (e: Event) => {
      if (!targetOf(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onMove = (e: Event) => {
      const el = targetOf(e);
      if (!el) return outline.remove();
      const box = el.getBoundingClientRect();
      Object.assign(outline.style, {
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      });
      root.append(outline);
    };
    const onClick = (e: Event) => {
      const el = targetOf(e);
      if (!el) return;
      block(e);
      finish(describe(el));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish(null);
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerdown", block, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
    cancel = () => finish(null);
  });
  return { picked, cancel: () => cancel() };
}

export function describe(el: Element): PickedElement {
  const text = (el.getAttribute("aria-label") ?? el.textContent ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  const tag = el.tagName.toLowerCase();
  return {
    label: text ? `“${text.slice(0, 30)}”` : `this ${tag}`,
    part:
      el.closest("[data-part]")?.getAttribute("data-part") ??
      el.closest("[data-mod]")?.getAttribute("data-mod") ??
      null,
    tag,
    classes: el.getAttribute("class") ?? "",
    text,
  };
}
