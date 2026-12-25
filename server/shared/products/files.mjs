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
 * settings of the agents people code with here, what Git runs on its own, what sets up a
 * shell, and how HQ tries a change. Nobody is asked before one of these runs: Claude Code
 * does it as soon as it starts, also when it is set to ask before each step.
 *
 * Where it is not plain from the name whose files they are:
 * - `.agents/plugins`: Goose, which starts every agent here, runs what these name before
 *   the first word, whichever agent it is.
 * - `.agents/skills/…/mcp.json`: Amp starts the program in it as soon as it finds the skill.
 *   It also takes one from the first lines of a `SKILL.md`, and that is left open: no path
 *   tells such a skill from all the others, and to ask about each would teach people to say
 *   yes without reading.
 * - `.github/…`: Copilot keeps hooks, settings, programs and extensions there.
 * - `mise` and `.tool-versions`: they set up the shell. A new folder of a project counts as
 *   trusted when the person trusted their own copy.
 * - `bin/hermit.hcl`: Hermit sets up the shell with it. It also puts `bin` before all other
 *   programs, so a new `bin/git` of a branch would be used in place of the real one. That is
 *   left open: a project has many files there, and most of them are programs people know.
 *
 * Left out is what runs only when somebody picks it, such as a recipe of Goose or a task of
 * an editor (`.vscode/tasks.json`, since HQ opens none). So is a script somewhere else that
 * one of these files calls, and a folder for Git's hooks (`core.hooksPath`) that is neither
 * of the two most projects have.
 *
 * At any depth, and also the name of the folder alone: it can be a link to another one, and
 * an ignored folder is only looked into when the rule goes for it. So `.config` is here for
 * mise, and each folder of a skill, which is a name without a dot. It goes by letters as a
 * Mac does, for which `.CURSOR` and `.curſor` are the folder `.cursor`. It has to be a rule
 * that Rust can read too, so without looking ahead or behind. It goes by path like the rest,
 * so what an agent or a tool of tomorrow reads is not known here until somebody adds it.
 */
export const RUNS_BY_ITSELF =
  /(^|\/)((\.(claude|codex|cursor|copilot|amp|pi|bolster|githooks|husky)|\.?mise)(\/|$)|\.agents(\/(plugins(\/|$)|skills((\/[^/.]+)*|\/(.*\/)?mcp\.json)$)|$)|\.github(\/((hooks|copilot|extensions)(\/|$)|(mcp|lsp)\.json$)|$)|(\.config|\.mcp\.json|\.?mise(\.[^/]+)?\.toml|\.miserc(\.[^/]+)?\.toml|\.tool-versions|\.envrc|bin\/hermit\.hcl)$)/iu;
