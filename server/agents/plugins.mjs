import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function findProgram(candidates) {
  for (const name of candidates.filter(Boolean)) {
    if (name.includes("/") && fs.existsSync(name)) return name;
    try {
      const found = execFileSync("which", [name], {
        stdio: ["ignore", "pipe", "ignore"],
        encoding: "utf8",
      }).trim();
      if (found) return found;
    } catch {
      // Not on this computer.
    }
  }
  return null;
}

/**
 * The programs an agent can be set to run on, for Settings, and whether this computer
 * has them. They work through HQ's MCP tools. In a conversation HQ answers itself, see
 * ./index.mjs, with a model of the same company when one is connected.
 *
 * This used to also promise steering an agent while it answers and tools it finds by
 * itself. The model never got any of that, so it is no longer said.
 */
export function listAgentPlugins(repoRoot) {
  const goose = findProgram([
    process.env.GOOSE_BIN,
    path.join(repoRoot, "src-tauri/binaries/goosed-aarch64-apple-darwin"),
    path.join(repoRoot, "src-tauri/binaries/goosed-x86_64-apple-darwin"),
    "goose-acp",
    "goose",
  ]);
  const claude = findProgram(["claude", "claude-code"]);
  const codex = findProgram(["codex", "codex-acp"]);
  return [
    {
      id: "goose-oi-kit",
      name: "Goose / oi-kit (lean goose-acp)",
      transport: goose ? "acp-bundled" : "oi-kit-inproc",
      bundled: true,
      isDefault: true,
      modelAgnostic: true,
      available: true,
      binaryPath: goose,
      description:
        "Default bundled harness built on oi-kit. Works with models of many providers.",
      capabilities: { mcpNative: true },
    },
    {
      id: "claude-code",
      name: "Claude Code (Agent SDK)",
      transport: claude ? "agent-sdk-cli" : "gateway-anthropic",
      bundled: false,
      isDefault: false,
      modelAgnostic: false,
      available: Boolean(claude || process.env.ANTHROPIC_API_KEY),
      binaryPath: claude,
      description:
        "External Claude Code, connected to the tools of HQ through /api/v1/mcp.",
      capabilities: { mcpNative: true },
    },
    {
      id: "codex",
      name: "Codex (app-server)",
      transport: codex ? "codex-app-server" : "gateway-openai",
      bundled: false,
      isDefault: false,
      modelAgnostic: false,
      available: Boolean(codex || process.env.OPENAI_API_KEY),
      binaryPath: codex,
      description:
        "External Codex for edits and audits of repositories, connected to the tools of HQ through /api/v1/mcp.",
      capabilities: { mcpNative: true },
    },
    {
      id: "direct-gateway",
      name: "Bolster Cloud Model Gateway",
      transport: "http-sse",
      bundled: true,
      isDefault: false,
      modelAgnostic: true,
      available: true,
      binaryPath: null,
      description:
        "Goes straight to the AI account that is connected in Vault & credentials, with nothing to install.",
      capabilities: { mcpNative: false },
    },
  ];
}
