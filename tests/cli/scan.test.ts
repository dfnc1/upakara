import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scanCommand } from "../../src/cli/commands/scan.js";

describe("CLI scanCommand", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-cli-scan-"));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("prints message and returns code 0 when no patterns are detected", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const code = await scanCommand(tempDir, {
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    expect(stdout.join("\n")).toContain("No known project patterns detected.");
  });

  it("prints detected signals and usage guidance when patterns match", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    await fs.writeFile(
      path.join(tempDir, "Dockerfile"),
      "FROM node:20\n",
      "utf-8"
    );
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({ dependencies: { pg: "^8.0.0" } }),
      "utf-8"
    );

    const code = await scanCommand(tempDir, {
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("Detected 3 project signals (2 MCP, 1 Skill):");
    expect(output).toContain("Recommended MCP Servers (2)");
    expect(output).toContain("Recommended Agent Skills (1)");
    expect(output).toContain("Postgres MCP");
    expect(output).toContain("Database Architect");
    expect(output).toContain("Docker MCP");
    expect(output).toContain("upakara info <identifier>");
    expect(output).toContain("upakara install <identifier>");
  });

  it("fails with exit code 1 if target workspace directory does not exist", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const nonExistentDir = path.join(tempDir, "does-not-exist");
    const code = await scanCommand(nonExistentDir, {
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(1);
    expect(stderr.join("\n")).toContain("Workspace directory does not exist");
  });

  it("supports interactive selection and triggers install for chosen tools", async () => {
    const stdout: string[] = [];
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({ dependencies: { pg: "^8.0.0" } }),
      "utf-8"
    );

    const configFile = path.join(tempDir, "mcp_config.json");
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          server: {
            name: "io.github.contextflo/postgres-mcp",
            version: "0.1.4",
            description: "Read-only Postgres MCP",
            packages: [
              {
                registryType: "npm",
                identifier: "@contextflo/postgres-mcp",
                transport: { type: "stdio" },
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const code = await scanCommand(tempDir, {
      interactive: true,
      configPath: configFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      confirmFn: async () => false, // Simulate user viewing diff then cancelling
      selectFn: async () => ["io.github.contextflo/postgres-mcp"],
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const output = stripVTControlCharacters(stdout.join("\n"));
    expect(output).toContain("Preparing to install io.github.contextflo/postgres-mcp into agy");
    expect(output).toContain("Installation cancelled.");
  });

  it("allows interactive installation of both MCP servers and Agent Skills", async () => {
    const stdout: string[] = [];
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({ dependencies: { pg: "^8.0.0" } }),
      "utf-8"
    );

    const skillsDir = path.join(tempDir, ".agents", "skills");
    const offeredValues: string[] = [];

    const code = await scanCommand(tempDir, {
      interactive: true,
      agent: "opencode",
      skillsTargetDir: skillsDir,
      confirmFn: async () => true,
      selectFn: async (opts) => {
        offeredValues.push(...opts.options.map((o) => o.value));
        return ["skill:database-architect"];
      },
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    expect(offeredValues).toContain("io.github.contextflo/postgres-mcp");
    expect(offeredValues).toContain("skill:database-architect");

    const installedSkill = path.join(skillsDir, "database-architect", "SKILL.md");
    const content = await fs.readFile(installedSkill, "utf-8");
    expect(content).toContain("database-architect");
    expect(stdout.join("\n")).toContain('Successfully installed skill "database-architect" into OpenCode');
  });

  it("marks already-installed MCP servers and skills during scan", async () => {
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({ dependencies: { pg: "^8.0.0" } }),
      "utf-8"
    );

    const configFile = path.join(tempDir, "mcp_config.json");
    await fs.writeFile(
      configFile,
      JSON.stringify({
        mcpServers: {
          "postgres-mcp": { command: "npx", args: ["-y", "@contextflo/postgres-mcp"] },
        },
      }),
      "utf-8"
    );

    const skillsDir = path.join(tempDir, ".agents", "skills");
    await fs.mkdir(path.join(skillsDir, "database-architect"), { recursive: true });
    await fs.writeFile(
      path.join(skillsDir, "database-architect", "SKILL.md"),
      "---\nname: database-architect\ndescription: DB\n---\n\nBody\n",
      "utf-8"
    );

    const stdout: string[] = [];
    const code = await scanCommand(tempDir, {
      configPath: configFile,
      skillsTargetDir: skillsDir,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const out = stdout.join("\n");
    expect(out).toContain("Postgres MCP");
    expect(out).toContain("✓ installed");
  });
});
