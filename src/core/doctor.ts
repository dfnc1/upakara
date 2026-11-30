import fs from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import { getCacheFilePath, isCacheValid, loadCache } from "./cache.js";
import { pathExists, readFileSafe } from "./detect/rules.js";
import { getAgentAdapter } from "./install/adapter.js";
import { assertSafeRealTarget } from "./install/fs-safe.js";
import {
  isLocalHostname,
  redactUrlSecrets,
  SECRET_VALUE_PATTERNS,
  SkillSecurityError,
  validateSkillSlug,
} from "./install/security.js";
import {
  type AgentAdapter,
  type AgentMcpServerConfig,
  extractEnvTemplateVars,
  normalizeMcpEntry,
  type SupportedAgent,
} from "./install/types.js";
import { parseSkillMarkdown } from "./skills/parser.js";

export type DoctorStatus = "ok" | "warn" | "error";

export interface DoctorCheck {
  id: string;
  category: "config" | "mcp" | "skill" | "cache";
  status: DoctorStatus;
  target: string;
  message: string;
  hint?: string;
}

export interface DoctorSummary {
  ok: number;
  warn: number;
  error: number;
}

export interface DoctorReport {
  agent: SupportedAgent;
  configPath: string;
  checks: DoctorCheck[];
  summary: DoctorSummary;
}

export interface DoctorOptions {
  agent?: string;
  scope?: "all" | "project" | "global";
  configPath?: string;
  workspaceDir?: string;
  projectSkillsDir?: string;
  globalSkillsDir?: string;
  cachePath?: string;
  env?: Record<string, string | undefined>;
  commandExistsFn?: (cmd: string) => Promise<boolean>;
}

const PLACEHOLDER_ARG_PATTERN = /^<[^>]+>$/;

/**
 * Checks whether a command executable exists on PATH (or at a direct file path).
 */
export async function commandExistsOnPath(
  cmd: string,
  envPath: string = process.env.PATH || ""
): Promise<boolean> {
  if (!cmd || !cmd.trim()) {
    return false;
  }

  const accessMode = process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK;

  if (cmd.includes("/") || cmd.includes("\\")) {
    try {
      await fs.access(cmd, accessMode);
      return true;
    } catch {
      return false;
    }
  }

  const dirs = envPath.split(path.delimiter).filter(Boolean);
  const extensions = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];

  for (const dir of dirs) {
    for (const ext of extensions) {
      const candidate = path.join(dir, `${cmd}${ext}`);
      try {
        await fs.access(candidate, accessMode);
        return true;
      } catch {
        // Continue checking remaining PATH entries
      }
    }
  }

  return false;
}

