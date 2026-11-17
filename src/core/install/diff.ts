import pc from "picocolors";
import type { AgyServerConfig } from "./agy.js";

export function formatConfigDiff(
  serverKey: string,
  newConfig: AgyServerConfig,
  existingConfig?: AgyServerConfig
): string {
  const lines: string[] = [];

  if (!existingConfig) {
    lines.push(pc.green(`+ "${serverKey}": ${JSON.stringify(newConfig, null, 2)}`));
  } else {
    lines.push(pc.yellow(`~ "${serverKey}":`));
    lines.push(pc.red(`- ${JSON.stringify(existingConfig, null, 2)}`));
    lines.push(pc.green(`+ ${JSON.stringify(newConfig, null, 2)}`));
  }

  return lines.join("\n");
}

export function formatRemovalDiff(serverKey: string, existingConfig: AgyServerConfig): string {
  return pc.red(`- "${serverKey}": ${JSON.stringify(existingConfig, null, 2)}`);
}

