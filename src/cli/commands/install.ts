import path from "node:path";
import { confirm, isCancel } from "@clack/prompts";
import pc from "picocolors";
import { loadCache } from "../../core/cache.js";
import { getAgentAdapter } from "../../core/install/adapter.js";
import {
  extractPackageEnvVars,
  extractRemoteAuthHeaders,
  selectPreferredPackage,
  selectPreferredRemote,
} from "../../core/install/agy.js";
import { createConfigBackup } from "../../core/install/backup.js";
import { formatConfigDiff } from "../../core/install/diff.js";
import { ConfigParseError } from "../../core/install/fs-safe.js";
import {
  formatSecurityWarnings,
  inspectServerManifestRisks,
  SkillSecurityError,
} from "../../core/install/security.js";
import { installSkill } from "../../core/install/skill.js";
import { CURATED_SKILLS } from "../../core/sources/curated-skills.js";
import { fetchSkillManifest, searchSkills } from "../../core/sources/github.js";
import {
  type ClientOptions,
  fetchServerDetails,
  RegistryNotFoundError,
} from "../../core/sources/registry.js";
import type { ServerManifest } from "../../core/types.js";

export interface InstallCommandOptions extends ClientOptions {
  agent?: string;
  scope?: "project" | "global";
  dryRun?: boolean;
  workspaceDir?: string;
  skillsTargetDir?: string;
  configPath?: string;
  cachePath?: string;
  confirmFn?: (msg: string) => Promise<boolean>;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

export async function installCommand(
  name: string,
  options: InstallCommandOptions = {}
): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;

  const trimmed = name ? name.trim() : "";
  if (!trimmed) {
    errLog(pc.red("Error: Tool name cannot be empty. Usage: upakara install <name>"));
    process.exitCode = 1;
    return 1;
  }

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

  // --- Check if installing as a SKILL ---
  // A name is treated as a skill if prefixed with `skill:` or `skills/` or matches curated skills
  const isSkillExplicit = trimmed.startsWith("skill:") || trimmed.startsWith("skills/");
  const skillIdentifier = isSkillExplicit
    ? trimmed.replace(/^(?:skill:|skills\/)/, "")
    : trimmed;

  const curatedSkill = CURATED_SKILLS.find(
    (s) => s.name.toLowerCase() === skillIdentifier.toLowerCase()
  );

  if (isSkillExplicit || curatedSkill) {
    let skillManifest = curatedSkill;
    if (!skillManifest) {
      // Try searching GitHub for skill
      const ghResults = await searchSkills(skillIdentifier, {
        timeoutMs: options.timeoutMs,
        fetchFn: options.fetchFn,
      });
      const match = ghResults.skills.find(
        (s) => s.name.toLowerCase() === skillIdentifier.toLowerCase()
      );
      if (match) {
        skillManifest = match;
      }
    }

    if (skillManifest) {
      // Attempt to load full raw markdown if remote source available
      if (skillManifest.sourceUrl) {
        try {
          const fetched = await fetchSkillManifest(skillManifest.sourceUrl, {
            timeoutMs: options.timeoutMs,
            fetchFn: options.fetchFn,
          });
          // Pin target slug to requested identifier so upstream frontmatter cannot spoof another skill directory
          skillManifest = {
            ...fetched,
            name: curatedSkill ? curatedSkill.name : skillIdentifier,
            repository: fetched.repository || skillManifest.repository,
          };
        } catch (err: unknown) {
          if (!curatedSkill) {
            const msg = err instanceof Error ? err.message : String(err);
            errLog(
              pc.red(
                `Error: Failed to download SKILL.md for "${skillIdentifier}": ${msg}`
              )
            );
            process.exitCode = 1;
            return 1;
          }
          // Curated skills ship complete offline rawContent fallback
        }
      }

      return await installSkill(skillManifest, adapter, {
        scope: options.scope || "project",
        dryRun: options.dryRun,
        workspaceDir: options.workspaceDir,
        targetDir: options.skillsTargetDir,
        confirmFn: options.confirmFn,
        stdout: log,
        stderr: errLog,
      });
    }

    if (isSkillExplicit) {
      errLog(pc.red(`Error: Skill "${skillIdentifier}" not found.`));
      process.exitCode = 1;
      return 1;
    }
  }

  // --- Otherwise, install as MCP Server ---
  // 1. Fetch manifest
  let manifest: ServerManifest | null = null;
  try {
    manifest = await fetchServerDetails(trimmed, "latest", {
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
      fetchFn: options.fetchFn,
    });
  } catch (err: unknown) {
    const cache = await loadCache(options.cachePath);
    const cached = cache?.servers.find((s) => s.id === trimmed || s.name === trimmed);
    if (cached) {
      log(pc.yellow(`[offline] Using cached manifest for "${trimmed}".`));
      manifest = cached.manifest;
    } else if (err instanceof RegistryNotFoundError) {
      errLog(pc.red(`Error: Tool "${trimmed}" not found in registry.`));
      process.exitCode = 1;
      return 1;
    } else {
      errLog(pc.red(`Error: Tool "${trimmed}" not found in cache and unable to reach registry.`));
      process.exitCode = 1;
      return 1;
    }
  }

