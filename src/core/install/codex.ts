import os from "node:os";
import path from "node:path";
import { stringify as stringifyToml } from "smol-toml";
import type { ServerManifest } from "../types.js";
import { buildResolvedServerSpec } from "./agy.js";
import {
  ConfigParseError,
  parseTomlSafe,
  readExistingTomlConfig,
  writeFileAtomicSafe,
} from "./fs-safe.js";
import {
  type AgentAdapter,
  type AgentMcpServerConfig,
  type CodexMcpServerConfig,
  type CodexRemoteConfig,
  type CodexStdioConfig,
  extractEnvTemplateVars,
  type InstallScope,
  type McpConfigFile,
} from "./types.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const PURE_DOLLAR_VAR_PATTERN = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/;
const BEARER_DOLLAR_VAR_PATTERN = /^Bearer\s+\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/i;

function safeSetProperty<T>(obj: Record<string, T>, key: string, value: T): void {
  if (FORBIDDEN_KEYS.has(key)) {
    throw new Error(`Invalid configuration key: "${key}"`);
  }
  Object.defineProperty(obj, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function stripUndefinedDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.filter((item) => item !== undefined).map((item) => stripUndefinedDeep(item));
  }
  if (value && typeof value === "object") {
    if (value instanceof Date) {
      return value;
    }
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || FORBIDDEN_KEYS.has(k)) continue;
      Object.defineProperty(clean, k, {
        value: stripUndefinedDeep(v),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return clean;
  }
  return value;
}

export function getCodexHomeDir(): string {
  if (process.env.CODEX_HOME) {
    return process.env.CODEX_HOME;
  }
  return path.join(os.homedir(), ".codex");
}

export function getDefaultCodexConfigPath(): string {
  if (process.env.CODEX_CONFIG_PATH) {
    return process.env.CODEX_CONFIG_PATH;
  }
  return path.join(getCodexHomeDir(), "config.toml");
}

/**
 * Resolves the MCP config path for OpenAI Codex CLI:
 * - global:  ~/.codex/config.toml (or $CODEX_HOME/config.toml)
 * - project: <workspace>/.codex/config.toml
 */
export function getCodexConfigPath(
  scope: InstallScope = "global",
  workspaceDir: string = process.cwd()
): string {
  if (scope === "project") {
    return path.join(workspaceDir, ".codex", "config.toml");
  }
  return getDefaultCodexConfigPath();
}

/**
 * Builds an OpenAI Codex CLI native `[mcp_servers.<key>]` TOML configuration entry.
 * Uses `env_vars` for shell-forwarded env vars, `bearer_token_env_var` for Bearer auth,
 * and `env_http_headers` for custom secret headers so plaintext secrets are never stored.
 */
export function buildCodexServerConfig(manifest: ServerManifest): {
  key: string;
  config: CodexMcpServerConfig;
} {
  const resolved = buildResolvedServerSpec(manifest, "dollar");

  if (resolved.transport === "remote") {
    const config: CodexRemoteConfig = {
      url: resolved.url,
    };
    const envHttpHeaders: Record<string, string> = {};
    const httpHeaders: Record<string, string> = {};

    for (const [hdrKey, hdrVal] of Object.entries(resolved.headers)) {
      const bearerMatch = hdrVal.match(BEARER_DOLLAR_VAR_PATTERN);
      if (hdrKey.toLowerCase() === "authorization" && bearerMatch) {
        config.bearer_token_env_var = bearerMatch[1];
        continue;
      }

      const pureVarMatch = hdrVal.match(PURE_DOLLAR_VAR_PATTERN);
      if (pureVarMatch) {
        safeSetProperty(envHttpHeaders, hdrKey, pureVarMatch[1]);
        continue;
      }

      safeSetProperty(httpHeaders, hdrKey, hdrVal);
    }

    if (Object.keys(envHttpHeaders).length > 0) {
      config.env_http_headers = envHttpHeaders;
    }
    if (Object.keys(httpHeaders).length > 0) {
      config.http_headers = httpHeaders;
    }

    return { key: resolved.key, config };
  }

  const envVarsSet = new Set<string>();
  const staticEnv: Record<string, string> = {};

  for (const [envKey, envVal] of Object.entries(resolved.env)) {
    const pureVarMatch = envVal.match(PURE_DOLLAR_VAR_PATTERN);
    if (pureVarMatch && pureVarMatch[1] === envKey) {
      envVarsSet.add(envKey);
    } else if (pureVarMatch) {
      envVarsSet.add(pureVarMatch[1]);
    } else {
      safeSetProperty(staticEnv, envKey, envVal);
    }
  }

  for (const arg of resolved.args) {
    for (const varName of extractEnvTemplateVars(arg)) {
      envVarsSet.add(varName);
    }
  }

  const config: CodexStdioConfig = {
    command: resolved.command,
    args: resolved.args,
  };
  if (envVarsSet.size > 0) {
    config.env_vars = Array.from(envVarsSet);
  }
  if (Object.keys(staticEnv).length > 0) {
    config.env = staticEnv;
  }

  return { key: resolved.key, config };
}

export async function loadCodexConfig(
  customPath?: string,
  options?: { boundaryDir?: string }
): Promise<McpConfigFile> {
  const targetPath = customPath || getDefaultCodexConfigPath();
  const loaded = await readExistingTomlConfig<McpConfigFile>(targetPath, options);
  if (!loaded) {
    return { mcp_servers: {} };
  }
  if (loaded.mcp_servers === undefined) {
    loaded.mcp_servers = {};
  } else if (
    !loaded.mcp_servers ||
    typeof loaded.mcp_servers !== "object" ||
    Array.isArray(loaded.mcp_servers)
  ) {
    throw new ConfigParseError(
      targetPath,
      `Existing config "${targetPath}" has an invalid "mcp_servers" table.`
    );
  }
  return loaded;
}

export async function saveCodexConfig(
  config: McpConfigFile,
  customPath?: string,
  options?: { boundaryDir?: string }
): Promise<string> {
  const targetPath = customPath || getDefaultCodexConfigPath();
  const cleanConfig = stripUndefinedDeep(config) as Record<string, unknown>;
  const serialized = stringifyToml(cleanConfig).trimEnd() + "\n";
  await writeFileAtomicSafe(targetPath, serialized, {
    mode: 0o600,
    dirMode: 0o700,
    boundaryDir: options?.boundaryDir,
  });
  return targetPath;
}

export function getCodexServers(config: McpConfigFile): Record<string, AgentMcpServerConfig> {
  const raw = config.mcp_servers;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const result: Record<string, AgentMcpServerConfig> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      safeSetProperty(result, key, value as AgentMcpServerConfig);
    }
  }
  return result;
}

