import path from "node:path";
import pc from "picocolors";
import { getAgentAdapter } from "../../core/install/adapter.js";
import { ConfigParseError } from "../../core/install/fs-safe.js";
import {
  redactMcpConfigForDisplay,
  SkillSecurityError,
} from "../../core/install/security.js";
import { listInstalledSkills } from "../../core/install/skill.js";
import {
  type AgentMcpServerConfig,
  extractEnvTemplateVars,
  normalizeMcpEntry,
} from "../../core/install/types.js";

export interface ListCommandOptions {
  agent?: string;
  type?: "all" | "mcp" | "skill";
  scope?: "all" | "project" | "global";
  configPath?: string;
  workspaceDir?: string;
  projectSkillsDir?: string;
  globalSkillsDir?: string;
  json?: boolean;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

interface ScopedServerRecord {
  key: string;
  scope?: "project" | "global";
  configPath: string;
  entry: AgentMcpServerConfig;
}

export async function listCommand(options: ListCommandOptions = {}): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;

  const agentName = options.agent || "agy";
  let adapter;
  try {
    adapter = getAgentAdapter(agentName);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    errLog(pc.red(`Error: ${msg}`));
    process.exitCode = 1;
    return 1;
  }

  const listType = options.type || "all";
  const listScope = options.scope || "all";
  const workspaceDir = options.workspaceDir || process.cwd();

  const includeMcp = listType === "all" || listType === "mcp";
  const includeSkill = listType === "all" || listType === "skill";

  const scopedServers: ScopedServerRecord[] = [];
  const mergedServers: Record<string, AgentMcpServerConfig> = {};
  let primaryConfigPath =
    options.configPath ||
    adapter.getConfigPath(listScope === "project" ? "project" : "global", workspaceDir);

  if (includeMcp) {
    try {
      if (options.configPath) {
        const cfg = await adapter.loadConfig(options.configPath);
        const servers = adapter.getServers(cfg);
        for (const [key, entry] of Object.entries(servers)) {
          mergedServers[key] = entry;
          scopedServers.push({ key, configPath: options.configPath, entry });
        }
      } else {
        const scopesToLoad: Array<"project" | "global"> =
          listScope === "all" ? ["project", "global"] : [listScope];

        for (const scope of scopesToLoad) {
          const cfgPath = adapter.getConfigPath(scope, workspaceDir);
          const loadOpts = scope === "project" ? { boundaryDir: workspaceDir } : undefined;
          const cfg = await adapter.loadConfig(cfgPath, loadOpts);
          const servers = adapter.getServers(cfg);
          for (const [key, entry] of Object.entries(servers)) {
            if (!(key in mergedServers)) {
              mergedServers[key] = entry;
            }
            scopedServers.push({ key, scope, configPath: cfgPath, entry });
          }
          if (scope === "project" && Object.keys(servers).length > 0 && listScope === "project") {
            primaryConfigPath = cfgPath;
          }
        }
      }
    } catch (err: unknown) {
      if (err instanceof SkillSecurityError) {
        errLog(pc.red(`Security Error: ${err.message}`));
      } else if (err instanceof ConfigParseError) {
        errLog(pc.red(`Config Error: ${err.message}`));
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        errLog(pc.red(`Error: ${msg}`));
      }
      process.exitCode = 1;
      return 1;
    }
  }

  // Isolate temp-dir tests when configPath is provided without explicit globalSkillsDir
  const isIsolatedTest = Boolean(options.configPath);
  const resolvedProjectSkillsDir =
    options.projectSkillsDir ??
    (options.configPath && !options.workspaceDir
      ? path.join(path.dirname(options.configPath), "skills")
      : undefined);
  const resolvedGlobalSkillsDir = options.globalSkillsDir ?? (isIsolatedTest ? "" : undefined);

  const skills = includeSkill
    ? await listInstalledSkills(adapter, {
        workspaceDir: options.workspaceDir,
        scope: listScope,
        projectSkillsDir: resolvedProjectSkillsDir,
        globalSkillsDir: resolvedGlobalSkillsDir,
      })
    : [];

  if (options.json) {
    const redactedServers: Record<string, AgentMcpServerConfig> = {};
    for (const [k, v] of Object.entries(mergedServers)) {
      redactedServers[k] = redactMcpConfigForDisplay(v);
    }
    if (listType === "mcp") {
      log(JSON.stringify(redactedServers, null, 2));
    } else if (listType === "skill") {
      log(JSON.stringify(skills, null, 2));
    } else {
      log(JSON.stringify({ mcpServers: redactedServers, skills }, null, 2));
    }
    return 0;
  }

