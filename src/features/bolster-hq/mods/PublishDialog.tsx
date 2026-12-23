import { useEffect, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { HqDialog } from "../components/HqDialog";
import { ErrorText, errorMessage } from "../workflows/fields";
import type { HqMod, ModManifest, ModReview } from "./types";
import { spotName } from "./types";
import { modApi, useMods } from "./useMods";

/** Everything a mod will be able to do, in words. */
function abilitiesOf(
  manifest: ModManifest,
  permissions: Record<string, string>,
) {
  const { server } = manifest;
  return [
    ...manifest.permissions.map((p) => permissions[p] ?? p),
    ...manifest.linkHosts.map((host) => `Link to ${host}`),
    ...(manifest.appCss.trim() ? ["Change how all of HQ looks"] : []),
    ...(server?.hosts ?? []).map((host) => `Send to and read from ${host}`),
    ...(server?.keys ?? []).map((key) => `Use the key "${key.label}"`),
    ...(server?.schedules ?? []).map(
      (s) => `Run by itself: ${s.name} (${s.cron} UTC)`,
    ),
    ...(server?.webhook ? ["Run when another tool sends it something"] : []),
  ];
}

/* The last look before everyone gets a mod. Publishing waits for the check, since
   what it finds is the reason for the dialog. */
export function PublishDialog({
  mod,
  manifest,
  onClose,
}: {
  mod: HqMod;
  manifest: ModManifest;
  onClose: () => void;
}) {
  const permissions = useMods((s) => s.permissions);
  const [review, setReview] = useState<ModReview | null>(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const version = JSON.stringify(manifest);

  // biome-ignore lint/correctness/useExhaustiveDependencies: another version, or a refusal, needs another check
  useEffect(() => {
    let gone = false;
    setReview(null);
    modApi
      .review(mod.id)
      .then((found) => !gone && setReview(found))
      .catch((err) => !gone && setError(errorMessage(err)));
    return () => {
      gone = true;
    };
  }, [mod.id, version, round]);

  const stops = review?.findings.some((f) => f.level === "stop") ?? false;
  const warns = stops || Boolean(review?.replacesNewer);
  const publish = () => {
    setError("");
    modApi
      .publish(mod.id, {
        acceptFindings: stops,
        replaceNewer: Boolean(review?.replacesNewer),
      })
      .then(onClose)
      .catch((err) => {
        setError(errorMessage(err));
        // Something changed since the check, so look again before another try.
        setRound((n) => n + 1);
      });
  };
  const abilities = abilitiesOf(manifest, permissions);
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
            disabled={!review}
            onClick={publish}
            className="b-btn b-btn-bolster"
          >
            {warns ? "Publish anyway" : "Publish"}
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
        {!review && !error && (
          <p role="status" style={{ color: "var(--b-pitch-500)" }}>
            <FaIcon name="refresh" className="w-3.5 h-3.5 mr-2" spin />
            Checking it
          </p>
        )}
        {review?.replacesNewer && (
          <ErrorText>
            Someone published a newer version since you started. Publishing
            yours will replace it.
          </ErrorText>
        )}
        {review && review.findings.length > 0 && (
          <>
            <p className="font-medium">Before you publish:</p>
            <ul className="list-disc pl-5 space-y-1">
              {review.findings.map(({ level, text }) => (
                <li
                  key={text}
                  style={
                    level === "stop"
                      ? { color: "var(--b-danger-ink)" }
                      : undefined
                  }
                >
                  {text}
                </li>
              ))}
            </ul>
          </>
        )}
        {review && review.takes.length > 0 && (
          <p>Takes the place of {review.takes.map(spotName).join(", ")}.</p>
        )}
        {review?.clashes.map(({ spot, mod: other }) => (
          <p key={`${spot}/${other}`}>
            {other} also takes over {spotName(spot)}. Only the newer of the two
            mods will show there.
          </p>
        ))}
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}
