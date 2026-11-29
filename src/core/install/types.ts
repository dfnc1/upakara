import type { ServerManifest } from "../types.js";

export interface StdioConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface RemoteConfig {
  url: string;
  headers?: Record<string, string>;
}

export type McpServerConfig = StdioConfig | RemoteConfig;

export interface OpenCodeLocalConfig {
  type: "local";
  command: string[];
  environment?: Record<string, string>;
  disabled?: boolean;
}

export interface OpenCodeRemoteConfig {
  type: "remote";
  url: string;
  headers?: Record<string, string>;
  disabled?: boolean;
}

export type OpenCodeMcpServerConfig = OpenCodeLocalConfig | OpenCodeRemoteConfig;
export type AgentMcpServerConfig = McpServerConfig | OpenCodeMcpServerConfig;

export interface OpenCodeMcpSection {
  timeout?: Record<string, number>;
  servers?: Record<string, OpenCodeMcpServerConfig>;
  [key: string]: unknown;
}

export interface McpConfigFile {
  $schema?: string;
  mcpServers?: Record<string, McpServerConfig>;
  mcp?: OpenCodeMcpSection;
  [key: string]: unknown;
}

export interface NormalizedMcpEntry {
  transport: "stdio" | "remote";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

/**
 * Normalizes either an agy (mcpServers) or OpenCode (mcp.servers) server entry
 * into a common inspection representation.
 */
export function normalizeMcpEntry(entry: unknown): NormalizedMcpEntry | null {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    return null;
  }

  const record = entry as Record<string, unknown>;

  // OpenCode native local format: { type: "local", command: [...], environment?: {...} }
  if (record.type === "local" && Array.isArray(record.command)) {
    const cmdParts = record.command.filter((part): part is string => typeof part === "string");
    if (cmdParts.length === 0) {
      return null;
    }
    return {
      transport: "stdio",
      command: cmdParts[0],
      args: cmdParts.slice(1),
      env:
        record.environment &&
        typeof record.environment === "object" &&
        !Array.isArray(record.environment)
          ? (record.environment as Record<string, string>)
          : undefined,
    };
  }

  // OpenCode native remote format: { type: "remote", url: "...", headers?: {...} }
  if (record.type === "remote" && typeof record.url === "string") {
    return {
      transport: "remote",
      url: record.url,
      headers:
        record.headers && typeof record.headers === "object" && !Array.isArray(record.headers)
          ? (record.headers as Record<string, string>)
          : undefined,
    };
  }

  // Standard remote format: { url: "...", headers?: {...} }
  if (typeof record.url === "string") {
    return {
      transport: "remote",
      url: record.url,
      headers:
        record.headers && typeof record.headers === "object" && !Array.isArray(record.headers)
          ? (record.headers as Record<string, string>)
          : undefined,
    };
  }

  // Standard stdio format: { command: "...", args?: [...], env?: {...} }
  if (typeof record.command === "string") {
    const args = Array.isArray(record.args)
      ? record.args.filter((arg): arg is string => typeof arg === "string")
      : [];
    return {
      transport: "stdio",
      command: record.command,
      args,
      env:
        record.env && typeof record.env === "object" && !Array.isArray(record.env)
          ? (record.env as Record<string, string>)
          : undefined,
    };
  }

  return null;
}

export interface AgentAdapter {
  readonly id: "agy" | "opencode";
  readonly displayName: string;
  getDefaultConfigPath(): string;
  loadConfig(customPath?: string): Promise<McpConfigFile>;
  saveConfig(config: McpConfigFile, customPath?: string): Promise<string>;
  getServers(config: McpConfigFile): Record<string, AgentMcpServerConfig>;
  setServerConfig(
    config: McpConfigFile,
    serverKey: string,
    serverConfig: AgentMcpServerConfig
  ): void;
  buildServerConfig(manifest: ServerManifest): {
    key: string;
    config: AgentMcpServerConfig;
  };
  removeServerConfig(
    config: McpConfigFile,
    serverKey: string
  ): { removed: boolean; existingConfig?: AgentMcpServerConfig };
  validateRawConfig(parsed: unknown): {
    valid: boolean;
    reason?: string;
    servers?: Record<string, AgentMcpServerConfig>;
  };
  getSkillsDir(workspaceDir?: string, scope?: "project" | "global"): string;
}
