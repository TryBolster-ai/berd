import {
  callHqServer,
  closeExternalBrowser,
  isBeingTried,
  isMobilePlatform,
  isTauriRuntime,
  openExternalUrl,
  setStoredAuthToken,
} from "./bridge";

const ASK_EVERY_MS = 1_500;
/** As long as the server keeps it. */
const GIVE_UP_MS = 10 * 60_000;

interface Answer {
  status: "pending" | "complete" | "error" | "expired";
  token?: string;
  user?: { id: string; name: string };
  error?: string;
}

/**
 * Signs in to the desktop app with Google, in the person's own browser. Google does
 * not allow it inside an app.
 *
 * The browser cannot hand the session to the app, so the app asks the server until
 * the person has agreed there. Resolves with who signed in, or with null after
 * `signal`; throws in words that can be shown when it failed.
 */
export async function signInFromDesktop(
  signal: AbortSignal,
  serverUrl?: string,
) {
  // In a browser or HQ's embedded preview webview, calling `window.open` after an
  // async request is blocked by WebKit's popup blocker. Open a blank tab synchronously
  // inside the click gesture and navigate it once `authUrl` arrives. Native desktop
  // (Tauri) and mobile (Capacitor) open the system browser directly via openExternalUrl.
  const popup =
    !isTauriRuntime() && !isMobilePlatform() && typeof window !== "undefined"
      ? window.open("", "_blank")
      : null;
  let authUrl: string;
  let pollId: string;
  try {
    ({ authUrl, pollId } = await callHqServer<{
      authUrl: string;
      pollId: string;
    }>(
      "GET",
      "/api/v1/auth/google/start?mode=desktop&format=json",
      undefined,
      serverUrl,
    ));
  } catch (error) {
    popup?.close();
    throw error;
  }
  if (popup && !popup.closed) {
    // Inside HQ's Preview WKWebView, navigating directly to Google's /o/oauth2/v2/auth
    // lets WebKit follow the 302 redirect and bind the session cookie before HQ can hand
    // the URL to the user's real browser (where passkeys work). Routing through a same-origin
    // query param lets HQ intercept the untouched stateless OAuth URL before WebKit hits Google.
    popup.location.href =
      isBeingTried() && typeof window !== "undefined"
        ? `${window.location.origin}/?hq_open_external=${encodeURIComponent(authUrl)}`
        : authUrl;
  } else {
    await openExternalUrl(authUrl);
  }
  const until = Date.now() + GIVE_UP_MS;
  while (Date.now() < until) {
    await new Promise((done) => setTimeout(done, ASK_EVERY_MS));
    if (signal.aborted) return null;
    const { status, token, user, error } = await callHqServer<Answer>(
      "GET",
      `/api/v1/auth/google/poll?pollId=${encodeURIComponent(pollId)}`,
      undefined,
      serverUrl,
      // A moment without a connection is no reason to start over.
    ).catch((): Answer => ({ status: "pending" }));
    if (status === "complete" && token && user) {
      setStoredAuthToken(token);
      void closeExternalBrowser();
      return user;
    }
    if (status === "error" || status === "expired")
      throw new Error(error ?? "Signing in took too long. Try again.");
  }
  throw new Error("Signing in took too long. Try again.");
}
