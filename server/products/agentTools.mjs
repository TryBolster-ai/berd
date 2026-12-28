import { describeSystem } from "./describe.mjs";
import { ProductError } from "./errors.mjs";
import { needed } from "./store.mjs";

/**
 * Minimal MCP tools that give any coding agent (Antigravity Neon, Claude Code, Codex,
 * Bolster HQ) live read/write access to a product's Design Canvas in the coding sidebar —
 * matching Claude's sidebar Design mode workflow (inspect tokens & screens -> draw live
 * responsive mockups -> iterate versions from inline canvas comments -> implement in code).
 */
export function productDesignAgentTools({ store, design, spec, github }) {
  async function resolveProduct(identifier) {
    const all = await store.list();
    const key = String(identifier ?? "").trim();
    if (!key) return { product: null, all };
    const lower = key.toLowerCase().replace(/^@/, "");
    const hit =
      all.find((p) => p.id === key) ??
      all.find((p) => p.handle.toLowerCase() === lower) ??
      all.find((p) => p.name.toLowerCase() === lower) ??
      all.find((p) => p.repos.some((r) => r.repo.toLowerCase() === lower));
    if (!hit) {
      throw new ProductError(
        `Product "${key}" was not found. Available products: ${all.map((p) => `${p.name} (${p.id})`).join(", ") || "none"}`,
        404,
      );
    }
    return { product: hit, all };
  }

  async function authorizeWrite(userId, product) {
    if (!userId || userId === "local" || userId === "system") return;
    await store.mustDecide(userId, product);
  }

  async function resolveOrCreateScreen(productId, { screenId, screenName }) {
    const existing = await design.screens(productId);
    const idTrim = String(screenId ?? "").trim();
    const nameTrim = String(screenName ?? "").trim();
    if (idTrim) {
      const byId = existing.find((s) => s.id === idTrim);
      if (byId) return byId;
      const byNameFromId = existing.find(
        (s) => s.name.toLowerCase() === idTrim.toLowerCase(),
      );
      if (byNameFromId) return byNameFromId;
    }
    if (nameTrim) {
      const byName = existing.find(
        (s) => s.name.toLowerCase() === nameTrim.toLowerCase(),
      );
      if (byName) return byName;
    }
    const label = nameTrim || idTrim;
    if (!label) {
      throw new ProductError(
        "Provide screenName (e.g. 'All products') or an existing screenId",
      );
    }
    const createdId = await design.addScreen(
      productId,
      needed(label, "A screen name", 80),
    );
    const refreshed = await design.screens(productId);
    return (
      refreshed.find((s) => s.id === createdId) ?? {
        id: createdId,
        name: label,
      }
    );
  }

  return [
    {
      name: "design_canvas_get",
      category: "design",
      alwaysLoaded: true,
      description:
        "Read a Bolster HQ product's Design Canvas: active Design System CSS variables (--colour-*, --type-*, --shape-*) and rules, screens on the canvas, and mock-up series (pass includeHtml=true or seriesId to read desktopHtml and phoneHtml).",
      inputSchema: {
        type: "object",
        properties: {
          productId: {
            type: "string",
            description:
              "Product id, handle, name, or owner/repo. Omit to list all products.",
          },
          seriesId: {
            type: "string",
            description:
              "Optional mock-up seriesId to inspect in detail (automatically includes desktopHtml and phoneHtml).",
          },
          includeHtml: {
            type: "boolean",
            description:
              "Set true to include desktopHtml and phoneHtml for the newest version of every mock-up.",
          },
        },
      },
      async run(args = {}) {
        const { product, all } = await resolveProduct(args.productId);
        if (!product) {
          return {
            products: all.map((p) => ({
              id: p.id,
              name: p.name,
              handle: p.handle,
              repos: p.repos.map((r) => r.repo),
              designSystemId: p.settings.designSystemId,
            })),
          };
        }
        const system = await design.system(product.settings.designSystemId);
        const screens = await design.screens(product.id);
        const mockups = await design.mockups(product.id);
        const wantHtml = Boolean(args.includeHtml || args.seriesId);
        const drawingsById = wantHtml
          ? new Map((await design.drawings(product.id)).map((d) => [d.id, d]))
          : new Map();
        const filtered = args.seriesId
          ? mockups.filter((m) => m.seriesId === args.seriesId)
          : mockups;
        const newestBySeries = new Set();
        for (const m of [...filtered].sort((a, b) => b.version - a.version)) {
          if (!newestBySeries.has(m.seriesId)) newestBySeries.add(m.id);
        }
        return {
          product: {
            id: product.id,
            name: product.name,
            handle: product.handle,
            repos: product.repos.map((r) => r.repo),
          },
          designSystem: system
            ? {
                id: system.id,
                name: system.name,
                rules: system.rules,
                cssReference: describeSystem(system),
              }
            : null,
          screens,
          mockups: filtered.map((m) => {
            const drawing =
              wantHtml && (args.seriesId || newestBySeries.has(m.id))
                ? drawingsById.get(m.id)
                : null;
            return drawing
              ? {
                  ...m,
                  desktopHtml: drawing.desktopHtml,
                  phoneHtml: drawing.phoneHtml,
                }
              : m;
          }),
        };
      },
    },
    {
      name: "design_canvas_screen",
      category: "design",
      alwaysLoaded: true,
      description:
        "Add or rename a screen row on a product's Design Canvas so mock-ups can be drawn side-by-side.",
      inputSchema: {
        type: "object",
        required: ["productId", "name"],
        properties: {
          productId: {
            type: "string",
            description: "Product id, handle, name, or owner/repo",
          },
          name: {
            type: "string",
            description:
              "Human-facing screen name (e.g. 'All products', 'Work')",
          },
          screenId: {
            type: "string",
            description: "Optional existing screenId to rename",
          },
        },
      },
      async run(args = {}, userId) {
        const { product } = await resolveProduct(args.productId);
        await authorizeWrite(userId, product);
        if (args.screenId) {
          await design.updateScreen(product.id, args.screenId, {
            name: args.name,
          });
          return { ok: true, screenId: args.screenId, name: args.name };
        }
        const created = await resolveOrCreateScreen(product.id, {
          screenName: args.name,
        });
        return { ok: true, screenId: created.id, name: created.name };
      },
    },
    {
      name: "design_canvas_draw",
      category: "design",
      alwaysLoaded: true,
      description:
        "Draw or update a live responsive UI mock-up on the Bolster HQ Design Canvas (renders immediately in the sidebar Design tab). Always pass self-contained HTML+CSS+SVG for both desktop (1280px) and phone (390px) using the product's --colour-*, --type-*, and --shape-* CSS variables (no <script> or external URLs). Pass seriesId to create the next version of an existing mock-up.",
      inputSchema: {
        type: "object",
        required: ["productId", "title", "desktopHtml", "phoneHtml"],
        properties: {
          productId: {
            type: "string",
            description: "Product id, handle, name, or owner/repo",
          },
          screenName: {
            type: "string",
            description:
              "Screen row name (e.g. 'All products'). Reuses matching screen or creates it automatically.",
          },
          screenId: {
            type: "string",
            description: "Optional existing screenId instead of screenName",
          },
          seriesId: {
            type: "string",
            description:
              "Optional existing mock-up seriesId when iterating/redrawing a new version",
          },
          changeId: {
            type: "string",
            description:
              "Optional coding changeId so the coding sidebar Design tab automatically focuses this mock-up",
          },
          title: {
            type: "string",
            description: "Short title for this mock-up direction",
          },
          note: {
            type: "string",
            description: "One-line summary of what changed in this version",
          },
          desktopHtml: {
            type: "string",
            description:
              "Self-contained HTML + inline <style> + inline <svg> for 1280x800 desktop viewport",
          },
          phoneHtml: {
            type: "string",
            description:
              "Self-contained HTML + inline <style> + inline <svg> for 390x780 mobile viewport",
          },
          systemId: {
            type: "string",
            description: "Optional design system id override",
          },
        },
      },
      async run(args = {}, userId) {
        const { product } = await resolveProduct(args.productId);
        await authorizeWrite(userId, product);
        const before = args.seriesId
          ? await design.newest(product.id, args.seriesId)
          : null;
        const screen = before
          ? { id: before.screen_id, name: args.screenName || before.title }
          : await resolveOrCreateScreen(product.id, {
              screenId: args.screenId,
              screenName: args.screenName || args.title,
            });
        const mockupId = await design.addMockup(product, {
          seriesId: args.seriesId,
          screenId: screen.id,
          changeId: args.changeId || undefined,
          title: args.title,
          note: args.note || "",
          desktop: args.desktopHtml ?? args.desktop,
          phone: args.phoneHtml ?? args.phone,
          systemId: args.systemId,
        });
        const row = await design.drawing(mockupId);
        return {
          ok: true,
          productId: product.id,
          screenId: screen.id,
          mockupId,
          seriesId: row?.series_id ?? mockupId,
          version: Number(row?.version ?? 1),
          title: row?.title ?? args.title,
        };
      },
    },
    {
      name: "design_canvas_system",
      category: "design",
      alwaysLoaded: true,
      description:
        "Update a product's Design System tokens (colours, type, shape) or rules so the Design Canvas and codebase stay synced on the same Design System.",
      inputSchema: {
        type: "object",
        required: ["productId"],
        properties: {
          productId: {
            type: "string",
            description: "Product id, handle, name, or owner/repo",
          },
          systemId: {
            type: "string",
            description:
              "Optional design system id (defaults to the product's active design system)",
          },
          rules: {
            type: "string",
            description: "Optional updated plain-text design rules",
          },
          own: {
            type: "object",
            description:
              "Optional token overrides object { colours?: { Name: { light, dark } }, type?: { Name: value }, shape?: { Name: value } }",
          },
        },
      },
      async run(args = {}, userId) {
        const { product } = await resolveProduct(args.productId);
        await authorizeWrite(userId, product);
        const systemId = args.systemId || product.settings.designSystemId;
        const current = await design.system(systemId);
        if (!current) {
          throw new ProductError("Design system not found", 404);
        }
        const mergedOwn =
          args.own && typeof args.own === "object"
            ? {
                colours: { ...current.own.colours, ...args.own.colours },
                type: { ...current.own.type, ...args.own.type },
                shape: { ...current.own.shape, ...args.own.shape },
              }
            : undefined;
        await design.updateSystem(current.id, {
          ...(args.rules !== undefined ? { rules: args.rules } : {}),
          ...(mergedOwn ? { own: mergedOwn } : {}),
        });
        const updated = await design.system(current.id);
        return {
          ok: true,
          system: updated,
          cssReference: updated ? describeSystem(updated) : "",
        };
      },
    },
    {
      name: "user_flows_get",
      category: "ux",
      alwaysLoaded: true,
      description:
        "Read a product's stored User Flows (why, how, successCriteria, paths, route, uxNotes) and UX testing evaluation rules.",
      inputSchema: {
        type: "object",
        required: ["productId"],
        properties: {
          productId: {
            type: "string",
            description: "Product id, handle, name, or owner/repo",
          },
        },
      },
      async run(args = {}) {
        const { product } = await resolveProduct(args.productId);
        return {
          productId: product.id,
          productName: product.name,
          userFlows: product.spec?.userFlows ?? [],
          uxTesting: product.settings?.uxTesting,
        };
      },
    },
    {
      name: "user_flow_upsert",
      category: "ux",
      alwaysLoaded: true,
      description:
        "Create or update a product's User Flow whenever a component, screen, or page is created or materially changed. Stores why users use it, how they use it, what success looks like, affected repo file paths, live preview route, and UX watchouts.",
      inputSchema: {
        type: "object",
        required: ["productId", "name"],
        properties: {
          productId: {
            type: "string",
            description: "Product id, handle, name, or owner/repo",
          },
          id: {
            type: "string",
            description: "Optional existing flow id to update",
          },
          name: {
            type: "string",
            description:
              "Short flow name (e.g. 'Deploy to staging or release')",
          },
          componentOrScreen: {
            type: "string",
            description: "Component, screen, or page name",
          },
          paths: {
            type: "array",
            items: { type: "string" },
            description:
              "Repo file paths or globs (e.g. ['src/app/hq/work/SendDialog.tsx'])",
          },
          route: {
            type: "string",
            description: "Entry route or navigation path in the live preview",
          },
          why: {
            type: "string",
            description: "Why a user uses this screen or component",
          },
          how: {
            type: "string",
            description: "Step-by-step how a user interacts with it",
          },
          successCriteria: {
            type: "string",
            description: "What success looks like for the user",
          },
          uxNotes: {
            type: "string",
            description:
              "UX edge cases, visual consistency, or clutter watchouts",
          },
        },
      },
      async run(args = {}, userId) {
        if (!spec) throw new ProductError("Spec service is unavailable", 500);
        const { product } = await resolveProduct(args.productId);
        await authorizeWrite(userId, product);
        const flow = await spec.upsertUserFlow(product, userId, {
          ...args,
          autoGenerated: args.autoGenerated ?? true,
        });
        return { ok: true, flow };
      },
    },
    {
      name: "ux_review_record",
      category: "ux",
      alwaysLoaded: true,
      description:
        "Record the results of an automated live-preview UX evaluation on a change: status ('passed' | 'issues_found' | 'healed'), summary, findings categorized as confusion/inconsistency/bug/clutter, videoUrl, and annotated key-frame screenshots.",
      inputSchema: {
        type: "object",
        required: ["changeId", "status"],
        properties: {
          changeId: { type: "string" },
          status: {
            type: "string",
            enum: ["running", "passed", "issues_found", "healing", "healed"],
          },
          summary: { type: "string" },
          videoUrl: { type: "string" },
          healedRounds: { type: "number" },
          screenshots: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                label: { type: "string" },
                url: { type: "string" },
                pictureId: { type: "string" },
                findingId: { type: "string" },
              },
            },
          },
          findings: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                category: {
                  type: "string",
                  enum: ["confusion", "inconsistency", "bug", "clutter"],
                },
                severity: {
                  type: "string",
                  enum: ["high", "medium", "low"],
                },
                title: { type: "string" },
                detail: { type: "string" },
                flowId: { type: "string" },
                screen: { type: "string" },
                healed: { type: "boolean" },
              },
            },
          },
        },
      },
      async run(args = {}, userId) {
        if (!spec) throw new ProductError("Spec service is unavailable", 500);
        const change = await store.change(String(args.changeId ?? ""));
        const product = await store.get(change.productId);
        await authorizeWrite(userId, product);
        const uxReview = await spec.recordUxReview(change, product, args);
        return { ok: true, uxReview };
      },
    },
    ...(github
      ? [
          {
            name: "git_status",
            category: "git",
            alwaysLoaded: true,
            description:
              "Inspect Git repository status for a Bolster HQ product (base branch HEAD SHA, optional feature branch SHA, commits ahead/behind, and open PR info). Use this instead of shell git in zero-Git HQ workspaces.",
            inputSchema: {
              type: "object",
              properties: {
                productId: {
                  type: "string",
                  description: "Product id, handle, name, or owner/repo.",
                },
                repo: {
                  type: "string",
                  description:
                    "Optional owner/repo when the product has multiple repos.",
                },
                branch: {
                  type: "string",
                  description:
                    "Optional feature branch name to compare against baseBranch.",
                },
                baseSha: {
                  type: "string",
                  description:
                    "Optional local workspace baseSha (from ../meta.json) to check how many commits behind baseBranch this workspace is.",
                },
              },
              required: ["productId"],
            },
            async run(args = {}) {
              const { product } = await resolveProduct(args.productId);
              const repoCfg = args.repo
                ? product.repos.find((r) => r.repo === args.repo)
                : product.repos[0];
              if (!repoCfg) {
                throw new ProductError(
                  `No GitHub repository connected to ${product.name}`,
                  404,
                );
              }
              const client = await github.open(repoCfg);
              const latestBase = await client.head(repoCfg.baseBranch);
              const branch = String(args.branch ?? "").trim();
              const branchSha = branch ? await client.head(branch) : null;
              const pull = branch ? await client.openPullOf(branch) : null;
              let behindBy = 0;
              let aheadBy = 0;
              const compareFrom = String(args.baseSha ?? "").trim();
              if (compareFrom && latestBase && compareFrom !== latestBase) {
                const cmp = await client
                  .compare(compareFrom, latestBase)
                  .catch(() => null);
                if (cmp) {
                  behindBy = Number(cmp.ahead_by ?? cmp.total_commits ?? 0);
                }
              }
              if (branchSha && latestBase && branchSha !== latestBase) {
                const cmp = await client
                  .compare(latestBase, branchSha)
                  .catch(() => null);
                if (cmp) {
                  aheadBy = Number(cmp.ahead_by ?? cmp.total_commits ?? 0);
                }
              }
              return {
                repo: repoCfg.repo,
                baseBranch: repoCfg.baseBranch,
                latestBaseSha: latestBase,
                branch: branch || null,
                branchSha,
                behindBy,
                aheadBy,
                pull: pull
                  ? {
                      number: pull.number,
                      url: pull.url,
                      state: pull.state,
                      draft: pull.draft,
                    }
                  : null,
              };
            },
          },
          {
            name: "git_log",
            category: "git",
            alwaysLoaded: true,
            description:
              "List recent Git commits on a product repository's branch or ref (defaults to the base branch, e.g. main).",
            inputSchema: {
              type: "object",
              properties: {
                productId: {
                  type: "string",
                  description: "Product id, handle, name, or owner/repo.",
                },
                repo: { type: "string" },
                ref: {
                  type: "string",
                  description:
                    "Branch name or commit SHA (defaults to baseBranch).",
                },
                limit: {
                  type: "number",
                  description:
                    "Number of commits to return (default 20, max 100).",
                },
              },
              required: ["productId"],
            },
            async run(args = {}) {
              const { product } = await resolveProduct(args.productId);
              const repoCfg = args.repo
                ? product.repos.find((r) => r.repo === args.repo)
                : product.repos[0];
              if (!repoCfg) {
                throw new ProductError(
                  `No GitHub repository connected to ${product.name}`,
                  404,
                );
              }
              const client = await github.open(repoCfg);
              const ref = String(args.ref ?? "").trim() || repoCfg.baseBranch;
              const commits = await client.commits(ref, args.limit ?? 20);
              return { repo: repoCfg.repo, ref, commits };
            },
          },
          {
            name: "git_diff",
            category: "git",
            alwaysLoaded: true,
            description:
              "Compare two Git refs or commit SHAs (base...head) in a product repository and return changed files and patches.",
            inputSchema: {
              type: "object",
              properties: {
                productId: {
                  type: "string",
                  description: "Product id, handle, name, or owner/repo.",
                },
                repo: { type: "string" },
                base: {
                  type: "string",
                  description: "Base ref or commit SHA (e.g. local baseSha).",
                },
                head: {
                  type: "string",
                  description:
                    "Head ref or commit SHA (defaults to baseBranch, e.g. main).",
                },
                path: {
                  type: "string",
                  description: "Optional file path prefix filter.",
                },
              },
              required: ["productId", "base"],
            },
            async run(args = {}) {
              const { product } = await resolveProduct(args.productId);
              const repoCfg = args.repo
                ? product.repos.find((r) => r.repo === args.repo)
                : product.repos[0];
              if (!repoCfg) {
                throw new ProductError(
                  `No GitHub repository connected to ${product.name}`,
                  404,
                );
              }
              const client = await github.open(repoCfg);
              const base = String(args.base ?? "").trim();
              const head = String(args.head ?? "").trim() || repoCfg.baseBranch;
              const cmp = await client.compare(base, head);
              const filter = String(args.path ?? "").trim();
              const files = (cmp.files ?? [])
                .filter(
                  (f) => !filter || String(f.filename ?? "").startsWith(filter),
                )
                .slice(0, 100)
                .map((f) => ({
                  path: f.filename,
                  status: f.status,
                  additions: f.additions,
                  deletions: f.deletions,
                  patch:
                    typeof f.patch === "string"
                      ? f.patch.slice(0, 12_000)
                      : undefined,
                }));
              return {
                repo: repoCfg.repo,
                base,
                head,
                status: cmp.status,
                aheadBy: cmp.ahead_by,
                behindBy: cmp.behind_by,
                totalCommits: cmp.total_commits,
                commits: (cmp.commits ?? []).slice(0, 30).map((c) => ({
                  sha: c.sha,
                  shortSha: String(c.sha ?? "").slice(0, 8),
                  message: c.commit?.message ?? "",
                })),
                files,
              };
            },
          },
          {
            name: "git_show",
            category: "git",
            alwaysLoaded: true,
            description:
              "Read the exact contents of any file at a given Git ref, branch, or commit SHA (defaults to baseBranch, e.g. main).",
            inputSchema: {
              type: "object",
              properties: {
                productId: {
                  type: "string",
                  description: "Product id, handle, name, or owner/repo.",
                },
                repo: { type: "string" },
                ref: {
                  type: "string",
                  description: "Branch or commit SHA (defaults to baseBranch).",
                },
                path: {
                  type: "string",
                  description: "Repository-relative file path.",
                },
              },
              required: ["productId", "path"],
            },
            async run(args = {}) {
              const { product } = await resolveProduct(args.productId);
              const repoCfg = args.repo
                ? product.repos.find((r) => r.repo === args.repo)
                : product.repos[0];
              if (!repoCfg) {
                throw new ProductError(
                  `No GitHub repository connected to ${product.name}`,
                  404,
                );
              }
              const client = await github.open(repoCfg);
              const ref = String(args.ref ?? "").trim() || repoCfg.baseBranch;
              return client.fileAt(ref, args.path);
            },
          },
          {
            name: "github_runs_list",
            category: "git",
            alwaysLoaded: true,
            description:
              "List recent GitHub Actions workflow runs (CI, deploys, etc.) for a product's repository.",
            inputSchema: {
              type: "object",
              properties: {
                productId: {
                  type: "string",
                  description: "Product id, handle, name, or owner/repo.",
                },
                repo: { type: "string" },
                workflow: {
                  type: "string",
                  description:
                    "Optional workflow filename (e.g. deploy-bolster-hq.yml or ci.yml).",
                },
                branch: { type: "string" },
                limit: { type: "number" },
              },
              required: ["productId"],
            },
            async run(args = {}) {
              const { product } = await resolveProduct(args.productId);
              const repoCfg = args.repo
                ? product.repos.find((r) => r.repo === args.repo)
                : product.repos[0];
              if (!repoCfg) {
                throw new ProductError(
                  `No GitHub repository connected to ${product.name}`,
                  404,
                );
              }
              const client = await github.open(repoCfg);
              const runs = await client.listWorkflowRuns({
                workflow: args.workflow,
                branch: args.branch,
                limit: args.limit,
              });
              return { repo: repoCfg.repo, runs };
            },
          },
          {
            name: "github_run_jobs",
            category: "git",
            alwaysLoaded: true,
            description:
              "Inspect the jobs, failed steps, and failure log excerpts of a GitHub Actions workflow run.",
            inputSchema: {
              type: "object",
              properties: {
                productId: {
                  type: "string",
                  description: "Product id, handle, name, or owner/repo.",
                },
                runId: {
                  type: "string",
                  description: "GitHub Actions workflow run ID.",
                },
                repo: { type: "string" },
              },
              required: ["productId", "runId"],
            },
            async run(args = {}) {
              const { product } = await resolveProduct(args.productId);
              const repoCfg = args.repo
                ? product.repos.find((r) => r.repo === args.repo)
                : product.repos[0];
              if (!repoCfg) {
                throw new ProductError(
                  `No GitHub repository connected to ${product.name}`,
                  404,
                );
              }
              const client = await github.open(repoCfg);
              const jobs = await client.workflowRunJobs(args.runId);
              return { repo: repoCfg.repo, runId: args.runId, jobs };
            },
          },
          {
            name: "github_workflow_dispatch",
            category: "git",
            alwaysLoaded: true,
            description:
              "Trigger a GitHub Actions workflow_dispatch run (for example `deploy-bolster-hq.yml` on `main`).",
            inputSchema: {
              type: "object",
              properties: {
                productId: {
                  type: "string",
                  description: "Product id, handle, name, or owner/repo.",
                },
                workflow: {
                  type: "string",
                  description:
                    "Workflow filename (e.g. deploy-bolster-hq.yml).",
                },
                ref: {
                  type: "string",
                  description:
                    "Git ref to run against (defaults to baseBranch).",
                },
                repo: { type: "string" },
              },
              required: ["productId", "workflow"],
            },
            async run(args = {}) {
              const { product } = await resolveProduct(args.productId);
              const repoCfg = args.repo
                ? product.repos.find((r) => r.repo === args.repo)
                : product.repos[0];
              if (!repoCfg) {
                throw new ProductError(
                  `No GitHub repository connected to ${product.name}`,
                  404,
                );
              }
              const client = await github.open(repoCfg);
              const ref = String(args.ref ?? "").trim() || repoCfg.baseBranch;
              return client.dispatchWorkflow(args.workflow, ref);
            },
          },
        ]
      : []),
    {
      name: "product_list",
      description:
        "List all products in Bolster HQ with their ids, handles, repos, folders, deployment branch settings, and stage.",
      inputSchema: { type: "object", properties: {} },
      async run() {
        const all = await store.list();
        return {
          products: all.map((p) => ({
            id: p.id,
            name: p.name,
            handle: p.handle,
            covers: p.covers,
            stage: p.stage,
            repos: p.repos.map((r) => ({
              id: r.id,
              repo: r.repo,
              baseBranch: r.baseBranch,
              liveBranch: r.liveBranch,
              folders: r.folders,
              access: r.access,
            })),
            deploy: p.settings.deploy,
          })),
        };
      },
    },
    {
      name: "product_create",
      description:
        "Create a new product in Bolster HQ (requires admin/decide permission). Optionally attach a GitHub repo and folder scope in the same call.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Product display name." },
          covers: {
            type: "string",
            description: "What screens/jobs/parts of the codebase it covers.",
          },
          repo: {
            type: "string",
            description:
              "Optional owner/name GitHub repo to attach immediately (reuses the first connected GitHub account when connectionId is omitted).",
          },
          connectionId: { type: "string" },
          baseBranch: { type: "string" },
          liveBranch: { type: "string" },
          folders: {
            type: "array",
            items: { type: "string" },
            description: "Optional repo subfolders this product owns.",
          },
        },
        required: ["name"],
      },
      async run(args = {}, ctx = {}) {
        const userId = ctx.userId;
        if (userId && userId !== "local" && userId !== "system") {
          await store.mustBeAdmin(userId);
        }
        const created = await spec.create({
          name: String(args.name || "").trim(),
          covers: String(args.covers || "").trim(),
        });
        let product = created.product ?? created;
        if (args.repo) {
          await spec.addRepo(product, {
            repo: String(args.repo).trim(),
            ...(args.connectionId ? { connectionId: args.connectionId } : {}),
            ...(args.baseBranch ? { baseBranch: args.baseBranch } : {}),
            ...(args.liveBranch ? { liveBranch: args.liveBranch } : {}),
            ...(Array.isArray(args.folders) ? { folders: args.folders } : {}),
          });
          product = (await store.get(product.id)) ?? product;
        }
        return { ok: true, product };
      },
    },
    {
      name: "product_add_repo",
      description:
        "Attach a GitHub repository (and optional folder scope) to an existing Bolster HQ product.",
      inputSchema: {
        type: "object",
        properties: {
          productId: { type: "string" },
          repo: { type: "string", description: "owner/name on GitHub" },
          connectionId: { type: "string" },
          baseBranch: { type: "string" },
          liveBranch: { type: "string" },
          folders: { type: "array", items: { type: "string" } },
          access: { type: "string", enum: ["change", "read"] },
        },
        required: ["productId", "repo"],
      },
      async run(args = {}, ctx = {}) {
        const { product } = await resolveProduct(args.productId);
        await authorizeWrite(ctx.userId, product);
        await spec.addRepo(product, {
          repo: String(args.repo).trim(),
          ...(args.connectionId ? { connectionId: args.connectionId } : {}),
          ...(args.baseBranch ? { baseBranch: args.baseBranch } : {}),
          ...(args.liveBranch ? { liveBranch: args.liveBranch } : {}),
          ...(Array.isArray(args.folders) ? { folders: args.folders } : {}),
          ...(args.access ? { access: args.access } : {}),
        });
        return { ok: true, product: await store.get(product.id) };
      },
    },
    {
      name: "product_update",
      description:
        "Update a product's name, coverage description, bug-sorting words, or settings (including deployment branches auto-manage config).",
      inputSchema: {
        type: "object",
        properties: {
          productId: { type: "string" },
          name: { type: "string" },
          covers: { type: "string" },
          words: { type: "array", items: { type: "string" } },
          settings: { type: "object" },
        },
        required: ["productId"],
      },
      async run(args = {}, ctx = {}) {
        const { product } = await resolveProduct(args.productId);
        await authorizeWrite(ctx.userId, product);
        const { productId: _productId, ...patch } = args;
        await spec.update(product, patch);
        return { ok: true, product: await store.get(product.id) };
      },
    },
    {
      name: "product_create_release_target",
      description:
        "Create a new isolated release-1xxx branch and staging endpoint off a product's Live branch.",
      inputSchema: {
        type: "object",
        properties: {
          productId: { type: "string" },
          name: { type: "string" },
          fromBranch: { type: "string" },
          endpointUrl: { type: "string" },
        },
        required: ["productId"],
      },
      async run(args = {}, ctx = {}) {
        const { product } = await resolveProduct(args.productId);
        await authorizeWrite(ctx.userId, product);
        const { productId: _productId, ...input } = args;
        return spec.createReleaseTarget(product, input);
      },
    },
  ];
}
