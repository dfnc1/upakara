import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installCommand } from "../../src/cli/commands/install.js";
import { loadAgyConfig } from "../../src/core/install/agy.js";

describe("CLI installCommand", () => {
  let tempDir: string;
  let configFile: string;
  let cacheFile: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-cli-install-"));
    configFile = path.join(tempDir, "mcp_config.json");
    cacheFile = path.join(tempDir, "cache.json");
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("fails with exit code 1 when tool name is empty", async () => {
    const stderr: string[] = [];
    const code = await installCommand("   ", {
      configPath: configFile,
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(1);
    expect(stderr.join("\n")).toContain("Tool name cannot be empty");
  });

  it("fails with exit code 1 when tool is not found in registry", async () => {
    const stderr: string[] = [];
    const mockFetch = async () => new Response("Not found", { status: 404 });

    const code = await installCommand("missing-tool", {
      configPath: configFile,
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(1);
    expect(stderr.join("\n")).toContain('Tool "missing-tool" not found in registry');
  });

  it("displays preview and diff in --dry-run mode without writing file", async () => {
    const stdout: string[] = [];
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          server: {
            name: "io.github.test/pg-mcp",
            version: "1.0.0",
            description: "Postgres MCP",
            packages: [
              {
                registryType: "npm",
                identifier: "@test/pg-mcp",
                transport: { type: "stdio" },
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const code = await installCommand("io.github.test/pg-mcp", {
      dryRun: true,
      configPath: configFile,
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("Configuration diff:");
    expect(output).toContain("[dry-run] No changes written to disk.");

    // Ensure configFile was not created
    let exists = true;
    try {
      await fs.access(configFile);
    } catch {
      exists = false;
    }
    expect(exists).toBe(false);
  });

  it("aborts when user declines confirmation", async () => {
    const stdout: string[] = [];
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          server: {
            name: "io.github.test/pg-mcp",
            version: "1.0.0",
            description: "Postgres MCP",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const code = await installCommand("io.github.test/pg-mcp", {
      configPath: configFile,
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      confirmFn: async () => false, // User said No
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    expect(stdout.join("\n")).toContain("Installation cancelled.");
  });

  it("creates backup and installs server into agy config on user confirmation", async () => {
    const stdout: string[] = [];

    // Pre-create existing config with another tool
    await fs.writeFile(
      configFile,
      JSON.stringify(
        {
          mcpServers: {
            existing: { command: "node", args: ["server.js"] },
          },
        },
        null,
        2
      ),
      "utf-8"
    );

    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          server: {
            name: "io.github.test/pg-mcp",
            version: "1.0.0",
            description: "Postgres MCP",
            packages: [
              {
                registryType: "npm",
                identifier: "@test/pg-mcp",
                transport: { type: "stdio" },
                environmentVariables: [
                  {
                    name: "DATABASE_URL",
                    isRequired: true,
                    isSecret: true,
                  },
                ],
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const code = await installCommand("io.github.test/pg-mcp", {
      configPath: configFile,
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      confirmFn: async () => true, // User said Yes
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("Created backup:");
    expect(output).toContain('Successfully installed "pg-mcp" into agy!');

    // Verify config file contents
    const updated = await loadAgyConfig(configFile);
    expect(updated.mcpServers?.existing).toBeDefined();
    expect(updated.mcpServers?.["pg-mcp"]).toBeDefined();
    const installed = updated.mcpServers?.["pg-mcp"] as { command: string; env?: Record<string, string> };
    expect(installed.command).toBe("npx");
    expect(installed.env).toEqual({ DATABASE_URL: "${DATABASE_URL}" });
  });
});
