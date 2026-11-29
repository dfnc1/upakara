import fs from "node:fs/promises";
import path from "node:path";
import { confirm, isCancel } from "@clack/prompts";
import pc from "picocolors";
import { pathExists, readFileSafe } from "../detect/rules.js";
import { parseSkillMarkdown } from "../skills/parser.js";
import type { SkillManifest } from "../skills/types.js";
import { createConfigBackup } from "./backup.js";
import {
  formatSecurityWarnings,
  inspectSkillContentRisks,
  resolveSafeSkillPath,
  SkillSecurityError,
} from "./security.js";
import type { AgentAdapter } from "./types.js";

export interface InstalledSkillInfo {
  name: string;
  description: string;
  version?: string;
  scope: "project" | "global";
  path: string;
}

export interface ListInstalledSkillsOptions {
  workspaceDir?: string;
  scope?: "project" | "global" | "all";
  projectSkillsDir?: string;
  globalSkillsDir?: string;
}

export interface UninstallSkillOptions {
  scope?: "project" | "global";
  dryRun?: boolean;
  workspaceDir?: string;
  targetDir?: string;
  confirmFn?: (msg: string) => Promise<boolean>;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

export interface InstallSkillOptions {
  scope?: "project" | "global";
  dryRun?: boolean;
  workspaceDir?: string;
  targetDir?: string;
  confirmFn?: (msg: string) => Promise<boolean>;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

/**
 * Installs a skill into the appropriate directory for the given agent adapter.
 */
export async function installSkill(
  skill: SkillManifest,
  adapter: AgentAdapter,
  options: InstallSkillOptions = {}
): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;
  const scope = options.scope || "project";
  const baseSkillsDir =
    options.targetDir || adapter.getSkillsDir(options.workspaceDir || process.cwd(), scope);

  let skillTargetDir: string;
  try {
    skillTargetDir = resolveSafeSkillPath(baseSkillsDir, skill.name);
  } catch (err: unknown) {
    const msg = err instanceof SkillSecurityError ? err.message : String(err);
    errLog(pc.red(`Security Error: ${msg}`));
    process.exitCode = 1;
    return 1;
  }

  const targetFilePath = path.join(skillTargetDir, "SKILL.md");

  const contentToWrite =
    skill.rawContent ||
    `---\nname: ${skill.name}\ndescription: ${skill.description}\nversion: ${skill.version || "1.0.0"}\n---\n\n# ${skill.name}\n\n${skill.description}\n`;

  log("");
  log(pc.bold(`Preparing to install skill ${pc.magenta(skill.name)} into ${adapter.displayName}:`));
  log(`  ${pc.dim("Target agent:")}  ${adapter.displayName}`);
  log(`  ${pc.dim("Install scope:")} ${scope}`);
  log(`  ${pc.dim("Target file:")}   ${targetFilePath}`);
  if (skill.version) {
    log(`  ${pc.dim("Version:")}       ${skill.version}`);
  }
  if (skill.repository) {
    log(`  ${pc.dim("Repository:")}    ${skill.repository}`);
  }
  if (skill.sourceUrl) {
    log(`  ${pc.dim("Source URL:")}    ${skill.sourceUrl}`);
  }
  log("");

  const riskFindings = inspectSkillContentRisks({
    ...skill,
    rawContent: contentToWrite,
  });
  if (riskFindings.length > 0) {
    log(formatSecurityWarnings(riskFindings));
    log("");
  }

  if (options.dryRun) {
    log(pc.yellow("[dry-run] Skill file would be written to: ") + targetFilePath);
    return 0;
  }

  let confirmed = false;
  if (options.confirmFn) {
    confirmed = await options.confirmFn(
      `Install skill "${skill.name}" into ${adapter.displayName}?`
    );
  } else {
    const answer = await confirm({
      message: `Install skill "${skill.name}" into ${adapter.displayName}?`,
      initialValue: false,
    });
    confirmed = !isCancel(answer) && Boolean(answer);
  }

  if (!confirmed) {
    log("Skill installation cancelled.");
    return 0;
  }

  // Create backup if SKILL.md already exists
  const backup = await createConfigBackup(targetFilePath);
  if (backup) {
    log(pc.dim(`Created backup: ${backup.backupPath}`));
  }

  // Create directory
  await fs.mkdir(skillTargetDir, { recursive: true, mode: 0o755 });

  await fs.writeFile(targetFilePath, contentToWrite, { encoding: "utf-8", mode: 0o644 });

  log(pc.green(`✓ Successfully installed skill "${skill.name}" into ${adapter.displayName}!`));
  log(pc.dim(`File location: ${targetFilePath}`));
  log("");

