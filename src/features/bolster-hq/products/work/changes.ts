import { CODED_BY_PEOPLE } from "@hq-shared/products/changes.mjs";
import { agentName } from "../code/agents";
import { NOT_MEASURED, VERDICT } from "../health/words";
import { day, plural } from "../parts";
import type { Bug, Change, Product, ProductDetail, Release } from "../types";
import { openProduct } from "../useProducts";

/* What the screens work out from a product's changes. Nothing here asks the server. */

export const openChange = (change: Change) =>
  openProduct(change.productId, { tab: "work", changeId: change.id });

export const repoOf = (change: Change, { repos }: Product) =>
  repos.find((r) => r.repo === change.repo);

/** Whether this person may merge it here. The server decides the same: not in a repo that
    was set to "may not be changed" since, where the button used to stay and work. An older
    server names no version that was checked, and cannot merge. "Merge on GitHub" is not
    HQ's to give or take, so it does not go by this. */
export const mayMerge = (change: Change, product: Product) =>
  product.mayDecide &&
  change.sha !== null &&
  repoOf(change, product)?.access === "change";

/** Built or sent, with only GitHub's tests still to come. The server's rule has the same
    name. */
const waitsForTests = ({ status, sha, checks }: Change) =>
  status === "building" &&
  sha !== null &&
  checks.some((c) => c.id === "tests" && c.state === "waiting");

/** Why nobody can take a change to their own computer at the moment, or null. The server
    decides it (`mayCode` in server/products/work.mjs) and says it too, but nobody should
    have to press a button to find out. So where this gives a reason, no such button
    shows. */
export function whyNotCoded(change: Change): string | null {
  switch (change.status) {
    case "planning":
      return "The product manager is writing its plan. Wait for that first.";
    case "queued":
      return "The product manager builds it soon. Stop it first to do it yourself.";
    case "building":
      return waitsForTests(change)
        ? null
        : "The product manager is building it. Stop it first to do it yourself.";
    case "merged":
    case "live":
      return "It is merged already. Start a new one for what comes after it.";
    case "dropped":
      return "It was dropped. Start a new one if it is wanted after all.";
    default:
      return null;
  }
}

/** What a change may spend from the press of a button until it stops and asks. */
export const limitOf = ({ settings }: Product, { deep }: Change) =>
  deep ? settings.deepLimitUsd : settings.changeLimitUsd;

/** Why the next step of a change cannot begin now, or null. Only what changes code waits
    while work is paused: a change without a plan is planned next, and that goes on. */
export function pausedBecause(
  { plan }: Change,
  product: Product,
  allPaused: boolean,
): string | null {
  if (!plan) return null;
  if (allPaused)
    return "Everything is paused. An admin can press Go on under All products.";
  return product.paused
    ? "This product is paused. Press Go on at the top to build again."
    : null;
}

/** The mock-up's place on the canvas. Empty when the mock-up is gone, because there is
    then nothing to open. */
export const seriesOf = (detail: ProductDetail, mockupId: string | null) =>
  detail.mockups.find((m) => m.id === mockupId || m.seriesId === mockupId)
    ?.seriesId;

/** Who coded a change on their own computer and with what, or null when HQ's agent
    builds it. */
export const codedBy = (
  { coder }: Change,
  nameOf: (id: string | null) => string,
) =>
  coder &&
  `Coded by ${nameOf(coder.personId)} with ${agentName(coder.harness)}`;

/** Where a change came from and who codes it. Somebody who codes what they wanted
    themselves is named once. */
export function storyOf(
  change: Change,
  detail: ProductDetail,
  nameOf: (id: string | null) => string,
): string[] {
  const coded = codedBy(change, nameOf);
  const own =
    change.origin === "person" && change.askedBy === change.coder?.personId;
  return [
    ...(coded && own ? [] : [comesFrom(change, detail, nameOf)]),
    ...(coded ? [coded] : []),
  ];
}

/** What people code themselves and nobody has yet, the newest first. One that is merged
    stays until it is released where the server can see that, which it can for HQ itself.
    Of any other product a merged change is no longer the work of whoever coded it. */