async function checkSkillsDirectory(
  baseDir: string,
  scope: "project" | "global",
  checks: DoctorCheck[]
): Promise<void> {
  if (!baseDir) return;

  let entries;
  try {
    entries = await fs.readdir(baseDir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    let isDir = entry.isDirectory();
    if (!isDir && entry.isSymbolicLink()) {
      try {
        const targetStat = await fs.stat(path.join(baseDir, entry.name));
        isDir = targetStat.isDirectory();
      } catch {
        continue;
      }
    }
    if (!isDir) continue;

    const skillDir = path.join(baseDir, entry.name);
    const slugCheck = validateSkillSlug(entry.name);
    if (!slugCheck.valid) {
      checks.push({
        id: `skill-slug-${scope}-${entry.name}`,
        category: "skill",
        status: "warn",
        target: skillDir,
        message: `Skill directory "${entry.name}" (${scope}) has an invalid slug.`,
        hint: slugCheck.reason,
      });
      continue;
    }

    const skillMdPath = path.join(skillDir, "SKILL.md");
    const content = await readFileSafe(skillMdPath);
    if (content === null) {
      checks.push({
        id: `skill-missing-md-${scope}-${entry.name}`,
        category: "skill",
        status: "warn",
        target: skillMdPath,
        message: `Skill "${entry.name}" (${scope}) is missing SKILL.md.`,
        hint: `Reinstall with: upakara install skill:${entry.name} --scope ${scope}`,
      });
      continue;
    }

    const parsed = parseSkillMarkdown(content, { name: entry.name });
    if (!parsed.description) {
      checks.push({
        id: `skill-empty-desc-${scope}-${entry.name}`,
        category: "skill",
        status: "warn",
        target: skillMdPath,
        message: `Skill "${entry.name}" (${scope}) SKILL.md has no description.`,
      });
    } else {
      checks.push({
        id: `skill-ok-${scope}-${entry.name}`,
        category: "skill",
        status: "ok",
        target: skillMdPath,
        message: `Skill "${entry.name}" (${scope}) is valid.`,
      });
    }
  }
}

async function checkMcpConfigFile(
  adapter: AgentAdapter,
  targetPath: string,
  idPrefix: string,
  env: Record<string, string | undefined>,
  checkCmd: (cmd: string) => Promise<boolean>,
  checks: DoctorCheck[],
  boundaryDir?: string
): Promise<void> {
  if (boundaryDir) {
    try {
      await assertSafeRealTarget(targetPath, boundaryDir);
    } catch (err: unknown) {
      if (err instanceof SkillSecurityError) {
        checks.push({
          id: `${idPrefix}config-symlink-escape`,
          category: "config",
          status: "error",
          target: targetPath,
          message: err.message,
          hint: "Remove external symbolic links from project configuration paths.",
        });
        return;
      }
      throw err;
    }
  }

  let parsedServers: Record<string, AgentMcpServerConfig> = {};
  const configExists = await pathExists(targetPath);

  if (!configExists) {
    checks.push({
      id: `${idPrefix}config-missing`,
      category: "config",
      status: "warn",
      target: targetPath,
      message: `${adapter.displayName} MCP config file does not exist yet.`,
      hint: "Run `upakara scan --interactive` or `upakara install <server>` to configure tools.",
    });
    return;
  }

  const formatLabel = adapter.configFormat === "toml" ? "TOML" : "JSON";
  try {
    const raw = await fs.readFile(targetPath, "utf-8");
    const parsed = adapter.parseRawConfig
      ? adapter.parseRawConfig(raw)
      : (JSON.parse(raw) as unknown);
    const validation = adapter.validateRawConfig(parsed);
    if (!validation.valid) {
      checks.push({
        id: `${idPrefix}config-invalid-schema`,
        category: "config",
        status: "error",
        target: targetPath,
        message: `Invalid MCP config structure in ${targetPath} (${validation.reason || "invalid schema"}).`,
      });
      return;
    }
    checks.push({
      id: `${idPrefix}config-valid`,
      category: "config",
      status: "ok",
      target: targetPath,
      message: `${adapter.displayName} MCP config ${formatLabel} is valid (${targetPath}).`,
    });
    parsedServers = validation.servers || {};
  } catch (err: unknown) {
    checks.push({
      id: `${idPrefix}config-invalid-${formatLabel.toLowerCase()}`,
      category: "config",
      status: "error",
      target: targetPath,
      message: `Failed to parse ${formatLabel} in ${targetPath}: ${err instanceof Error ? err.message : String(err)}`,
      hint: `Fix the ${formatLabel} syntax or restore from a .bak backup file.`,
    });
    return;
  }

  // If this is an agy plugin mcp_config.json, verify sibling plugin.json exists
  if (
    adapter.id === "agy" &&
    path.basename(targetPath) === "mcp_config.json" &&
    path.basename(path.dirname(path.dirname(targetPath))) === "plugins"
  ) {
    const pluginManifestPath = path.join(path.dirname(targetPath), "plugin.json");
    if (!(await pathExists(pluginManifestPath))) {
      checks.push({
        id: `${idPrefix}plugin-manifest-missing`,
        category: "config",
        status: "warn",
        target: pluginManifestPath,
        message: `Antigravity plugin directory is missing plugin.json (${pluginManifestPath}).`,
        hint: 'Add {"name": "upakara"} to plugin.json so agy discovers this project plugin.',
      });
    }
  }

  for (const [serverKey, entry] of Object.entries(parsedServers)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      checks.push({
        id: `${idPrefix}mcp-invalid-${serverKey}`,
        category: "mcp",
        status: "error",
        target: serverKey,
        message: `MCP entry "${serverKey}" is malformed.`,
      });
      continue;
    }

    const normalized = normalizeMcpEntry(entry);
    if (!normalized) {
      checks.push({
        id: `${idPrefix}mcp-incomplete-${serverKey}`,
        category: "mcp",
        status: "error",
        target: serverKey,
        message: `MCP "${serverKey}" is missing valid command or url configuration.`,
      });
      continue;
    }

    const warnedEnvVars = new Set<string>();
    const checkReferencedEnvVar = (varName: string, contextLabel: string) => {
      if (warnedEnvVars.has(varName)) return;
      if (!env[varName]) {
        warnedEnvVars.add(varName);
        checks.push({
          id: `${idPrefix}mcp-env-unset-${serverKey}-${varName}`,
          category: "mcp",
          status: "warn",
          target: serverKey,
          message: `MCP "${serverKey}" requires environment variable "${varName}" (${contextLabel}), which is currently unset.`,
          hint: `Export ${varName} in your shell before starting ${adapter.displayName}.`,
        });
      }
    };

    if (normalized.transport === "remote" && normalized.url) {
      const safeUrl = redactUrlSecrets(normalized.url);
      try {
        const parsedUrl = new URL(normalized.url);
        if (
          (parsedUrl.protocol === "http:" || parsedUrl.protocol === "ws:") &&
          !isLocalHostname(parsedUrl.hostname)
        ) {
          checks.push({
            id: `${idPrefix}mcp-http-${serverKey}`,
            category: "mcp",
            status: "warn",
            target: serverKey,
            message: `Remote MCP "${serverKey}" uses unencrypted ${parsedUrl.protocol.replace(":", "").toUpperCase()} (${safeUrl}).`,
            hint: "Prefer https:// or wss:// endpoints when communicating over public networks.",
          });
        } else {
          checks.push({
            id: `${idPrefix}mcp-remote-ok-${serverKey}`,
            category: "mcp",
            status: "ok",
            target: serverKey,
            message: `Remote MCP "${serverKey}" URL is valid (${safeUrl}).`,
          });
        }
      } catch {
        checks.push({
          id: `${idPrefix}mcp-url-invalid-${serverKey}`,
          category: "mcp",
          status: "error",
          target: serverKey,
          message: `Remote MCP "${serverKey}" has invalid URL: "${safeUrl}".`,
        });
      }

      if (normalized.headers) {
        for (const [hdrKey, hdrVal] of Object.entries(normalized.headers)) {
          if (typeof hdrVal !== "string") continue;
          for (const varName of extractEnvTemplateVars(hdrVal)) {
            checkReferencedEnvVar(varName, `for header ${hdrKey}`);
          }
        }
      }
      const isSafeEnvVarName = (v: string): boolean =>
        /^[A-Za-z_][A-Za-z0-9_]*$/.test(v) && !SECRET_VALUE_PATTERNS.some((r) => r.pattern.test(v));

      if (normalized.bearerTokenEnvVar) {
        if (isSafeEnvVarName(normalized.bearerTokenEnvVar)) {
          checkReferencedEnvVar(normalized.bearerTokenEnvVar, "for bearer_token_env_var");
        } else {
          checks.push({
            id: `${idPrefix}mcp-invalid-bearer-env-${serverKey}`,
            category: "mcp",
            status: "warn",
            target: serverKey,
            message: `Remote MCP "${serverKey}" sets bearer_token_env_var to a literal/invalid value instead of an environment variable name.`,
            hint: 'Set bearer_token_env_var to the bare variable name (e.g. "MCP_TOKEN"), without "$" or literal tokens.',
          });
        }
      }
      if (normalized.envHttpHeaders) {
        for (const [hdrKey, varName] of Object.entries(normalized.envHttpHeaders)) {
          if (isSafeEnvVarName(varName)) {
            checkReferencedEnvVar(varName, `for header ${hdrKey}`);
          } else {
            checks.push({
              id: `${idPrefix}mcp-invalid-header-env-${serverKey}-${hdrKey}`,
              category: "mcp",
              status: "warn",
              target: serverKey,
              message: `Remote MCP "${serverKey}" sets env_http_headers.${hdrKey} to a literal/invalid value instead of an environment variable name.`,
              hint: `Set env_http_headers.${hdrKey} to an environment variable name without literal secrets.`,
            });
          }
        }
      }
      continue;
    }

    if (normalized.transport === "stdio" && normalized.command) {
      const available = await checkCmd(normalized.command);
      if (available) {
        checks.push({
          id: `${idPrefix}mcp-cmd-ok-${serverKey}`,
          category: "mcp",
          status: "ok",
          target: serverKey,
          message: `MCP "${serverKey}" runtime "${normalized.command}" is available.`,
        });
      } else {
        checks.push({
          id: `${idPrefix}mcp-cmd-missing-${serverKey}`,
          category: "mcp",
          status: "error",
          target: serverKey,
          message: `MCP "${serverKey}" runtime "${normalized.command}" was not found on PATH.`,
          hint: `Install "${normalized.command}" or verify your PATH configuration.`,
        });
      }

      const args = normalized.args || [];
      const placeholders = args.filter((arg) => PLACEHOLDER_ARG_PATTERN.test(arg));
      if (placeholders.length > 0) {
        checks.push({
          id: `${idPrefix}mcp-placeholder-${serverKey}`,
          category: "mcp",
          status: "warn",
          target: serverKey,
          message: `MCP "${serverKey}" contains unfilled argument placeholder(s): ${placeholders.join(", ")}.`,
          hint: `Update ${targetPath} with concrete values before running ${adapter.displayName}.`,
        });
      }

      if (normalized.env) {
        for (const [envKey, envVal] of Object.entries(normalized.env)) {
          if (typeof envVal !== "string") continue;
          for (const varName of extractEnvTemplateVars(envVal)) {
            checkReferencedEnvVar(varName, `for ${envKey}`);
          }
        }
      }

      if (normalized.envVars) {
        for (const varName of normalized.envVars) {
          if (
            /^[A-Za-z_][A-Za-z0-9_]*$/.test(varName) &&
            !SECRET_VALUE_PATTERNS.some((r) => r.pattern.test(varName))
          ) {
            checkReferencedEnvVar(varName, "in env_vars");
          }
        }
      }

      for (const arg of args) {
        for (const varName of extractEnvTemplateVars(arg)) {
          checkReferencedEnvVar(varName, "referenced in args");
        }
      }
    }
  }
}