  return 0;
}

async function readSkillsFromDirectory(
  baseDir: string,
  scope: "project" | "global"
): Promise<InstalledSkillInfo[]> {
  if (!baseDir) {
    return [];
  }

  let entries;
  try {
    entries = await fs.readdir(baseDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const results: InstalledSkillInfo[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillMdPath = path.join(baseDir, entry.name, "SKILL.md");
    const content = await readFileSafe(skillMdPath);
    if (content === null) continue;

    const parsed = parseSkillMarkdown(content, { name: entry.name });
    results.push({
      name: parsed.name || entry.name,
      description: parsed.description,
      version: parsed.version,
      scope,
      path: skillMdPath,
    });
  }

  return results;
}

/**
 * Lists installed skills for a given agent adapter across project and/or global scopes.
 */
export async function listInstalledSkills(
  adapter: AgentAdapter,
  options: ListInstalledSkillsOptions = {}
): Promise<InstalledSkillInfo[]> {
  const scope = options.scope || "all";
  const workspaceDir = options.workspaceDir || process.cwd();
  const collected: InstalledSkillInfo[] = [];

  if (scope === "all" || scope === "project") {
    const projectDir =
      options.projectSkillsDir !== undefined
        ? options.projectSkillsDir
        : adapter.getSkillsDir(workspaceDir, "project");
    collected.push(...(await readSkillsFromDirectory(projectDir, "project")));
  }

  if (scope === "all" || scope === "global") {
    const globalDir =
      options.globalSkillsDir !== undefined
        ? options.globalSkillsDir
        : adapter.getSkillsDir(workspaceDir, "global");
    collected.push(...(await readSkillsFromDirectory(globalDir, "global")));
  }

  collected.sort((a, b) => {
    if (a.scope !== b.scope) return a.scope.localeCompare(b.scope);
    return a.name.localeCompare(b.name);
  });

  return collected;
}

/**
 * Safely removes an installed skill directory after confirmation and backup.
 */
export async function uninstallSkill(
  skillName: string,
  adapter: AgentAdapter,
  options: UninstallSkillOptions = {}
): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;
  const scope = options.scope || "project";
  const baseSkillsDir =
    options.targetDir || adapter.getSkillsDir(options.workspaceDir || process.cwd(), scope);

  let skillTargetDir: string;
  try {
    skillTargetDir = resolveSafeSkillPath(baseSkillsDir, skillName);
  } catch (err: unknown) {
    const msg = err instanceof SkillSecurityError ? err.message : String(err);
    errLog(pc.red(`Security Error: ${msg}`));
    process.exitCode = 1;
    return 1;
  }

  const targetFilePath = path.join(skillTargetDir, "SKILL.md");
  if (!(await pathExists(targetFilePath))) {
    errLog(
      pc.red(
        `Error: Skill "${skillName}" is not installed in ${adapter.displayName} (${scope}: ${skillTargetDir}).`
      )
    );
    process.exitCode = 1;
    return 1;
  }

  log("");
  log(pc.bold(`Preparing to remove skill ${pc.magenta(skillName)} from ${adapter.displayName}:`));
  log(`  ${pc.dim("Target agent:")}  ${adapter.displayName}`);
  log(`  ${pc.dim("Install scope:")} ${scope}`);
  log(`  ${pc.dim("Target dir:")}    ${skillTargetDir}`);
  log(`  ${pc.dim("Removal diff:")}  ${pc.red(`- ${targetFilePath}`)}`);
  log("");

  if (options.dryRun) {
    log(pc.yellow("[dry-run] Skill directory would be removed: ") + skillTargetDir);
    return 0;
  }

  let confirmed = false;
  if (options.confirmFn) {
    confirmed = await options.confirmFn(
      `Remove skill "${skillName}" from ${adapter.displayName}?`
    );
  } else {
    const answer = await confirm({
      message: `Remove skill "${skillName}" from ${adapter.displayName}?`,
      initialValue: false,
    });
    confirmed = !isCancel(answer) && Boolean(answer);
  }

  if (!confirmed) {
    log("Skill removal cancelled.");
    return 0;
  }

  const date = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const timestamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(
    date.getHours()
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  const backupPath = path.join(baseSkillsDir, `${skillName}.${timestamp}.SKILL.md.bak`);
  await fs.copyFile(targetFilePath, backupPath);
  log(pc.dim(`Created backup: ${backupPath}`));

  await fs.rm(skillTargetDir, { recursive: true, force: true });

  log(pc.green(`✓ Successfully removed skill "${skillName}" from ${adapter.displayName}!`));
  log("");

  return 0;
}