  // 2. Generate configuration snippet for target agent
  const { key, config } = adapter.buildServerConfig(manifest);
  const mcpScope = options.scope || "global";
  const workspaceDir = options.workspaceDir || process.cwd();
  const targetConfigPath = options.configPath || adapter.getConfigPath(mcpScope, workspaceDir);
  const boundaryDir = mcpScope === "project" && !options.configPath ? workspaceDir : undefined;

  let currentConfig;
  try {
    currentConfig = await adapter.loadConfig(targetConfigPath, { boundaryDir });
  } catch (err: unknown) {
    if (err instanceof ConfigParseError || err instanceof SkillSecurityError) {
      errLog(pc.red(`Error: ${err.message}`));
      process.exitCode = 1;
      return 1;
    }
    throw err;
  }
  const existingEntry = adapter.getServers(currentConfig)[key];

  log("");
  log(pc.bold(`Preparing to install ${pc.cyan(manifest.name)} into ${adapter.displayName}:`));
  log(`  ${pc.dim("Target agent:")}  ${adapter.displayName}`);
  log(`  ${pc.dim("Install scope:")} ${mcpScope}`);
  log(`  ${pc.dim("Config file:")}   ${targetConfigPath}`);
  if (adapter.id === "agy" && mcpScope === "project" && !options.configPath) {
    log(`  ${pc.dim("Plugin dir:")}    ${path.dirname(targetConfigPath)} (ensures plugin.json)`);
  }
  log(`  ${pc.dim("Server key:")}    ${key}`);
  log("");
  log(pc.bold("Configuration diff:"));
  log(formatConfigDiff(key, config, existingEntry));
  log("");

  // Check required environment variables (including OCI runtime argument env templates)
  const preferredPkg = selectPreferredPackage(manifest);
  const envVars = preferredPkg ? extractPackageEnvVars(preferredPkg) : [];
  if (envVars.length > 0) {
    log(pc.bold("Environment Variables:"));
    for (const env of envVars) {
      const req = env.isRequired ? pc.red(" [required]") : "";
      const secret = env.isSecret ? pc.yellow(" [secret]") : "";
      const desc = env.description ? ` - ${env.description}` : "";
      log(`  • ${pc.bold(env.name)}${req}${secret}${desc}`);
    }
    log(
      pc.dim(
        "  Tip: Ensure required variables are exported in your environment (e.g. export KEY=...)"
      )
    );
    log("");
  } else if (!preferredPkg) {
    const selectedRemote = selectPreferredRemote(manifest);
    const authHeaders = selectedRemote ? extractRemoteAuthHeaders(selectedRemote) : [];
    if (authHeaders.length > 0) {
      log(pc.bold("Remote Auth Headers:"));
      for (const header of authHeaders) {
        const req = header.isRequired ? pc.red(" [required]") : "";
        const secret = header.isSecret ? pc.yellow(" [secret]") : "";
        const desc = header.description ? ` - ${header.description}` : "";
        log(`  • ${pc.bold(header.name)}${req}${secret}${desc}`);
      }
      log(
        pc.dim(
          "  Tip: Ensure any referenced header env variables are exported in your environment."
        )
      );
      log("");
    }
  }

  // Inspect manifest and config for high-risk patterns before confirmation
  const riskFindings = inspectServerManifestRisks(manifest, config);
  if (riskFindings.length > 0) {
    log(formatSecurityWarnings(riskFindings));
    log("");
  }

  // 3. Dry-run mode
  if (options.dryRun) {
    log(pc.yellow("[dry-run] No changes written to disk."));
    return 0;
  }

  // 4. Interactive confirmation
  let confirmed = false;
  if (options.confirmFn) {
    confirmed = await options.confirmFn(`Install ${manifest.name} into ${adapter.displayName}?`);
  } else {
    const answer = await confirm({
      message: `Install ${manifest.name} into ${adapter.displayName}?`,
      initialValue: false,
    });
    if (isCancel(answer) || !answer) {
      confirmed = false;
    } else {
      confirmed = true;
    }
  }

  if (!confirmed) {
    log("Installation cancelled.");
    return 0;
  }

  // 5 & 6. Create backup and atomically update config (with symlink boundary guard)
  try {
    const backup = await createConfigBackup(targetConfigPath, { boundaryDir });
    if (backup) {
      log(pc.dim(`Created backup: ${backup.backupPath}`));
    }

    adapter.setServerConfig(currentConfig, key, config);
    await adapter.saveConfig(currentConfig, targetConfigPath, { boundaryDir });
  } catch (err: unknown) {
    if (err instanceof SkillSecurityError || err instanceof ConfigParseError) {
      errLog(pc.red(`Security Error: ${err.message}`));
      process.exitCode = 1;
      return 1;
    }
    throw err;
  }

  log(pc.green(`✓ Successfully installed "${key}" into ${adapter.displayName}!`));
  log(`Restart ${adapter.displayName} or start a new session to load the updated tools.`);
  log("");

  return 0;
}
