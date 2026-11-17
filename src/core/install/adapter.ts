import { agyAdapter } from "./agy.js";
import { openCodeAdapter } from "./opencode.js";
import type { AgentAdapter } from "./types.js";

export const adapters: Record<string, AgentAdapter> = {
  agy: agyAdapter,
  opencode: openCodeAdapter,
};

export type SupportedAgent = "agy" | "opencode";

export function getAgentAdapter(agentName: string = "agy"): AgentAdapter {
  const normalized = agentName.trim().toLowerCase();
  const adapter = adapters[normalized];
  if (!adapter) {
    const supported = Object.keys(adapters).join(", ");
    throw new Error(
      `Unsupported agent "${agentName}". Supported agents are: ${supported}`
    );
  }
  return adapter;
}
