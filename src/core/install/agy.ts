import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathExists, readJsonSafe } from "../detect/rules.js";
import type { ArgumentItem, ServerManifest } from "../types.js";
import type {
  AgentAdapter,
  McpConfigFile,
  McpServerConfig,
  RemoteConfig,
  StdioConfig,
} from "./types.js";

// Backward-compatible type aliases
export type AgyStdioConfig = StdioConfig;
export type AgyRemoteConfig = RemoteConfig;
export type AgyServerConfig = McpServerConfig;
export type AgyMcpConfigFile = McpConfigFile;

export function getDefaultAgyConfigPath(): string {
  if (process.env.AGY_MCP_CONFIG_PATH) {
    return process.env.AGY_MCP_CONFIG_PATH;
  }
  return path.join(os.homedir(), ".gemini", "config", "mcp_config.json");
}

export function generateServerKey(manifest: ServerManifest): string {
  const base = manifest.name.split("/").pop() || manifest.name;
  return base.replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase();
}

function stringifyArg(arg: ArgumentItem): string {
  if (typeof arg === "string") return arg;
  return arg.value || `<${arg.valueHint || arg.name || "arg"}>`;
}

/**
 * Builds an agy-compatible server configuration snippet from a ServerManifest.
 */
export function buildAgyServerConfig(manifest: ServerManifest): {
  key: string;
  config: AgyServerConfig;
} {
  const key = generateServerKey(manifest);

  // 1. Try packages (Stdio)
  if (manifest.packages && manifest.packages.length > 0) {
    const pkg = manifest.packages[0];
    const isPypi = pkg.registryType === "pypi";
    const command = pkg.runtimeHint || (isPypi ? "uvx" : "npx");

    const args: string[] = [];
    if (!isPypi && command === "npx") {
      args.push("-y");
    }
    args.push(pkg.identifier);

    const extraArgs = [...(pkg.runtimeArguments || []), ...(pkg.packageArguments || [])];
    for (const a of extraArgs) {
      args.push(stringifyArg(a));
    }

    const env: Record<string, string> = {};
    if (pkg.environmentVariables && pkg.environmentVariables.length > 0) {
      for (const envVar of pkg.environmentVariables) {
        env[envVar.name] = `\${${envVar.name}}`;
      }
    }

    const config: AgyStdioConfig = { command, args };
    if (Object.keys(env).length > 0) {
      config.env = env;
    }
    return { key, config };
  }

  // 2. Try remotes (Streamable HTTP)
  if (manifest.remotes && manifest.remotes.length > 0) {
    const remote = manifest.remotes[0];
    return {
      key,
      config: {
        url: remote.url,
      },
    };
  }

  // Fallback Stdio stub
  return {
    key,
    config: {
      command: "npx",
      args: ["-y", manifest.name],
    },
  };
}

export function removeAgyServerConfig(
  config: AgyMcpConfigFile,
  serverKey: string
): { removed: boolean; existingConfig?: AgyServerConfig } {
  if (!config.mcpServers || !config.mcpServers[serverKey]) {
    return { removed: false };
  }
  const existingConfig = config.mcpServers[serverKey];
  delete config.mcpServers[serverKey];
  return { removed: true, existingConfig };
}

export async function loadAgyConfig(customPath?: string): Promise<AgyMcpConfigFile> {
  const targetPath = customPath || getDefaultAgyConfigPath();
  const exists = await pathExists(targetPath);
  if (!exists) {
    return { mcpServers: {} };
  }
  const loaded = await readJsonSafe<AgyMcpConfigFile>(targetPath);
  if (!loaded || typeof loaded !== "object") {
    return { mcpServers: {} };
  }
  if (!loaded.mcpServers) {
    loaded.mcpServers = {};
  }
  return loaded;
}

export async function saveAgyConfig(
  config: AgyMcpConfigFile,
  customPath?: string
): Promise<string> {
  const targetPath = customPath || getDefaultAgyConfigPath();
  const dir = path.dirname(targetPath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });

  const tempPath = `${targetPath}.tmp.${Date.now()}`;
  const serialized = JSON.stringify(config, null, 2) + "\n";
  await fs.writeFile(tempPath, serialized, { encoding: "utf-8", mode: 0o600 });
  await fs.rename(tempPath, targetPath);

  return targetPath;
}

export function getAgySkillsDir(
  workspaceDir: string = process.cwd(),
  scope: "project" | "global" = "project"
): string {
  if (scope === "global") {
    return path.join(os.homedir(), ".gemini", "antigravity-cli", "skills");
  }
  return path.join(workspaceDir, ".agents", "skills");
}

export const agyAdapter: AgentAdapter = {
  id: "agy",
  displayName: "agy",
  getDefaultConfigPath: getDefaultAgyConfigPath,
  loadConfig: loadAgyConfig,
  saveConfig: saveAgyConfig,
  buildServerConfig: buildAgyServerConfig,
  removeServerConfig: removeAgyServerConfig,
  getSkillsDir: getAgySkillsDir,
};
