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
    expect(parsed.mcpServers["postgres-mcp"]).toBeDefined();
    expect(parsed.mcpServers["postgres-mcp"].command).toBe("npx");
    expect(parsed.skills).toEqual([]);
  });

  it("lists installed agent skills and supports --type skill --json", async () => {
    const skillsDir = path.join(tempDir, "skills");
    await fs.mkdir(path.join(skillsDir, "database-architect"), { recursive: true });
    await fs.writeFile(
      path.join(skillsDir, "database-architect", "SKILL.md"),
      "---\nname: database-architect\ndescription: DB design\nversion: 1.0.0\n---\n\nBody\n",
      "utf-8"
    );

    const stdout: string[] = [];
    const code = await listCommand({
      configPath: configFile,
      projectSkillsDir: skillsDir,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("Installed Agent Skills in agy (1):");
    expect(output).toContain("database-architect");
    expect(output).toContain("[skill]");

    const jsonOut: string[] = [];
    const jsonCode = await listCommand({
      configPath: configFile,
      projectSkillsDir: skillsDir,
      type: "skill",
      json: true,
      stdout: (msg) => jsonOut.push(msg),
    });
    expect(jsonCode).toBe(0);
    const skillsJson = JSON.parse(jsonOut.join("\n"));
    expect(skillsJson).toHaveLength(1);
    expect(skillsJson[0].name).toBe("database-architect");
  });

  it("lists OpenCode opencode.json local and remote MCP servers with headers", async () => {
    const opencodeFile = path.join(tempDir, "opencode.json");
    await fs.writeFile(
      opencodeFile,
      JSON.stringify({
        $schema: "https://opencode.ai/config.json",
        mcp: {
          servers: {
            "supabase-mcp": {
              type: "local",
              command: ["npx", "-y", "@supabase/mcp-server-supabase"],
              environment: { SUPABASE_ACCESS_TOKEN: "{env:SUPABASE_ACCESS_TOKEN}" },
            },
            "cloudflare-mcp": {
              type: "remote",
              url: "https://observability.mcp.cloudflare.com/mcp",
              headers: { Authorization: "{env:AUTHORIZATION}" },
            },
          },
        },
      }),
      "utf-8"
    );

    const stdout: string[] = [];
    const code = await listCommand({
      agent: "opencode",
      configPath: opencodeFile,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const out = stdout.join("\n");
    expect(out).toContain("Configured MCP tools in OpenCode (2):");
    expect(out).toContain("● supabase-mcp");
    expect(out).toContain("npx -y @supabase/mcp-server-supabase");
    expect(out).toContain("SUPABASE_ACCESS_TOKEN");
    expect(out).toContain("● cloudflare-mcp");
    expect(out).toContain("Headers:");
    expect(out).toContain("Authorization");
  });
});
