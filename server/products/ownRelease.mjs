/* The names of the two workflows in this repo's .github/workflows. The second one releases
   HQ once the first has passed for the newest commit on main. */
export const TESTS = "CI";
export const RELEASE = "Deploy Bolster HQ to AWS";

/** The release waits until HQ answers with the new version, so soon after it this server has
    it. */
const SETTLED_MS = 10 * 60_000;

/** What is packed into the desktop app itself. The rest of HQ reaches an app that is
    installed already, with "Update available". */
const IN_THE_APP =
  /^(src-tauri|crates|distro)\/|^(acp-tools|node-runtime|goose-backend)\.lock\.json$/;

const check = (state, text, detail = "") => ({
  id: "release",
  text,
  detail,
  state,
});

/**
 * HQ's own release, for a change that people make to HQ inside HQ.
 *
 * Of any other product, what is on the live branch is what customers have. HQ itself is
 * tested and released only after a merge, which takes a while and can fail, so "live" there
 * means that this server runs a commit that holds the change. It used to be called live at
 * once, and whoever merged it looked for a change that was not there yet.
 *
 * Which repo and which commit this server is comes with its image (see the Dockerfile). A
 * server that was started in another way does not know, and treats HQ like any product.
 */
export function createOwnRelease(env = process.env) {
  const isHq = (repo) =>
    Boolean(env.HQ_REPO) && env.HQ_REPO.toLowerCase() === repo.toLowerCase();

  return {
    isHq,

    /** The commit that runs here, for HQ's own repo. null for every other one. */
    commitFor: (repo) => (isHq(repo) && env.HQ_COMMIT) || null,

    /** What a merged change waits for, as a check. */
    waiting: check("waiting", "Tests on main"),

    /** The same, read from GitHub. It goes by the newest commit on the branch and not by
        the change's own: only the newest is released, with everything before it, so its
        tests decide for both. Tests that are not waited for, such as those that need a
        Mac, are left out. So are those that somebody started by hand: HQ is not released
        after them, whatever they say.

        Everything that ends without this change here is said. A release that was cancelled,
        or that was taken back, used to look as if it were still on its way. */
    async progress(client, branch) {
      const runs = await client.runs(await client.head(branch));
      const tests = runs.find((r) => r.name === TESTS && r.event === "push");
      if (!tests?.done) return this.waiting;
      if (!tests.passed)
        return check(
          "problem",
          "Tests failed on main, so nobody gets it yet",
          tests.failed ? "" : "They did not run to the end",
        );
      // The newest one first. One that had nothing to release is no answer.
      const release = runs.find((r) => r.name === RELEASE && !r.leftOut);
      if (release?.done && !release.passed)
        return check(
          "problem",
          "The release did not go through, so nobody gets it yet",
        );
      if (
        release?.done &&
        Date.now() - Date.parse(release.endedAt) > SETTLED_MS
      )
        return check(
          "problem",
          "It was released, but HQ runs an older version",
        );
      return check("waiting", "Being released");
    },

    /** Says that people need a new installer for a change, or null. Not a refusal: only so
        that nobody waits for an update that never brings it. */
    installerCheck: (repo, files) =>
      isHq(repo) && files.some((f) => IN_THE_APP.test(f.filename))
        ? {
            id: "installer",
            text: "This changes the desktop app itself",
            detail:
              "People get it with a new installer, not with Update available",
            state: "unknown",
          }
        : null,
  };
}
