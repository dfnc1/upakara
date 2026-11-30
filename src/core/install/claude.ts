import os from "node:os";
import path from "node:path";
import type { ServerManifest } from "../types.js";
import {
  buildResolvedServerSpec,
  getAgyServers,
  removeAgyServerConfig,
  setAgyServerConfig,
  validateAgyRawConfig,
} from "./agy.js";
import { readExistingJsonConfig, writeFileAtomicSafe } from "./fs-safe.js";
import type {
  AgentAdapter,
  InstallScope,
  McpConfigFile,
  McpServerConfig,
  RemoteConfig,
  StdioConfig,
} from "./types.js";

export function getDefaultClaudeConfigPath(): string {
  if (process.env.CLAUDE_MCP_CONFIG_PATH) {
    return process.env.CLAUDE_MCP_CONFIG_PATH;
  }
  return path.join(os.homedir(), ".claude.json");
}

/**
 * Resolves the MCP config path for Claude Code:
 * - global:  ~/.claude.json
 * - project: <workspace>/.mcp.json
 */
export function getClaudeConfigPath(
  scope: InstallScope = "global",
  workspaceDir: string = process.cwd()
): string {
  if (scope === "project") {
    return path.join(workspaceDir, ".mcp.json");
  }
  return getDefaultClaudeConfigPath();
}

/**
 * Builds a Claude Code MCP server configuration snippet (explicit type field + ${VAR} env expansion).
 */
export function buildClaudeServerConfig(manifest: ServerManifest): {
  key: string;
  config: McpServerConfig;
} {
  const resolved = buildResolvedServerSpec(manifest, "dollar");

  if (resolved.transport === "remote") {
    const config: RemoteConfig = {
      type: resolved.remoteType === "sse" ? "sse" : "http",
      url: resolved.url,
    };
    if (Object.keys(resolved.headers).length > 0) {
      config.headers = resolved.headers;
    }
    return { key: resolved.key, config };
  }

  const config: StdioConfig = {
    type: "stdio",
    command: resolved.command,
    args: resolved.args,
  };
  if (Object.keys(resolved.env).length > 0) {
    config.env = resolved.env;
  }
  return { key: resolved.key, config };
}

export async function loadClaudeConfig(
  customPath?: string,
  options?: { boundaryDir?: string }
): Promise<McpConfigFile> {
  const targetPath = customPath || getDefaultClaudeConfigPath();
  const loaded = await readExistingJsonConfig<McpConfigFile>(targetPath, options);
  if (!loaded) {
    return { mcpServers: {} };
  }
  if (!loaded.mcpServers) {
    loaded.mcpServers = {};
  }
  return loaded;
}

export async function saveClaudeConfig(
  config: McpConfigFile,
  customPath?: string,
  options?: { boundaryDir?: string }
): Promise<string> {
  const targetPath = customPath || getDefaultClaudeConfigPath();
  const serialized = JSON.stringify(config, null, 2) + "\n";
  await writeFileAtomicSafe(targetPath, serialized, {
    mode: 0o600,
    dirMode: 0o700,
    boundaryDir: options?.boundaryDir,
  });
  return targetPath;
}

export function getClaudeSkillsDir(
  workspaceDir: string = process.cwd(),
  scope: InstallScope = "project"
): string {
  if (scope === "global") {
    if (process.env.CLAUDE_GLOBAL_SKILLS_DIR) {
      return process.env.CLAUDE_GLOBAL_SKILLS_DIR;
    }
    return path.join(os.homedir(), ".claude", "skills");
  }
  return path.join(workspaceDir, ".claude", "skills");
}

export function getClaudeHooksPaths(
  workspaceDir: string = process.cwd(),
  scope: InstallScope | "all" = "all"
): string[] {
  const paths: string[] = [];
  if (scope === "all" || scope === "project") {
    paths.push(
      path.join(workspaceDir, ".claude", "settings.json"),
      path.join(workspaceDir, ".claude", "settings.local.json")
    );
  }
  if (scope === "all" || scope === "global") {
    paths.push(path.join(os.homedir(), ".claude", "settings.json"));
  }
  return paths;
}

export const claudeAdapter: AgentAdapter = {
  id: "claude",
  displayName: "Claude Code",
  getDefaultConfigPath: getDefaultClaudeConfigPath,
  getConfigPath: getClaudeConfigPath,
  loadConfig: loadClaudeConfig,
  saveConfig: saveClaudeConfig,
  getServers: getAgyServers,
  setServerConfig: setAgyServerConfig,
  buildServerConfig: buildClaudeServerConfig,
  removeServerConfig: removeAgyServerConfig,
  validateRawConfig: validateAgyRawConfig,
  getSkillsDir: getClaudeSkillsDir,
  getHooksPaths: getClaudeHooksPaths,
};
