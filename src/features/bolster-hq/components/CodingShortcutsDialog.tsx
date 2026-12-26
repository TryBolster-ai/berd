import { HqDialog } from "./HqDialog";

const SHORTCUT_GROUPS: Array<{
  title: string;
  rows: Array<{ keys: string; what: string }>;
}> = [
  {
    title: "Everywhere in Bolster HQ",
    rows: [
      {
        keys: "⌘ K",
        what: "Jump to a product, change, file, channel or command",
      },
      { keys: "⌥ J", what: "Next coding change that needs you" },
      { keys: "⌘ N", what: "Start a new coding change in the open product" },
      { keys: "⌘ B", what: "Show or hide the left sidebar" },
      { keys: "⌘ /", what: "Show these keyboard shortcuts" },
    ],
  },
  {
    title: "While coding a change",
    rows: [
      { keys: "⌘ \\", what: "Open or close the side panel" },
      { keys: "⌘ ⇧ B", what: "Open the built-in browser tab" },
      { keys: "⌘ W", what: "Close the page or file tab in front" },
      { keys: "⌘ ⇧ M", what: "Put the cursor in the message box" },
      { keys: "⌘ J", what: "Open or close the terminal" },
      { keys: "⌘ L", what: "Focus the browser address bar" },
    ],
  },
];

export function CodingShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <HqDialog title="Keyboard shortcuts" onClose={onClose}>
      <div className="space-y-4">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} className="space-y-2">
            <h3
              className="text-xs font-medium uppercase tracking-wide"
              style={{ color: "var(--b-pitch-500)" }}
            >
              {group.title}
            </h3>
            <ul className="divide-y divide-(--b-line-card)">
              {group.rows.map((row) => (
                <li
                  key={row.keys}
                  className="py-1.5 flex items-center justify-between gap-4 text-sm"
                >
                  <span>{row.what}</span>
                  <kbd
                    className="text-xs px-2 py-0.5 rounded-full shrink-0"
                    style={{
                      background: "var(--b-cement-200)",
                      color: "var(--b-pitch)",
                      fontFamily: "var(--b-font-mono)",
                    }}
                  >
                    {row.keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </HqDialog>
  );
}
