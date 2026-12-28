import { nowIso, text } from "./store.mjs";

/** Default rubric given to the UX testing agent unless customized in Product Settings. */
export const DEFAULT_UX_TESTING_RULES = [
  "Walk through every affected User Flow in the live preview as a first-time user.",
  "1. User confusion: flag unclear labels, ambiguous states, hidden primary actions, dead ends, or missing feedback.",
  "2. Design consistency: check spacing, typography, color tokens, alignment, and component hierarchy against the rest of the app and its Design System.",
  "3. Functional bugs: check interactive states, empty/loading/error states, broken links, console/network errors, and responsive layout (desktop & narrow/phone).",
  "4. Visual clutter & overstimulation: flag unnecessary copy, redundant badges/controls, cramped density, or competing primary buttons.",
  "Record a video walkthrough plus annotated key-frame screenshots for every flow step and finding.",
].join("\n");

export const DEFAULT_UX_TESTING = {
  // Opt-in by default: enabling it automatically on every UI deploy pulls the change
  // back into coding for an extra agent turn instead of letting a deploy finish cleanly.
  enabledByDefault: false,
  autoHealByDefault: false,
  captureMode: "video_and_screenshots",
  rules: DEFAULT_UX_TESTING_RULES,
};

const UI_FILE_PATTERN = /\.(tsx|jsx|vue|svelte|css|scss|html)$/i;
const TEST_OR_STORY_PATTERN =
  /(^|\/)(__tests__|tests|e2e)\/|\.(test|spec|stories)\.[a-z0-9]+$/i;

/** Whether a changed file path materially affects user-facing UI/UX. */
export function isMaterialUiFile(filePath) {
  const clean = String(filePath ?? "")
    .trim()
    .replace(/^\/+/, "");
  if (!clean) return false;
  if (TEST_OR_STORY_PATTERN.test(clean)) return false;
  return UI_FILE_PATTERN.test(clean);
}

/** Matches a file path against a stored User Flow path/glob pattern. */
function pathMatchesPattern(filePath, pattern) {
  const file = String(filePath ?? "")
    .trim()
    .replace(/^\/+/, "");
  const pat = String(pattern ?? "")
    .trim()
    .replace(/^\/+/, "");
  if (!file || !pat) return false;
  if (file === pat) return true;
  if (!pat.includes("*")) {
    return (
      file.startsWith(pat.endsWith("/") ? pat : `${pat}/`) || file.includes(pat)
    );
  }
  const regex = new RegExp(
    `^${pat
      .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*/g, ".*")
      .replace(/\*/g, "[^/]*")}$`,
  );
  return regex.test(file);
}

/** Given the Git diff files between the branch being deployed and the target branch, returns
    all stored User Flows materially affected plus any UI files not yet covered by a flow. */
export function matchAffectedFlows(diffFiles, userFlows = []) {
  const filenames = (Array.isArray(diffFiles) ? diffFiles : [])
    .map((f) => (typeof f === "string" ? f : (f?.filename ?? f?.path ?? "")))
    .filter(Boolean);
  const materialUiFiles = filenames.filter(isMaterialUiFile);
  const coveredFiles = new Set();
  const affectedFlows = [];

  for (const flow of Array.isArray(userFlows) ? userFlows : []) {
    const patterns = Array.isArray(flow.paths) ? flow.paths : [];
    const matchedFiles = filenames.filter((file) =>
      patterns.some((pat) => pathMatchesPattern(file, pat)),
    );
    if (matchedFiles.length > 0) {
      for (const f of matchedFiles) coveredFiles.add(f);
      affectedFlows.push({
        flowId: flow.id,
        name: flow.name,
        componentOrScreen: flow.componentOrScreen,
        route: flow.route,
        matchedFiles,
      });
    }
  }

  const uncoveredUiFiles = materialUiFiles.filter((f) => !coveredFiles.has(f));
  return {
    diffFiles: filenames,
    materialUiFiles,
    affectedFlows,
    uncoveredUiFiles,
  };
}

/** Builds the initial UX review plan attached to `change.plan.uxReview` on deploy. */
export function buildUxReviewPlan({
  product,
  diffFiles,
  targetBranch,
  previewUrl,
  uxTest,
  autoHeal,
}) {
  const cfg = {
    ...DEFAULT_UX_TESTING,
    ...(product.settings?.uxTesting ?? {}),
  };
  const enabled =
    uxTest !== undefined ? Boolean(uxTest) : Boolean(cfg.enabledByDefault);
  const heal =
    autoHeal !== undefined ? Boolean(autoHeal) : Boolean(cfg.autoHealByDefault);
  const userFlows = product.spec?.userFlows ?? [];
  const impact = matchAffectedFlows(diffFiles, userFlows);
  const hasUiImpact =
    impact.affectedFlows.length > 0 || impact.uncoveredUiFiles.length > 0;

  return {
    enabled,
    autoHeal: heal,
    status: !enabled ? "skipped" : hasUiImpact ? "queued" : "passed",
    summary: !enabled
      ? "UX review skipped for this deploy."
      : hasUiImpact
        ? `${impact.affectedFlows.length} user flow(s) and ${impact.uncoveredUiFiles.length} uncovered UI file(s) queued for live UX evaluation.`
        : "No user-facing UI files were materially changed in this diff.",
    targetBranch,
    captureMode: cfg.captureMode,
    rules: cfg.rules,
    previewUrl: previewUrl || null,
    diffFiles: impact.diffFiles.slice(0, 120),
    affectedFlows: impact.affectedFlows,
    uncoveredUiFiles: impact.uncoveredUiFiles.slice(0, 40),
    videoUrl: null,
    screenshots: [],
    findings: [],
    healedRounds: 0,
    updatedAt: nowIso(),
  };
}

