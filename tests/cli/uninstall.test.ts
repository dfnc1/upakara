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

  it("uninstalls installed skills via skill: prefix and unprefixed fallback", async () => {
    const skillsDir = path.join(tempDir, "skills");
    await fs.mkdir(path.join(skillsDir, "frontend-ui"), { recursive: true });
    await fs.writeFile(
      path.join(skillsDir, "frontend-ui", "SKILL.md"),
      "---\nname: frontend-ui\ndescription: UI\n---\n\nBody\n",
      "utf-8"
    );

    const stdout: string[] = [];
    const code = await uninstallCommand("skill:frontend-ui", {
      configPath: configFile,
      skillsTargetDir: skillsDir,
      confirmFn: async () => true,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    expect(stdout.join("\n")).toContain('Successfully removed skill "frontend-ui"');
    await expect(fs.access(path.join(skillsDir, "frontend-ui"))).rejects.toThrow();

    await fs.mkdir(path.join(skillsDir, "rust-engineer"), { recursive: true });
    await fs.writeFile(
      path.join(skillsDir, "rust-engineer", "SKILL.md"),
      "---\nname: rust-engineer\ndescription: Rust\n---\n\nBody\n",
      "utf-8"
    );
    const fallbackCode = await uninstallCommand("rust-engineer", {
      configPath: configFile,
      skillsTargetDir: skillsDir,
      confirmFn: async () => true,
      stdout: (msg) => stdout.push(msg),
    });
    expect(fallbackCode).toBe(0);
    await expect(fs.access(path.join(skillsDir, "rust-engineer"))).rejects.toThrow();
  });

  it("matches collision-safe server keys (com.supabase/mcp -> supabase-mcp) and removes OpenCode entries", async () => {
    const opencodeFile = path.join(tempDir, "opencode.json");
    await fs.writeFile(
      opencodeFile,
      JSON.stringify({
        $schema: "https://opencode.ai/config.json",
        mcp: {
          servers: {
            "supabase-mcp": { type: "local", command: ["npx", "-y", "@supabase/mcp-server-supabase"] },
            "cloudflare-mcp": { type: "remote", url: "https://docs.mcp.cloudflare.com/mcp" },
          },
        },
      }),
      "utf-8"
    );

    const stdout: string[] = [];
    const code = await uninstallCommand("com.supabase/mcp", {
      agent: "opencode",
      configPath: opencodeFile,
      confirmFn: async () => true,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    expect(stdout.join("\n")).toContain('Successfully removed "supabase-mcp" from OpenCode!');
    const updated = JSON.parse(await fs.readFile(opencodeFile, "utf-8"));
    expect(updated.mcp.servers["supabase-mcp"]).toBeUndefined();
    expect(updated.mcp.servers["cloudflare-mcp"]).toBeDefined();
  });
});
