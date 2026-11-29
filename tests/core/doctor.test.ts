import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { saveCache } from "../../src/core/cache.js";
import { commandExistsOnPath, runDoctor } from "../../src/core/doctor.js";
import type { CacheData } from "../../src/core/types.js";

describe("core doctor diagnostics", () => {
  let tmpDir: string;
  let configPath: string;
  let cachePath: string;
  let skillsDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-doctor-test-"));
    configPath = path.join(tmpDir, "mcp_config.json");
    cachePath = path.join(tmpDir, "cache.json");
    skillsDir = path.join(tmpDir, "skills");
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("detects existing and missing commands on PATH", async () => {
    expect(await commandExistsOnPath(process.execPath)).toBe(true);
    expect(await commandExistsOnPath("definitely-not-a-real-upakara-binary-xyz")).toBe(false);
  });

  it("warns when agent config does not exist yet", async () => {
    const report = await runDoctor({
      agent: "agy",
      configPath,
      cachePath,
      projectSkillsDir: skillsDir,
    });

    expect(report.summary.error).toBe(0);
    expect(report.checks.some((c) => c.id === "config-missing" && c.status === "warn")).toBe(true);
    expect(report.checks.some((c) => c.id === "cache-empty" && c.status === "ok")).toBe(true);
  });

  it("reports error on invalid JSON config file", async () => {
    await fs.writeFile(configPath, "{ invalid json", "utf-8");

    const report = await runDoctor({
      configPath,
      cachePath,
      projectSkillsDir: skillsDir,
    });

    expect(report.summary.error).toBeGreaterThanOrEqual(1);
    expect(report.checks.some((c) => c.id === "config-invalid-json" && c.status === "error")).toBe(
      true
    );
  });

  it("checks runtime commands, placeholder args, env vars, remote URLs, skills, and cache freshness", async () => {
    await fs.writeFile(
      configPath,
      JSON.stringify({
        mcpServers: {
          "good-pg": {
            command: "npx",
            args: ["-y", "@contextflo/postgres-mcp"],
            env: { DATABASE_URL: "${DATABASE_URL}" },
          },
          "broken-cli": {
            command: "missing-bin",
            args: ["<token>"],
          },
          "http-remote": {
            url: "http://example.com/mcp",
          },
        },
      }),
      "utf-8"
    );

    await fs.mkdir(path.join(skillsDir, "valid-skill"), { recursive: true });
    await fs.writeFile(
      path.join(skillsDir, "valid-skill", "SKILL.md"),
      "---\nname: valid-skill\ndescription: Good skill\n---\n\nBody\n",
      "utf-8"
    );
    await fs.mkdir(path.join(skillsDir, "broken-skill"), { recursive: true });

    const staleCache: CacheData = {
      version: 1,
      lastSyncedAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
      servers: [],
    };
    await saveCache(staleCache, cachePath);

    const report = await runDoctor({
      agent: "agy",
      configPath,
      cachePath,
      projectSkillsDir: skillsDir,
      env: {}, // DATABASE_URL deliberately unset
      commandExistsFn: async (cmd) => cmd === "npx",
    });

    expect(report.summary.error).toBe(1); // missing-bin
    expect(report.checks.some((c) => c.id === "mcp-cmd-ok-good-pg" && c.status === "ok")).toBe(true);
    expect(
      report.checks.some((c) => c.id === "mcp-env-unset-good-pg-DATABASE_URL" && c.status === "warn")
    ).toBe(true);
    expect(
      report.checks.some((c) => c.id === "mcp-cmd-missing-broken-cli" && c.status === "error")
    ).toBe(true);
    expect(
      report.checks.some((c) => c.id === "mcp-placeholder-broken-cli" && c.status === "warn")
    ).toBe(true);
    expect(report.checks.some((c) => c.id === "mcp-http-http-remote" && c.status === "warn")).toBe(
      true
    );
    expect(
      report.checks.some((c) => c.id === "skill-ok-project-valid-skill" && c.status === "ok")
    ).toBe(true);
    expect(
      report.checks.some(
        (c) => c.id === "skill-missing-md-project-broken-skill" && c.status === "warn"
      )
    ).toBe(true);
    expect(report.checks.some((c) => c.id === "cache-stale" && c.status === "warn")).toBe(true);
  });

  it("diagnoses OpenCode opencode.json servers, {env:VAR} templates, args, and remote headers", async () => {
    const opencodePath = path.join(tmpDir, "opencode.json");
    await fs.writeFile(
      opencodePath,
      JSON.stringify({
        $schema: "https://opencode.ai/config.json",
        mcp: {
          servers: {
            "github-mcp-server": {
              type: "local",
              command: ["docker", "run", "-i", "--rm", "-e", "EXTRA=${EXTRA_ARG_VAR}", "img"],
              environment: {
                GITHUB_PERSONAL_ACCESS_TOKEN: "{env:GITHUB_PERSONAL_ACCESS_TOKEN}",
              },
            },
            "hosted-mcp": {
              type: "remote",
              url: "https://mcp.example.com/mcp",
              headers: {
                Authorization: "Bearer {env:HOSTED_TOKEN}",
              },
            },
          },
        },
      }),
      "utf-8"
    );

    const report = await runDoctor({
      agent: "opencode",
      configPath: opencodePath,
      cachePath,
      projectSkillsDir: skillsDir,
      env: {},
      commandExistsFn: async (cmd) => cmd === "docker",
    });

    expect(report.agent).toBe("opencode");
    expect(report.summary.error).toBe(0);
    expect(
      report.checks.some((c) => c.id === "mcp-cmd-ok-github-mcp-server" && c.status === "ok")
    ).toBe(true);
    expect(
      report.checks.some(
        (c) =>
          c.id === "mcp-env-unset-github-mcp-server-GITHUB_PERSONAL_ACCESS_TOKEN" &&
          c.status === "warn"
      )
    ).toBe(true);
    expect(
      report.checks.some(
        (c) => c.id === "mcp-env-unset-github-mcp-server-EXTRA_ARG_VAR" && c.status === "warn"
      )
    ).toBe(true);
    expect(
      report.checks.some((c) => c.id === "mcp-env-unset-hosted-mcp-HOSTED_TOKEN" && c.status === "warn")
    ).toBe(true);
  });
});
