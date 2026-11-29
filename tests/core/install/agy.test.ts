import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildAgyServerConfig,
  extractPackageEnvVars,
  generateServerKey,
  getAgySkillsDir,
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

  it("uses ~/.gemini/config/skills for global agy skills scope", () => {
    const prev = process.env.AGY_GLOBAL_SKILLS_DIR;
    delete process.env.AGY_GLOBAL_SKILLS_DIR;
    try {
      expect(getAgySkillsDir(tempDir, "global")).toBe(
        path.join(os.homedir(), ".gemini", "config", "skills")
      );
      expect(getAgySkillsDir(tempDir, "project")).toBe(path.join(tempDir, ".agents", "skills"));
    } finally {
      if (prev !== undefined) process.env.AGY_GLOBAL_SKILLS_DIR = prev;
    }
  });

  it("generates collision-resistant keys for generic /mcp names", () => {
    expect(
      generateServerKey({ name: "com.supabase/mcp", version: "1.0.0", description: "Supabase" })
    ).toBe("supabase-mcp");
    expect(
      generateServerKey({
        name: "com.cloudflare.mcp/mcp",
        version: "1.0.0",
        description: "Cloudflare",
      })
    ).toBe("cloudflare-mcp");
    expect(
      generateServerKey({
        name: "io.github.acme/mcp-server",
        version: "1.0.0",
        description: "Acme",
      })
    ).toBe("acme-mcp-server");
  });

  it("prefers streamable-http over sse remotes and includes auth header templates", () => {
    const manifest: ServerManifest = {
      name: "com.example/hosted-mcp",
      version: "1.0.0",
      description: "Hosted MCP",
      remotes: [
        { type: "sse", url: "https://example.com/sse" },
        {
          type: "streamable-http",
          url: "https://example.com/mcp",
          headers: [
            {
              name: "Authorization",
              description: "API token",
              isRequired: true,
              isSecret: true,
            },
            {
              name: "X-Custom-Tenant",
              value: "{tenant_id}",
            },
          ],
        },
      ],
    };

    const { key, config } = buildAgyServerConfig(manifest);
    expect(key).toBe("hosted-mcp");
    expect(config).toEqual({
      url: "https://example.com/mcp",
      headers: {
        Authorization: "${AUTHORIZATION}",
        "X-Custom-Tenant": "${TENANT_ID}",
      },
    });
  });

  it("prefers npm > pypi > oci and skips optional empty runtime arguments", () => {
    const manifest: ServerManifest = {
      name: "com.supabase/mcp",
      version: "0.19.0",
      description: "Supabase MCP",
      packages: [
        {
          registryType: "oci",
          identifier: "ghcr.io/supabase/mcp:0.19.0",
        },
        {
          registryType: "npm",
          identifier: "@supabase/mcp-server-supabase",
          runtimeHint: "npx",
          runtimeArguments: [
            { type: "named", name: "--project-ref" },
            { type: "named", name: "--read-only" },
          ],
          environmentVariables: [{ name: "SUPABASE_ACCESS_TOKEN", isRequired: true, isSecret: true }],
        },
      ],
    };

    const { key, config } = buildAgyServerConfig(manifest);
    expect(key).toBe("supabase-mcp");
    expect(config).toEqual({
      command: "npx",
      args: ["-y", "@supabase/mcp-server-supabase"],
      env: { SUPABASE_ACCESS_TOKEN: "${SUPABASE_ACCESS_TOKEN}" },
    });
  });

  it("formats oci packages with docker env forwarding and extracts oci env metadata", () => {
    const manifest: ServerManifest = {
      name: "io.github.github/github-mcp-server",
      version: "2.3.0",
      description: "GitHub MCP",
      packages: [
        {
          registryType: "oci",
          identifier: "ghcr.io/github/github-mcp-server:2.3.0",
          runtimeArguments: [
            { type: "named", name: "-p", value: "127.0.0.1:8085:8085" },
            {
              type: "named",
              name: "-e",
              value: "GITHUB_PERSONAL_ACCESS_TOKEN={token}",
              description: "Optional GitHub PAT",
              variables: { token: { format: "string", isSecret: true } },
            },
          ],
        },
      ],
    };

    const { key, config } = buildAgyServerConfig(manifest);
    expect(key).toBe("github-mcp-server");
    expect(config).toEqual({
      command: "docker",
      args: [
        "run",
        "-i",
        "--rm",
        "-p",
        "127.0.0.1:8085:8085",
        "-e",
        "GITHUB_PERSONAL_ACCESS_TOKEN",
        "ghcr.io/github/github-mcp-server:2.3.0",
      ],
      env: {
        GITHUB_PERSONAL_ACCESS_TOKEN: "${GITHUB_PERSONAL_ACCESS_TOKEN}",
      },
    });

    const extracted = extractPackageEnvVars(manifest.packages![0]);
    expect(extracted).toEqual([
      {
        name: "GITHUB_PERSONAL_ACCESS_TOKEN",
        description: "Optional GitHub PAT",
        isRequired: false,
        isSecret: true,
        format: "string",
      },
    ]);
  });
});
