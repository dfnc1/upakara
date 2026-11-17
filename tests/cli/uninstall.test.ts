import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { uninstallCommand } from "../../src/cli/commands/uninstall.js";
import { loadAgyConfig } from "../../src/core/install/agy.js";

describe("CLI uninstallCommand", () => {
  let tempDir: string;
  let configFile: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-cli-uninstall-"));
    configFile = path.join(tempDir, "mcp_config.json");
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("fails with exit code 1 when tool name is empty", async () => {
    const stderr: string[] = [];
    const code = await uninstallCommand("   ", {
      configPath: configFile,
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(1);
    expect(stderr.join("\n")).toContain("Tool name cannot be empty");
  });

  it("fails with exit code 1 when tool is not currently installed", async () => {
    const stderr: string[] = [];
    await fs.writeFile(
      configFile,
      JSON.stringify({ mcpServers: { other: { command: "node" } } }),
      "utf-8"
    );

    const code = await uninstallCommand("missing-tool", {
      configPath: configFile,
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(1);
    expect(stderr.join("\n")).toContain('Tool "missing-tool" is not currently configured');
  });

  it("displays diff in --dry-run mode without modifying file", async () => {
    const stdout: string[] = [];
    await fs.writeFile(
      configFile,
      JSON.stringify(
        {
          mcpServers: {
            "postgres-mcp": { command: "npx", args: ["-y", "@contextflo/postgres-mcp"] },
          },
        },
        null,
        2
      ),
      "utf-8"
    );

    const code = await uninstallCommand("postgres-mcp", {
      dryRun: true,
      configPath: configFile,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("Configuration diff:");
    expect(output).toContain('[dry-run] No changes written to disk.');

    // Ensure it was not deleted
    const config = await loadAgyConfig(configFile);
    expect(config.mcpServers?.["postgres-mcp"]).toBeDefined();
  });

  it("aborts when user declines confirmation", async () => {
    const stdout: string[] = [];
    await fs.writeFile(
      configFile,
      JSON.stringify(
        {
          mcpServers: {
            "postgres-mcp": { command: "npx" },
          },
        },
        null,
        2
      ),
      "utf-8"
    );

    const code = await uninstallCommand("postgres-mcp", {
      configPath: configFile,
      confirmFn: async () => false, // Decline
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    expect(stdout.join("\n")).toContain("Removal cancelled.");

    const config = await loadAgyConfig(configFile);
    expect(config.mcpServers?.["postgres-mcp"]).toBeDefined();
  });

  it("creates backup and removes server when confirmed", async () => {
    const stdout: string[] = [];
    await fs.writeFile(
      configFile,
      JSON.stringify(
        {
          mcpServers: {
            "postgres-mcp": { command: "npx" },
            kept: { command: "python" },
          },
        },
        null,
        2
      ),
      "utf-8"
    );

    const code = await uninstallCommand("io.github.contextflo/postgres-mcp", {
      configPath: configFile,
      confirmFn: async () => true, // Confirm
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("Created backup:");
    expect(output).toContain('Successfully removed "postgres-mcp" from agy!');

    const config = await loadAgyConfig(configFile);
    expect(config.mcpServers?.["postgres-mcp"]).toBeUndefined();
    expect(config.mcpServers?.kept).toBeDefined();
  });
});
