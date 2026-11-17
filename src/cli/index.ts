#!/usr/bin/env node
import { Command } from "commander";
import { infoCommand } from "./commands/info.js";
import { installCommand } from "./commands/install.js";
import { listCommand } from "./commands/list.js";
import { newCommand } from "./commands/new.js";
import { scanCommand } from "./commands/scan.js";
import { searchCommand } from "./commands/search.js";
import { uninstallCommand } from "./commands/uninstall.js";

const program = new Command();
program
  .name("upakara")
  .description("Detect and install the MCP servers and agent skills your project needs.")
  .version("0.0.1");

program
  .command("search <query>")
  .description("Search MCP servers")
  .option("--all", "fetch all pages of search results")
  .action(async (query: string, options: { all?: boolean }) => {
    await searchCommand(query, { fetchAll: options.all });
  });

program
  .command("info <name>")
  .description("Show details for a tool")
  .action(async (name: string) => {
    await infoCommand(name);
  });

program
  .command("new")
  .description("Show entries new since last check")
  .action(async () => {
    await newCommand();
  });

program
  .command("scan [dir]")
  .description("Suggest tools for this project")
  .option("-i, --interactive", "prompt to install detected tools interactively")
  .option("-a, --agent <agent>", "target agent (agy | opencode)", "agy")
  .action(async (dir: string | undefined, options: { interactive?: boolean; agent?: string }) => {
    await scanCommand(dir, { interactive: options.interactive, agent: options.agent });
  });

program
  .command("list")
  .alias("ls")
  .description("List installed MCP tools in agent configuration")
  .option("-a, --agent <agent>", "target agent (agy | opencode)", "agy")
  .option("--json", "output list as raw JSON")
  .action(async (options: { agent?: string; json?: boolean }) => {
    await listCommand({ agent: options.agent, json: options.json });
  });

program
  .command("install <name>")
  .description("Install a tool into an agent (asks for confirmation)")
  .option("-a, --agent <agent>", "target agent (agy | opencode)", "agy")
  .option("--dry-run", "preview changes without writing config")
  .action(async (name: string, options: { agent?: string; dryRun?: boolean }) => {
    await installCommand(name, { agent: options.agent, dryRun: options.dryRun });
  });

program
  .command("uninstall <name>")
  .alias("remove")
  .description("Remove a tool from agent configuration")
  .option("-a, --agent <agent>", "target agent (agy | opencode)", "agy")
  .option("--dry-run", "preview changes without writing config")
  .action(async (name: string, options: { agent?: string; dryRun?: boolean }) => {
    await uninstallCommand(name, { agent: options.agent, dryRun: options.dryRun });
  });

program.parse();
