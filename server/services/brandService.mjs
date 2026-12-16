const DEFAULT_BRAND_TOKENS = {
  brandName: "Bolster HQ",
  tagline: "One AI-native operating canvas for the entire company.",
  palette: [
    { name: "Pitch Black", role: "surface-dark", hex: "#1c1a1b" },
    { name: "Level Yellow", role: "accent-primary", hex: "#fbff00" },
    { name: "Warm Cement", role: "surface-warm", hex: "#e3d7bb" },
    { name: "Blue Print", role: "accent-info", hex: "#084bff" },
  ],
  typography: {
    headingFont: "Geist / Inter",
    bodyFont: "Inter / System UI",
    monoFont: "JetBrains Mono",
  },
  voiceRules:
    "Sentence case everywhere. Crisp, concrete, zero fluff. High-contrast monochrome surfaces with a single Level Yellow primary accent and Blue Print informational links.",
  logoBlobUri: "",
  updatedAt: "",
  lastCommit: "",
};

/**
 * Canonical Brand & Design System Token Store.
 * Persists `brand/tokens.json` both in SQL `workspace_meta` and as a real Git-committed
 * file inside the public Federated Company Brain repo (`repo-brain-pub`).
 */
export class BrandService {
  constructor({ db, brainCommit, broadcastEvent }) {
    this.db = db;
    this.brainCommit = brainCommit;
    this.broadcastEvent = broadcastEvent;
  }

  async getTokens() {
    const row = await this.db.queryOne(
      "SELECT value, updated_at FROM workspace_meta WHERE key = ?",
      ["brand_tokens"],
    );
    if (!row?.value) {
      return { ...DEFAULT_BRAND_TOKENS };
    }
    try {
      const parsed = JSON.parse(row.value);
      return {
        ...DEFAULT_BRAND_TOKENS,
        ...parsed,
        typography: {
          ...DEFAULT_BRAND_TOKENS.typography,
          ...(parsed.typography || {}),
        },
        updatedAt: parsed.updatedAt || row.updated_at || "",
      };
    } catch {
      return { ...DEFAULT_BRAND_TOKENS };
    }
  }

  async saveTokens(patch, actorId = "system") {
    const current = await this.getTokens();
    const now = new Date().toISOString();
    const next = {
      ...current,
      ...patch,
      palette:
        Array.isArray(patch.palette) && patch.palette.length > 0
          ? patch.palette.map((c) => ({
              name: String(c.name || "Color").trim(),
              role: String(c.role || "custom").trim(),
              hex: String(c.hex || "#1c1a1b").trim(),
            }))
          : current.palette,
      typography: {
        ...current.typography,
        ...(patch.typography || {}),
      },
      updatedAt: now,
    };

    let commitHash = current.lastCommit || "";
    try {
      const mdSummary = [
        `# ${next.brandName} Brand & Design System`,
        "",
        `> ${next.tagline}`,
        "",
        "## Color Palette",
        ...next.palette.map(
          (c) => `- **${c.name}** (\`${c.role}\`): \`${c.hex}\``,
        ),
        "",
        "## Typography",
        `- Headings: ${next.typography.headingFont}`,
        `- Body: ${next.typography.bodyFont}`,
        `- Mono: ${next.typography.monoFont}`,
        "",
        "## Voice & Copy Rules",
        next.voiceRules,
        "",
        "## Canonical JSON",
        "```json",
        JSON.stringify(next, null, 2),
        "```",
      ].join("\n");

      const committed = await this.brainCommit({
        repoId: "repo-brain-pub",
        relativePath: "brand/BRAND.md",
        title: `${next.brandName} Brand System`,
        content: mdSummary,
        commitMessage: `brand: update canonical tokens (${next.brandName})`,
        author: actorId,
      });
      commitHash = committed.commit || "";
    } catch {
      // Keep non-fatal if git repo is unavailable
    }

    next.lastCommit = commitHash;

    await this.db.exec(
      `INSERT INTO workspace_meta (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ["brand_tokens", JSON.stringify(next), now],
    );

    if (this.broadcastEvent) {
      this.broadcastEvent("brand_updated", next, null);
    }

    return next;
  }
}
