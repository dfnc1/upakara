import fs from "node:fs/promises";
import path from "node:path";
import { pathExists } from "../detect/rules.js";

export interface BackupResult {
  backupPath: string;
  originalPath: string;
  timestamp: string;
}

/**
 * Creates a timestamped backup copy of a configuration file before modifying it.
 * E.g., mcp_config.json -> mcp_config.json.20261117_143000.bak
 */
export async function createConfigBackup(configFilePath: string): Promise<BackupResult | null> {
  const exists = await pathExists(configFilePath);
  if (!exists) {
    return null;
  }

  const date = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const timestamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(
    date.getHours()
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`;

  const backupPath = `${configFilePath}.${timestamp}.bak`;
  await fs.copyFile(configFilePath, backupPath);

  return {
    backupPath,
    originalPath: configFilePath,
    timestamp,
  };
}
