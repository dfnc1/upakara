import fs from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import { getCacheFilePath, isCacheValid, loadCache } from "./cache.js";
import { pathExists, readFileSafe } from "./detect/rules.js";
import { getAgentAdapter } from "./install/adapter.js";
import { validateSkillSlug } from "./install/security.js";
import { type AgentMcpServerConfig, normalizeMcpEntry } from "./install/types.js";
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
  agent: "agy" | "opencode";
  configPath: string;
  checks: DoctorCheck[];
  summary: DoctorSummary;
}

export interface DoctorOptions {
  agent?: string;
  configPath?: string;
  workspaceDir?: string;
  projectSkillsDir?: string;
  globalSkillsDir?: string;
  cachePath?: string;
  env?: Record<string, string | undefined>;
  commandExistsFn?: (cmd: string) => Promise<boolean>;
}

const PLACEHOLDER_ARG_PATTERN = /^<[^>]+>$/;
const ENV_TEMPLATE_GLOBAL_PATTERN = /\$\{([A-Za-z0-9_]+)\}|\{env:([A-Za-z0-9_]+)\}/g;

function extractEnvTemplateVars(text: string): string[] {
  const vars: string[] = [];
  for (const match of text.matchAll(ENV_TEMPLATE_GLOBAL_PATTERN)) {
    const varName = match[1] || match[2];
    if (varName) {
      vars.push(varName);
    }
  }
  return vars;
}

function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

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
    if (!entry.isDirectory()) continue;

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

/**
 * Runs diagnostic checks across agent MCP configuration, runtimes, env vars, skills, and cache.
 */
export async function runDoctor(options: DoctorOptions = {}): Promise<DoctorReport> {
  const adapter = getAgentAdapter(options.agent || "agy");
  const configPath = options.configPath || adapter.getDefaultConfigPath();
  const env = options.env || process.env;
  const checkCmd =
    options.commandExistsFn || ((cmd: string) => commandExistsOnPath(cmd, env.PATH));
  const checks: DoctorCheck[] = [];

  // 1. Check MCP configuration file syntax and shape
  let parsedServers: Record<string, AgentMcpServerConfig> = {};
  const configExists = await pathExists(configPath);
  if (!configExists) {
    checks.push({
      id: "config-missing",
      category: "config",
      status: "warn",
      target: configPath,
      message: `${adapter.displayName} MCP config file does not exist yet.`,
      hint: "Run `upakara scan --interactive` or `upakara install <server>` to configure tools.",
    });
  } else {
    try {
      const raw = await fs.readFile(configPath, "utf-8");
      const parsed = JSON.parse(raw) as unknown;
      const validation = adapter.validateRawConfig(parsed);
      if (!validation.valid) {
        checks.push({
          id: "config-invalid-schema",
          category: "config",
          status: "error",
          target: configPath,
          message: `Invalid MCP config structure in ${configPath} (${validation.reason || "invalid schema"}).`,
        });
      } else {
        checks.push({
          id: "config-valid",
          category: "config",
          status: "ok",
          target: configPath,
          message: `${adapter.displayName} MCP config JSON is valid.`,
        });
        parsedServers = validation.servers || {};
      }
    } catch (err: unknown) {
      checks.push({
        id: "config-invalid-json",
        category: "config",
        status: "error",
        target: configPath,
        message: `Failed to parse JSON in ${configPath}: ${err instanceof Error ? err.message : String(err)}`,
        hint: "Fix the JSON syntax or restore from a .bak backup file.",
      });
    }
  }

  // 2. Validate each configured MCP server
  for (const [serverKey, entry] of Object.entries(parsedServers)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      checks.push({
        id: `mcp-invalid-${serverKey}`,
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
        id: `mcp-incomplete-${serverKey}`,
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
          id: `mcp-env-unset-${serverKey}-${varName}`,
          category: "mcp",
          status: "warn",
          target: serverKey,
          message: `MCP "${serverKey}" requires environment variable "${varName}" (${contextLabel}), which is currently unset.`,
          hint: `Export ${varName} in your shell before starting ${adapter.displayName}.`,
        });
      }
    };

    if (normalized.transport === "remote" && normalized.url) {
      try {
        const parsedUrl = new URL(normalized.url);
        if (parsedUrl.protocol === "http:" && !isLocalHost(parsedUrl.hostname)) {
          checks.push({
            id: `mcp-http-${serverKey}`,
            category: "mcp",
            status: "warn",
            target: serverKey,
            message: `Remote MCP "${serverKey}" uses unencrypted HTTP (${normalized.url}).`,
            hint: "Prefer https:// endpoints when communicating over public networks.",
          });
        } else {
          checks.push({
            id: `mcp-remote-ok-${serverKey}`,
            category: "mcp",
            status: "ok",
            target: serverKey,
            message: `Remote MCP "${serverKey}" URL is valid (${normalized.url}).`,
          });
        }
      } catch {
        checks.push({
          id: `mcp-url-invalid-${serverKey}`,
          category: "mcp",
          status: "error",
          target: serverKey,
          message: `Remote MCP "${serverKey}" has invalid URL: "${normalized.url}".`,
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
      continue;
    }

    if (normalized.transport === "stdio" && normalized.command) {
      const available = await checkCmd(normalized.command);
      if (available) {
        checks.push({
          id: `mcp-cmd-ok-${serverKey}`,
          category: "mcp",
          status: "ok",
          target: serverKey,
          message: `MCP "${serverKey}" runtime "${normalized.command}" is available.`,
        });
      } else {
        checks.push({
          id: `mcp-cmd-missing-${serverKey}`,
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
          id: `mcp-placeholder-${serverKey}`,
          category: "mcp",
          status: "warn",
          target: serverKey,
          message: `MCP "${serverKey}" contains unfilled argument placeholder(s): ${placeholders.join(", ")}.`,
          hint: `Update ${configPath} with concrete values before running ${adapter.displayName}.`,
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

      for (const arg of args) {
        for (const varName of extractEnvTemplateVars(arg)) {
          checkReferencedEnvVar(varName, "referenced in args");
        }
      }
    }
  }

  // 3. Check installed skills
  const isIsolatedTest = Boolean(options.configPath);
  const workspaceDir = options.workspaceDir || process.cwd();
  const projectSkillsDir =
    options.projectSkillsDir ??
    (options.configPath && !options.workspaceDir
      ? path.join(path.dirname(options.configPath), "skills")
      : adapter.getSkillsDir(workspaceDir, "project"));
  const globalSkillsDir =
    options.globalSkillsDir ??
    (isIsolatedTest ? "" : adapter.getSkillsDir(workspaceDir, "global"));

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
    configPath,
    checks,
    summary,
  };
}
