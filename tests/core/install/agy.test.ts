import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildAgyServerConfig,
  generateServerKey,
  loadAgyConfig,
  saveAgyConfig,
} from "../../../src/core/install/agy.js";
import type { ServerManifest } from "../../../src/core/types.js";

describe("core install agy config generator", () => {
  let tempDir: string;
  let configFile: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-agy-"));
    configFile = path.join(tempDir, "config", "mcp_config.json");
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("generates a clean server key from manifest name", () => {
    const manifest: ServerManifest = {
      name: "io.github.contextflo/postgres-mcp",
      version: "1.0.0",
      description: "Postgres MCP",
    };
    expect(generateServerKey(manifest)).toBe("postgres-mcp");
  });

  it("builds stdio configuration for npm package with environment variables", () => {
    const manifest: ServerManifest = {
      name: "io.github.contextflo/postgres-mcp",
      version: "0.1.4",
      description: "Postgres MCP",
      packages: [
        {
          registryType: "npm",
          identifier: "@contextflo/postgres-mcp",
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
    };

    const { key, config } = buildAgyServerConfig(manifest);
    expect(key).toBe("postgres-mcp");
    expect("command" in config && config.command).toBe("npx");
    expect("args" in config && config.args).toEqual(["-y", "@contextflo/postgres-mcp"]);
    expect("env" in config && config.env).toEqual({ DATABASE_URL: "${DATABASE_URL}" });
  });

  it("builds configuration for streamable-http remote", () => {
    const manifest: ServerManifest = {
      name: "com.example/remote-mcp",
      version: "1.0.0",
      description: "Remote MCP",
      remotes: [
        {
          type: "streamable-http",
          url: "https://example.com/mcp",
        },
      ],
    };

    const { key, config } = buildAgyServerConfig(manifest);
    expect(key).toBe("remote-mcp");
    expect("url" in config && config.url).toBe("https://example.com/mcp");
  });

  it("loads and saves agy config atomically", async () => {
    const initial = await loadAgyConfig(configFile);
    expect(initial.mcpServers).toEqual({});

    initial.mcpServers!["postgres-mcp"] = {
      command: "npx",
      args: ["-y", "@contextflo/postgres-mcp"],
    };

    await saveAgyConfig(initial, configFile);

    const reloaded = await loadAgyConfig(configFile);
    expect(reloaded.mcpServers!["postgres-mcp"]).toBeDefined();
    expect(
      "command" in reloaded.mcpServers!["postgres-mcp"] &&
        reloaded.mcpServers!["postgres-mcp"].command
    ).toBe("npx");
  });
});
