import path from "node:path";
import pc from "picocolors";
import { scanWorkspace } from "../../core/detect/scanner.js";

export interface ScanCommandOptions {
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

export async function scanCommand(
  targetDir?: string,
  options: ScanCommandOptions = {}
): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;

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

  log("To inspect or install a detected tool, run:");
  log(`  ${pc.cyan("upakara info <identifier>")}`);
  log(`  ${pc.cyan("upakara install <identifier>")}`);
  log("");

  return 0;
}
