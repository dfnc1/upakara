import type { ServerManifest } from "../types.js";

export interface StdioConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface RemoteConfig {
  url: string;
}

export type McpServerConfig = StdioConfig | RemoteConfig;

export interface McpConfigFile {
  mcpServers?: Record<string, McpServerConfig>;
  [key: string]: unknown;
}

export interface AgentAdapter {
  readonly id: "agy" | "opencode";
  readonly displayName: string;
  getDefaultConfigPath(): string;
  loadConfig(customPath?: string): Promise<McpConfigFile>;
  saveConfig(config: McpConfigFile, customPath?: string): Promise<string>;
  buildServerConfig(manifest: ServerManifest): {
    key: string;
    config: McpServerConfig;
  };
  removeServerConfig(
    config: McpConfigFile,
    serverKey: string
  ): { removed: boolean; existingConfig?: McpServerConfig };
  getSkillsDir(workspaceDir?: string, scope?: "project" | "global"): string;
}
