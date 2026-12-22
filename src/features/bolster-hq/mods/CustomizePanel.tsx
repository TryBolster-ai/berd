import { useEffect, useRef, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { ErrorText, errorMessage } from "../workflows/fields";
import { type PickedElement, pickElement } from "./pickElement";
import type { HqMod } from "./types";
import { modApi, useMods } from "./useMods";

const nameOf = (mod: HqMod) =>
  mod.draft?.name ?? mod.live?.manifest.name ?? "New change";

/* Where people change HQ by talking to an agent. It sits beside the app, not over
   it, so each change shows in place while they talk. */
export function CustomizePanel() {
  const open = useMods((s) => s.panelOpen);
  return open ? <Panel /> : null;
}

function Panel() {
  const { mods, panelModId, problems, openPanel, closePanel } = useMods();
  const view = useBolsterHqStore((s) => s.view);
  const [message, setMessage] = useState("");
  const [picked, setPicked] = useState<PickedElement | null>(null);
  const [picking, setPicking] = useState<(() => void) | null>(null);
  const [error, setError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const end = useRef<HTMLDivElement>(null);

  const mod = mods.find((m) => m.id === panelModId) ?? null;
  const problem = mod ? problems[mod.id] : undefined;
  const chatLength = mod?.chat.length ?? 0;

  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls when the chat grows
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [chatLength, mod?.writing]);
  useEffect(() => () => picking?.(), [picking]);

  const send = async (text: string) => {
    if (!text.trim() || mod?.writing) return;
    setError("");
    try {
      await modApi.ask({
        modId: mod?.id ?? null,
        message: text,
        screen: { view, pointedAt: picked ?? undefined, problem },
      });
      setMessage("");
      setPicked(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  const run = (work: Promise<unknown>) => {
    setError("");
    work.catch((err) => setError(errorMessage(err)));
  };
  const pick = () => {
    if (picking) return picking();
    const root = panel.current?.closest<HTMLElement>(".bolster-hq-root");
    if (!root) return;
    const { picked: result, cancel } = pickElement(root);
    setPicking(() => cancel);
    void result.then((el) => {
      setPicking(null);
      if (el) setPicked(el);
    });
  };

  return (
    <aside
      ref={panel}
      data-mod-safe
      aria-label="Customize"
      className="fixed inset-0 z-40 lg:static lg:z-auto w-full lg:w-96 shrink-0 flex flex-col min-h-0"
      style={{
        background: "var(--b-page)",
        borderLeft: "1px solid var(--b-cement-300)",
      }}
    >
      <div className="flex items-center gap-2 px-4 pt-4 pb-3">
        <h2 className="b-h text-xl mr-auto">Customize</h2>
        <button
          type="button"
          onClick={closePanel}
          aria-label="Close"
          className="p-1.5 rounded-(--b-radius) b-hover-btn"
        >
          <FaIcon name="x" className="w-4 h-4" />
        </button>
      </div>
      <div className="px-4 pb-3">
        <select
          value={mod?.id ?? ""}
          onChange={(e) => openPanel(e.target.value || null)}
          aria-label="What to change"
          className="b-input w-full px-3 py-2 text-sm"
        >
          <option value="">Something new</option>
          {mods.map((m) => (
            <option key={m.id} value={m.id}>
              {nameOf(m)}
              {m.draft ? " (draft)" : ""}
            </option>
          ))}
        </select>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto b-scroll px-4 space-y-3 text-sm">
        {!mod && (
          <p style={{ color: "var(--b-pitch-500)" }}>
            Say what you want HQ to look like or do. You see the change first,
            and nobody else does until you publish it.
          </p>
        )}
        {mod?.chat.map((entry, index) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: a chat only grows
            key={index}
            className="px-3 py-2 rounded-(--b-radius) whitespace-pre-wrap"
            style={
              entry.role === "user"
                ? {
                    background: "var(--b-cement-200)",
                    color: "var(--b-pitch)",
                    marginLeft: "2rem",
                  }
                : {
                    border: "1px solid var(--b-line-card)",
                    color: entry.failed ? "var(--b-danger-ink)" : undefined,
                  }
            }
          >
            {entry.text}
          </div>
        ))}
        {mod?.writing && (
          <p role="status" style={{ color: "var(--b-pitch-500)" }}>
            <FaIcon name="refresh" className="w-3.5 h-3.5 mr-2" spin />
            Working on it. This can take a minute or two.
          </p>
        )}
        {problem && !mod?.writing && (
          <div className="space-y-2">
            <ErrorText>This mod has a problem: {problem}</ErrorText>
            <button
              type="button"
              onClick={() =>
                void send(`It has a problem. Please fix it: ${problem}`)
              }
              className="b-btn b-btn-secondary"
            >
              Ask the agent to fix it
            </button>
          </div>
        )}
        <div ref={end} />
      </div>

      {mod?.draft && !mod.writing && (
        <div className="flex items-center gap-2 px-4 pt-3">
          <span
            className="text-xs mr-auto"
            style={{ color: "var(--b-pitch-500)" }}
          >
            Only you can see this
          </span>
          <button
            type="button"
            onClick={() => run(modApi.discard(mod.id))}
            className="b-btn b-btn-ghost"
          >
            Discard
          </button>
          <button
            type="button"
            onClick={() => setPublishing(true)}
            className="b-btn b-btn-bolster"
          >
            Publish
          </button>
        </div>
      )}
      <form
        className="p-4 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(message);
        }}
      >
        <ErrorText>{error}</ErrorText>
        {picked && (
          <button
            type="button"
            onClick={() => setPicked(null)}
            title="Remove"
            className="b-btn b-btn-selected max-w-full"
          >
            <span className="truncate">{picked.label}</span>
            <FaIcon name="x" className="w-3 h-3" />
          </button>
        )}
        <textarea
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(message);
            }
          }}
          aria-label="What to change"
          placeholder="Add a board of open bugs to the sidebar"
          className="b-input w-full px-3 py-2 text-sm"
        />
        <div className="flex justify-between max-lg:justify-end gap-2">
          <button
            type="button"
            onClick={pick}
            aria-pressed={Boolean(picking)}
            // On a small screen this panel covers HQ, so there is nothing to point at.
            className={`b-btn max-lg:hidden ${picking ? "b-btn-selected" : "b-btn-secondary"}`}
          >
            {picking ? "Click anything, or Esc" : "Point at something"}
          </button>
          <button
            type="submit"
            disabled={!message.trim() || mod?.writing}
            className={`b-btn ${mod?.draft ? "b-btn-secondary" : "b-btn-bolster"}`}
          >
            Send
          </button>
        </div>
      </form>
      {publishing && mod?.draft && (
        <PublishDialog mod={mod} onClose={() => setPublishing(false)} />
      )}
    </aside>
  );
}

function PublishDialog({ mod, onClose }: { mod: HqMod; onClose: () => void }) {
  const permissions = useMods((s) => s.permissions);
  const [error, setError] = useState("");
  const manifest = mod.draft;
  if (!manifest) return null;
  const abilities = [
    ...manifest.permissions.map((p) => permissions[p] ?? p),
    ...manifest.linkHosts.map((host) => `Link to ${host}`),
    ...(manifest.appCss.trim() ? ["Change how all of HQ looks"] : []),
  ];
  return (
    <HqDialog
      title={`Publish ${manifest.name}`}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="b-btn b-btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              // The first refusal explains a colleague's newer version. Pressing
              // again after reading it is the yes.
              modApi
                .publish(mod.id, Boolean(error))
                .then(onClose)
                .catch((err) => setError(errorMessage(err)))
            }
            className="b-btn b-btn-bolster"
          >
            {error ? "Publish anyway" : "Publish"}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>Everyone in the workspace gets this. You can undo it in Settings.</p>
        {abilities.length > 0 && (
          <>
            <p className="font-medium">It can:</p>
            <ul className="list-disc pl-5 space-y-1">
              {abilities.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </>
        )}
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