/** Generates the structured prompt handed to the agent to execute the live-preview UX
    evaluation (and auto-heal any discovered issues when `autoHeal` is enabled). */
export function buildUxAgentPrompt({ product, change, review }) {
  if (!review || !review.enabled || review.status === "skipped") return "";
  const flows = product.spec?.userFlows ?? [];
  const affectedDetails = review.affectedFlows.map((af) => {
    const full = flows.find((f) => f.id === af.flowId);
    return [
      `### ${af.name} (${af.componentOrScreen})`,
      af.route ? `- Entry route: ${af.route}` : "",
      `- Changed files: ${af.matchedFiles.join(", ")}`,
      full?.why ? `- Why users use this: ${full.why}` : "",
      full?.how ? `- How to use it: ${full.how}` : "",
      full?.successCriteria
        ? `- Success looks like: ${full.successCriteria}`
        : "",
      full?.uxNotes ? `- UX watchouts: ${full.uxNotes}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  });

  const captureInstruction =
    review.captureMode === "video"
      ? "Record a full video walkthrough of every affected flow in the live preview."
      : review.captureMode === "screenshots"
        ? "Capture annotated key-frame screenshots of every step and every finding."
        : "Record a video walkthrough PLUS annotated key-frame screenshots for every flow step and finding.";

  return [
    `# Automated UX Review — ${product.name}: ${change.title}`,
    `Product ID: ${product.id} | Change ID: ${change.id} | Target branch: ${review.targetBranch}`,
    review.previewUrl
      ? `Live preview URL: ${review.previewUrl}`
      : "Use the running Preview tab in Bolster HQ.",
    "",
    "## UX Evaluation Rules",
    review.rules,
    "",
    affectedDetails.length
      ? `## Affected User Flows (from diff against ${review.targetBranch})\n${affectedDetails.join("\n\n")}`
      : "",
    review.uncoveredUiFiles.length
      ? [
          "## Newly Created or Uncovered UI Files",
          "Before evaluating, call `user_flow_upsert` for each new or materially changed component/screen so its User Flow (why, how, successCriteria, paths, route) is stored permanently on the product:",
          ...review.uncoveredUiFiles.map((f) => `- ${f}`),
        ].join("\n")
      : "",
    "",
    "## Capture & Reporting",
    `- ${captureInstruction}`,
    `- When finished, call \`ux_review_record\` with \`changeId: "${change.id}"\`, \`status\` ("passed" | "issues_found" | "healed"), \`summary\`, \`findings\` (categorized as \`confusion\`, \`inconsistency\`, \`bug\`, or \`clutter\`), \`videoUrl\`, and \`screenshots\`.`,
    review.autoHeal
      ? "- **Auto-heal is ON:** For every real UX issue, bug, visual inconsistency, or clutter finding you discover, fix it directly in the codebase, re-run checks, re-verify in the live preview, and record the final `healed` evaluation with updated captures."
      : "- **Auto-heal is OFF:** Do not edit code; report all findings clearly so the person can review and decide what to fix.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Validates and normalizes a UX review evaluation payload recorded by an agent or UI. */
export function normalizeUxEvaluation(existing, input = {}) {
  const VALID_STATUS = new Set([
    "queued",
    "running",
    "passed",
    "issues_found",
    "healing",
    "healed",
    "skipped",
  ]);
  const VALID_CATEGORY = new Set([
    "confusion",
    "inconsistency",
    "bug",
    "clutter",
  ]);
  const VALID_SEVERITY = new Set(["high", "medium", "low"]);

  const status = VALID_STATUS.has(input.status)
    ? input.status
    : (existing?.status ?? "passed");

  const findings = Array.isArray(input.findings)
    ? input.findings
        .filter((f) => f && typeof f === "object")
        .slice(0, 50)
        .map((f, idx) => ({
          id: text(f.id, 60) || `finding-${idx + 1}`,
          category: VALID_CATEGORY.has(f.category) ? f.category : "bug",
          severity: VALID_SEVERITY.has(f.severity) ? f.severity : "medium",
          title: text(f.title, 140) || "UX issue",
          detail: text(f.detail, 1_000),
          flowId: text(f.flowId, 80) || undefined,
          screen: text(f.screen, 120) || undefined,
          healed: Boolean(f.healed),
        }))
    : (existing?.findings ?? []);

  const screenshots = Array.isArray(input.screenshots)
    ? input.screenshots
        .filter((s) => s && typeof s === "object" && (s.url || s.pictureId))
        .slice(0, 30)
        .map((s, idx) => ({
          id: text(s.id, 60) || `shot-${idx + 1}`,
          label: text(s.label, 140) || `Step ${idx + 1}`,
          url: text(s.url, 500) || undefined,
          pictureId: text(s.pictureId, 100) || undefined,
          findingId: text(s.findingId, 60) || undefined,
        }))
    : (existing?.screenshots ?? []);

  return {
    ...(existing ?? {}),
    enabled: existing?.enabled ?? true,
    autoHeal: existing?.autoHeal ?? false,
    status,
    summary:
      input.summary !== undefined
        ? text(input.summary, 1_000)
        : (existing?.summary ?? ""),
    videoUrl:
      input.videoUrl !== undefined
        ? text(input.videoUrl, 500) || null
        : (existing?.videoUrl ?? null),
    screenshots,
    findings,
    healedRounds:
      input.healedRounds !== undefined
        ? Math.max(0, Math.floor(Number(input.healedRounds) || 0))
        : (existing?.healedRounds ?? 0),
    updatedAt: nowIso(),
  };
}
