import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAgentAdapter } from "../../../src/core/install/adapter.js";
import {
  buildOpenCodeServerConfig,
  getDefaultOpenCodeConfigPath,
  getOpenCodeServers,
  loadOpenCodeConfig,
  OPENCODE_CONFIG_SCHEMA,
  openCodeAdapter,
  removeOpenCodeServerConfig,
  saveOpenCodeConfig,
  setOpenCodeServerConfig,
  validateOpenCodeRawConfig,
} from "../../../src/core/install/opencode.js";
import type { McpConfigFile } from "../../../src/core/install/types.js";
import type { ServerManifest } from "../../../src/core/types.js";

describe("OpenCode Adapter", () => {
  let tmpDir: string;
  let tmpConfigFile: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-opencode-"));
    tmpConfigFile = path.join(tmpDir, "opencode.json");
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("retrieves openCodeAdapter via getAgentAdapter('opencode') and defaults to opencode.json", () => {
    const adapter = getAgentAdapter("opencode");
    expect(adapter.id).toBe("opencode");
    expect(adapter.displayName).toBe("OpenCode");

    const prevMcp = process.env.OPENCODE_MCP_CONFIG_PATH;
    const prevCfg = process.env.OPENCODE_CONFIG_PATH;
    delete process.env.OPENCODE_MCP_CONFIG_PATH;
    delete process.env.OPENCODE_CONFIG_PATH;
    try {
      expect(getDefaultOpenCodeConfigPath()).toBe(
        path.join(os.homedir(), ".config", "opencode", "opencode.json")
      );
    } finally {
      if (prevMcp !== undefined) process.env.OPENCODE_MCP_CONFIG_PATH = prevMcp;
      if (prevCfg !== undefined) process.env.OPENCODE_CONFIG_PATH = prevCfg;
    }
  });

  it("loads empty opencode.json scaffold if file does not exist", async () => {
    const config = await loadOpenCodeConfig(tmpConfigFile);
    expect(config).toEqual({
      $schema: OPENCODE_CONFIG_SCHEMA,
      mcp: { servers: {} },
    });
  });

  it("builds OpenCode native local and remote MCP configs with {env:VAR} templates", () => {
    const localManifest: ServerManifest = {
      name: "io.github.example/my-server",
      description: "Sample local server",
      version: "1.0.0",
      packages: [
        {
          registryType: "npm",
          identifier: "@example/my-server",
          environmentVariables: [{ name: "API_TOKEN", isRequired: true, isSecret: true }],
        },
      ],
    };

    const localBuilt = buildOpenCodeServerConfig(localManifest);
    expect(localBuilt).toEqual({
      key: "my-server",
      config: {
        type: "local",
        command: ["npx", "-y", "@example/my-server"],
        environment: {
          API_TOKEN: "{env:API_TOKEN}",
        },
      },
    });

    const remoteManifest: ServerManifest = {
      name: "com.cloudflare.mcp/mcp",
      description: "Remote server",
      version: "1.0.0",
      remotes: [
        { type: "sse", url: "https://docs.mcp.cloudflare.com/sse" },
        {
          type: "streamable-http",
          url: "https://docs.mcp.cloudflare.com/mcp",
          headers: [{ name: "Authorization", isRequired: true, isSecret: true }],
        },
      ],
    };

    const remoteBuilt = buildOpenCodeServerConfig(remoteManifest);
    expect(remoteBuilt).toEqual({
      key: "cloudflare-mcp",
      config: {
        type: "remote",
        url: "https://docs.mcp.cloudflare.com/mcp",
        headers: {
          Authorization: "{env:AUTHORIZATION}",
        },
      },
    });
  });

  it("saves and reloads opencode.json preserving non-MCP top-level fields", async () => {
    await fs.writeFile(
      tmpConfigFile,
      JSON.stringify(
        {
          $schema: OPENCODE_CONFIG_SCHEMA,
          model: "anthropic/claude-sonnet-4-5",
          mcp: {
            timeout: { startup: 10000 },
          },
        },
        null,
        2
      ),
      "utf-8"
    );

    const manifest: ServerManifest = {
      name: "io.github.example/my-server",
      description: "Sample server",
      version: "1.0.0",
      packages: [{ registryType: "npm", identifier: "@example/my-server" }],
    };

    const loaded = await loadOpenCodeConfig(tmpConfigFile);
    const { key, config: serverConfig } = openCodeAdapter.buildServerConfig(manifest);
    setOpenCodeServerConfig(loaded, key, serverConfig);
    await saveOpenCodeConfig(loaded, tmpConfigFile);

    const reloaded = await loadOpenCodeConfig(tmpConfigFile);
    expect(reloaded.model).toBe("anthropic/claude-sonnet-4-5");
    expect(reloaded.mcp?.timeout).toEqual({ startup: 10000 });
    expect(getOpenCodeServers(reloaded)[key]).toEqual({
      type: "local",
      command: ["npx", "-y", "@example/my-server"],
    });
  });

  it("reads and removes both modern mcp.servers and legacy direct mcp.<name> entries", () => {
    const config: McpConfigFile = {
      $schema: OPENCODE_CONFIG_SCHEMA,
      mcp: {
        "legacy-tool": { type: "local", command: ["npx", "-y", "legacy"] },
        servers: {
          "modern-tool": { type: "remote", url: "https://example.com/mcp" },
        },
      },
    };

    const servers = getOpenCodeServers(config);
    expect(Object.keys(servers).sort()).toEqual(["legacy-tool", "modern-tool"]);

    const modernRemove = removeOpenCodeServerConfig(config, "modern-tool");
    expect(modernRemove.removed).toBe(true);
    expect(config.mcp?.servers?.["modern-tool"]).toBeUndefined();

    const legacyRemove = removeOpenCodeServerConfig(config, "legacy-tool");
    expect(legacyRemove.removed).toBe(true);
    expect(config.mcp?.["legacy-tool"]).toBeUndefined();
  });

  it("validates raw OpenCode config JSON structure", () => {
    expect(validateOpenCodeRawConfig({ mcp: { servers: {} } }).valid).toBe(true);
    expect(validateOpenCodeRawConfig({ mcp: "bad" }).valid).toBe(false);
    expect(validateOpenCodeRawConfig({ mcp: { servers: [] } }).valid).toBe(false);
  });
});
