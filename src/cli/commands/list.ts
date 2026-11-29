import path from "node:path";
import pc from "picocolors";
import { getAgentAdapter } from "../../core/install/adapter.js";
import { listInstalledSkills } from "../../core/install/skill.js";
import { normalizeMcpEntry } from "../../core/install/types.js";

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

const ENV_REF_PATTERN = /\$\{([A-Za-z0-9_]+)\}|\{env:([A-Za-z0-9_]+)\}/;

function extractReferencedEnvVar(value: string): string | null {
  const match = value.match(ENV_REF_PATTERN);
  return match ? match[1] || match[2] || null : null;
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
  const targetConfigPath = options.configPath || adapter.getDefaultConfigPath();

  const includeMcp = listType === "all" || listType === "mcp";
  const includeSkill = listType === "all" || listType === "skill";

  const currentConfig = includeMcp ? await adapter.loadConfig(targetConfigPath) : {};
  const servers = includeMcp ? adapter.getServers(currentConfig) : {};
  const serverKeys = Object.keys(servers);

  // Isolate temp-dir tests when configPath is provided without explicit globalSkillsDir
  const isIsolatedTest = Boolean(options.configPath);
  const resolvedProjectSkillsDir =
    options.projectSkillsDir ??
    (options.configPath && !options.workspaceDir
      ? path.join(path.dirname(options.configPath), "skills")
      : undefined);
  const resolvedGlobalSkillsDir =
    options.globalSkillsDir ?? (isIsolatedTest ? "" : undefined);

  const skills = includeSkill
    ? await listInstalledSkills(adapter, {
        workspaceDir: options.workspaceDir,
        scope: listScope,
        projectSkillsDir: resolvedProjectSkillsDir,
        globalSkillsDir: resolvedGlobalSkillsDir,
      })
    : [];

  if (options.json) {
    if (listType === "mcp") {
      log(JSON.stringify(servers, null, 2));
    } else if (listType === "skill") {
      log(JSON.stringify(skills, null, 2));
    } else {
      log(JSON.stringify({ mcpServers: servers, skills }, null, 2));
    }
    return 0;
  }

  if (includeMcp) {
    if (serverKeys.length === 0) {
      log(`No MCP servers currently configured in ${adapter.displayName}.`);
      log(pc.dim(`Config file: ${targetConfigPath}`));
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
      log(`Configured MCP tools in ${adapter.displayName} (${serverKeys.length}):`);
      log(pc.dim(`Location: ${targetConfigPath}`));
      log("");

      for (const key of serverKeys) {
        const entry = servers[key];
        const normalized = normalizeMcpEntry(entry);
        const header = pc.bold(pc.cyan(`● ${key}`));

        if (normalized?.transport === "remote" && normalized.url) {
          log(`  ${header} ${pc.magenta("[remote]")}`);
          log(`    ${pc.dim("URL:")} ${normalized.url}`);
          if (normalized.headers && Object.keys(normalized.headers).length > 0) {
            log(`    ${pc.dim("Headers:")}`);
            for (const [hdrKey, hdrVal] of Object.entries(normalized.headers)) {
              const refVar = extractReferencedEnvVar(hdrVal);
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
          log(`  ${header} ${pc.green("[stdio]")}`);
          log(`    ${pc.dim("Command:")} ${fullCommand}`);

          if (normalized.env && Object.keys(normalized.env).length > 0) {
            log(`    ${pc.dim("Env:")}`);
            for (const [envKey, envVal] of Object.entries(normalized.env)) {
              const rawName = extractReferencedEnvVar(envVal) || envKey;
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

  if (serverKeys.length > 0 || skills.length > 0) {
    log("To remove a tool or skill, run:");
    log(`  ${pc.cyan("upakara uninstall <name>")}`);
    log("");
  }

  return 0;
}
