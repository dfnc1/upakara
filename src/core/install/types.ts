import type { ServerManifest } from "../types.js";

export type SupportedAgent = "agy" | "opencode" | "claude" | "cursor";
export type InstallScope = "project" | "global";
export type EnvTemplateSyntax = "dollar" | "opencode" | "cursor";

export interface StdioConfig {
  type?: "stdio";
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface RemoteConfig {
  type?: "http" | "sse" | "streamable-http";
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

const ENV_TEMPLATE_GLOBAL_PATTERN =
  /\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]*)\}|\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g;

/**
 * Extracts referenced environment variable names across agy/Claude (${VAR}),
 * OpenCode ({env:VAR}), and Cursor (${env:VAR}) template syntaxes.
 */
export function extractEnvTemplateVars(text: string): string[] {
  const vars: string[] = [];
  for (const match of text.matchAll(ENV_TEMPLATE_GLOBAL_PATTERN)) {
    const varName = match[1] || match[2];
    if (varName) {
      vars.push(varName);
    }
  }
  return vars;
}

/**
 * Normalizes an agy, OpenCode, Claude Code, or Cursor server entry into a
 * common inspection representation.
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

  // OpenCode or Claude/standard remote format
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

  // Standard stdio format (agy, Claude Code, Cursor): { command: "...", args?: [...], env?: {...} }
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
  readonly id: SupportedAgent;
  readonly displayName: string;
  getDefaultConfigPath(): string;
  getConfigPath(scope?: InstallScope, workspaceDir?: string): string;
  loadConfig(customPath?: string, options?: { boundaryDir?: string }): Promise<McpConfigFile>;
  saveConfig(
    config: McpConfigFile,
    customPath?: string,
    options?: { boundaryDir?: string }
  ): Promise<string>;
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
  getSkillsDir(workspaceDir?: string, scope?: InstallScope): string;
  getHooksPaths(workspaceDir?: string, scope?: InstallScope | "all"): string[];
}
