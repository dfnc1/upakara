import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAgentAdapter } from "../../../src/core/install/adapter.js";
import {
  getDefaultOpenCodeConfigPath,
  loadOpenCodeConfig,
  openCodeAdapter,
  removeOpenCodeServerConfig,
  saveOpenCodeConfig,
} from "../../../src/core/install/opencode.js";
import type { ServerManifest } from "../../../src/core/types.js";

describe("OpenCode Adapter", () => {
  let tmpDir: string;
  let tmpConfigFile: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-opencode-"));
    tmpConfigFile = path.join(tmpDir, "mcp_config.json");
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("retrieves openCodeAdapter via getAgentAdapter('opencode')", () => {
    const adapter = getAgentAdapter("opencode");
    expect(adapter.id).toBe("opencode");
    expect(adapter.displayName).toBe("OpenCode");
  });

  it("loads empty config if file does not exist", async () => {
    const config = await loadOpenCodeConfig(tmpConfigFile);
    expect(config).toEqual({ mcpServers: {} });
  });

  it("saves and reloads config correctly", async () => {
    const manifest: ServerManifest = {
      name: "io.github.example/my-server",
      description: "Sample server",
      version: "1.0.0",
      packages: [
        {
          registryType: "npm",
          identifier: "@example/my-server",
        },
      ],
    };

    const { key, config: serverConfig } = openCodeAdapter.buildServerConfig(manifest);
    expect(key).toBe("my-server");

    await saveOpenCodeConfig({ mcpServers: { [key]: serverConfig } }, tmpConfigFile);

    const reloaded = await loadOpenCodeConfig(tmpConfigFile);
    expect(reloaded.mcpServers?.[key]).toBeDefined();
    expect(reloaded.mcpServers?.[key]).toEqual(serverConfig);
  });

  it("removes server config properly", async () => {
    const config = {
      mcpServers: {
        "test-server": { command: "npx", args: ["-y", "test"] },
      },
    };

    const res = removeOpenCodeServerConfig(config, "test-server");
    expect(res.removed).toBe(true);
    expect(config.mcpServers["test-server"]).toBeUndefined();
  });
});
