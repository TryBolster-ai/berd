import { useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { ErrorText, errorMessage } from "../workflows/fields";
import { useMay } from "../lib/permissions";
import { ModBackend } from "./ModBackend";
import { type HqMod, spotName } from "./types";
import { modApi, useMods } from "./useMods";

/* Every mod in the workspace, with a way to turn off, undo or remove each one.
   Mods draw nothing in Settings, so this works whatever a mod does elsewhere. */
export function ModsSettings() {
  const { mods, refresh, openPanel } = useMods();
  const exitSettings = useBolsterHqStore((s) => s.exitSettings);
  const [error, setError] = useState("");
  useEffect(() => {
    refresh().catch((err) => setError(errorMessage(err)));
  }, [refresh]);

  const run = (work: Promise<unknown>) => {
    setError("");
    work.catch((err) => setError(errorMessage(err)));
  };
  const talkAbout = (id: string | null) => {
    openPanel(id);
    exitSettings();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="b-h text-2xl mr-auto">Mods</h1>
        <button
          type="button"
          onClick={() => talkAbout(null)}
          className="b-btn b-btn-bolster"
        >
          <FaIcon name="plus" className="w-3.5 h-3.5" />
          New mod
        </button>
      </div>
      <p className="text-sm" style={{ color: "var(--b-pitch-500)" }}>
        Mods change how HQ looks and works. If one gets in the way, open HQ with
        ?mods=off at the end of the address to run without them.
      </p>
      <ErrorText>{error}</ErrorText>
      {mods.length === 0 && (
        <div
          className="b-card p-8 text-center text-sm"
          style={{ color: "var(--b-pitch-500)" }}
        >
          No mods yet.
        </div>
      )}
      {mods.map((mod) => (
        <ModRow
          key={mod.id}
          mod={mod}
          run={run}
          onEdit={() => talkAbout(mod.id)}
        />
      ))}
    </div>
  );
}

function ModRow({
  mod,
  run,
  onEdit,
}: {
  mod: HqMod;
  run: (work: Promise<unknown>) => void;
  onEdit: () => void;
}) {
  const people = useBolsterHqStore((s) => s.people);
  const problem = useMods((s) => s.problems[mod.id]?.message);
  const [confirming, setConfirming] = useState(false);
  const mayInstall = useMay("mods.install");
  const manifest = mod.draft ?? mod.live?.manifest;
  const author = people.find((p) => p.id === mod.live?.author)?.name;
  return (
    <section className="b-card p-5 space-y-3">
      <div>
        <h2 className="b-h text-base">{manifest?.name ?? "New change"}</h2>
        <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
          {manifest?.description}
        </p>
        <p className="text-xs mt-1" style={{ color: "var(--b-pitch-600)" }}>
          {mod.live
            ? `Published${author ? ` by ${author}` : ""}${mod.draft ? ", and you have a draft" : ""}`
            : "Draft, only you can see it"}
        </p>
      </div>
      {problem && <ErrorText>{problem}</ErrorText>}
      {mod.clashes.map(({ spot, mod: other }) => (
        <p key={`${spot}/${other}`} className="text-sm">
          {other} also takes over {spotName(spot)}. Only the newer of the two
          mods shows there.
        </p>
      ))}
      {mod.live?.manifest.server && mod.enabled && mayInstall && (
        <ModBackend id={mod.id} isDraft={false} />
      )}
      <div className="flex flex-wrap gap-2">
        {mod.live && mayInstall && (
          <button
            type="button"
            role="switch"
            aria-checked={mod.enabled}
            onClick={() => run(modApi.setEnabled(mod.id, !mod.enabled))}
            className={`b-btn ${mod.enabled ? "b-btn-selected" : "b-btn-secondary"}`}
          >
            {mod.enabled ? "On" : "Off"}
          </button>
        )}
        <button
          type="button"
          onClick={onEdit}
          className="b-btn b-btn-secondary"
        >
          Change
        </button>
        {mod.canUndo && mayInstall && (
          <button
            type="button"
            onClick={() => run(modApi.undo(mod.id))}
            className="b-btn b-btn-secondary"
          >
            Go back a version
          </button>
        )}
        {(!mod.live || mayInstall) && (
          <button
            type="button"
            onClick={() =>
              confirming ? run(modApi.remove(mod.id)) : setConfirming(true)
            }
            onBlur={() => setConfirming(false)}
            className="b-btn b-btn-ghost"
            style={{ color: "var(--b-danger-ink)" }}
          >
            {!confirming
              ? "Delete"
              : mod.live
                ? "Delete for everyone?"
                : "Delete your draft?"}
          </button>
        )}
      </div>
    </section>
  );
}
