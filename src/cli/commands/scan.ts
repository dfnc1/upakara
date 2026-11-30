import path from "node:path";
import { isCancel, multiselect } from "@clack/prompts";
import pc from "picocolors";
import { getAgentAdapter } from "../../core/install/adapter.js";
import { generateServerKey } from "../../core/install/agy.js";
import { listInstalledSkills } from "../../core/install/skill.js";
import { type DetectionSignal, pathExists } from "../../core/detect/rules.js";
import { scanWorkspace } from "../../core/detect/scanner.js";
import type { ClientOptions } from "../../core/sources/registry.js";
import { installCommand } from "./install.js";

export interface ScanCommandOptions extends ClientOptions {
  agent?: string;
  scope?: "project" | "global";
  interactive?: boolean;
  dryRun?: boolean;
  configPath?: string;
  cachePath?: string;
  skillsTargetDir?: string;
  confirmFn?: (msg: string) => Promise<boolean>;
  selectFn?: (options: {
    message: string;
    options: Array<{ value: string; label: string; hint?: string }>;
  }) => Promise<string[] | symbol>;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

function printSignal(
  signal: DetectionSignal,
  log: (msg: string) => void,
  installed: boolean
): void {
  const typeBadge =
    signal.toolType === "mcp" ? pc.green("[mcp]") : pc.magenta(`[${signal.toolType}]`);
  const installedBadge = installed ? ` ${pc.green("✓ installed")}` : "";
  const title = `${pc.bold(pc.cyan(signal.toolName))} ${typeBadge} ${pc.dim(`(${signal.identifier})`)}${installedBadge}`;
  log(`  ● ${title}`);
  log(`    ${pc.dim("Matched:")}     ${signal.matchedFile}`);
  log(`    ${pc.dim("Reason:")}      ${signal.reason}`);
  log(`    ${pc.dim("Description:")} ${signal.description}`);
  log("");
}

function isSignalInstalled(
  signal: DetectionSignal,
  installedMcpKeys: Set<string>,
  installedSkillNames: Set<string>
): boolean {
  if (signal.toolType === "skill") {
    const slug = signal.identifier.replace(/^(?:skill:|skills\/)/, "").toLowerCase();
    return installedSkillNames.has(slug);
  }
  const serverKey = generateServerKey({
    name: signal.identifier,
    version: "1.0.0",
    description: "",
  });
  return installedMcpKeys.has(serverKey) || installedMcpKeys.has(signal.identifier);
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

  const mcpSignals = result.signals.filter((s) => s.toolType === "mcp");
  const skillSignals = result.signals.filter((s) => s.toolType === "skill");

  // Detect already-installed MCP servers (both project and global scopes) and skills
  const installedMcpKeys = new Set<string>();
  const installedSkillNames = new Set<string>();
  try {
    if (options.configPath) {
      const mcpConfig = await adapter.loadConfig(options.configPath);
      for (const k of Object.keys(adapter.getServers(mcpConfig))) {
        installedMcpKeys.add(k.toLowerCase());
      }
    } else {
      const projectCfgPath = adapter.getConfigPath("project", result.workspaceDir);
      try {
        const projectCfg = await adapter.loadConfig(projectCfgPath, {
          boundaryDir: result.workspaceDir,
        });
        for (const k of Object.keys(adapter.getServers(projectCfg))) {
          installedMcpKeys.add(k.toLowerCase());
        }
      } catch {
        // Ignore untrusted/malformed project config errors during scan
      }
      const globalCfgPath = adapter.getConfigPath("global", result.workspaceDir);
      if (await pathExists(globalCfgPath)) {
        const globalCfg = await adapter.loadConfig(globalCfgPath);
        for (const k of Object.keys(adapter.getServers(globalCfg))) {
          installedMcpKeys.add(k.toLowerCase());
        }
      }
    }
  } catch {
    // Ignore config read errors during scan
  }
  try {
    const skills = await listInstalledSkills(adapter, {
      workspaceDir: result.workspaceDir,
      scope: options.skillsTargetDir ? "project" : "all",
      projectSkillsDir: options.skillsTargetDir,
      globalSkillsDir: options.configPath || options.skillsTargetDir ? "" : undefined,
    });
    for (const skill of skills) {
      installedSkillNames.add(skill.name.toLowerCase());
    }
  } catch {
    // Ignore skill read errors during scan
  }

  log(`Scanning workspace: ${pc.dim(result.workspaceDir)}`);
  log("");
  log(
    pc.bold(
      `Detected ${result.signals.length} project signal${result.signals.length === 1 ? "" : "s"} (${mcpSignals.length} MCP, ${skillSignals.length} Skill):`
    )
  );
  log("");

  if (mcpSignals.length > 0) {
    log(pc.bold(pc.green(`● Recommended MCP Servers (${mcpSignals.length})`)));
    log("");
    for (const signal of mcpSignals) {
      printSignal(signal, log, isSignalInstalled(signal, installedMcpKeys, installedSkillNames));
    }
  }

  if (skillSignals.length > 0) {
    log(pc.bold(pc.magenta(`● Recommended Agent Skills (${skillSignals.length})`)));
    log("");
    for (const signal of skillSignals) {
      printSignal(signal, log, isSignalInstalled(signal, installedMcpKeys, installedSkillNames));
    }
  }

  // Interactive selection prompt (supports both MCP servers and Agent Skills)
  if (options.interactive && result.signals.length > 0) {
    const orderedSignals = [...mcpSignals, ...skillSignals];
    let chosenIdentifiers: string[] = [];
    if (options.selectFn) {
      const res = await options.selectFn({
        message: `Select tools and skills to install into ${adapter.displayName}:`,
        options: orderedSignals.map((s) => {
          const installed = isSignalInstalled(s, installedMcpKeys, installedSkillNames);
          return {
            value: s.identifier,
            label: `[${s.toolType}] ${s.toolName}${installed ? " [installed]" : ""}`,
            hint: installed ? `${s.identifier} (already installed)` : s.identifier,
          };
        }),
      });
      if (Array.isArray(res)) {
        chosenIdentifiers = res;
      }
    } else {
      const answer = await multiselect({
        message: `Select tools and skills to install into ${adapter.displayName} (Space to select, Enter to confirm):`,
        options: orderedSignals.map((s) => {
          const installed = isSignalInstalled(s, installedMcpKeys, installedSkillNames);
          return {
            value: s.identifier,
            label: `[${s.toolType}] ${s.toolName} (${s.identifier})${installed ? " ✓ installed" : ""}`,
          };
        }),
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
          scope: options.scope,
          workspaceDir: result.workspaceDir,
          skillsTargetDir: options.skillsTargetDir,
          configPath: options.configPath,
          cachePath: options.cachePath,
          baseUrl: options.baseUrl,
          timeoutMs: options.timeoutMs,
          fetchFn: options.fetchFn,
          dryRun: options.dryRun,
          confirmFn: options.confirmFn,
          stdout: log,
          stderr: errLog,
        });
      }
      return 0;
    }
  }

  log("To inspect or install a detected tool or skill, run:");
  log(`  ${pc.cyan("upakara info <identifier>")}`);
  log(`  ${pc.cyan(`upakara install <identifier> --agent ${agentName}`)}`);
  log(`  ${pc.cyan(`upakara scan --interactive --agent ${agentName}`)}`);
  log("");

  return 0;
}
