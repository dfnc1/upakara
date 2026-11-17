import path from "node:path";
import { isCancel, multiselect } from "@clack/prompts";
import pc from "picocolors";
import { getAgentAdapter } from "../../core/install/adapter.js";
import { scanWorkspace } from "../../core/detect/scanner.js";
import { installCommand } from "./install.js";

export interface ScanCommandOptions {
  agent?: string;
  interactive?: boolean;
  dryRun?: boolean;
  configPath?: string;
  confirmFn?: (msg: string) => Promise<boolean>;
  selectFn?: (options: {
    message: string;
    options: Array<{ value: string; label: string; hint?: string }>;
  }) => Promise<string[] | symbol>;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

export async function scanCommand(
  targetDir?: string,
  options: ScanCommandOptions = {}
): Promise<number> {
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

  const workspace = path.resolve(targetDir || process.cwd());

  let result;
  try {
    result = await scanWorkspace(workspace);
  } catch (err: unknown) {
    errLog(pc.red(`Error: ${err instanceof Error ? err.message : String(err)}`));
    process.exitCode = 1;
    return 1;
  }

  if (result.signals.length === 0) {
    log("No known project patterns detected.");
    return 0;
  }

  log(`Scanning workspace: ${pc.dim(result.workspaceDir)}`);
  log("");
  log(
    pc.bold(
      `Detected ${result.signals.length} project signal${result.signals.length === 1 ? "" : "s"}:`
    )
  );
  log("");

  for (const signal of result.signals) {
    const typeBadge =
      signal.toolType === "mcp" ? pc.green("[mcp]") : pc.magenta(`[${signal.toolType}]`);
    const title = `${pc.bold(pc.cyan(signal.toolName))} ${typeBadge} ${pc.dim(`(${signal.identifier})`)}`;
    log(`  ● ${title}`);
    log(`    ${pc.dim("Matched:")}     ${signal.matchedFile}`);
    log(`    ${pc.dim("Reason:")}      ${signal.reason}`);
    log(`    ${pc.dim("Description:")} ${signal.description}`);
    log("");
  }

  // Interactive selection prompt
  if (options.interactive) {
    const installableSignals = result.signals.filter((s) => s.toolType === "mcp");
    if (installableSignals.length > 0) {
      let chosenIdentifiers: string[] = [];
      if (options.selectFn) {
        const res = await options.selectFn({
          message: `Select tools to install into ${adapter.displayName}:`,
          options: installableSignals.map((s) => ({
            value: s.identifier,
            label: s.toolName,
            hint: s.identifier,
          })),
        });
        if (Array.isArray(res)) {
          chosenIdentifiers = res;
        }
      } else {
        const answer = await multiselect({
          message: `Select tools to install into ${adapter.displayName} (Space to select, Enter to confirm):`,
          options: installableSignals.map((s) => ({
            value: s.identifier,
            label: `${s.toolName} (${s.identifier})`,
          })),
          required: false,
        });
        if (!isCancel(answer) && Array.isArray(answer)) {
          chosenIdentifiers = answer as string[];
        }
      }

      if (chosenIdentifiers.length > 0) {
        log("");
        for (const identifier of chosenIdentifiers) {
          await installCommand(identifier, {
            agent: agentName,
            configPath: options.configPath,
            dryRun: options.dryRun,
            confirmFn: options.confirmFn,
            stdout: log,
            stderr: errLog,
          });
        }
        return 0;
      }
    }
  }

  log("To inspect or install a detected tool, run:");
  log(`  ${pc.cyan("upakara info <identifier>")}`);
  log(`  ${pc.cyan(`upakara install <identifier> --agent ${agentName}`)}`);
  log(`  ${pc.cyan(`upakara scan --interactive --agent ${agentName}`)}`);
  log("");

  return 0;
}
