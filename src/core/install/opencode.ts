import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathExists, readJsonSafe } from "../detect/rules.js";
import type { ServerManifest } from "../types.js";
import { buildResolvedServerSpec } from "./agy.js";
import type {
  AgentAdapter,
  AgentMcpServerConfig,
  InstallScope,
  McpConfigFile,
  OpenCodeLocalConfig,
  OpenCodeMcpServerConfig,
  OpenCodeRemoteConfig,
} from "./types.js";

export const OPENCODE_CONFIG_SCHEMA = "https://opencode.ai/config.json";
const RESERVED_MCP_KEYS = new Set(["servers", "timeout"]);

export function getDefaultOpenCodeConfigPath(): string {
  if (process.env.OPENCODE_MCP_CONFIG_PATH) {
    return process.env.OPENCODE_MCP_CONFIG_PATH;
  }
  if (process.env.OPENCODE_CONFIG_PATH) {
    return process.env.OPENCODE_CONFIG_PATH;
  }
  return path.join(os.homedir(), ".config", "opencode", "opencode.json");
}

/**
 * Resolves the MCP config path for OpenCode:
 * - global:  ~/.config/opencode/opencode.json
 * - project: <workspace>/opencode.json
 */
export function getOpenCodeConfigPath(
  scope: InstallScope = "global",
  workspaceDir: string = process.cwd()
): string {
  if (scope === "project") {
    return path.join(workspaceDir, "opencode.json");
  }
  return getDefaultOpenCodeConfigPath();
}

function isLegacyOpenCodeServerEntry(value: unknown): value is OpenCodeMcpServerConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const rec = value as Record<string, unknown>;
  return rec.type === "local" || rec.type === "remote";
}

/**
 * Extracts all MCP servers from an OpenCode config file, supporting both the
 * current `mcp.servers.<name>` schema and legacy direct `mcp.<name>` entries.
 */
export function getOpenCodeServers(
  config: McpConfigFile
): Record<string, OpenCodeMcpServerConfig> {
  const servers: Record<string, OpenCodeMcpServerConfig> = {};
  const mcpSection = config.mcp;
  if (!mcpSection || typeof mcpSection !== "object" || Array.isArray(mcpSection)) {
    return servers;
  }

  // Legacy direct entries under `mcp.<name>`
  for (const [key, value] of Object.entries(mcpSection)) {
    if (RESERVED_MCP_KEYS.has(key)) continue;
    if (isLegacyOpenCodeServerEntry(value)) {
      servers[key] = value;
    }
  }

  // Modern `mcp.servers.<name>` entries (take precedence)
  if (
    mcpSection.servers &&
    typeof mcpSection.servers === "object" &&
    !Array.isArray(mcpSection.servers)
  ) {
    for (const [key, value] of Object.entries(mcpSection.servers)) {
      servers[key] = value;
    }
  }

  return servers;
}

/**
 * Builds an OpenCode-native MCP server entry conforming to https://opencode.ai/config.json.
 */
export function buildOpenCodeServerConfig(manifest: ServerManifest): {
  key: string;
  config: OpenCodeMcpServerConfig;
} {
  const resolved = buildResolvedServerSpec(manifest, "opencode");

  if (resolved.transport === "remote") {
    const config: OpenCodeRemoteConfig = {
      type: "remote",
      url: resolved.url,
    };
    if (Object.keys(resolved.headers).length > 0) {
      config.headers = resolved.headers;
    }
    return { key: resolved.key, config };
  }

  const config: OpenCodeLocalConfig = {
    type: "local",
    command: [resolved.command, ...resolved.args],
  };
  if (Object.keys(resolved.env).length > 0) {
    config.environment = resolved.env;
  }
  return { key: resolved.key, config };
}

export function setOpenCodeServerConfig(
  config: McpConfigFile,
  serverKey: string,
  serverConfig: AgentMcpServerConfig
): void {
  if (!config.$schema) {
    config.$schema = OPENCODE_CONFIG_SCHEMA;
  }
  if (!config.mcp || typeof config.mcp !== "object" || Array.isArray(config.mcp)) {
    config.mcp = {};
  }
  if (
    !config.mcp.servers ||
    typeof config.mcp.servers !== "object" ||
    Array.isArray(config.mcp.servers)
  ) {
    config.mcp.servers = {};
  }

  config.mcp.servers[serverKey] = serverConfig as OpenCodeMcpServerConfig;

  // Migrate away from legacy direct `mcp.<key>` if present
  if (!RESERVED_MCP_KEYS.has(serverKey) && serverKey in config.mcp) {
    delete config.mcp[serverKey];
  }
}

