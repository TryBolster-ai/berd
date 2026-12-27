import { useEffect, useRef, useState } from "react";
import { PageNeeds } from "../apps/AppNeeds";
import { FaIcon } from "../components/FaIcon";
import { useMay } from "../lib/permissions";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { ErrorText, errorMessage } from "../workflows/fields";
import { ModBackend } from "./ModBackend";
import { PublishDialog } from "./PublishDialog";
import { type PickedElement, pickElement } from "./pickElement";
import type { HqMod } from "./types";
import { modApi, useMods } from "./useMods";

const nameOf = (mod: HqMod) =>
  mod.draft?.name ?? mod.live?.manifest.name ?? "New change";

const MINI_APP_STARTERS = [
  {
    title: "Retention dashboard",
    summary: "Database table + daily cron job + cohort & retention chart page",
    prompt:
      "Build a Retention Dashboard mini-app as a sidebar page. Use a structured database table `retention_snapshots` (via hq.table) to store daily cohort/retention metrics (day, activeUsers, retainedPct, churned, newUsers), a server function `sync` scheduled on a daily cron job (0 13 * * *) that records or refreshes snapshots, and a clean dashboard page with KPI cards, an SVG trend chart, a cohort table, a manual Sync now button, and a quick form to log or import a snapshot.",
  },
  {
    title: "Scheduled metrics & digest",
    summary: "Cron job -> database table + live KPI page + channel summary",
    prompt:
      "Build a Scheduled Metrics & Digest mini-app as a sidebar page. Store daily metric rows in a structured database table `daily_metrics` (via hq.table), run a scheduled cron server function every weekday morning to compute/save a snapshot, and display a live KPI dashboard with an SVG chart, filterable history table, and a Run sync button.",
  },
  {
    title: "Custom tracker mini-app",
    summary: "Database table + add/edit form + filterable board in sidebar",
    prompt:
      "Build a Custom Tracker mini-app as a sidebar page backed by a structured database table `records` (via hq.table). Include summary counters at the top, search and status filters, an inline form to add or update rows, and delete support.",
  },
] as const;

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
  const problem = mod ? problems[mod.id]?.message : undefined;
  const mayPublish = useMay("mods.install");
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
      // Below the top bar, where a Mac has the window's own buttons.
      className="b-own-colors fixed inset-x-0 bottom-0 top-[52px] z-40 lg:static lg:z-auto w-full lg:w-96 shrink-0 flex flex-col min-h-0"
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
          className="b-icon-btn b-hover-btn"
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
        <PageNeeds page="customize" />
        {!mod && (
          <div className="space-y-3">
            <p style={{ color: "var(--b-pitch-500)" }}>
              Vibecode a mini-app or tweak HQ. Mods can have their own database
              tables, cron jobs, webhooks, and sidebar pages — you see it first
              before publishing.
            </p>
            <div className="space-y-2">
              <p
                className="text-xs font-medium"
                style={{ color: "var(--b-pitch-500)" }}
              >
                Start from a mini-app template
              </p>
              {MINI_APP_STARTERS.map((starter) => (
                <button
                  key={starter.title}
                  type="button"
                  onClick={() => void send(starter.prompt)}
                  className="w-full text-left rounded-(--b-radius) p-3 transition-colors b-hover-btn"
                  style={{
                    background: "var(--b-white)",
                    border: "1px solid var(--b-line-card)",
                  }}
                >
                  <div
                    className="text-sm font-medium"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {starter.title}
                  </div>
                  <div
                    className="text-xs mt-0.5"
                    style={{ color: "var(--b-pitch-500)" }}
                  >
                    {starter.summary}
                  </div>
                </button>
              ))}
            </div>
          </div>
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
        {mod?.draft?.server && !mod.writing && (
          // Another mod is another form, so a key typed for one is never sent to it.
          <ModBackend key={mod.id} id={mod.id} isDraft />
        )}
        <div ref={end} />
      </div>

      {mod?.draft && !mod.writing && (
        <div className="flex items-center gap-2 px-4 pt-3">
          <span
            className="text-xs mr-auto"
            style={{ color: "var(--b-pitch-500)" }}
          >
            {mayPublish
              ? "Only you can see this"
              : "Only you can see this. Ask an admin to let you publish mods"}
          </span>
          <button
            type="button"
            onClick={() => run(modApi.discard(mod.id))}
            className="b-btn b-btn-ghost"
          >
            Discard
          </button>
          {mayPublish && (
            <button
              type="button"
              onClick={() => setPublishing(true)}
              className="b-btn b-btn-bolster"
            >
              Publish
            </button>
          )}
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
        <PublishDialog
          mod={mod}
          manifest={mod.draft}
          onClose={() => setPublishing(false)}
        />
      )}
    </aside>
  );
}
