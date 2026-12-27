import crypto from "node:crypto";
import { ensureAdmin } from "../auth/permissions.mjs";
import { COLLECTIONS, fromRow } from "../workspace/collections.mjs";
import { isUnusedPersonId } from "../workspace/personIds.mjs";
import { createDesktopSignIns } from "./desktopSignIn.mjs";
import { VAULT_OWNERS } from "./vaultService.mjs";

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT =
  "https://openidconnect.googleapis.com/v1/userinfo";
const GOOGLE_TOKENINFO_ENDPOINT = "https://oauth2.googleapis.com/tokeninfo";

const DEFAULT_ALLOWED_DOMAINS = ["bolsterbuilt.com"];
const CLIENT_SECRET_VAULT_HANDLE = `vault://${VAULT_OWNERS.googleSignIn}`;
const STATE_TTL_MS = 10 * 60 * 1000;

export function buildDefaultCompanyAgents(ownerIds = []) {
  const members = Array.from(new Set(ownerIds.filter(Boolean)));
  return [
    {
      id: "coder",
      handle: "@coder",
      name: "Engineering",
      harness: "oi-kit (Goose)",
      private: false,
      memberIds: members,
      status: "idle",
      unread: false,
      task: "Ready for PRs, refactors & architecture",
      x: 300,
      y: 120,
    },
    {
      id: "security",
      handle: "@security",
      name: "Security",
      harness: "oi-kit (Goose)",
      private: false,
      memberIds: members,
      status: "idle",
      unread: false,
      task: "Ready for IAM, RBAC & secret audits",
      x: 300,
      y: 270,
    },
    {
      id: "designer",
      handle: "@designer",
      name: "Design",
      harness: "Onlook",
      private: false,
      memberIds: members,
      status: "idle",
      unread: false,
      task: "Ready for UI specs & brand frames",
      x: 520,
      y: 120,
    },
    {
      id: "marketing",
      handle: "@marketing",
      name: "Marketing",
      harness: "Ad Studio",
      private: false,
      memberIds: members,
      status: "idle",
      unread: false,
      task: "Ready for campaigns & ad creative",
      x: 740,
      y: 120,
    },
    {
      id: "ads-optimizer",
      handle: "@ads-optimizer",
      name: "Ads Optimizer",
      harness: "Ad Studio",
      private: false,
      memberIds: members,
      status: "idle",
      unread: false,
      task: "Ready for conversion & ROAS optimization",
      x: 740,
      y: 270,
    },
    {
      id: "ceo",
      handle: "@ceo",
      name: "CEO Brief",
      harness: "oi-kit (Goose)",
      private: false,
      memberIds: members,
      status: "idle",
      unread: false,
      task: "Ready for strategy & executive briefs",
      x: 300,
      y: 430,
    },
    {
      id: "coo",
      handle: "@coo",
      name: "COO Ops",
      harness: "oi-kit (Goose)",
      private: false,
      memberIds: members,
      status: "idle",
      unread: false,
      task: "Ready for ops, projects & coordination",
      x: 460,
      y: 430,
    },
    {
      id: "finance",
      handle: "@finance",
      name: "Finance",
      harness: "oi-kit (Goose)",
      private: true,
      memberIds: members,
      status: "idle",
      unread: false,
      task: "Restricted finance, runway & billing",
      x: 640,
      y: 430,
    },
    {
      id: "hr",
      handle: "@hr",
      name: "HR & People",
      harness: "oi-kit (Goose)",
      private: true,
      memberIds: members,
      status: "idle",
      unread: false,
      task: "Restricted hiring, reviews & people ops",
      x: 800,
      y: 430,
    },
  ];
}

