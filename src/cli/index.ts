#!/usr/bin/env node
import { Command } from "commander";
import { auditCommand } from "./commands/audit.js";
import { doctorCommand } from "./commands/doctor.js";
import { infoCommand } from "./commands/info.js";
import { installCommand } from "./commands/install.js";
import { listCommand } from "./commands/list.js";
import { newCommand } from "./commands/new.js";
import { scanCommand } from "./commands/scan.js";
import { searchCommand } from "./commands/search.js";
import { serveCommand } from "./commands/serve.js";
import { uninstallCommand } from "./commands/uninstall.js";

const AGENT_HELP = "target agent (agy | opencode | claude | cursor | codex)";

const program = new Command();
program
  .name("upakara")
  .description("Detect, audit, and safely install the MCP servers and agent skills your project needs.")
  .version("0.1.0");

program
  .command("search <query>")
  .description("Search MCP servers and agent skills")
  .option("--all", "fetch all pages of search results")
  .option("-t, --type <type>", "filter results by type (all | mcp | skill)", "all")
  .action(async (query: string, options: { all?: boolean; type?: string }) => {
    const validTypes = new Set(["all", "mcp", "skill"]);
    const type =
      options.type && validTypes.has(options.type)
        ? (options.type as "all" | "mcp" | "skill")
        : "all";
    await searchCommand(query, { fetchAll: options.all, type });
  });

program
  .command("info <name>")
  .description("Show details for an MCP server or agent skill")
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
  .description("Suggest MCP servers and agent skills for this project")
  .option("-i, --interactive", "prompt to install detected tools and skills interactively")
  .option("-a, --agent <agent>", AGENT_HELP, "agy")
  .option("-s, --scope <scope>", "install scope for MCP & skills (project | global)")
  .option("--dry-run", "preview changes without writing config or skill files")
  .action(
    async (
      dir: string | undefined,
      options: { interactive?: boolean; agent?: string; scope?: string; dryRun?: boolean }
    ) => {
      const scope =
        options.scope === "global"
          ? "global"
          : options.scope === "project"
            ? "project"
            : undefined;
      await scanCommand(dir, {
        interactive: options.interactive,
        agent: options.agent,
        scope,
        dryRun: options.dryRun,
      });
    }
  );

program
  .command("list")
  .alias("ls")
  .description("List installed MCP servers and agent skills")
  .option("-a, --agent <agent>", AGENT_HELP, "agy")
  .option("-t, --type <type>", "filter results by type (all | mcp | skill)", "all")
  .option("-s, --scope <scope>", "filter scope (all | project | global)", "all")
  .option("--json", "output list as raw JSON")
  .action(
    async (options: { agent?: string; type?: string; scope?: string; json?: boolean }) => {
      const validTypes = new Set(["all", "mcp", "skill"]);
      const type =
        options.type && validTypes.has(options.type)
          ? (options.type as "all" | "mcp" | "skill")
          : "all";
      const validScopes = new Set(["all", "project", "global"]);
      const scope =
        options.scope && validScopes.has(options.scope)
          ? (options.scope as "all" | "project" | "global")
          : "all";
      await listCommand({ agent: options.agent, type, scope, json: options.json });
    }
  );

program
  .command("install <name>")
  .description("Install an MCP server or agent skill into an agent (asks for confirmation)")
  .option("-a, --agent <agent>", AGENT_HELP, "agy")
  .option("-s, --scope <scope>", "install scope (project | global)")
  .option("--dry-run", "preview changes without writing config or skill files")
  .action(
    async (
      name: string,
      options: { agent?: string; scope?: string; dryRun?: boolean }
    ) => {
      const scope =
        options.scope === "global"
          ? "global"
          : options.scope === "project"
            ? "project"
            : undefined;
      await installCommand(name, {
        agent: options.agent,
        scope,
        dryRun: options.dryRun,
      });
    }
  );

program
  .command("uninstall <name>")
  .alias("remove")
  .description("Remove an MCP server or agent skill from agent configuration")
  .option("-a, --agent <agent>", AGENT_HELP, "agy")
  .option("-s, --scope <scope>", "uninstall scope (project | global)")
  .option("--dry-run", "preview changes without writing config or removing files")
  .action(
    async (
      name: string,
      options: { agent?: string; scope?: string; dryRun?: boolean }
    ) => {
      const scope =
        options.scope === "global"
          ? "global"
          : options.scope === "project"
            ? "project"
            : undefined;
      await uninstallCommand(name, {
        agent: options.agent,
        scope,
        dryRun: options.dryRun,
      });
    }
  );

program
  .command("doctor")
  .description("Diagnose agent config, runtimes, environment variables, skills, and cache")
  .option("-a, --agent <agent>", AGENT_HELP, "agy")
  .option("-s, --scope <scope>", "config & skill scope (all | project | global)", "all")
  .option("--json", "output diagnostics as JSON")
  .action(async (options: { agent?: string; scope?: string; json?: boolean }) => {
    const validScopes = new Set(["all", "project", "global"]);
    const scope =
      options.scope && validScopes.has(options.scope)
        ? (options.scope as "all" | "project" | "global")
        : "all";
    await doctorCommand({ agent: options.agent, scope, json: options.json });
  });

program
  .command("audit [target]")
  .description("Audit MCP servers, agent skills, scripts, hooks, and secrets for security risks")
  .option("-a, --agent <agent>", AGENT_HELP, "agy")
  .option("-s, --scope <scope>", "audit scope (all | project | global)", "all")
  .option("--offline", "skip online npm registry supply-chain checks")
  .option("--json", "output audit report as JSON")
  .action(
    async (
      target: string | undefined,
      options: { agent?: string; scope?: string; offline?: boolean; json?: boolean }
    ) => {
      const validScopes = new Set(["all", "project", "global"]);
      const scope =
        options.scope && validScopes.has(options.scope)
          ? (options.scope as "all" | "project" | "global")
          : "all";
      await auditCommand(target, {
        agent: options.agent,
        scope,
        offline: options.offline,
        json: options.json,
      });
    }
  );

program
  .command("serve")
  .description("Run Upakara as a read-only stdio MCP server for AI agents")
  .action(async () => {
    await serveCommand();
  });

program.parse();
