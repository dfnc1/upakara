import { agyAdapter } from "./agy.js";
import { claudeAdapter } from "./claude.js";
import { codexAdapter } from "./codex.js";
import { cursorAdapter } from "./cursor.js";
import { openCodeAdapter } from "./opencode.js";
import type { AgentAdapter, SupportedAgent } from "./types.js";

export const adapters: Record<SupportedAgent, AgentAdapter> = {
  agy: agyAdapter,
  opencode: openCodeAdapter,
  claude: claudeAdapter,
  cursor: cursorAdapter,
  codex: codexAdapter,
};

const AGENT_ALIASES: Record<string, SupportedAgent> = {
  agy: "agy",
  antigravity: "agy",
  opencode: "opencode",
  claude: "claude",
  "claude-code": "claude",
  cursor: "cursor",
  codex: "codex",
  "codex-cli": "codex",
  "openai-codex": "codex",
};

export type { SupportedAgent } from "./types.js";

export function getAgentAdapter(agentName: string = "agy"): AgentAdapter {
  const normalized = agentName.trim().toLowerCase();
  const canonical = AGENT_ALIASES[normalized];
  const adapter = canonical ? adapters[canonical] : undefined;
  if (!adapter) {
    const supported = Object.keys(adapters).join(", ");
    throw new Error(`Unsupported agent "${agentName}". Supported agents are: ${supported}`);
  }
  return adapter;
}
