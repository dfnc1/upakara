import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { doctorCommand } from "../../src/cli/commands/doctor.js";

describe("CLI doctorCommand", () => {
  let tmpDir: string;
  let configFile: string;
  let cacheFile: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-cli-doctor-"));
    configFile = path.join(tmpDir, "mcp_config.json");
    cacheFile = path.join(tmpDir, "cache.json");
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
    process.exitCode = undefined;
  });

  it("prints formatted diagnostic summary and returns 0 when healthy", async () => {
    await fs.writeFile(
      configFile,
      JSON.stringify({
        mcpServers: {
          "postgres-mcp": { command: "npx", args: ["-y", "@contextflo/postgres-mcp"] },
        },
      }),
      "utf-8"
    );

    const stdout: string[] = [];
    const code = await doctorCommand({
      agent: "agy",
      configPath: configFile,
      cachePath: cacheFile,
      commandExistsFn: async () => true,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    const out = stdout.join("\n");
    expect(out).toContain("Upakara Doctor (agy)");
    expect(out).toContain("runtime \"npx\" is available");
    expect(out).toContain("0 errors");
  });

  it("supports --json output and returns exit code 1 when errors are present", async () => {
    const opencodeFile = path.join(tmpDir, "opencode.json");
    await fs.writeFile(
      opencodeFile,
      JSON.stringify({
        $schema: "https://opencode.ai/config.json",
        mcp: {
          servers: {
            broken: { type: "local", command: ["nonexistent-runtime-cmd"] },
          },
        },
      }),
      "utf-8"
    );

    const stdout: string[] = [];
    const code = await doctorCommand({
      agent: "opencode",
      configPath: opencodeFile,
      cachePath: cacheFile,
      json: true,
      commandExistsFn: async () => false,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(1);
    const parsed = JSON.parse(stdout.join("\n"));
    expect(parsed.agent).toBe("opencode");
    expect(parsed.summary.error).toBe(1);
  });
});
