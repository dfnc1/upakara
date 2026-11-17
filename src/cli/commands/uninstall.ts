import { confirm, isCancel } from "@clack/prompts";
import pc from "picocolors";
import {
  getDefaultAgyConfigPath,
  loadAgyConfig,
  removeAgyServerConfig,
  saveAgyConfig,
} from "../../core/install/agy.js";
import { createConfigBackup } from "../../core/install/backup.js";
import { formatRemovalDiff } from "../../core/install/diff.js";

export interface UninstallCommandOptions {
  dryRun?: boolean;
  configPath?: string;
  confirmFn?: (msg: string) => Promise<boolean>;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

export async function uninstallCommand(
  name: string,
  options: UninstallCommandOptions = {}
): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;

  const trimmed = name ? name.trim() : "";
  if (!trimmed) {
    errLog(pc.red("Error: Tool name cannot be empty. Usage: upakara uninstall <name>"));
    process.exitCode = 1;
    return 1;
  }

  const targetConfigPath = options.configPath || getDefaultAgyConfigPath();
  const currentConfig = await loadAgyConfig(targetConfigPath);

  // Match direct key or base name (e.g. io.github.owner/tool-name -> tool-name)
  let serverKey = trimmed;
  if (!currentConfig.mcpServers?.[serverKey]) {
    const candidateBase = trimmed.split("/").pop() || trimmed;
    if (currentConfig.mcpServers?.[candidateBase]) {
      serverKey = candidateBase;
    }
  }

  const existingEntry = currentConfig.mcpServers?.[serverKey];
  if (!existingEntry) {
    errLog(
      pc.red(
        `Error: Tool "${trimmed}" is not currently configured in agy (${targetConfigPath}).`
      )
    );
    process.exitCode = 1;
    return 1;
  }

  log("");
  log(pc.bold(`Preparing to remove ${pc.cyan(serverKey)} from agy:`));
  log(`  ${pc.dim("Target agent:")}  agy (Google Antigravity CLI)`);
  log(`  ${pc.dim("Config file:")}   ${targetConfigPath}`);
  log(`  ${pc.dim("Server key:")}    ${serverKey}`);
  log("");
  log(pc.bold("Configuration diff:"));
  log(formatRemovalDiff(serverKey, existingEntry));
  log("");

  if (options.dryRun) {
    log(pc.yellow("[dry-run] No changes written to disk."));
    return 0;
  }

  let confirmed = false;
  if (options.confirmFn) {
    confirmed = await options.confirmFn(`Remove ${serverKey} from agy?`);
  } else {
    const answer = await confirm({
      message: `Remove ${serverKey} from agy?`,
      initialValue: false,
    });
    if (!isCancel(answer) && answer) {
      confirmed = true;
    }
  }

  if (!confirmed) {
    log("Removal cancelled.");
    return 0;
  }

  // Backup existing config
  const backup = await createConfigBackup(targetConfigPath);
  if (backup) {
    log(pc.dim(`Created backup: ${backup.backupPath}`));
  }

  removeAgyServerConfig(currentConfig, serverKey);
  await saveAgyConfig(currentConfig, targetConfigPath);

  log(pc.green(`✓ Successfully removed "${serverKey}" from agy!`));
  log("Restart agy or start a new session to apply changes.");
  log("");

  return 0;
}
