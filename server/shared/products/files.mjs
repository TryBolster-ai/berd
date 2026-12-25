/* What the path of a file, or the way a line begins, says about it. HQ's server goes by
   this when it reads a change on GitHub. The app goes by it on somebody's computer, before
   anything leaves it or runs there. It used to stand on both sides, held together only by a
   test that compared the two. */

/** Files that mostly hold passwords or keys. Never shown to a model, because what it reads
    goes to an outside company. */
export const SECRET =
  /(^|\/)(\.env[^/]*|[^/]*\.env|\.dev\.vars[^/]*|[^/]*\.(pem|key|p12|pfx|keystore|jks|mobileprovision)|[^/]*\.(tfvars|tfstate)(\.[^/]*)?|id_(rsa|ed25519|ecdsa)[^/]*|\.?(git-)?credentials?(\.(json|ya?ml|ini|csv|txt))?|secrets?\.(json|ya?ml|toml|ini|txt|env)|\.?secrets?\/.+|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.htpasswd|service-?account[^/]*\.json|[^/]*firebase-adminsdk[^/]*\.json|google-services\.json|GoogleService-Info\.plist)$/i;
/** The ones among them that only show how such a file looks. */
export const SECRET_EXAMPLE = /[.-](example|sample|template)(\.[^/.]+)?$/i;

/** Keys by the way they begin, for one that lies in a file whose name says nothing. */
export const KEY =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(sk-(ant|proj)-[\w-]{20,}|sk_live_\w{16,}|rk_live_\w{16,}|gh[pousr]_\w{30,}|github_pat_\w{30,}|xox[abprs]-[\w-]{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35})\b/;

/**
 * Files whose commands run by themselves on the computer of whoever opens the folder: the
 * settings of the agents people code with here (Copilot keeps its hooks with GitHub's own
 * files), what Git runs on its own, what sets up a shell, and how HQ tries a change. Nobody
 * is asked before one of these runs: Claude Code does it as soon as it starts, also when it
 * is set to ask before each step.
 *
 * At any depth, and also the name alone, because a folder can be a link to another one. It
 * goes by path like the rest, so what an agent or a tool of tomorrow reads is not known
 * here until somebody adds it.
 */
export const RUNS_BY_ITSELF =
  /(^|\/)(\.(claude|codex|cursor|amp|pi|bolster|githooks|husky)(\/|$)|\.github(\/hooks(\/|$)|$)|(\.mcp\.json|\.?mise(\.[^/]+)?\.toml|\.envrc)$)/i;
