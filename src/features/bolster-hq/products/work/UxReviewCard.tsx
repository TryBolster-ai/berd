import { openExternalUrl } from "../../platform/bridge";
import { Muted, Picture, Pill, Section, type Tone } from "../parts";
import type { UxFinding, UxReviewState } from "../types";

const STATUS_META: Record<
  UxReviewState["status"],
  { label: string; tone: Tone }
> = {
  queued: { label: "UX queued", tone: "info" },
  running: { label: "Testing UX", tone: "info" },
  passed: { label: "UX passed", tone: "you" },
  issues_found: { label: "UX issues found", tone: "warn" },
  healing: { label: "Auto-healing", tone: "info" },
  healed: { label: "Auto-healed", tone: "you" },
  skipped: { label: "UX skipped", tone: "plain" },
};

const CATEGORY_LABEL: Record<UxFinding["category"], string> = {
  confusion: "Confusion",
  inconsistency: "Inconsistency",
  bug: "Bug",
  clutter: "Clutter",
};

/** Displays the diff-driven automated UX evaluation for a change: affected User Flows,
    video walkthrough player, annotated screenshots, and categorized findings. */
export function UxReviewCard({ review }: { review: UxReviewState }) {
  const status = STATUS_META[review.status] ?? STATUS_META.queued;
  return (
    <Section
      title="Automated UX review"
      end={
        <div className="flex items-center gap-1.5">
          {review.autoHeal && <Pill tone="info">Auto-heal</Pill>}
          <Pill tone={status.tone}>{status.label}</Pill>
        </div>
      }
    >
      {review.summary && (
        <p className="text-sm" style={{ color: "var(--b-pitch)" }}>
          {review.summary}
        </p>
      )}

      {review.affectedFlows.length > 0 && (
        <div className="space-y-1">
          <Muted className="block font-medium">
            Affected user flows (diff vs {review.targetBranch})
          </Muted>
          <div className="flex flex-wrap gap-1.5">
            {review.affectedFlows.map((flow) => (
              <Pill key={flow.flowId} tone="info">
                {flow.name}
              </Pill>
            ))}
          </div>
        </div>
      )}

      {review.uncoveredUiFiles.length > 0 && (
        <div className="space-y-1">
          <Muted className="block">
            New or uncovered UI files queued for flow generation:{" "}
            {review.uncoveredUiFiles.join(", ")}
          </Muted>
        </div>
      )}

      {review.videoUrl && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Muted className="font-medium">Walkthrough video</Muted>
            <button
              type="button"
              onClick={() => void openExternalUrl(review.videoUrl!)}
              className="text-xs hover:underline"
              style={{ color: "var(--b-pitch-600)" }}
            >
              Open video
            </button>
          </div>
          {/* biome-ignore lint/a11y/useMediaCaption: automated screen recording has no spoken track */}
          <video
            src={review.videoUrl}
            controls
            className="w-full rounded-(--b-radius) border border-(--b-line-card) max-h-80 bg-black"
          />
        </div>
      )}

      {review.screenshots.length > 0 && (
        <div className="space-y-1.5">
          <Muted className="block font-medium">Annotated screenshots</Muted>
          <div className="grid gap-2 sm:grid-cols-2">
            {review.screenshots.map((shot) => (
              <figure
                key={shot.id}
                className="rounded-(--b-radius) border border-(--b-line-card) overflow-hidden"
              >
                {shot.pictureId ? (
                  <Picture
                    id={shot.pictureId}
                    alt={shot.label}
                    className="w-full h-auto block"
                  />
                ) : shot.url ? (
                  <img
                    src={shot.url}
                    alt={shot.label}
                    className="w-full h-auto block"
                  />
                ) : null}
                <figcaption
                  className="px-2.5 py-1.5 text-xs"
                  style={{ color: "var(--b-pitch-600)" }}
                >
                  {shot.label}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}

      {review.findings.length > 0 && (
        <ul className="divide-y divide-(--b-line-card)">
          {review.findings.map((finding) => (
            <li key={finding.id} className="py-2.5 last:pb-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Pill
                  tone={
                    finding.healed
                      ? "you"
                      : finding.severity === "high"
                        ? "bad"
                        : "warn"
                  }
                >
                  {CATEGORY_LABEL[finding.category]}
                </Pill>
                <span
                  className="text-sm font-medium"
                  style={{ color: "var(--b-pitch)" }}
                >
                  {finding.title}
                </span>
                {finding.healed && <Pill tone="you">Healed</Pill>}
              </div>
              {finding.detail && (
                <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
                  {finding.detail}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
