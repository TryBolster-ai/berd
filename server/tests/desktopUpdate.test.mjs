import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createDesktopUpdater,
  isNewerSemver,
} from "../services/desktopUpdate.mjs";

function fakeConnections({ release, manifest, cdnLocation }) {
  return {
    async list() {
      return [{ id: "gh-1", connectorId: "github", status: "connected" }];
    },
    async get(id) {
      return { id, connectorId: "github" };
    },
    requester() {
      return async ({ url, headers }) => {
        if (url.includes("/releases/tags/")) {
          if (!release) {
            const err = new Error("Not Found");
            err.answered = 404;
            throw err;
          }
          return release;
        }
        if (headers?.Accept === "application/octet-stream") {
          const err = new Error("Found");
          err.answered = 302;
          err.location = cdnLocation;
          throw err;
        }
        throw new Error(`Unexpected url: ${url}`);
      };
    },
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      async json() {
        return manifest;
      },
    }),
  };
}

describe("desktopUpdate", () => {
  it("compares semver versions monotonically", () => {
    assert.equal(isNewerSemver("0.7.1", "0.6.5"), true);
    assert.equal(isNewerSemver("0.7.10", "0.7.2"), true);
    assert.equal(isNewerSemver("0.7.1", "0.7.1"), false);
    assert.equal(isNewerSemver("0.6.5", "0.7.1"), false);
  });

  it("returns 200 Tauri updater JSON when a newer build exists", async () => {
    const mock = fakeConnections({
      release: {
        assets: [
          {
            name: "latest.json",
            url: "https://api.github.com/repos/TryBolster-ai/berd/releases/assets/1",
          },
          {
            name: "Bolster-HQ_aarch64.app.tar.gz",
            url: "https://api.github.com/repos/TryBolster-ai/berd/releases/assets/2",
          },
        ],
      },
      manifest: {
        version: "0.7.42",
        notes: "New native shell",
        pub_date: "2026-12-28T10:00:00Z",
        platforms: {
          "darwin-aarch64": {
            signature: "SIG_DATA",
            assetName: "Bolster-HQ_aarch64.app.tar.gz",
          },
        },
      },
      cdnLocation:
        "https://objects.githubusercontent.com/github-production-release-asset/latest.json",
    });

    const updater = createDesktopUpdater({
      connections: mock,
      fetchImpl: mock.fetchImpl,
    });
    const res = await updater.getUpdateManifest({
      target: "darwin",
      arch: "aarch64",
      currentVersion: "0.6.5",
      origin: "https://hq.bolsterbuilt.com",
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.version, "0.7.42");
    assert.equal(res.body.signature, "SIG_DATA");
    assert.equal(
      res.body.url,
      "https://hq.bolsterbuilt.com/api/v1/desktop-update/download/Bolster-HQ_aarch64.app.tar.gz",
    );
  });

  it("returns 204 when already on the latest version", async () => {
    const mock = fakeConnections({
      release: {
        assets: [
          {
            name: "latest.json",
            url: "https://api.github.com/repos/TryBolster-ai/berd/releases/assets/1",
          },
        ],
      },
      manifest: {
        version: "0.7.42",
        platforms: {
          "darwin-aarch64": {
            signature: "SIG_DATA",
            assetName: "Bolster-HQ_aarch64.app.tar.gz",
          },
        },
      },
      cdnLocation:
        "https://objects.githubusercontent.com/github-production-release-asset/latest.json",
    });

    const updater = createDesktopUpdater({
      connections: mock,
      fetchImpl: mock.fetchImpl,
    });
    const res = await updater.getUpdateManifest({
      target: "darwin",
      arch: "aarch64",
      currentVersion: "0.7.42",
      origin: "https://hq.bolsterbuilt.com",
    });
    assert.equal(res.status, 204);
  });

  it("redirects asset downloads to GitHub signed CDN URL and supports Bolster-HQ.dmg alias", async () => {
    const mock = fakeConnections({
      release: {
        assets: [
          {
            name: "latest.json",
            url: "https://api.github.com/repos/TryBolster-ai/berd/releases/assets/1",
          },
          {
            name: "Bolster-HQ_0.7.42_aarch64.dmg",
            url: "https://api.github.com/repos/TryBolster-ai/berd/releases/assets/3",
          },
        ],
      },
      manifest: { version: "0.7.42", platforms: {} },
      cdnLocation:
        "https://release-assets.githubusercontent.com/github-production-release-asset/dmg?sig=abc",
    });

    const updater = createDesktopUpdater({
      connections: mock,
      fetchImpl: mock.fetchImpl,
    });
    const res = await updater.getDownloadRedirect("Bolster-HQ.dmg");
    assert.equal(res.status, 302);
    assert.equal(
      res.location,
      "https://release-assets.githubusercontent.com/github-production-release-asset/dmg?sig=abc",
    );

    const bad = await updater.getDownloadRedirect("../../etc/passwd");
    assert.equal(bad.status, 400);
  });
});
