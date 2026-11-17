import pc from "picocolors";
import { getAgentAdapter } from "../../core/install/adapter.js";

export interface ListCommandOptions {
  agent?: string;
  configPath?: string;
  json?: boolean;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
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

  const targetConfigPath = options.configPath || adapter.getDefaultConfigPath();
  const currentConfig = await adapter.loadConfig(targetConfigPath);

  const servers = currentConfig.mcpServers || {};
  const serverKeys = Object.keys(servers);

  if (options.json) {
    log(JSON.stringify(servers, null, 2));
    return 0;
  }

  if (serverKeys.length === 0) {
    log(`No MCP servers currently configured in ${adapter.displayName}.`);
    log(pc.dim(`Config file: ${targetConfigPath}`));
    log("");
    log("To discover and install tools, run:");
    log(`  ${pc.cyan("upakara scan")}`);
    log(`  ${pc.cyan("upakara search <query>")}`);
    log("");
    return 0;
  }

  log(`Configured MCP tools in ${adapter.displayName} (${serverKeys.length}):`);
  log(pc.dim(`Location: ${targetConfigPath}`));
  log("");

  for (const key of serverKeys) {
    const entry = servers[key];
    const header = pc.bold(pc.cyan(`● ${key}`));

    if ("url" in entry && entry.url) {
      log(`  ${header} ${pc.magenta("[remote]")}`);
      log(`    ${pc.dim("URL:")} ${entry.url}`);
    } else if ("command" in entry) {
      const fullCommand = [entry.command, ...(entry.args || [])].join(" ");
      log(`  ${header} ${pc.green("[stdio]")}`);
      log(`    ${pc.dim("Command:")} ${fullCommand}`);

      if (entry.env && Object.keys(entry.env).length > 0) {
        log(`    ${pc.dim("Env:")}`);
        for (const [envKey, envVal] of Object.entries(entry.env)) {
          // Check if env template is resolved in current shell
          const match = envVal.match(/^\${(.+)}$/);
          const rawName = match ? match[1] : envKey;
          const isSet = Boolean(process.env[rawName]);
          const status = isSet ? pc.green("✓ active in env") : pc.yellow("○ not set in shell");
          log(`      - ${envKey}: ${pc.dim(envVal)} (${status})`);
        }
      }
    }
    log("");
  }

  log("To remove a tool, run:");
  log(`  ${pc.cyan("upakara uninstall <name>")}`);
  log("");

  return 0;
}