export const codedByPeople = (changes: Change[]) =>
  changes
    .filter(
      ({ coder, status, checks }) =>
        coder &&
        (CODED_BY_PEOPLE.includes(status) ||
          (status === "merged" && checks.some((c) => c.id === "release"))),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** Whether everything that was checked is fine. A change that nothing was checked of did not
    pass, and the server asks for a second yes before it merges one of those. */
export const passedChecks = ({ checks }: Change) =>
  checks.length > 0 && checks.every(({ state }) => state === "ok");

/** Where a change came from, in a few words: "Asked for by …", "Its own idea" or the
    bug behind it and how far that bug reaches. */
function comesFrom(
  change: Change,
  detail: ProductDetail,
  nameOf: (id: string | null) => string,
): string {
  if (change.kind === "count") return "Only adds counting";
  if (change.kind === "undo") return "Undoes an earlier change";
  if (change.origin === "idea") return "Its own idea";
  if (change.origin === "person")
    return change.askedBy
      ? `Asked for by ${nameOf(change.askedBy)}`
      : "Asked for";
  const bug = detail.bugs.find((b) => b.id === change.bugId);
  return ["Bug", ...(bug ? bugFacts(bug) : [])].join(" · ");
}

/** What tells one bug from another at a glance. A bug that names no company says
    nothing about companies, because nobody knows how many it reached. */
export const bugFacts = (bug: Bug) => [
  ...(bug.stopsWork ? ["stops people working"] : []),
  ...(bug.companies.length
    ? [plural(bug.companies.length, "company", "companies")]
    : []),
  ...(bug.nextOnly ? ["next version only"] : []),
  bug.fixBy ? `fix by ${day(bug.fixBy)}` : `since ${day(bug.reportedAt)}`,
];

/** Why a change that was approved, or is to be planned, has not started, so that nobody
    wonders whether the button was pressed at all. Only reasons HQ can see are named. */
export function waitsFor(
  change: Change,
  { product, changes }: ProductDetail,
  allPaused: boolean,
): string {
  if (change.status === "planning") {
    const now = changes.find((c) => c.status === "planning" && c.steps.length);
    return now
      ? `It waits for “${now.title}”, because it plans one thing at a time`
      : "It starts soon";
  }
  if (product.paused || allPaused) return "It waits because work is paused";
  // What a person sent only waits for its tests. HQ builds nothing for it meanwhile, so
  // nothing has to wait for it.
  const now = changes.find(
    (c) => c.status === "building" && !(c.coder && waitsForTests(c)),
  );
  if (now)
    return `It waits for “${now.title}”, because it builds one thing at a time`;
  const before = inLine(changes).indexOf(change);
  return before > 0
    ? `${plural(before, "change")} before it, because it builds one thing at a time`
    : "It starts soon";
}

const FIRST_TO_LAST: Change["kind"][] = ["undo", "count", "fix", "change"];

/** Approved changes in the order they will be built. The server picks them this way too
    (`claim` in server/products/work.mjs), so the numbers under Work have to follow it. */
export const inLine = (changes: Change[]) =>
  changes
    .filter((c) => c.status === "queued")
    .sort(
      (a, b) =>
        FIRST_TO_LAST.indexOf(a.kind) - FIRST_TO_LAST.indexOf(b.kind) ||
        a.createdAt.localeCompare(b.createdAt),
    );

/* A release does not say which changes were in it, so they are matched on the pull
   request's number or its whole title in the same repository. Part of a title is not
   enough, because undoing a change names that change too. A pull request renamed on
   GitHub without its number shows as a release of its own. */
const holds = (release: Release, change: Change) =>
  release.repo === change.repo &&
  [release.title, ...release.titles].some(
    (title) =>
      title.replace(/\s*\(#\d+\)$/, "") === change.title ||
      (change.prNumber !== null &&
        new RegExp(`#${change.prNumber}\\b`).test(title)),
  );

/** Whether a change helped, once customers have it. Without a count nobody can know, and
    it says so instead of guessing. */
export function didItWork(change: Change, releases: Release[]): string {
  if (change.status === "merged") return "Not with customers yet";
  if (change.status !== "live") return "";
  const release = releases.find((r) => holds(r, change));
  return release ? VERDICT[release.verdict].name : NOT_MEASURED;
}

export type HistoryFilter = "all" | "live" | "dropped";

export interface HistoryLine {
  id: string;
  at: string;
  title: string;
  happened:
    | "Changed"
    | "Fixed"
    | "Undone"
    | "Counting"
    | "Released"
    | "Dropped";
  why: string;
  worked: string;
  /** null for a release that no change here led to. */
  change: Change | null;
  filter: Exclude<HistoryFilter, "all"> | null;
  /** What the search looks through. */
  words: string;
}

const HAPPENED = {
  change: "Changed",
  fix: "Fixed",
  undo: "Undone",
  count: "Counting",
} as const;

function lineOfChange(change: Change, releases: Release[]): HistoryLine {
  const dropped = change.status === "dropped";
  const why = dropped
    ? change.note || "No reason was given"
    : change.plan?.why || change.problem;
  return {
    id: change.id,
    at: dropped
      ? change.updatedAt
      : (change.liveAt ?? change.mergedAt ?? change.updatedAt),
    title: change.title,
    happened: dropped ? "Dropped" : HAPPENED[change.kind],
    why,
    worked: didItWork(change, releases),
    change,
    filter: dropped ? "dropped" : change.status === "live" ? "live" : null,
    words: `${change.title} ${why} ${change.plan?.what ?? change.solution}`,
  };
}

/** How many titles of a release are named. The search finds the others. */
const NAMED = 3;

function lineOfRelease(release: Release): HistoryLine {
  // A release of many changes is only called "12 changes", so some of them are named.
  const inside = release.titles.filter((title) => title !== release.title);
  return {
    id: release.id,
    at: release.at,
    title: release.title,
    happened: "Released",
    why: [
      ...inside.slice(0, NAMED),
      ...(inside.length > NAMED ? ["and more"] : []),
    ].join(" · "),
    worked: VERDICT[release.verdict].name,
    change: null,
    filter: "live",
    words: [release.title, ...inside].join(" "),
  };
}

/** Everything that was finished, dropped or released, newest first. Releases made
    outside HQ are in it too, because they explain a jump in the numbers just as well. */
export function historyOf({ changes, releases }: ProductDetail): HistoryLine[] {
  const finished = changes.filter(
    (c) => c.status === "merged" || c.status === "live",
  );
  return [
    ...[...finished, ...changes.filter((c) => c.status === "dropped")].map(
      (change) => lineOfChange(change, releases),
    ),
    ...releases
      .filter((release) => !finished.some((change) => holds(release, change)))
      .map(lineOfRelease),
  ].sort((a, b) => b.at.localeCompare(a.at));
}
