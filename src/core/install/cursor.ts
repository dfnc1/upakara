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

export function getDefaultCursorConfigPath(): string {
  if (process.env.CURSOR_MCP_CONFIG_PATH) {
    return process.env.CURSOR_MCP_CONFIG_PATH;
  }
  return path.join(os.homedir(), ".cursor", "mcp.json");
}

/**
 * Resolves the MCP config path for Cursor:
 * - global:  ~/.cursor/mcp.json
 * - project: <workspace>/.cursor/mcp.json
 */
export function getCursorConfigPath(
  scope: InstallScope = "global",
  workspaceDir: string = process.cwd()
): string {
  if (scope === "project") {
    return path.join(workspaceDir, ".cursor", "mcp.json");
  }
  return getDefaultCursorConfigPath();
}

/**
 * Builds a Cursor MCP server configuration snippet using Cursor's ${env:VAR} expansion syntax.
 */
export function buildCursorServerConfig(manifest: ServerManifest): {
  key: string;
  config: McpServerConfig;
} {
  const resolved = buildResolvedServerSpec(manifest, "cursor");

  if (resolved.transport === "remote") {
    const config: RemoteConfig = {
      url: resolved.url,
    };
    if (Object.keys(resolved.headers).length > 0) {
      config.headers = resolved.headers;
    }
    return { key: resolved.key, config };
  }

  const config: StdioConfig = {
    command: resolved.command,
    args: resolved.args,
  };
  if (Object.keys(resolved.env).length > 0) {
    config.env = resolved.env;
  }
  return { key: resolved.key, config };
}

export async function loadCursorConfig(
  customPath?: string,
  options?: { boundaryDir?: string }
): Promise<McpConfigFile> {
  const targetPath = customPath || getDefaultCursorConfigPath();
  const loaded = await readExistingJsonConfig<McpConfigFile>(targetPath, options);
  if (!loaded) {
    return { mcpServers: {} };
  }
  if (!loaded.mcpServers) {
    loaded.mcpServers = {};
  }
  return loaded;
}

export async function saveCursorConfig(
  config: McpConfigFile,
  customPath?: string,
  options?: { boundaryDir?: string }
): Promise<string> {
  const targetPath = customPath || getDefaultCursorConfigPath();
  const serialized = JSON.stringify(config, null, 2) + "\n";
  await writeFileAtomicSafe(targetPath, serialized, {
    mode: 0o600,
    dirMode: 0o700,
    boundaryDir: options?.boundaryDir,
  });
  return targetPath;
}

export function getCursorSkillsDir(
  workspaceDir: string = process.cwd(),
  scope: InstallScope = "project"
): string {
  if (scope === "global") {
    if (process.env.CURSOR_GLOBAL_SKILLS_DIR) {
      return process.env.CURSOR_GLOBAL_SKILLS_DIR;
    }
    return path.join(os.homedir(), ".cursor", "skills");
  }
  return path.join(workspaceDir, ".cursor", "skills");
}

export function getCursorHooksPaths(
  workspaceDir: string = process.cwd(),
  scope: InstallScope | "all" = "all"
): string[] {
  const paths: string[] = [];
  if (scope === "all" || scope === "project") {
    paths.push(path.join(workspaceDir, ".cursor", "hooks.json"));
  }
  if (scope === "all" || scope === "global") {
    paths.push(path.join(os.homedir(), ".cursor", "hooks.json"));
  }
  return paths;
}

export const cursorAdapter: AgentAdapter = {
  id: "cursor",
  displayName: "Cursor",
  getDefaultConfigPath: getDefaultCursorConfigPath,
  getConfigPath: getCursorConfigPath,
  loadConfig: loadCursorConfig,
  saveConfig: saveCursorConfig,
  getServers: getAgyServers,
  setServerConfig: setAgyServerConfig,
  buildServerConfig: buildCursorServerConfig,
  removeServerConfig: removeAgyServerConfig,
  validateRawConfig: validateAgyRawConfig,
  getSkillsDir: getCursorSkillsDir,
  getHooksPaths: getCursorHooksPaths,
};