export function setCodexServerConfig(
  config: McpConfigFile,
  serverKey: string,
  serverConfig: AgentMcpServerConfig
): void {
  if (!config.mcp_servers || typeof config.mcp_servers !== "object" || Array.isArray(config.mcp_servers)) {
    config.mcp_servers = {};
  }
  safeSetProperty(
    config.mcp_servers as Record<string, CodexMcpServerConfig>,
    serverKey,
    serverConfig as CodexMcpServerConfig
  );
}

export function removeCodexServerConfig(
  config: McpConfigFile,
  serverKey: string
): { removed: boolean; existingConfig?: AgentMcpServerConfig } {
  if (!config.mcp_servers || typeof config.mcp_servers !== "object" || Array.isArray(config.mcp_servers)) {
    return { removed: false };
  }
  if (!Object.prototype.hasOwnProperty.call(config.mcp_servers, serverKey)) {
    return { removed: false };
  }
  const existingConfig = config.mcp_servers[serverKey];
  delete config.mcp_servers[serverKey];
  return { removed: true, existingConfig };
}

export function validateCodexRawConfig(parsed: unknown): {
  valid: boolean;
  reason?: string;
  servers?: Record<string, AgentMcpServerConfig>;
} {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { valid: false, reason: "Root config must be a TOML table" };
  }
  const obj = parsed as Record<string, unknown>;
  if (
    obj.mcp_servers !== undefined &&
    (!obj.mcp_servers || typeof obj.mcp_servers !== "object" || Array.isArray(obj.mcp_servers))
  ) {
    return { valid: false, reason: 'Expected "[mcp_servers]" to be a TOML table' };
  }
  return { valid: true, servers: getCodexServers(obj as McpConfigFile) };
}

export function getCodexSkillsDir(
  workspaceDir: string = process.cwd(),
  scope: InstallScope = "project"
): string {
  if (scope === "global") {
    if (process.env.CODEX_GLOBAL_SKILLS_DIR) {
      return process.env.CODEX_GLOBAL_SKILLS_DIR;
    }
    return path.join(getCodexHomeDir(), "skills");
  }
  return path.join(workspaceDir, ".agents", "skills");
}

export function getCodexHooksPaths(
  workspaceDir: string = process.cwd(),
  scope: InstallScope | "all" = "all"
): string[] {
  const paths: string[] = [];
  if (scope === "all" || scope === "project") {
    paths.push(path.join(workspaceDir, ".codex", "hooks.json"));
  }
  if (scope === "all" || scope === "global") {
    paths.push(path.join(getCodexHomeDir(), "hooks.json"));
  }
  return paths;
}

export const codexAdapter: AgentAdapter = {
  id: "codex",
  displayName: "Codex CLI",
  configFormat: "toml",
  getDefaultConfigPath: getDefaultCodexConfigPath,
  getConfigPath: getCodexConfigPath,
  parseRawConfig: parseTomlSafe,
  loadConfig: loadCodexConfig,
  saveConfig: saveCodexConfig,
  getServers: getCodexServers,
  setServerConfig: setCodexServerConfig,
  buildServerConfig: buildCodexServerConfig,
  removeServerConfig: removeCodexServerConfig,
  validateRawConfig: validateCodexRawConfig,
  getSkillsDir: getCodexSkillsDir,
  getHooksPaths: getCodexHooksPaths,
};
