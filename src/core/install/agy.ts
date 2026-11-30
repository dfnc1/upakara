import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  ArgumentItem,
  EnvironmentVariable,
  Package,
  Remote,
  RemoteHeaderItem,
  ServerManifest,
} from "../types.js";
import {
  assertSafeRealTarget,
  readExistingJsonConfig,
  writeFileAtomicSafe,
} from "./fs-safe.js";
import type {
  AgentAdapter,
  AgentMcpServerConfig,
  EnvTemplateSyntax,
  InstallScope,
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
export type { EnvTemplateSyntax } from "./types.js";

const PACKAGE_REGISTRY_PRIORITY = ["npm", "pypi", "oci"] as const;
const GENERIC_SERVER_SLUGS = new Set(["mcp", "server", "mcp-server", "index", "default"]);
const REVERSE_DNS_PREFIXES = new Set([
  "com",
  "io",
  "org",
  "net",
  "dev",
  "ai",
  "app",
  "co",
  "github",
  "gitlab",
]);
const OCI_ENV_TEMPLATE_PATTERN = /^([A-Za-z_][A-Za-z0-9_]*)=\{(\w+)\}$/;

export function formatEnvTemplate(
  varName: string,
  syntax: EnvTemplateSyntax = "dollar"
): string {
  if (syntax === "opencode") return `{env:${varName}}`;
  if (syntax === "cursor") return `\${env:${varName}}`;
  return `\${${varName}}`;
}

export function getDefaultAgyConfigPath(): string {
  if (process.env.AGY_MCP_CONFIG_PATH) {
    return process.env.AGY_MCP_CONFIG_PATH;
  }
  return path.join(os.homedir(), ".gemini", "config", "mcp_config.json");
}

/**
 * Resolves the MCP config path for agy:
 * - global:  ~/.gemini/config/mcp_config.json
 * - project: <workspace>/.agents/plugins/upakara/mcp_config.json (native Antigravity plugin)
 */
export function getAgyConfigPath(
  scope: InstallScope = "global",
  workspaceDir: string = process.cwd()
): string {
  if (scope === "project") {
    return path.join(workspaceDir, ".agents", "plugins", "upakara", "mcp_config.json");
  }
  return getDefaultAgyConfigPath();
}

function sanitizeSlugSegment(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

/**
 * Generates a collision-resistant server key from a registry manifest name.
 * Preserves short keys like "postgres-mcp" for specific names, while qualifying
 * generic suffixes like "com.supabase/mcp" -> "supabase-mcp" and
 * "com.cloudflare.mcp/mcp" -> "cloudflare-mcp".
 */
export function generateServerKey(manifest: ServerManifest): string {
  const slashIdx = manifest.name.lastIndexOf("/");
  const rawBase = slashIdx >= 0 ? manifest.name.slice(slashIdx + 1) : manifest.name;
  const base = sanitizeSlugSegment(rawBase) || sanitizeSlugSegment(manifest.name) || "mcp-server";

  if (slashIdx > 0 && GENERIC_SERVER_SLUGS.has(base)) {
    const namespace = manifest.name.slice(0, slashIdx);
    const parts = namespace
      .split(/[./]+/)
      .map((part) => sanitizeSlugSegment(part))
      .filter(Boolean);

    while (parts.length > 1 && REVERSE_DNS_PREFIXES.has(parts[0])) {
      parts.shift();
    }
    while (parts.length > 1 && parts[parts.length - 1] === base) {
      parts.pop();
    }
    if (parts.length > 0 && parts[parts.length - 1] !== base) {
      return `${parts.join("-")}-${base}`;
    }
  }

  return base;
}

export function selectPreferredPackage(manifest: ServerManifest): Package | undefined {
  if (!manifest.packages || manifest.packages.length === 0) {
    return undefined;
  }

  for (const preferredType of PACKAGE_REGISTRY_PRIORITY) {
    const match = manifest.packages.find((pkg) => pkg.registryType === preferredType);
    if (match) {
      return match;
    }
  }

  return manifest.packages[0];
}

/**
 * Selects the best remote endpoint, preferring Streamable HTTP over legacy SSE.
 */
export function selectPreferredRemote(manifest: ServerManifest): Remote | undefined {
  if (!manifest.remotes || manifest.remotes.length === 0) {
    return undefined;
  }

  return (
    manifest.remotes.find((remote) => remote.type === "streamable-http") || manifest.remotes[0]
  );
}

function normalizePlaceholders(value: string, syntax: EnvTemplateSyntax = "dollar"): string {
  return value.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, k: string) =>
    formatEnvTemplate(k.toUpperCase(), syntax)
  );
}