export async function ensureWorkspaceDefaults(db, ownerId) {
  const existingAgents = await db.queryAll("SELECT id FROM agents");
  if (existingAgents.length === 0) {
    const allUsers = await db.queryAll("SELECT id FROM users");
    const ids =
      allUsers.length > 0
        ? allUsers.map((u) => u.id)
        : [ownerId].filter(Boolean);
    const firstOwner = ids[0] ? [ids[0]] : [];
    for (const a of buildDefaultCompanyAgents(ids)) {
      const mIds = a.private ? firstOwner : ids;
      await db.exec(
        `INSERT INTO agents (id, handle, name, harness, is_private, member_ids_json, status, unread, task, pos_x, pos_y)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
        [
          a.id,
          a.handle,
          a.name,
          a.harness,
          a.private ? 1 : 0,
          JSON.stringify(mIds),
          a.status,
          0,
          a.task,
          a.x,
          a.y,
        ],
      );
    }
  }
  const existingRepos = await db.queryAll("SELECT id FROM repositories");
  if (existingRepos.length === 0) {
    const allUsers = await db.queryAll("SELECT id FROM users");
    const ids =
      allUsers.length > 0
        ? allUsers.map((u) => u.id)
        : [ownerId].filter(Boolean);
    await db.exec(
      `INSERT INTO repositories (id, name, vcs_id, role, branch, access, agents, is_brain, is_private, s3_prefix, member_ids_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`,
      [
        "repo-brain-pub",
        "company-brain-public",
        "vcs-gh",
        "Federated Company Brain (Public)",
        "main",
        "All employees",
        "@coder, @designer, @marketing, @ceo, @coo",
        1,
        0,
        "brain/public/",
        JSON.stringify(ids),
      ],
    );
  }
}

function base64Url(buf) {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function normalizeDomains(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw || "")
        .split(/[,\s]+/)
        .filter(Boolean);
  const cleaned = list
    .map((d) => String(d).trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
  return cleaned.length > 0
    ? Array.from(new Set(cleaned))
    : [...DEFAULT_ALLOWED_DOMAINS];
}

function extractEmailDomain(email) {
  const clean = String(email || "")
    .trim()
    .toLowerCase();
  const at = clean.lastIndexOf("@");
  if (at < 1) return "";
  return clean.slice(at + 1);
}

/* HQ's own window in the desktop app, and pages on this computer. */
const LOCAL_PAGE =
  /^(tauri:\/\/localhost|https?:\/\/(tauri\.localhost|localhost|127\.0\.0\.1)(:\d+)?)$/;

/**
 * Where to go after signing in: HQ itself, or the desktop app. The address then
 * carries a session, so any other site named in the link is ignored. It used to be
 * followed, and a link on HQ's own address could hand someone's account away.
 *
 * HQ itself is where Google sends people back to, since only its owner can register
 * that. The address of the request is no proof: whoever makes a link can claim any.
 */
function returnAddress(asked, redirectUri) {
  const origin = String(asked ?? "")
    .trim()
    .replace(/\/+$/, "");
  return LOCAL_PAGE.test(origin) ? origin : new URL(redirectUri).origin;
}

/**
 * Production Google Workspace OAuth 2.0 + OIDC SSO Service.
 *
 * - Restricts sign-in to configured allowed Workspace domains (default: bolsterbuilt.com).
 * - Uses PKCE (S256) + single-use expiring CSRF `state`.
 * - Stores Client Secret encrypted inside Bolster HQ's AES-256-GCM Zero-Context Vault.
 * - Matches existing users by email or Just-In-Time (JIT) provisions them into SQL
 *   with automatic public channel/agent/brain membership and a Bearer auth session.
 */
export class GoogleSsoService {
  constructor({ db, vault, broadcastEvent, fetchImpl }) {
    this.db = db;
    this.vault = vault?.ownedBy(VAULT_OWNERS.googleSignIn);
    this.broadcastEvent = broadcastEvent;
    this.fetchImpl = fetchImpl || globalThis.fetch.bind(globalThis);
    this.pendingStates = new Map();
    this.desktop = createDesktopSignIns();
  }

  _pruneExpiredStates() {
    const now = Date.now();
    for (const [k, v] of this.pendingStates.entries()) {
      if (now - v.createdAt > STATE_TTL_MS) {
        this.pendingStates.delete(k);
      }
    }
  }

  /** What was saved in Settings. */
  async _stored() {
    const row = await this.db.queryOne(
      "SELECT value FROM workspace_meta WHERE key = ?",
      ["google_sso_config"],
    );
    try {
      return JSON.parse(row?.value || "{}");
    } catch {
      return {};
    }
  }

  async getConfig(requestOrigin = "") {
    const stored = await this._stored();

    const clientId = String(
      stored.clientId || process.env.GOOGLE_OAUTH_CLIENT_ID || "",
    ).trim();

    let hasClientSecret = Boolean(
      (process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim(),
    );
    if (!hasClientSecret && this.vault) {
      try {
        const sec = await this.vault.getDecryptedSecretInternal(
          CLIENT_SECRET_VAULT_HANDLE,
        );
        hasClientSecret = Boolean(sec?.secret);
      } catch {
        hasClientSecret = false;
      }
    }

    const allowedDomains = normalizeDomains(
      stored.allowedDomains?.length
        ? stored.allowedDomains
        : process.env.GOOGLE_SSO_ALLOWED_DOMAINS || DEFAULT_ALLOWED_DOMAINS,
    );

    const baseOrigin = String(
      stored.publicBaseUrl ||
        process.env.PUBLIC_BASE_URL ||
        requestOrigin ||
        "http://127.0.0.1:4152",
    ).replace(/\/$/, "");

    const redirectUri = String(
      stored.redirectUri ||
        process.env.GOOGLE_OAUTH_REDIRECT_URI ||
        `${baseOrigin}/api/v1/auth/google/callback`,
    ).trim();

    return {
      configured: Boolean(clientId && hasClientSecret),
      clientId,
      hasClientSecret,
      allowedDomains,
      autoProvision: stored.autoProvision !== false,
      requireDomainMatch: stored.requireDomainMatch !== false,
      redirectUri,
      publicBaseUrl: baseOrigin,
    };
  }

  async _getClientSecretInternal() {
    if (this.vault) {
      try {
        const vaultSecret = await this.vault.getDecryptedSecretInternal(
          CLIENT_SECRET_VAULT_HANDLE,
        );
        if (vaultSecret?.secret) return vaultSecret.secret;
      } catch {
        // Fallback to env
      }
    }
    return String(process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim();
  }

  async saveConfig(patch, actorId = "system", requestOrigin = "") {
    const current = await this.getConfig(requestOrigin);
    const stored = await this._stored();
    const nextStored = {
      clientId:
        patch.clientId !== undefined
          ? String(patch.clientId).trim()
          : current.clientId,
      allowedDomains:
        patch.allowedDomains !== undefined
          ? normalizeDomains(patch.allowedDomains)
          : current.allowedDomains,
      autoProvision:
        patch.autoProvision !== undefined
          ? Boolean(patch.autoProvision)
          : current.autoProvision,
      requireDomainMatch:
        patch.requireDomainMatch !== undefined
          ? Boolean(patch.requireDomainMatch)
          : current.requireDomainMatch,
      redirectUri:
        patch.redirectUri !== undefined
          ? String(patch.redirectUri).trim()
          : (stored.redirectUri ?? ""),
      // Only what someone entered. The address of whoever saved used to be kept as
      // HQ's own.
      publicBaseUrl:
        patch.publicBaseUrl !== undefined
          ? String(patch.publicBaseUrl).trim()
          : (stored.publicBaseUrl ?? ""),
    };

    if (patch.clientSecret && String(patch.clientSecret).trim() && this.vault) {
      await this.vault.setSecret({
        handle: CLIENT_SECRET_VAULT_HANDLE,
        label: "Google Workspace OAuth Client Secret",
        provider: "google_sso",
        scope: "auth:sso",
        injectMode: "bearer",
        headerName: "Authorization",
        allowedDomains: [
          "oauth2.googleapis.com",
          "openidconnect.googleapis.com",
        ],
        secretValue: String(patch.clientSecret).trim(),
        actorId,
      });
    }

    const now = new Date().toISOString();
    await this.db.exec(
      `INSERT INTO workspace_meta (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ["google_sso_config", JSON.stringify(nextStored), now],
    );

    return this.getConfig(requestOrigin);
  }

  async createAuthorizationUrl({
    returnTo = "",
    requestOrigin = "",
    desktopMode = false,
    guestMode = false,
  }) {
    this._pruneExpiredStates();
    const cfg = await this.getConfig(requestOrigin);
    if (!cfg.configured) {
      const err = new Error(
        "Google SSO is not configured yet. Add your Google OAuth Client ID and Client Secret in Settings -> Members & roles -> Google Workspace SSO (or set GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET).",
      );
      err.statusCode = 400;
      throw err;
    }

    const state = base64Url(crypto.randomBytes(24));
    const codeVerifier = base64Url(crypto.randomBytes(32));
    const codeChallenge = base64Url(
      crypto.createHash("sha256").update(codeVerifier).digest(),
    );
    const pollId = desktopMode ? this.desktop.start() : null;

    this.pendingStates.set(state, {
      codeVerifier,
      redirectUri: cfg.redirectUri,
      returnTo: returnAddress(returnTo, cfg.redirectUri),
      pollId,
      guestMode: Boolean(guestMode),
      createdAt: Date.now(),
    });

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: cfg.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      prompt: "select_account",
      access_type: "online",
    });

    // External shared-link guests may sign in with any Google account (not restricted to hd).
    if (!guestMode && cfg.allowedDomains.length === 1) {
      params.set("hd", cfg.allowedDomains[0]);
    }

    return {
      authUrl: `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`,
      state,
      ...(pollId ? { pollId } : {}),
      redirectUri: cfg.redirectUri,
      allowedDomains: cfg.allowedDomains,
    };
  }

  /** The person said no to Google. A desktop app that waits is told. */
  cancel(state) {
    const pollId = this.pendingStates.get(state)?.pollId;
    this.pendingStates.delete(state);
    if (pollId) this.desktop.fail(pollId, "Sign-in was cancelled in Google");
  }

  async handleCallback({ code, state, requestOrigin = "" }) {
    this._pruneExpiredStates();
    const pending = this.pendingStates.get(state);
    if (!pending) {
      const err = new Error("Invalid or expired Google SSO state token");
      err.statusCode = 400;
      throw err;
    }
    this.pendingStates.delete(state);
    const result = await this._signInWithCode(
      code,
      pending,
      requestOrigin,
    ).catch((err) => {
      if (pending.pollId) this.desktop.fail(pending.pollId, err.message);
      throw err;
    });
    // The session of a desktop app goes to the app, never into this browser.
    if (pending.pollId)
      return {
        user: result.user,
        desktopAnswer: this.desktop.ask(pending.pollId, result),
      };
    return { ...result, returnTo: pending.returnTo };
  }

  async _signInWithCode(code, pending, requestOrigin) {
    const cfg = await this.getConfig(requestOrigin);
    const clientSecret = await this._getClientSecretInternal();
    if (!cfg.clientId || !clientSecret) {
      const err = new Error("Google SSO credentials missing on server");
      err.statusCode = 500;
      throw err;
    }

    const tokenRes = await this.fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: clientSecret,
        redirect_uri: pending.redirectUri,
        grant_type: "authorization_code",
        code_verifier: pending.codeVerifier,
      }).toString(),
    });

    if (!tokenRes.ok) {
      const txt = await tokenRes.text().catch(() => "");
      const err = new Error(
        `Google token exchange failed (${tokenRes.status}): ${txt.slice(0, 180)}`,
      );
      err.statusCode = 401;
      throw err;
    }

    const tokens = await tokenRes.json();
    const userInfoRes = await this.fetchImpl(GOOGLE_USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (!userInfoRes.ok) {
      const err = new Error("Failed to fetch Google user profile");
      err.statusCode = 401;
      throw err;
    }
    const profile = await userInfoRes.json();

    // External guest sign-in for Google-Drive-style shared file links: verifies the
    // Google account without creating a company HQ user or granting workspace access.
    if (pending.guestMode) {
      const email = String(profile.email || "")
        .trim()
        .toLowerCase();
      const emailVerified =
        profile.email_verified === true || profile.email_verified === "true";
      if (!email || !emailVerified) {
        const err = new Error("Google email address is not verified");
        err.statusCode = 403;
        throw err;
      }
      return {
        guest: {
          email,
          name: String(profile.name || email.split("@")[0] || "Guest").trim(),
          picture: String(profile.picture || ""),
        },
        returnTo: pending.returnTo,
      };
    }

    return this.completeVerifiedProfileLogin(profile, cfg);
  }

  /**
   * Direct ID-token verification endpoint for native desktop/mobile Google Sign-In.
   */
  async verifyIdTokenAndLogin(idToken, requestOrigin = "") {
    const cfg = await this.getConfig(requestOrigin);
    if (!cfg.clientId) {
      const err = new Error("Google SSO Client ID not configured");
      err.statusCode = 400;
      throw err;
    }
    const res = await this.fetchImpl(
      `${GOOGLE_TOKENINFO_ENDPOINT}?id_token=${encodeURIComponent(idToken)}`,
    );
    if (!res.ok) {
      const err = new Error("Invalid Google ID token");
      err.statusCode = 401;
      throw err;
    }
    const info = await res.json();
    if (info.aud && info.aud !== cfg.clientId) {
      const err = new Error("Google ID token audience mismatch");
      err.statusCode = 401;
      throw err;
    }
    return this.completeVerifiedProfileLogin(
      {
        sub: info.sub,
        email: info.email,
        email_verified:
          info.email_verified === true || info.email_verified === "true",
        name: info.name || info.email?.split("@")[0] || "Team Member",
        hd: info.hd || "",
        picture: info.picture || "",
      },
      cfg,
    );
  }

  /**
   * Enforces verified email + allowed domain policy (`bolsterbuilt.com`),
   * links or JIT-provisions the user in SQL, and issues a Bearer auth session.
   */
  async completeVerifiedProfileLogin(profile, cfgOverride = null) {
    const cfg = cfgOverride || (await this.getConfig());
    const email = String(profile.email || "")
      .trim()
      .toLowerCase();
    const sub = String(profile.sub || "").trim();
    const emailVerified =
      profile.email_verified === true || profile.email_verified === "true";

    if (!email || !sub) {
      const err = new Error("Google profile missing email or subject");
      err.statusCode = 400;
      throw err;
    }
    if (!emailVerified) {
      const err = new Error("Google email address is not verified");
      err.statusCode = 403;
      throw err;
    }

    const emailDomain = extractEmailDomain(email);
    const hostedDomain = String(profile.hd || "")
      .trim()
      .toLowerCase();

    if (cfg.requireDomainMatch) {
      const allowed = new Set(cfg.allowedDomains);
      const domainOk = allowed.has(emailDomain);
      const hdOk = !hostedDomain || allowed.has(hostedDomain);
      if (!domainOk || !hdOk) {
        const err = new Error(
          `Access denied: only @${cfg.allowedDomains.join(", @")} Google accounts are allowed in this workspace (got ${email}).`,
        );
        err.statusCode = 403;
        throw err;
      }
    }

    // 1. Check existing SSO identity link or existing user by email
    const existingIdentity = await this.db.queryOne(
      "SELECT user_id FROM sso_identities WHERE provider = ? AND subject = ?",
      ["google", sub],
    );

    let user = null;
    /* Only by the exact id or email. Looking by name and handle as well signed a
       person who had been removed in as the next colleague of that name. */
    const find = (column, value) =>
      this.db.queryOne(`SELECT * FROM users WHERE ${column} = ?`, [value]);
    if (existingIdentity?.user_id)
      user = await find("id", existingIdentity.user_id);
    if (!user) user = await find("LOWER(email)", email);

    const now = new Date().toISOString();
    let provisioned = false;

    if (!user) {
      if (!cfg.autoProvision) {
        const err = new Error(
          `No Bolster HQ account exists for ${email}. Ask an admin to invite you first.`,
        );
        err.statusCode = 403;
        throw err;
      }

      const displayName = String(profile.name || email.split("@")[0]).trim();
      const baseSlug =
        email
          .split("@")[0]
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "")
          .slice(0, 18) || "member";

      const allUsers = await this.db.queryAll("SELECT id, handle FROM users");
      const free =
        !allUsers.some(
          (u) => u.id === baseSlug || u.handle.toLowerCase() === `@${baseSlug}`,
        ) && (await isUnusedPersonId(this.db, baseSlug));
      const userId = free
        ? baseSlug
        : `${baseSlug}-${crypto.randomBytes(4).toString("hex")}`;

      const initials =
        displayName
          .split(/\s+/)
          .map((w) => w[0] || "")
          .join("")
          .toUpperCase()
          .slice(0, 2) || "BH";

      const gloopieIds = [
        "krewz-amber",
        "krewz-ash",
        "krewz-beau",
        "krewz-elena",
        "krewz-harvey",
        "krewz-leo",
        "krewz-mira",
      ];
      const avatarId = gloopieIds[allUsers.length % gloopieIds.length];
      const idx = allUsers.length;
      const isFirstUser = allUsers.length === 0;

      const newPerson = {
        id: userId,
        name: displayName,
        email,
        handle: `@${userId}`,
        role: isFirstUser ? "Founder & Admin" : "Team member",
        initials,
        skin: "#f2c9a6",
        hair: "#1c1a1b",
        hairStyle: avatarId,
        avatarId,
        shirt: "#084bff",
        activity: "Signed in via Google",
        zone: "Engineering",
        x: 120 + ((idx * 150) % 750),
        y: 120 + Math.floor(idx / 5) * 150,
        online: true,
      };

      await this.db.upsertUser(newPerson);
      await ensureAdmin(this.db);

      // Ensure at least #general exists if this is the very first SSO sign-in on a clean DB
      const channels = await this.db.queryAll("SELECT * FROM channels");
      if (channels.length === 0) {
        await this.db.upsertChannel({
          id: "general",
          name: "general",
          desc: "Company-wide announcements and collaboration",
          private: false,
          memberIds: [userId],
          agentIds: ["coder", "coo", "designer", "security"],
          unread: 0,
          linkedRepos: [],
          files: [],
          memory: [],
        });
      }

      // Ensure default 9 AI agents and public Company Brain repo exist on first SSO boot
      await ensureWorkspaceDefaults(this.db, userId);

      // Grant access to all public agents and public Brain repos
      for (const place of ["channels", "agents", "connectedRepos"])
        await this.db.addToOpenPlaces(place, userId);

      await this.db.replaceNotepadBlocks(userId, [
        {
          id: `nb-${userId}`,
          type: "note",
          text: `Welcome to Bolster HQ, ${displayName}. Drop tasks inline here with + Task.`,
        },
      ]);

      user = await find("id", userId);
      provisioned = true;

      if (this.broadcastEvent) {
        this.broadcastEvent("user_upserted", {
          // As stored, so that it says what this person may do.
          user: fromRow(COLLECTIONS.people, user),
          db: await this.db.getStats(),
        });
      }
    } else {
      await this.db.updateUserPresence(user.id, {
        online: true,
        activity: "Signed in via Google",
      });
    }

    await this.db.exec(
      `INSERT INTO sso_identities (provider, subject, user_id, email, hosted_domain, picture_url, last_login_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(provider, subject) DO UPDATE SET
         user_id = excluded.user_id,
         email = excluded.email,
         hosted_domain = excluded.hosted_domain,
         picture_url = excluded.picture_url,
         last_login_at = excluded.last_login_at`,
      [
        "google",
        sub,
        user.id,
        email,
        hostedDomain || emailDomain,
        String(profile.picture || ""),
        now,
        now,
      ],
    );

    const session = await this.db.createAuthSession(user.id);
    return {
      ok: true,
      provisioned,
      token: session.token,
      expiresAt: session.expiresAt,
      user: {
        id: user.id,
        name: user.name,
        email: user.email || email,
        handle: user.handle,
        role: user.role,
      },
    };
  }
}
