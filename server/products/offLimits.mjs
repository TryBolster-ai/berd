import {
  KEY,
  RUNS_BY_ITSELF,
  SECRET,
  SECRET_EXAMPLE,
} from "../shared/products/files.mjs";

/**
 * What a product manager may not change, whatever its plan says and whoever approved
 * it: signing people in, moving money, releasing the app, what runs by itself on people's
 * computers, and the checks that would catch its mistakes. HQ refuses the change before it
 * leaves HQ, so this does not rest on a model following its instructions.
 *
 * It goes by path, which catches code that lives where its name says. Such code in a
 * file with another name gets through here, and is for the reviewing agent and the
 * person who merges to see.
 */
const RULES = [
  {
    // The agent that would write it reads what customers report, and whoever goes on with
    // the change on their own computer would run it without a question.
    why: "It runs by itself on people's computers",
    paths: RUNS_BY_ITSELF,
  },
  {
    why: "It signs people in",
    paths:
      /(^|[/.-])(auth|authn|authz|authentication|login|sign-?in|sign-?up|sso|oauth\d?|passwords?|permissions?)([/.-]|$)|(^|\/)sessions?[/.]/i,
  },
  {
    why: "It moves money",
    paths:
      /(^|[/.-])(payments?|billing|stripe|checkout|payouts?|refunds?)([/.-]|$)|(^|\/)(subscriptions?|wallets?)[/.]/i,
  },
  {
    why: "It releases the app",
    paths:
      /(^|\/)(\.github|\.circleci|deploy(ment)?s?|releases?|infra(structure)?|terraform|k8s|helm|amplify|cloudformation|serverless)(\/|\.|$)|(^|\/)deploy-|(^|\/)(dockerfile|docker-compose|makefile|justfile|procfile|jenkinsfile|\.gitlab-ci|bitbucket-pipelines|buildspec|azure-pipelines|appspec)[^/]*$/i,
  },
  {
    why: "It decides which other code is installed",
    paths:
      /(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|pnpm-(lock|workspace)\.yaml|\.pnpmfile\.c?js|yarn\.lock|bun\.lockb?|\.npmrc|\.yarnrc[^/]*|patches\/.+|requirements[^/]*\.txt|poetry\.lock|pyproject\.toml|pipfile[^/]*|cargo\.(toml|lock)|go\.(mod|sum)|gemfile[^/]*|composer\.(json|lock)|podfile[^/]*|(build|settings)\.gradle[^/]*|libs\.versions\.toml|package\.(swift|resolved))$/i,
  },
  {
    why: "It is one of the checks",
    paths:
      /(^|\/)(\.?eslint[^/]*|\.?prettier[^/]*|biome\.jsonc?|\.?stylelint[^/]*|jest\.[^/]*|vitest\.[^/]*|(setup-?tests?|test-?setup)\.[^/]*|vite\.config[^/]*|playwright\.config[^/]*|cypress\.config[^/]*|tsconfig[^/]*|lefthook\.ya?ml|sonar[^/]*|codecov\.ya?ml|CODEOWNERS)$/i,
  },
];
const TEST =
  /(^|\/)(__tests__|__mocks__|__snapshots__|tests?|specs?|e2e|cypress)\/|\.(test|spec|cy|snap)(\.|$)/i;

export const isSecret = (path) =>
  SECRET.test(path) && !SECRET_EXAMPLE.test(path);

/** Whether a password or key lies open in a file. It then stays shut as a whole. */
export const holdsKey = (content) => KEY.test(content);

/**
 * Why a file may not be changed, or null. New tests are welcome, but one that exists
 * may not be changed: a change that breaks a test would otherwise "fix" it by editing
 * the test.
 */
export function offLimits(path, { isNew }) {
  if (path.startsWith("/") || path.split("/").includes(".."))
    return "It is outside the repo";
  if (isSecret(path)) return "It holds passwords or keys";
  // "StripeCheckout.tsx" is the words stripe and checkout.
  const inWords = path.replace(/([a-z\d])([A-Z])/g, "$1-$2");
  const rule = RULES.find(
    ({ paths }) => paths.test(path) || paths.test(inWords),
  );
  if (rule) return rule.why;
  if (!isNew && TEST.test(path)) return "It is one of the checks";
  return null;
}

/** Files named in a check. More than these, and nobody reads the list. */
const MOST_NAMED = 20;
/** GitHub compares so many files and leaves the rest out without a word. */
const MOST_COMPARED = 300;

/**
 * The same rules for what a person changed themselves, as a check for whoever merges, or
 * null. Never a refusal: they stop HQ's agents, which nobody watches, and a person may well
 * have to change how people sign in. But then somebody should look at it closely.
 *
 * `files` are changed files as GitHub compares them.
 */
export function lookClosely(files) {
  const found = files.flatMap((f) => {
    const isNew = f.status === "added";
    const why =
      offLimits(f.filename, { isNew }) ??
      // Moved away from where it was off limits.
      (f.previous_filename && offLimits(f.previous_filename, { isNew: false }));
    return why ? [`${f.filename}. ${why}`] : [];
  });
  const lines = found.slice(0, MOST_NAMED);
  if (found.length > MOST_NAMED)
    lines.push(`And ${found.length - MOST_NAMED} more`);
  if (files.length >= MOST_COMPARED)
    lines.push("It changes more files than GitHub shows at once");
  return lines.length
    ? {
        id: "limits",
        text: "Look at these files closely",
        detail: lines.join("\n"),
        state: "unknown",
      }
    : null;
}

/** The first file in which a change adds a key, or null. A key that was there before is
    not this change's doing. What GitHub shows no lines of, such as pictures and very large
    files, is not looked through. */
export const addsKey = (files) =>
  files.find((f) =>
    f.patch?.split("\n").some((line) => line.startsWith("+") && holdsKey(line)),
  )?.filename ?? null;

/** What the settings page and the prompts say, in the same words. */
export const OFF_LIMITS_WORDS =
  "code that signs people in, moves money, releases the app, installs other code or runs by itself on people's computers, and the checks themselves (existing tests, lint and build settings)";
