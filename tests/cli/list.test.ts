import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listCommand } from "../../src/cli/commands/list.js";

describe("CLI listCommand", () => {
  let tempDir: string;
  let configFile: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-cli-list-"));
    configFile = path.join(tempDir, "mcp_config.json");
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("handles empty config with clear informative guidance", async () => {
    const stdout: string[] = [];
    const code = await listCommand({
      configPath: configFile,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("No MCP servers currently configured in agy");
    expect(output).toContain("upakara scan");
  });

  it("lists configured stdio and remote tools with details", async () => {
    const stdout: string[] = [];
    await fs.writeFile(
      configFile,
      JSON.stringify(
        {
          mcpServers: {
            "postgres-mcp": {
              command: "npx",
              args: ["-y", "@contextflo/postgres-mcp"],
              env: { DATABASE_URL: "${DATABASE_URL}" },
            },
            "remote-tool": {
              url: "https://example.com/mcp",
            },
          },
        },
        null,
        2
      ),
      "utf-8"
    );

    const code = await listCommand({
      configPath: configFile,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("Configured MCP tools in agy (2)");
    expect(output).toContain("● postgres-mcp");
    expect(output).toContain("[stdio]");
    expect(output).toContain("npx -y @contextflo/postgres-mcp");
    expect(output).toContain("DATABASE_URL");
    expect(output).toContain("● remote-tool");
    expect(output).toContain("[remote]");
    expect(output).toContain("https://example.com/mcp");
  });

  it("supports --json flag for raw machine-readable JSON output", async () => {
    const stdout: string[] = [];
    await fs.writeFile(
      configFile,
      JSON.stringify({
        mcpServers: {
          "postgres-mcp": { command: "npx" },
        },
      }),
      "utf-8"
    );

    const code = await listCommand({
      configPath: configFile,
      json: true,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const parsed = JSON.parse(stdout.join("\n"));
    expect(parsed["postgres-mcp"]).toBeDefined();
    expect(parsed["postgres-mcp"].command).toBe("npx");
  });
});
