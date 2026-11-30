import type { ServerManifest } from "../types.js";

export type SupportedAgent = "agy" | "opencode" | "claude" | "cursor" | "codex";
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

export interface CodexStdioConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  env_vars?: string[];
  enabled?: boolean;
}

export interface CodexRemoteConfig {
  url: string;
  bearer_token_env_var?: string;
  env_http_headers?: Record<string, string>;
  http_headers?: Record<string, string>;
  enabled?: boolean;
}

export type CodexMcpServerConfig = CodexStdioConfig | CodexRemoteConfig;
export type AgentMcpServerConfig =
  | McpServerConfig
  | OpenCodeMcpServerConfig
  | CodexMcpServerConfig;

export interface OpenCodeMcpSection {
  timeout?: Record<string, number>;
  servers?: Record<string, OpenCodeMcpServerConfig>;
  [key: string]: unknown;
}

export interface McpConfigFile {
  $schema?: string;
  mcpServers?: Record<string, McpServerConfig>;
  mcp?: OpenCodeMcpSection;
  mcp_servers?: Record<string, CodexMcpServerConfig>;
  [key: string]: unknown;
}

export interface NormalizedMcpEntry {
  transport: "stdio" | "remote";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  envVars?: string[];
  url?: string;
  headers?: Record<string, string>;
  bearerTokenEnvVar?: string;
  envHttpHeaders?: Record<string, string>;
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

  // OpenCode, Claude, Codex, or standard remote format
  if (typeof record.url === "string") {
    const mergedHeaders: Record<string, string> = {};
    if (record.headers && typeof record.headers === "object" && !Array.isArray(record.headers)) {
      for (const [k, v] of Object.entries(record.headers as Record<string, unknown>)) {
        if (typeof v === "string") mergedHeaders[k] = v;
      }
    }
    if (
      record.http_headers &&
      typeof record.http_headers === "object" &&
      !Array.isArray(record.http_headers)
    ) {
      for (const [k, v] of Object.entries(record.http_headers as Record<string, unknown>)) {
        if (typeof v === "string") mergedHeaders[k] = v;
      }
    }
    const envHttpHeaders: Record<string, string> = {};
    if (
      record.env_http_headers &&
      typeof record.env_http_headers === "object" &&
      !Array.isArray(record.env_http_headers)
    ) {
      for (const [k, v] of Object.entries(record.env_http_headers as Record<string, unknown>)) {
        if (typeof v === "string") envHttpHeaders[k] = v;
      }
    }
    return {
      transport: "remote",
      url: record.url,
      headers: Object.keys(mergedHeaders).length > 0 ? mergedHeaders : undefined,
      bearerTokenEnvVar:
        typeof record.bearer_token_env_var === "string"
          ? record.bearer_token_env_var
          : undefined,
      envHttpHeaders: Object.keys(envHttpHeaders).length > 0 ? envHttpHeaders : undefined,
    };
  }

  // Standard stdio format (agy, Claude Code, Cursor, Codex): { command: "...", args?: [...], env?: {...}, env_vars?: [...] }
  if (typeof record.command === "string") {
    const args = Array.isArray(record.args)
      ? record.args.filter((arg): arg is string => typeof arg === "string")
      : [];
    const envVars = Array.isArray(record.env_vars)
      ? record.env_vars
          .map((item) => {
            if (typeof item === "string") return item;
            if (
              item &&
              typeof item === "object" &&
              typeof (item as Record<string, unknown>).name === "string"
            ) {
              return (item as Record<string, unknown>).name as string;
            }
            return "";
          })
          .filter(Boolean)
      : undefined;
    return {
      transport: "stdio",
      command: record.command,
      args,
      env:
        record.env && typeof record.env === "object" && !Array.isArray(record.env)
          ? (record.env as Record<string, string>)
          : undefined,
      envVars: envVars && envVars.length > 0 ? envVars : undefined,
    };
  }

  return null;
}

export interface AgentAdapter {
  readonly id: SupportedAgent;
  readonly displayName: string;
  readonly configFormat?: "json" | "toml";
  getDefaultConfigPath(): string;
  getConfigPath(scope?: InstallScope, workspaceDir?: string): string;
  parseRawConfig?(raw: string): unknown;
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