export function removeOpenCodeServerConfig(
  config: McpConfigFile,
  serverKey: string
): { removed: boolean; existingConfig?: OpenCodeMcpServerConfig } {
  const mcpSection = config.mcp;
  if (!mcpSection || typeof mcpSection !== "object" || Array.isArray(mcpSection)) {
    return { removed: false };
  }

  let existingConfig: OpenCodeMcpServerConfig | undefined;

  if (mcpSection.servers && mcpSection.servers[serverKey]) {
    existingConfig = mcpSection.servers[serverKey];
    delete mcpSection.servers[serverKey];
  }

  if (!RESERVED_MCP_KEYS.has(serverKey) && isLegacyOpenCodeServerEntry(mcpSection[serverKey])) {
    if (!existingConfig) {
      existingConfig = mcpSection[serverKey];
    }
    delete mcpSection[serverKey];
  }

  if (!existingConfig) {
    return { removed: false };
  }

  return { removed: true, existingConfig };
}

export function validateOpenCodeRawConfig(parsed: unknown): {
  valid: boolean;
  reason?: string;
  servers?: Record<string, OpenCodeMcpServerConfig>;
} {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      valid: false,
      reason: 'expected JSON object with "mcp" section',
    };
  }

  const record = parsed as Record<string, unknown>;
  if ("mcp" in record && record.mcp !== undefined) {
    if (typeof record.mcp !== "object" || record.mcp === null || Array.isArray(record.mcp)) {
      return {
        valid: false,
        reason: '"mcp" must be a JSON object',
      };
    }

    const mcpObj = record.mcp as Record<string, unknown>;
    if ("servers" in mcpObj && mcpObj.servers !== undefined) {
      if (
        typeof mcpObj.servers !== "object" ||
        mcpObj.servers === null ||
        Array.isArray(mcpObj.servers)
      ) {
        return {
          valid: false,
          reason: '"mcp.servers" must be a JSON object',
        };
      }
    }
  }

  return {
    valid: true,
    servers: getOpenCodeServers(parsed as McpConfigFile),
  };
}

export async function loadOpenCodeConfig(customPath?: string): Promise<McpConfigFile> {
  const targetPath = customPath || getDefaultOpenCodeConfigPath();
  const exists = await pathExists(targetPath);
  if (!exists) {
    return {
      $schema: OPENCODE_CONFIG_SCHEMA,
      mcp: { servers: {} },
    };
  }
  const loaded = await readJsonSafe<McpConfigFile>(targetPath);
  if (!loaded || typeof loaded !== "object" || Array.isArray(loaded)) {
    return {
      $schema: OPENCODE_CONFIG_SCHEMA,
      mcp: { servers: {} },
    };
  }
  if (!loaded.mcp || typeof loaded.mcp !== "object" || Array.isArray(loaded.mcp)) {
    loaded.mcp = { servers: {} };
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

export function getOpenCodeSkillsDir(
  workspaceDir: string = process.cwd(),
  scope: InstallScope = "project"
): string {
  if (scope === "global") {
    if (process.env.OPENCODE_GLOBAL_SKILLS_DIR) {
      return process.env.OPENCODE_GLOBAL_SKILLS_DIR;
    }
    return path.join(os.homedir(), ".config", "opencode", "skills");
  }
  return path.join(workspaceDir, ".opencode", "skills");
}

export function getOpenCodeHooksPaths(): string[] {
  // OpenCode uses programmatic JS/TS plugins rather than JSON shell hook configs
  return [];
}

export const openCodeAdapter: AgentAdapter = {
  id: "opencode",
  displayName: "OpenCode",
  getDefaultConfigPath: getDefaultOpenCodeConfigPath,
  getConfigPath: getOpenCodeConfigPath,
  loadConfig: loadOpenCodeConfig,
  saveConfig: saveOpenCodeConfig,
  getServers: getOpenCodeServers,
  setServerConfig: setOpenCodeServerConfig,
  buildServerConfig: buildOpenCodeServerConfig,
  removeServerConfig: removeOpenCodeServerConfig,
  validateRawConfig: validateOpenCodeRawConfig,
  getSkillsDir: getOpenCodeSkillsDir,
  getHooksPaths: getOpenCodeHooksPaths,
};
