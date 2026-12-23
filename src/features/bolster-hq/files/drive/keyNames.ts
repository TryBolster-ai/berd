const isMac = () => /mac|iphone|ipad/i.test(navigator.platform);

const MAC: Record<string, string> = {
  Mod: "⌘",
  Alt: "⌥",
  Shift: "⇧",
  Enter: "↩",
  Delete: "⌫",
};

/** How a key is written on this computer: "Mod+Alt+M" is ⌥⌘M on a Mac. */
export function keyName(keys: string): string {
  const parts = keys.split("+");
  if (!isMac()) return parts.map((k) => (k === "Mod" ? "Ctrl" : k)).join("+");
  const last = parts.pop() ?? "";
  // The order Apple writes them in.
  const held = ["Alt", "Shift", "Mod"].filter((k) => parts.includes(k));
  return [...held, last].map((k) => MAC[k] ?? k).join("");
}
