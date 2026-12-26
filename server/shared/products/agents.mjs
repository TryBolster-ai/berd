/** What people call the agents they code with. Only their ids are kept with a change. The
    list with everything else about them comes with the desktop app, and neither a browser
    nor the server has that, so the names stand here again. A test checks that both say the
    same. */
const AGENT_NAMES = {
  "bolster-hq": "Bolster HQ",
  goose: "Goose",
  "claude-acp": "Claude Code",
  "antigravity-acp": "Antigravity",
  "codex-acp": "Codex",
  "copilot-acp": "Copilot",
  "amp-acp": "Amp",
  "cursor-agent": "Cursor Agent",
  "pi-acp": "Pi",
};

/** An agent that came with a newer app keeps its id, which still says more than nothing. */
export const agentName = (id) => AGENT_NAMES[id] ?? id;
