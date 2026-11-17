import fs from "node:fs/promises";
import path from "node:path";
import pc from "picocolors";
import type { AgentAdapter } from "./types.js";
import type { SkillManifest } from "../skills/types.js";

export interface InstallSkillOptions {
  scope?: "project" | "global";
  dryRun?: boolean;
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
  const baseSkillsDir = options.targetDir || adapter.getSkillsDir(process.cwd(), scope);
  const skillTargetDir = path.join(baseSkillsDir, skill.name);
  const targetFilePath = path.join(skillTargetDir, "SKILL.md");

  log("");
  log(pc.bold(`Preparing to install skill ${pc.magenta(skill.name)} into ${adapter.displayName}:`));
  log(`  ${pc.dim("Target agent:")}  ${adapter.displayName}`);
  log(`  ${pc.dim("Install scope:")} ${scope}`);
  log(`  ${pc.dim("Target dir:")}    ${skillTargetDir}`);
  if (skill.repository) {
    log(`  ${pc.dim("Repository:")}    ${skill.repository}`);
  }
  log("");

  if (options.dryRun) {
    log(pc.yellow("[dry-run] Skill file would be written to: ") + targetFilePath);
    return 0;
  }

  let confirmed = true;
  if (options.confirmFn) {
    confirmed = await options.confirmFn(`Install skill "${skill.name}" into ${adapter.displayName}?`);
  }

  if (!confirmed) {
    log("Skill installation cancelled.");
    return 0;
  }

  // Create directory
  await fs.mkdir(skillTargetDir, { recursive: true, mode: 0o755 });

  const contentToWrite =
    skill.rawContent ||
    `---\nname: ${skill.name}\ndescription: ${skill.description}\nversion: ${skill.version || "1.0.0"}\n---\n\n# ${skill.name}\n\n${skill.description}\n`;

  await fs.writeFile(targetFilePath, contentToWrite, { encoding: "utf-8", mode: 0o644 });

  log(pc.green(`✓ Successfully installed skill "${skill.name}" into ${adapter.displayName}!`));
  log(pc.dim(`File location: ${targetFilePath}`));
  log("");

  return 0;
}
