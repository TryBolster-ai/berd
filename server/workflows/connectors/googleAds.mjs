import crypto from "node:crypto";
import { WorkflowError } from "../errors.mjs";

export const GOOGLE_ADS_API = "https://googleads.googleapis.com/v26";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/adwords";
const PASS_SECONDS = 3600;

const part = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

/** What proves to Google that HQ has the key, without sending the key. */
function signedClaim({ client_email, private_key }, now = Date.now()) {
  const issued = Math.floor(now / 1000);
  const claim = `${part({ alg: "RS256", typ: "JWT" })}.${part({
    iss: client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: issued,
    exp: issued + PASS_SECONDS,
  })}`;
  return `${claim}.${crypto.sign("RSA-SHA256", Buffer.from(claim), private_key).toString("base64url")}`;
}

/**
 * Google Ads accounts, for Marketing. Like Meta's it is not in workflows.
 *
 * HQ signs in as a service account, which a company invites into its Google Ads like a
 * person. So there is no sign-in of somebody that ends, and no app that Google has to
 * review first. Google no longer asks for a developer token.
 */
export const googleAds = {
  id: "google-ads",
  name: "Google Ads",
  description:
    "Search, YouTube and other Google ads: what they cost and bring in, and pausing them from Marketing.",
  connection: {
    fields: [],
    secret: {
      label: "Service account key",
      help: "The whole JSON file from Google Cloud, in a project with the Google Ads API turned on. Then invite the service account's email in Google Ads, under Admin, Access and security.",
      required: true,
      /** Only what signing in needs is kept. The address in the file that the key
          should be sent to is not: a changed file could name any other. */
      read(typed) {
        let file;
        try {
          file = JSON.parse(typed);
          crypto.createPrivateKey(file.private_key);
        } catch {
          file = null;
        }
        if (file?.type !== "service_account" || !file.client_email)
          throw new WorkflowError(
            "That is not a service account key. Paste the whole JSON file from Google Cloud.",
          );
        return JSON.stringify({
          client_email: file.client_email,
          private_key: file.private_key,
        });
      },
    },
    vault: () => ({
      allowedDomains: ["googleads.googleapis.com"],
      injectMode: "bearer",
    }),
    /** It says 401 also to a service account that nobody invited yet. Its key is fine
        then, and putting in another one would not help. */
    refused: (body, status) =>
      status === 401 && !JSON.stringify(body ?? "").includes("NOT_ADS_USER"),
    /** Google does not take the key itself, but a pass that it gives for it. */
    pass: {
      host: new URL(TOKEN_URL).hostname,
      async get(key, request) {
        const assertion = signedClaim(JSON.parse(key));
        const { access_token, expires_in } = await request({
          method: "POST",
          url: TOKEN_URL,
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion,
          }).toString(),
        });
        return { secret: access_token, seconds: Number(expires_in) };
      },
      /** A key that was deleted or is somebody else's. */
      refused: (body) => body?.error === "invalid_grant",
    },
  },
  check: (request) =>
    request({
      method: "GET",
      url: `${GOOGLE_ADS_API}/customers:listAccessibleCustomers`,
    }),
  triggers: [],
  actions: [],
};