/**
 * Runs diagnostic checks across agent MCP configuration (project & global),
 * runtimes, env vars, skills, and cache.
 */
export async function runDoctor(options: DoctorOptions = {}): Promise<DoctorReport> {
  const adapter = getAgentAdapter(options.agent || "agy");
  const scope = options.scope || "all";
  const workspaceDir = options.workspaceDir || process.cwd();
  const env = options.env || process.env;
  const checkCmd =
    options.commandExistsFn || ((cmd: string) => commandExistsOnPath(cmd, env.PATH));
  const checks: DoctorCheck[] = [];

  const primaryConfigPath =
    options.configPath ||
    adapter.getConfigPath(scope === "project" ? "project" : "global", workspaceDir);

  // 1 & 2. Check MCP config files and server entries
  if (options.configPath) {
    await checkMcpConfigFile(adapter, options.configPath, "", env, checkCmd, checks);
  } else {
    if (scope === "project") {
      await checkMcpConfigFile(
        adapter,
        adapter.getConfigPath("project", workspaceDir),
        "",
        env,
        checkCmd,
        checks,
        workspaceDir
      );
    } else if (scope === "global") {
      await checkMcpConfigFile(
        adapter,
        adapter.getConfigPath("global", workspaceDir),
        "",
        env,
        checkCmd,
        checks
      );
    } else {
      const projectPath = adapter.getConfigPath("project", workspaceDir);
      const globalPath = adapter.getConfigPath("global", workspaceDir);
      const hasProjectConfig = await pathExists(projectPath);

      if (hasProjectConfig) {
        await checkMcpConfigFile(
          adapter,
          projectPath,
          "project-",
          env,
          checkCmd,
          checks,
          workspaceDir
        );
      }
      await checkMcpConfigFile(adapter, globalPath, "", env, checkCmd, checks);
    }
  }

  // 3. Check installed skills
  const isIsolatedTest = Boolean(options.configPath);
  const projectSkillsDir =
    options.projectSkillsDir ??
    (options.configPath && !options.workspaceDir
      ? path.join(path.dirname(options.configPath), "skills")
      : scope === "global"
        ? ""
        : adapter.getSkillsDir(workspaceDir, "project"));
  const globalSkillsDir =
    options.globalSkillsDir ??
    (isIsolatedTest || scope === "project" ? "" : adapter.getSkillsDir(workspaceDir, "global"));

  await checkSkillsDirectory(projectSkillsDir, "project", checks);
  await checkSkillsDirectory(globalSkillsDir, "global", checks);

  // 4. Check registry cache health
  const resolvedCachePath = getCacheFilePath(options.cachePath);
  if (!(await pathExists(resolvedCachePath))) {
    checks.push({
      id: "cache-empty",
      category: "cache",
      status: "ok",
      target: resolvedCachePath,
      message: "Local registry cache not initialized yet (will populate on first search/new).",
    });
  } else {
    const cache = await loadCache(resolvedCachePath);
    if (!cache) {
      checks.push({
        id: "cache-corrupt",
        category: "cache",
        status: "warn",
        target: resolvedCachePath,
        message: "Local registry cache file is invalid or corrupted.",
        hint: "Run `upakara new` while online to rebuild the cache.",
      });
    } else if (!isCacheValid(cache)) {
      checks.push({
        id: "cache-stale",
        category: "cache",
        status: "warn",
        target: resolvedCachePath,
        message: `Local registry cache is older than 24 hours (${cache.servers.length} servers cached).`,
        hint: "Run `upakara new` to refresh local metadata.",
      });
    } else {
      checks.push({
        id: "cache-fresh",
        category: "cache",
        status: "ok",
        target: resolvedCachePath,
        message: `Local registry cache is fresh (${cache.servers.length} servers cached).`,
      });
    }
  }

  const summary: DoctorSummary = { ok: 0, warn: 0, error: 0 };
  for (const check of checks) {
    summary[check.status]++;
  }

  return {
    agent: adapter.id,
    configPath: primaryConfigPath,
    checks,
    summary,
  };
}
