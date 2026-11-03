#!/usr/bin/env node
import { Command } from "commander";

const program = new Command();
program
  .name("upakara")
  .description("Detect and install the MCP servers and agent skills your project needs.")
  .version("0.0.1");

// Stubs only. Implement after docs/sources.md is filled with verified API facts.
const todo = (name: string) => () => {
  console.log(`${name}: not implemented yet`);
};

program.command("search <query>").description("Search MCP servers").action(todo("search"));
program.command("info <name>").description("Show details for a tool").action(todo("info"));
program.command("install <name>").description("Install a tool (asks for confirmation)").option("--dry-run").action(todo("install"));
program.command("scan").description("Suggest tools for this project").action(todo("scan"));
program.command("new").description("Show entries new since last check").action(todo("new"));

program.parse();
