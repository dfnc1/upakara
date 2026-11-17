import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathExists, readJsonSafe } from "../detect/rules.js";
import { buildAgyServerConfig, generateServerKey } from "./agy.js";
import type {
  AgentAdapter,
  McpConfigFile,
  McpServerConfig,
} from "./types.js";

export function getDefaultOpenCodeConfigPath(): string {
  if (process.env.OPENCODE_MCP_CONFIG_PATH) {
    return process.env.OPENCODE_MCP_CONFIG_PATH;
  }
  return path.join(os.homedir(), ".config", "opencode", "mcp_config.json");
}

export async function loadOpenCodeConfig(customPath?: string): Promise<McpConfigFile> {
  const targetPath = customPath || getDefaultOpenCodeConfigPath();
  const exists = await pathExists(targetPath);
  if (!exists) {
    return { mcpServers: {} };
  }
  const loaded = await readJsonSafe<McpConfigFile>(targetPath);
  if (!loaded || typeof loaded !== "object") {
    return { mcpServers: {} };
  }
  if (!loaded.mcpServers) {
    loaded.mcpServers = {};
  }
  return loaded;
}

export async function saveOpenCodeConfig(
  config: McpConfigFile,
  customPath?: string
): Promise<string> {
  const targetPath = customPath || getDefaultOpenCodeConfigPath();
  const dir = path.dirname(targetPath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });

  const tempPath = `${targetPath}.tmp.${Date.now()}`;
  const serialized = JSON.stringify(config, null, 2) + "\n";
  await fs.writeFile(tempPath, serialized, { encoding: "utf-8", mode: 0o600 });
  await fs.rename(tempPath, targetPath);

  return targetPath;
}

export function removeOpenCodeServerConfig(
  config: McpConfigFile,
  serverKey: string
): { removed: boolean; existingConfig?: McpServerConfig } {
  if (!config.mcpServers || !config.mcpServers[serverKey]) {
    return { removed: false };
  }
  const existingConfig = config.mcpServers[serverKey];
  delete config.mcpServers[serverKey];
  return { removed: true, existingConfig };
}

export function getOpenCodeSkillsDir(
  workspaceDir: string = process.cwd(),
  scope: "project" | "global" = "project"
): string {
  if (scope === "global") {
    return path.join(os.homedir(), ".config", "opencode", "skills");
  }
  return path.join(workspaceDir, ".opencode", "skills");
}

export const openCodeAdapter: AgentAdapter = {
  id: "opencode",
  displayName: "OpenCode",
  getDefaultConfigPath: getDefaultOpenCodeConfigPath,
  loadConfig: loadOpenCodeConfig,
  saveConfig: saveOpenCodeConfig,
  buildServerConfig: buildAgyServerConfig, // Format JSON standard mcpServers sama
  removeServerConfig: removeOpenCodeServerConfig,
  getSkillsDir: getOpenCodeSkillsDir,
};
