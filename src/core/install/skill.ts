import fs from "node:fs/promises";
import path from "node:path";
import { confirm, isCancel } from "@clack/prompts";
import pc from "picocolors";
import { createConfigBackup } from "./backup.js";
import type { AgentAdapter } from "./types.js";
import type { SkillManifest } from "../skills/types.js";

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
  const scope = options.scope || "project";
  const baseSkillsDir =
    options.targetDir || adapter.getSkillsDir(options.workspaceDir || process.cwd(), scope);
  const skillTargetDir = path.join(baseSkillsDir, skill.name);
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
