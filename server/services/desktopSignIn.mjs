import crypto from "node:crypto";

/* Signing in to the desktop app with the person's own browser. The app cannot be
   sent back to like a web page, so it asks here until the browser is done.

   Whoever starts this gets the session, and may have sent the Google link to
   someone else. The session is therefore only handed over once the person at the
   browser has said that the app on their own computer asked for it. It used to be
   handed over as soon as Google was done. */

const GOOD_FOR_MS = 10 * 60 * 1000;
const secret = () => crypto.randomBytes(24).toString("base64url");

export function createDesktopSignIns({ now = Date.now } = {}) {
  /** By the id that the app asks with. */
  const waiting = new Map();

  function prune() {
    for (const [id, { since }] of waiting)
      if (now() - since > GOOD_FOR_MS) waiting.delete(id);
  }

  return {
    /** The app starts. Returns the id to ask with, which only the app gets. */
    start() {
      prune();
      const pollId = secret();
      waiting.set(pollId, { since: now() });
      return pollId;
    },
    /** Google is done. Returns what the browser's page answers with. */
    ask(pollId, session) {
      prune();
      const entry = waiting.get(pollId);
      if (!entry) return null;
      entry.session = session;
      entry.answer = secret();
      return entry.answer;
    },
    /** It cannot go on. The app is told why. */
    fail(pollId, error) {
      const entry = waiting.get(pollId);
      if (entry) waiting.set(pollId, { since: entry.since, error });
    },
    /** The person's answer. Returns who is signed in, or null when it came too
        late, twice, or was no. */
    answer(answer, allowed) {
      prune();
      const [pollId, entry] =
        [...waiting].find(([, e]) => answer && e.answer === answer) ?? [];
      if (!entry) return null;
      entry.answer = null;
      if (!allowed) {
        this.fail(pollId, "Sign-in was cancelled in the browser");
        return null;
      }
      entry.allowed = true;
      return entry.session.user;
    },
    /** What the app is told. A session is handed over once. */
    poll(pollId) {
      prune();
      const entry = waiting.get(pollId);
      if (!entry) return { status: "expired" };
      if (entry.error) {
        waiting.delete(pollId);
        return { status: "error", error: entry.error };
      }
      if (!entry.allowed) return { status: "pending" };
      waiting.delete(pollId);
      const { token, user } = entry.session;
      return { status: "complete", token, user };
    },
  };
}

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (title, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#131213;color:#f4f3f4;font:14px/1.5 system-ui,sans-serif}
main{background:#1c1a1b;border:1px solid #443f41;border-radius:12px;padding:32px;max-width:400px}
h1{font-size:18px;font-weight:500;margin:0 0 8px}
p{margin:0;color:#a8a1a4}
form{display:flex;gap:8px;margin-top:20px}
button{border:0;border-radius:6px;padding:8px 14px;font:inherit;font-weight:500;background:#353133;color:#f4f3f4;cursor:pointer}
button[value=yes]{background:#fbff00;color:#1c1a1b}
</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`;

/** Asks the person whether the app on their computer is the one signing in. */
export const askPage = (answer, user) =>
  page(
    "Sign in to the Bolster HQ app?",
    `<p>The app will be signed in as ${escapeHtml(user.email || user.name)}. Only continue if you just chose to sign in from the app on this computer. If someone sent you a link to this page, cancel.</p>
<form method="post" action="/api/v1/auth/google/desktop">
<input type="hidden" name="answer" value="${escapeHtml(answer)}">
<button name="allow" value="yes">Sign in</button>
<button name="allow" value="no">Cancel</button></form>`,
  );

export const donePage = (user) =>
  user
    ? page(
        "You are signed in",
        "<p>Close this tab and go back to the Bolster HQ app.</p>",
      )
    : page(
        "The app was not signed in",
        "<p>Start again from the Bolster HQ app if you want to sign in.</p>",
      );
