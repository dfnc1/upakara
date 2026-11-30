import pc from "picocolors";
import { redactMcpConfigForDisplay } from "./security.js";
import type { AgentMcpServerConfig } from "./types.js";

export function formatConfigDiff(
  serverKey: string,
  newConfig: AgentMcpServerConfig,
  existingConfig?: AgentMcpServerConfig
): string {
  const lines: string[] = [];
  const safeNew = redactMcpConfigForDisplay(newConfig);

  if (!existingConfig) {
    lines.push(pc.green(`+ "${serverKey}": ${JSON.stringify(safeNew, null, 2)}`));
  } else {
    const safeExisting = redactMcpConfigForDisplay(existingConfig);
    lines.push(pc.yellow(`~ "${serverKey}":`));
    lines.push(pc.red(`- ${JSON.stringify(safeExisting, null, 2)}`));
    lines.push(pc.green(`+ ${JSON.stringify(safeNew, null, 2)}`));
  }

  return lines.join("\n");
}

export function formatRemovalDiff(
  serverKey: string,
  existingConfig: AgentMcpServerConfig
): string {
  const safeExisting = redactMcpConfigForDisplay(existingConfig);
  return pc.red(`- "${serverKey}": ${JSON.stringify(safeExisting, null, 2)}`);
}
