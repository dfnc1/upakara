import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAgentAdapter } from "../../../src/core/install/adapter.js";
import { agyAdapter } from "../../../src/core/install/agy.js";
import { claudeAdapter } from "../../../src/core/install/claude.js";
import { cursorAdapter } from "../../../src/core/install/cursor.js";
import { openCodeAdapter } from "../../../src/core/install/opencode.js";
import type { ServerManifest } from "../../../src/core/types.js";

describe("Claude Code, Cursor, and project-scoped plugin/bundle adapters", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-adapters-"));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("resolves all 4 adapters and aliases via getAgentAdapter", () => {
    expect(getAgentAdapter("agy").id).toBe("agy");
    expect(getAgentAdapter("antigravity").id).toBe("agy");
    expect(getAgentAdapter("opencode").id).toBe("opencode");
    expect(getAgentAdapter("claude").id).toBe("claude");
    expect(getAgentAdapter("claude-code").id).toBe("claude");
    expect(getAgentAdapter("cursor").id).toBe("cursor");
    expect(() => getAgentAdapter("unknown")).toThrow(/Unsupported agent/);
  });

  it("resolves project-scoped MCP config paths across all 4 agents", () => {
    expect(agyAdapter.getConfigPath("project", tmpDir)).toBe(
      path.join(tmpDir, ".agents", "plugins", "upakara", "mcp_config.json")
    );
    expect(openCodeAdapter.getConfigPath("project", tmpDir)).toBe(
      path.join(tmpDir, "opencode.json")
    );
    expect(claudeAdapter.getConfigPath("project", tmpDir)).toBe(path.join(tmpDir, ".mcp.json"));
    expect(cursorAdapter.getConfigPath("project", tmpDir)).toBe(
      path.join(tmpDir, ".cursor", "mcp.json")
    );
  });

  it("auto-creates plugin.json when saving agy project-scoped plugin mcp_config.json", async () => {
    const pluginConfigPath = agyAdapter.getConfigPath("project", tmpDir);
    const cfg = await agyAdapter.loadConfig(pluginConfigPath);
    agyAdapter.setServerConfig(cfg, "postgres-mcp", {
      command: "npx",
      args: ["-y", "@contextflo/postgres-mcp"],
    });
    await agyAdapter.saveConfig(cfg, pluginConfigPath);

    const manifestPath = path.join(path.dirname(pluginConfigPath), "plugin.json");
    const manifest = JSON.parse(await fs.readFile(manifestPath, "utf-8"));
    expect(manifest.name).toBe("upakara");

    const savedCfg = JSON.parse(await fs.readFile(pluginConfigPath, "utf-8"));
    expect(savedCfg.mcpServers["postgres-mcp"].command).toBe("npx");
  });

  it("builds Claude Code stdio/http configs and preserves unrelated keys in ~/.claude.json", async () => {
    const claudeFile = path.join(tmpDir, ".claude.json");
    await fs.writeFile(
      claudeFile,
      JSON.stringify({ numStartups: 42, theme: "dark", mcpServers: {} }),
      "utf-8"
    );

    const stdioManifest: ServerManifest = {
      name: "com.supabase/mcp",
      version: "0.19.0",
      description: "Supabase MCP",
      packages: [
        {
          registryType: "npm",
          identifier: "@supabase/mcp-server-supabase",
          environmentVariables: [{ name: "SUPABASE_ACCESS_TOKEN", isRequired: true, isSecret: true }],
        },
      ],
    };

    const remoteManifest: ServerManifest = {
      name: "com.cloudflare.mcp/mcp",
      version: "1.0.0",
      description: "Cloudflare MCP",
      remotes: [
        {
          type: "streamable-http",
          url: "https://observability.mcp.cloudflare.com/mcp",
          headers: [{ name: "Authorization", isRequired: true, isSecret: true }],
        },
      ],
    };

    const builtStdio = claudeAdapter.buildServerConfig(stdioManifest);
    expect(builtStdio).toEqual({
      key: "supabase-mcp",
      config: {
        type: "stdio",
        command: "npx",
        args: ["-y", "@supabase/mcp-server-supabase"],
        env: { SUPABASE_ACCESS_TOKEN: "${SUPABASE_ACCESS_TOKEN}" },
      },
    });

    const builtRemote = claudeAdapter.buildServerConfig(remoteManifest);
    expect(builtRemote).toEqual({
      key: "cloudflare-mcp",
      config: {
        type: "http",
        url: "https://observability.mcp.cloudflare.com/mcp",
        headers: { Authorization: "${AUTHORIZATION}" },
      },
    });

    const loaded = await claudeAdapter.loadConfig(claudeFile);
    claudeAdapter.setServerConfig(loaded, builtStdio.key, builtStdio.config);
    await claudeAdapter.saveConfig(loaded, claudeFile);

    const reloaded = JSON.parse(await fs.readFile(claudeFile, "utf-8"));
    expect(reloaded.numStartups).toBe(42);
    expect(reloaded.theme).toBe("dark");
    expect(reloaded.mcpServers["supabase-mcp"].type).toBe("stdio");
  });

  it("builds Cursor configs with ${env:VAR} templates and project/global skill dirs", () => {
    const manifest: ServerManifest = {
      name: "io.github.contextflo/postgres-mcp",
      version: "0.1.4",
      description: "Postgres MCP",
      packages: [
        {
          registryType: "npm",
          identifier: "@contextflo/postgres-mcp",
          environmentVariables: [{ name: "DATABASE_URL", isRequired: true, isSecret: true }],
        },
      ],
    };

    const built = cursorAdapter.buildServerConfig(manifest);
    expect(built).toEqual({
      key: "postgres-mcp",
      config: {
        command: "npx",
        args: ["-y", "@contextflo/postgres-mcp"],
        env: { DATABASE_URL: "${env:DATABASE_URL}" },
      },
    });

    expect(cursorAdapter.getSkillsDir(tmpDir, "project")).toBe(
      path.join(tmpDir, ".cursor", "skills")
    );
    expect(claudeAdapter.getSkillsDir(tmpDir, "project")).toBe(
      path.join(tmpDir, ".claude", "skills")
    );
  });
});
