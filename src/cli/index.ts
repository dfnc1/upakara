#!/usr/bin/env node
import { Command } from "commander";
import { infoCommand } from "./commands/info.js";
import { newCommand } from "./commands/new.js";
import { scanCommand } from "./commands/scan.js";
import { searchCommand } from "./commands/search.js";

const program = new Command();
program
  .name("upakara")
  .description("Detect and install the MCP servers and agent skills your project needs.")
  .version("0.0.1");

program
  .command("search <query>")
  .description("Search MCP servers")
  .action(async (query: string) => {
    await searchCommand(query);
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
  .action(async (dir?: string) => {
    await scanCommand(dir);
  });

// Stubs for subsequent milestones
const todo = (name: string) => () => {
  console.log(`${name}: planned for upcoming milestone (M4: install)`);
};

program
  .command("install <name>")
  .description("Install a tool (asks for confirmation)")
  .option("--dry-run", "preview changes without writing config")
  .action(todo("install"));

program.parse();

