/**
 * What a product manager may not change, whatever its plan says and whoever approved
 * it: signing people in, moving money, releasing the app, and the checks that would
 * catch its mistakes. HQ refuses the change before it leaves HQ, so this does not rest
 * on a model following its instructions.
 *
 * It goes by path, which catches code that lives where its name says. Such code in a
 * file with another name gets through here, and is for the reviewing agent and the
 * person who merges to see.
 */
const RULES = [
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
      /(^|\/)(\.github|\.circleci|\.husky|deploy(ment)?s?|releases?|infra(structure)?|terraform|k8s|helm|amplify|cloudformation|serverless)(\/|\.|$)|(^|\/)deploy-|(^|\/)(dockerfile|docker-compose|makefile|justfile|procfile|jenkinsfile|\.gitlab-ci|bitbucket-pipelines|buildspec|azure-pipelines|appspec)[^/]*$/i,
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

/* Never shown to a model, because what it reads goes to an outside company. */
const SECRET =
  /(^|\/)(\.env[^/]*|[^/]*\.env|\.dev\.vars[^/]*|[^/]*\.(pem|key|p12|pfx|keystore|jks|mobileprovision)|[^/]*\.(tfvars|tfstate)(\.[^/]*)?|id_(rsa|ed25519|ecdsa)[^/]*|\.?(git-)?credentials?(\.(json|ya?ml|ini|csv|txt))?|secrets?\.(json|ya?ml|toml|ini|txt|env)|\.?secrets?\/.+|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.htpasswd|service-?account[^/]*\.json|[^/]*firebase-adminsdk[^/]*\.json|google-services\.json|GoogleService-Info\.plist)$/i;
const SECRET_EXAMPLE = /[.-](example|sample|template)(\.[^/.]+)?$/i;
/* Keys by the way they begin, for one that lies in a file whose name says nothing. */
const KEY =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(sk-(ant|proj)-[\w-]{20,}|sk_live_\w{16,}|rk_live_\w{16,}|gh[pousr]_\w{30,}|github_pat_\w{30,}|xox[abprs]-[\w-]{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35})\b/;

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

/** What the settings page and the prompts say, in the same words. */
export const OFF_LIMITS_WORDS =
  "code that signs people in, moves money, releases the app or installs other code, and the checks themselves (existing tests, lint and build settings)";