  if (includeMcp) {
    if (scopedServers.length === 0) {
      log(`No MCP servers currently configured in ${adapter.displayName}.`);
      log(pc.dim(`Config file: ${primaryConfigPath}`));
      if (!includeSkill || skills.length === 0) {
        log("");
        log("To discover and install tools, run:");
        log(`  ${pc.cyan("upakara scan")}`);
        log(`  ${pc.cyan("upakara search <query>")}`);
        log("");
        if (!includeSkill) {
          return 0;
        }
      } else {
        log("");
      }
    } else {
      log(`Configured MCP tools in ${adapter.displayName} (${scopedServers.length}):`);
      const uniquePaths = Array.from(new Set(scopedServers.map((s) => s.configPath)));
      log(pc.dim(`Location: ${uniquePaths.join(", ")}`));
      log("");

      for (const item of scopedServers) {
        const safeEntry = redactMcpConfigForDisplay(item.entry);
        const normalized = normalizeMcpEntry(safeEntry);
        const header = pc.bold(pc.cyan(`● ${item.key}`));
        const scopeBadge = item.scope ? ` ${pc.dim(`[${item.scope}]`)}` : "";

        if (normalized?.transport === "remote" && normalized.url) {
          log(`  ${header} ${pc.magenta("[remote]")}${scopeBadge}`);
          log(`    ${pc.dim("URL:")} ${normalized.url}`);
          if (normalized.bearerTokenEnvVar) {
            const isSet = Boolean(process.env[normalized.bearerTokenEnvVar]);
            const status = isSet
              ? pc.green("✓ active in env")
              : pc.yellow("○ not set in shell");
            log(
              `    ${pc.dim("Auth:")} bearer_token_env_var=${pc.dim(normalized.bearerTokenEnvVar)} (${status})`
            );
          }
          if (normalized.envHttpHeaders && Object.keys(normalized.envHttpHeaders).length > 0) {
            log(`    ${pc.dim("Env Headers:")}`);
            for (const [hdrKey, varName] of Object.entries(normalized.envHttpHeaders)) {
              const isSet = Boolean(process.env[varName]);
              const status = isSet
                ? pc.green("✓ active in env")
                : pc.yellow("○ not set in shell");
              log(`      - ${hdrKey}: ${pc.dim(varName)} (${status})`);
            }
          }
          if (normalized.headers && Object.keys(normalized.headers).length > 0) {
            log(`    ${pc.dim("Headers:")}`);
            for (const [hdrKey, hdrVal] of Object.entries(normalized.headers)) {
              const refVar = extractEnvTemplateVars(hdrVal)[0];
              if (refVar) {
                const isSet = Boolean(process.env[refVar]);
                const status = isSet
                  ? pc.green("✓ active in env")
                  : pc.yellow("○ not set in shell");
                log(`      - ${hdrKey}: ${pc.dim(hdrVal)} (${status})`);
              } else {
                log(`      - ${hdrKey}: ${pc.dim(hdrVal)}`);
              }
            }
          }
        } else if (normalized?.transport === "stdio" && normalized.command) {
          const fullCommand = [normalized.command, ...(normalized.args || [])].join(" ");
          log(`  ${header} ${pc.green("[stdio]")}${scopeBadge}`);
          log(`    ${pc.dim("Command:")} ${fullCommand}`);

          if (normalized.envVars && normalized.envVars.length > 0) {
            log(`    ${pc.dim("Env vars:")}`);
            for (const varName of normalized.envVars) {
              const isSet = Boolean(process.env[varName]);
              const status = isSet
                ? pc.green("✓ active in env")
                : pc.yellow("○ not set in shell");
              log(`      - ${varName} (${status})`);
            }
          }

          if (normalized.env && Object.keys(normalized.env).length > 0) {
            log(`    ${pc.dim("Env:")}`);
            for (const [envKey, envVal] of Object.entries(normalized.env)) {
              const rawName = extractEnvTemplateVars(envVal)[0] || envKey;
              const isSet = Boolean(process.env[rawName]);
              const status = isSet
                ? pc.green("✓ active in env")
                : pc.yellow("○ not set in shell");
              log(`      - ${envKey}: ${pc.dim(envVal)} (${status})`);
            }
          }
        }
        log("");
      }
    }
  }

  if (includeSkill) {
    if (skills.length > 0) {
      log(`Installed Agent Skills in ${adapter.displayName} (${skills.length}):`);
      log("");
      for (const skill of skills) {
        const versionText = skill.version ? pc.dim(` v${skill.version}`) : "";
        const scopeBadge = pc.dim(`[${skill.scope}]`);
        log(
          `  ${pc.bold(pc.cyan(`● ${skill.name}`))} ${pc.magenta("[skill]")} ${scopeBadge}${versionText}`
        );
        if (skill.description) {
          log(`    ${skill.description}`);
        }
        log(`    ${pc.dim("Path:")} ${skill.path}`);
        log("");
      }
    } else if (listType === "skill") {
      log(`No agent skills currently installed in ${adapter.displayName}.`);
      log("");
      log("To discover and install skills, run:");
      log(`  ${pc.cyan("upakara search <query> --type skill")}`);
      log(`  ${pc.cyan("upakara scan --interactive")}`);
      log("");
      return 0;
    }
  }

  if (scopedServers.length > 0 || skills.length > 0) {
    log("To remove a tool or skill, run:");
    log(`  ${pc.cyan("upakara uninstall <name>")}`);
    log("");
  }

  return 0;
}
