import { useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { ErrorText, errorMessage, INPUT_CLASS } from "../workflows/fields";
import type { ModBackendState } from "./types";
import { modApi } from "./useMods";

const REFRESH_MS = 5_000;

/* What a mod does on the server: the keys it still needs, its web address, when
   it runs, and how the last runs went. `isDraft` shows the person's own draft,
   which has keys of its own and no schedule or address yet. */
export function ModBackend({ id, isDraft }: { id: string; isDraft: boolean }) {
  const [state, setState] = useState<ModBackendState | null>(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` asks again
  useEffect(() => {
    let gone = false;
    const load = () =>
      modApi
        .backend(id, isDraft)
        .then((next) => {
          if (gone) return;
          setState(next);
          setError("");
        })
        .catch((err) => !gone && setError(errorMessage(err)));
    void load();
    // Runs happen without anyone here doing something.
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [id, isDraft, round]);

  if (!state) return <ErrorText>{error}</ErrorText>;
  return (
    <div className="space-y-3 text-sm">
      <ErrorText>{error}</ErrorText>
      {state.paused && (
        <ErrorText>
          It stopped running by itself. {state.paused}. Turn it off and on to
          start it again.
        </ErrorText>
      )}
      {state.keys.map((key) => (
        <KeyForm
          key={key.name}
          spec={key}
          onSave={async (value) => {
            await modApi.enterKey(id, key.name, value, isDraft);
            setRound((n) => n + 1);
          }}
        />
      ))}
      {state.hookUrl && <HookAddress url={state.hookUrl} />}
      {state.schedules.length > 0 && (
        <p style={{ color: "var(--b-pitch-500)" }}>
          {isDraft ? "Runs by itself once published: " : "Runs by itself: "}
          {state.schedules.map((s) => `${s.name} (${s.cron} UTC)`).join(", ")}
        </p>
      )}
      {state.runs.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">
            Last runs
            {state.runs[0].error ? ", the last one failed" : ""}
          </summary>
          <ul className="mt-2 space-y-2">
            {state.runs.map((run) => (
              <li key={run.id} className="text-xs">
                <span style={{ color: "var(--b-pitch-500)" }}>
                  {new Date(run.startedAt).toLocaleString([], {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  · {run.fn}
                </span>
                {run.error && <ErrorText>{run.error}</ErrorText>}
                {run.log && (
                  <pre className="whitespace-pre-wrap break-words mt-1">
                    {run.log}
                  </pre>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/* Once saved, a key can be replaced but never shown again, here or to the mod. */
function KeyForm({
  spec,
  onSave,
}: {
  spec: ModBackendState["keys"][number];
  onSave: (value: string) => Promise<void>;
}) {
  const [replacing, setReplacing] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  if (spec.entered && !replacing)
    return (
      <div className="flex items-center gap-2">
        <FaIcon name="check" className="w-3.5 h-3.5" />
        <span className="mr-auto">{spec.label} is saved</span>
        <button
          type="button"
          onClick={() => setReplacing(true)}
          className="b-btn b-btn-ghost"
        >
          Replace
        </button>
      </div>
    );
  return (
    <form
      className="space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(value)
          .then(() => {
            setValue("");
            setError("");
            setReplacing(false);
          })
          .catch((err) => setError(errorMessage(err)));
      }}
    >
      <label className="block space-y-1.5">
        <span className="block font-medium">{spec.label}</span>
        <input
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={INPUT_CLASS}
        />
      </label>
      <div className="flex items-center gap-2">
        <span
          className="text-xs mr-auto"
          style={{ color: "var(--b-pitch-500)" }}
        >
          {spec.host
            ? `Only ever sent to ${spec.host}${spec.header ? `, as ${spec.header}` : ""}`
            : "Never sent anywhere"}
        </span>
        <button
          type="submit"
          disabled={!value.trim()}
          className="b-btn b-btn-secondary"
        >
          Save key
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}

function HookAddress({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1.5">
      <p>
        Other tools can send to this address. Anyone who has it can, so share it
        only with the tool.
      </p>
      <div className="flex gap-2">
        <input
          readOnly
          value={url}
          aria-label="Web address for other tools"
          onFocus={(e) => e.target.select()}
          className={INPUT_CLASS}
        />
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(url).then(() => setCopied(true))
          }
          className="b-btn b-btn-secondary"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