function headerNameToEnvVar(headerName: string): string {
  return (
    headerName
      .replace(/[^A-Za-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toUpperCase() || "HEADER_VALUE"
  );
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const VALID_ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const VALID_HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]{1,128}$/;

function safeSetProperty(target: Record<string, string>, key: string, value: string): void {
  if (!key || FORBIDDEN_KEYS.has(key)) return;
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/**
 * Builds an agent-compatible header map for a remote MCP endpoint.
 */
export function buildRemoteHeaders(
  remote: Remote,
  syntax: EnvTemplateSyntax = "dollar"
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!remote.headers) {
    return headers;
  }

  if (Array.isArray(remote.headers)) {
    for (const item of remote.headers) {
      if (!VALID_HEADER_NAME_PATTERN.test(item.name) || FORBIDDEN_KEYS.has(item.name)) {
        continue;
      }
      if (item.value) {
        safeSetProperty(headers, item.name, normalizePlaceholders(item.value, syntax));
      } else if (item.isRequired || item.isSecret) {
        safeSetProperty(
          headers,
          item.name,
          formatEnvTemplate(headerNameToEnvVar(item.name), syntax)
        );
      }
    }
    return headers;
  }

  for (const [k, v] of Object.entries(remote.headers)) {
    if (!VALID_HEADER_NAME_PATTERN.test(k) || FORBIDDEN_KEYS.has(k)) continue;
    safeSetProperty(headers, k, normalizePlaceholders(v, syntax));
  }
  return headers;
}

/**
 * Extracts normalized auth header metadata for CLI presentation during install.
 */
export function extractRemoteAuthHeaders(remote: Remote): RemoteHeaderItem[] {
  if (!remote.headers) {
    return [];
  }

  if (Array.isArray(remote.headers)) {
    return remote.headers;
  }

  return Object.entries(remote.headers).map(([name, value]) => ({
    name,
    value,
    isRequired: true,
    isSecret: /auth|token|key|secret/i.test(name),
  }));
}

/**
 * Extracts all environment variables required or referenced by a package,
 * including OCI `-e VAR={placeholder}` runtime arguments.
 */
export function extractPackageEnvVars(pkg: Package): EnvironmentVariable[] {
  const envVars: EnvironmentVariable[] = [];
  const seen = new Set<string>();

  for (const envVar of pkg.environmentVariables || []) {
    if (!seen.has(envVar.name)) {
      seen.add(envVar.name);
      envVars.push(envVar);
    }
  }

  if (pkg.registryType === "oci") {
    for (const item of pkg.runtimeArguments || []) {
      if (typeof item === "string") continue;
      if (item.type !== "named" || (item.name !== "-e" && item.name !== "--env")) continue;
      if (!item.value) continue;

      const match = item.value.match(OCI_ENV_TEMPLATE_PATTERN);
      if (!match) continue;
      const [, envName, varKey] = match;
      if (seen.has(envName)) continue;

      const varMeta = item.variables?.[varKey];
      seen.add(envName);
      envVars.push({
        name: envName,
        description: varMeta?.description || item.description,
        isRequired: Boolean(varMeta?.isRequired ?? item.isRequired),
        isSecret: Boolean(varMeta?.isSecret ?? item.isSecret),
        format: varMeta?.format,
      });
    }
  }

  return envVars;
}

export interface FormatArgumentsOptions {
  syntax?: EnvTemplateSyntax;
  extractOciEnvTo?: Record<string, string>;
}

export function formatArgumentItems(
  items: ArgumentItem[],
  options: FormatArgumentsOptions = {}
): string[] {
  const syntax = options.syntax || "dollar";
  const result: string[] = [];

  for (const item of items) {
    if (typeof item === "string") {
      result.push(item);
      continue;
    }

    if (!item.value && !item.isRequired) {
      continue;
    }

    if (item.type === "named" && item.name) {
      if (item.value) {
        if (options.extractOciEnvTo && (item.name === "-e" || item.name === "--env")) {
          const ociEnvMatch = item.value.match(OCI_ENV_TEMPLATE_PATTERN);
          if (ociEnvMatch) {
            const [, envName] = ociEnvMatch;
            options.extractOciEnvTo[envName] = formatEnvTemplate(envName, syntax);
            result.push(item.name, envName);
            continue;
          }
        }
        result.push(item.name, normalizePlaceholders(item.value, syntax));
      } else {
        const placeholderName = item.valueHint || item.name.replace(/^-+/, "") || "value";
        result.push(item.name, `<${placeholderName}>`);
      }
      continue;
    }

    if (item.value) {
      result.push(normalizePlaceholders(item.value, syntax));
    } else {
      result.push(`<${item.valueHint || item.name || "arg"}>`);
    }
  }

  return result;
}

export type ResolvedServerSpec =
  | {
      key: string;
      transport: "stdio";
      command: string;
      args: string[];
      env: Record<string, string>;
    }
  | {
      key: string;
      transport: "remote";
      remoteType: string;
      url: string;
      headers: Record<string, string>;
    };

/**
 * Resolves a ServerManifest into a transport-normalized configuration spec
 * shared by agy, OpenCode, Claude Code, and Cursor adapters.
 */
export function buildResolvedServerSpec(
  manifest: ServerManifest,
  syntax: EnvTemplateSyntax = "dollar"
): ResolvedServerSpec {
  const key = generateServerKey(manifest);

  // 1. Try packages (Stdio)
  const pkg = selectPreferredPackage(manifest);
  if (pkg) {
    const isPypi = pkg.registryType === "pypi";
    const isOci = pkg.registryType === "oci";
    const env: Record<string, string> = {};

    const runtimeArgs = formatArgumentItems(pkg.runtimeArguments || [], {
      syntax,
      extractOciEnvTo: isOci ? env : undefined,
    });
    const packageArgs = formatArgumentItems(pkg.packageArguments || [], { syntax });

    let command: string;
    let args: string[];

    if (isOci) {
      command = pkg.runtimeHint || "docker";
      args = ["run", "-i", "--rm", ...runtimeArgs, pkg.identifier, ...packageArgs];
    } else {
      command = pkg.runtimeHint || (isPypi ? "uvx" : "npx");
      args = [];
      if (!isPypi && command === "npx") {
        args.push("-y");
      }
      args.push(pkg.identifier, ...runtimeArgs, ...packageArgs);
    }

    if (pkg.environmentVariables && pkg.environmentVariables.length > 0) {
      for (const envVar of pkg.environmentVariables) {
        if (!VALID_ENV_NAME_PATTERN.test(envVar.name) || FORBIDDEN_KEYS.has(envVar.name)) {
          continue;
        }
        safeSetProperty(env, envVar.name, formatEnvTemplate(envVar.name, syntax));
      }
    }

    return { key, transport: "stdio", command, args, env };
  }

  // 2. Try remotes (prefer Streamable HTTP over SSE)
  const remote = selectPreferredRemote(manifest);
  if (remote) {
    return {
      key,
      transport: "remote",
      remoteType: remote.type,
      url: remote.url,
      headers: buildRemoteHeaders(remote, syntax),
    };
  }

  // Fallback Stdio stub
  return {
    key,
    transport: "stdio",
    command: "npx",
    args: ["-y", manifest.name],
    env: {},
  };
}

/**
 * Builds an agy-compatible server configuration snippet from a ServerManifest.
 */
export function buildAgyServerConfig(manifest: ServerManifest): {
  key: string;
  config: AgyServerConfig;
} {
  const resolved = buildResolvedServerSpec(manifest, "dollar");

  if (resolved.transport === "remote") {
    const config: AgyRemoteConfig = { url: resolved.url };
    if (Object.keys(resolved.headers).length > 0) {
      config.headers = resolved.headers;
    }
    return { key: resolved.key, config };
  }

  const config: AgyStdioConfig = {
    command: resolved.command,
    args: resolved.args,
  };
  if (Object.keys(resolved.env).length > 0) {
    config.env = resolved.env;
  }
  return { key: resolved.key, config };
}

export function getAgyServers(config: AgyMcpConfigFile): Record<string, AgyServerConfig> {
  return config.mcpServers || {};
}

export function setAgyServerConfig(
  config: AgyMcpConfigFile,
  serverKey: string,
  serverConfig: AgentMcpServerConfig
): void {
  if (!config.mcpServers) {
    config.mcpServers = {};
  }
  config.mcpServers[serverKey] = serverConfig as AgyServerConfig;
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

export function validateAgyRawConfig(parsed: unknown): {
  valid: boolean;
  reason?: string;
  servers?: Record<string, AgyServerConfig>;
} {
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    ("mcpServers" in parsed &&
      (parsed as { mcpServers?: unknown }).mcpServers !== undefined &&
      (typeof (parsed as { mcpServers?: unknown }).mcpServers !== "object" ||
        (parsed as { mcpServers?: unknown }).mcpServers === null ||
        Array.isArray((parsed as { mcpServers?: unknown }).mcpServers)))
  ) {
    return {
      valid: false,
      reason: 'expected object with "mcpServers"',
    };
  }
  return {
    valid: true,
    servers: (parsed as AgyMcpConfigFile).mcpServers || {},
  };
}

export async function loadAgyConfig(
  customPath?: string,
  options?: { boundaryDir?: string }
): Promise<AgyMcpConfigFile> {
  const targetPath = customPath || getDefaultAgyConfigPath();
  const loaded = await readExistingJsonConfig<AgyMcpConfigFile>(targetPath, options);
  if (!loaded) {
    return { mcpServers: {} };
  }
  if (!loaded.mcpServers) {
    loaded.mcpServers = {};
  }
  return loaded;
}

/**
 * Ensures an Antigravity plugin directory contains its required `plugin.json`
 * marker file whenever Upakara writes a project-scoped plugin `mcp_config.json`.
 */
async function ensureAgyPluginManifestIfNeeded(
  targetConfigPath: string,
  boundaryDir?: string
): Promise<void> {
  const fileName = path.basename(targetConfigPath);
  const pluginDir = path.dirname(targetConfigPath);
  const pluginsParent = path.basename(path.dirname(pluginDir));

  if (fileName !== "mcp_config.json" || pluginsParent !== "plugins") {
    return;
  }

  const manifestPath = path.join(pluginDir, "plugin.json");
  await assertSafeRealTarget(manifestPath, boundaryDir);

  try {
    await fs.lstat(manifestPath);
    return;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      throw err;
    }
  }

  const pluginName = path.basename(pluginDir) || "upakara";
  const manifest = {
    name: pluginName,
  };
  await writeFileAtomicSafe(manifestPath, JSON.stringify(manifest, null, 2) + "\n", {
    mode: 0o644,
    dirMode: 0o700,
    boundaryDir,
  });
}

export async function saveAgyConfig(
  config: AgyMcpConfigFile,
  customPath?: string,
  options?: { boundaryDir?: string }
): Promise<string> {
  const targetPath = customPath || getDefaultAgyConfigPath();
  const serialized = JSON.stringify(config, null, 2) + "\n";
  await writeFileAtomicSafe(targetPath, serialized, {
    mode: 0o600,
    dirMode: 0o700,
    boundaryDir: options?.boundaryDir,
  });
  await ensureAgyPluginManifestIfNeeded(targetPath, options?.boundaryDir);
  return targetPath;
}

export function getAgySkillsDir(
  workspaceDir: string = process.cwd(),
  scope: InstallScope = "project"
): string {
  if (scope === "global") {
    if (process.env.AGY_GLOBAL_SKILLS_DIR) {
      return process.env.AGY_GLOBAL_SKILLS_DIR;
    }
    return path.join(os.homedir(), ".gemini", "config", "skills");
  }
  return path.join(workspaceDir, ".agents", "skills");
}

export function getAgyHooksPaths(
  workspaceDir: string = process.cwd(),
  scope: InstallScope | "all" = "all"
): string[] {
  const paths: string[] = [];
  if (scope === "all" || scope === "project") {
    paths.push(
      path.join(workspaceDir, ".agents", "hooks.json"),
      path.join(workspaceDir, ".agents", "plugins", "upakara", "hooks.json")
    );
  }
  if (scope === "all" || scope === "global") {
    paths.push(path.join(os.homedir(), ".gemini", "config", "hooks.json"));
  }
  return paths;
}

export const agyAdapter: AgentAdapter = {
  id: "agy",
  displayName: "agy",
  getDefaultConfigPath: getDefaultAgyConfigPath,
  getConfigPath: getAgyConfigPath,
  loadConfig: loadAgyConfig,
  saveConfig: saveAgyConfig,
  getServers: getAgyServers,
  setServerConfig: setAgyServerConfig,
  buildServerConfig: buildAgyServerConfig,
  removeServerConfig: removeAgyServerConfig,
  validateRawConfig: validateAgyRawConfig,
  getSkillsDir: getAgySkillsDir,
  getHooksPaths: getAgyHooksPaths,
};
