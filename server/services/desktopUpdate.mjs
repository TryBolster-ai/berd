/**
 * Native desktop binary OTA updates (Tauri v2 updater endpoint + asset redirect).
 *
 * Why this exists:
 * - UI + server updates ship OTA via `/release.json` + `/release-files.json`.
 * - When a change modifies the native Rust/Tauri shell itself, `tauri-plugin-updater`
 *   queries `/api/v1/desktop-update/:target/:arch/:currentVersion` for a signed
 *   `.app.tar.gz` update.
 * - Because `TryBolster-ai/berd` is a private GitHub repo, the Mac app cannot fetch
 *   GitHub Release assets directly without credentials. This service uses HQ's
 *   configured GitHub connection (or `GITHUB_TOKEN`) to read the `hq-desktop-latest`
 *   release manifest and redirect asset downloads to GitHub's short-lived signed CDN
 *   URL without buffering large binaries through ECS Fargate.
 */

const GITHUB_API = "https://api.github.com";
const DEFAULT_REPO = "TryBolster-ai/berd";
const DEFAULT_TAG = "hq-desktop-latest";
const CACHE_TTL_MS = 60_000;
const ALLOWED_ASSET = /^[\w.-]+\.(app\.tar\.gz|dmg|sig|json)$/;
const GITHUB_CDN_HOST = /(^|\.)githubusercontent\.com$/;

/** Compare two semver strings (`major.minor.patch`). Returns true if `a > b`. */
export function isNewerSemver(a, b) {
  const parse = (v) =>
    String(v || "")
      .trim()
      .replace(/^v/i, "")
      .split("-")[0]
      .split("+")[0]
      .split(".")
      .map((n) => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da > db;
  }
  return false;
}

/** Build an authenticated GitHub API requester from HQ's vault or env token. */
async function githubRequester(
  connections,
  envToken = process.env.GITHUB_TOKEN,
) {
  if (connections) {
    const list = await connections.list();
    const gh = list.find(
      (c) => c.connectorId === "github" && c.status !== "disconnected",
    );
    if (gh) {
      const full = await connections.get(gh.id);
      const request = connections.requester(full, "desktop-updater");
      return ({ url, accept = "application/vnd.github+json" }) =>
        request({
          method: "GET",
          url,
          headers: {
            Accept: accept,
            "User-Agent": "bolster-hq",
          },
        });
    }
  }
  if (envToken) {
    return async ({ url, accept = "application/vnd.github+json" }) => {
      const res = await fetch(url, {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: accept,
          Authorization: `Bearer ${envToken}`,
          "User-Agent": "bolster-hq",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const err = new Error(`GitHub answered ${res.status}`);
        err.answered = res.status;
        err.location = res.headers.get("location");
        throw err;
      }
      if (!res.ok) {
        const err = new Error(`GitHub answered ${res.status}`);
        err.answered = res.status;
        throw err;
      }
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    };
  }
  return null;
}

/** Validate that a redirect URL points to GitHub's signed asset CDN. */
function isSafeGitHubCdnUrl(raw) {
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === "https:" && GITHUB_CDN_HOST.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export function createDesktopUpdater({
  connections,
  repo = process.env.HQ_DESKTOP_UPDATE_REPO || DEFAULT_REPO,
  tag = process.env.HQ_DESKTOP_UPDATE_TAG || DEFAULT_TAG,
  fetchImpl = fetch,
  now = () => Date.now(),
} = {}) {
  let cached = null;

  async function loadLatestRelease() {
    if (cached && now() - cached.at < CACHE_TTL_MS) return cached.data;
    const ask = await githubRequester(connections);
    if (!ask) return null;

    let release;
    try {
      release = await ask({
        url: `${GITHUB_API}/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`,
      });
    } catch (err) {
      if (err?.answered === 404) return null;
      throw err;
    }

    const assets = Array.isArray(release?.assets) ? release.assets : [];
    const manifestAsset = assets.find((a) => a?.name === "latest.json");
    if (!manifestAsset) return null;

    // Fetch `latest.json` via its GitHub asset API URL (follows 302 to CDN).
    let manifest;
    try {
      manifest = await ask({
        url: manifestAsset.url,
        accept: "application/octet-stream",
      });
    } catch (err) {
      if (err?.answered === 302 && isSafeGitHubCdnUrl(err.location)) {
        const cdnRes = await fetchImpl(err.location);
        if (!cdnRes.ok) throw new Error(`CDN answered ${cdnRes.status}`);
        manifest = await cdnRes.json();
      } else {
        throw err;
      }
    }

    if (typeof manifest === "string") {
      manifest = JSON.parse(manifest);
    }
    const data = { release, assets, manifest };
    cached = { at: now(), data };
    return data;
  }

  /**
   * Handle `GET /api/v1/desktop-update/:target/:arch/:currentVersion`.
   * Returns Tauri v2 dynamic updater JSON (200) or 204 when up-to-date/unavailable.
   */
  async function getUpdateManifest({ target, arch, currentVersion, origin }) {
    const latest = await loadLatestRelease();
    if (!latest?.manifest?.version) return { status: 204 };

    const platformKey = `${target}-${arch}`;
    const platform = latest.manifest.platforms?.[platformKey];
    if (!platform?.signature || !platform?.assetName) return { status: 204 };
    if (!isNewerSemver(latest.manifest.version, currentVersion)) {
      return { status: 204 };
    }

    const base = String(origin || "https://hq.bolsterbuilt.com").replace(
      /\/+$/,
      "",
    );
    return {
      status: 200,
      body: {
        version: latest.manifest.version,
        notes: latest.manifest.notes || "",
        pub_date: latest.manifest.pub_date || new Date().toISOString(),
        url: `${base}/api/v1/desktop-update/download/${encodeURIComponent(platform.assetName)}`,
        signature: platform.signature,
      },
    };
  }

  /**
   * Handle `GET /api/v1/desktop-update/download/:assetName`.
   * Resolves a short-lived signed GitHub CDN redirect for the requested release asset.
   */
  async function getDownloadRedirect(assetName) {
    if (!ALLOWED_ASSET.test(assetName)) return { status: 400 };
    const latest = await loadLatestRelease();
    if (!latest) return { status: 404 };

    const asset =
      latest.assets.find((a) => a?.name === assetName) ||
      (assetName === "Bolster-HQ.dmg"
        ? latest.assets.find((a) => String(a?.name || "").endsWith(".dmg"))
        : null);
    if (!asset?.url) return { status: 404 };

    const ask = await githubRequester(connections);
    if (!ask) return { status: 503 };

    try {
      await ask({
        url: asset.url,
        accept: "application/octet-stream",
      });
      return { status: 502 };
    } catch (err) {
      if (err?.answered === 302 && isSafeGitHubCdnUrl(err.location)) {
        return { status: 302, location: err.location };
      }
      throw err;
    }
  }

  return {
    getUpdateManifest,
    getDownloadRedirect,
    clearCache: () => {
      cached = null;
    },
  };
}
