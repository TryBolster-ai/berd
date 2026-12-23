import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faAppStoreIos,
  faAtlassian,
  faAws,
  faBitbucket,
  faClaude,
  faCloudflare,
  faConfluence,
  faDigitalOcean,
  faDiscord,
  faDocker,
  faDropbox,
  faFigma,
  faGithub,
  faGitlab,
  faGoogle,
  faGoogleDrive,
  faGooglePlay,
  faHouzz,
  faHubspot,
  faIntercom,
  faJira,
  faMailchimp,
  faMeta,
  faMicrosoft,
  faNotion,
  faNpm,
  faOpenai,
  faSalesforce,
  faSketch,
  faSlack,
  faStackOverflow,
  faStripe,
  faTrello,
  faWebflow,
  faWhatsapp,
  faYelp,
} from "@fortawesome/free-brands-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

const LOGOS: Record<string, IconDefinition> = {
  "app-store-connect": faAppStoreIos,
  aws: faAws,
  azure: faMicrosoft,
  "azure-devops": faMicrosoft,
  bitbucket: faBitbucket,
  chatgpt: faOpenai,
  claude: faClaude,
  "claude-console": faClaude,
  cloudflare: faCloudflare,
  confluence: faConfluence,
  digitalocean: faDigitalOcean,
  discord: faDiscord,
  "docker-hub": faDocker,
  dropbox: faDropbox,
  figma: faFigma,
  github: faGithub,
  "github-copilot": faGithub,
  gitlab: faGitlab,
  "google-admin": faGoogle,
  "google-ads": faGoogle,
  "google-analytics": faGoogle,
  "google-business": faGoogle,
  "google-cloud": faGoogle,
  "google-drive": faGoogleDrive,
  "google-play-console": faGooglePlay,
  "houzz-pro": faHouzz,
  hubspot: faHubspot,
  intercom: faIntercom,
  jira: faJira,
  mailchimp: faMailchimp,
  "meta-business": faMeta,
  "microsoft-teams": faMicrosoft,
  muse: faMeta,
  notion: faNotion,
  npm: faNpm,
  "openai-platform": faOpenai,
  "outlook-calendar": faMicrosoft,
  "outlook-mail": faMicrosoft,
  salesforce: faSalesforce,
  sketch: faSketch,
  slack: faSlack,
  "stack-overflow": faStackOverflow,
  statuspage: faAtlassian,
  stripe: faStripe,
  trello: faTrello,
  webflow: faWebflow,
  whatsapp: faWhatsapp,
  "yelp-biz": faYelp,
};

function lettersOf(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .trim()
    .split(/\s+/);
  return (
    words.length > 1 ? `${words[0][0]}${words[1][0]}` : words[0].slice(0, 2)
  ).toUpperCase();
}

/* An app's logo, or its initials when HQ has no logo for it. Logos are never
   fetched, because asking a logo service would tell it which tools the company
   uses. */
export function AppLogo({
  appId,
  name,
  size = 40,
}: {
  appId?: string;
  name: string;
  size?: number;
}) {
  const logo = appId ? LOGOS[appId] : undefined;
  return (
    <span
      aria-hidden="true"
      className="shrink-0 inline-flex items-center justify-center rounded-(--b-radius) font-medium"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
        background: "var(--b-cement-200)",
        color: "var(--b-pitch)",
      }}
    >
      {logo ? (
        <FontAwesomeIcon icon={logo} style={{ fontSize: size * 0.55 }} />
      ) : (
        lettersOf(name)
      )}
    </span>
  );
}
