import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { infoCommand } from "../../src/cli/commands/info.js";
import { saveCache } from "../../src/core/cache.js";
import type { CacheData } from "../../src/core/types.js";

describe("CLI infoCommand", () => {
  let tempDir: string;
  let cacheFile: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-cli-info-"));
    cacheFile = path.join(tempDir, "cache.json");
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("fails with exit code 1 when tool name is empty", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const code = await infoCommand("   ", {
      cachePath: cacheFile,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(1);
    expect(stderr.join("\n")).toContain("Tool name cannot be empty");
  });

  it("fetches and displays server details from registry", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const mockFetch = async () => {
      return new Response(
        JSON.stringify({
          server: {
            name: "io.github.test/pg-mcp",
            description: "Postgres server description",
            version: "1.2.0",
            repository: {
              url: "https://github.com/test/pg-mcp",
            },
            packages: [
              {
                registryType: "npm",
                identifier: "@test/pg-mcp",
                version: "1.2.0",
                transport: { type: "stdio" },
                runtimeHint: "npx @test/pg-mcp",
                environmentVariables: [
                  {
                    name: "DATABASE_URL",
                    description: "Postgres connection string",
                    isRequired: true,
                    isSecret: true,
                  },
                ],
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const code = await infoCommand("io.github.test/pg-mcp", {
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("io.github.test/pg-mcp");
    expect(output).toContain("v1.2.0");
    expect(output).toContain("https://github.com/test/pg-mcp");
    expect(output).toContain("@test/pg-mcp");
    expect(output).toContain("DATABASE_URL");
    expect(output).toContain("[required]");
    expect(output).toContain("[secret]");
  });

  it("fails with exit code 1 when tool is not found in registry (404)", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const mockFetch = async () => {
      return new Response("Not found", { status: 404 });
    };

    const code = await infoCommand("unknown-server", {
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(1);
    expect(stderr.join("\n")).toContain('Tool "unknown-server" not found');
  });

  it("falls back to cached server details if network fails", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const initialCache: CacheData = {
      version: 1,
      lastSyncedAt: new Date().toISOString(),
      servers: [
        {
          id: "io.github.test/cached-tool",
          name: "io.github.test/cached-tool",
          version: "2.0.0",
          description: "Cached tool description",
          manifest: {
            name: "io.github.test/cached-tool",
            version: "2.0.0",
            description: "Cached tool description",
            repository: { url: "https://github.com/test/cached-tool" },
          },
          firstSeenAt: new Date().toISOString(),
        },
      ],
    };
    await saveCache(initialCache, cacheFile);

    const failingFetch = async () => {
      throw new Error("Network timeout");
    };

    const code = await infoCommand("io.github.test/cached-tool", {
      cachePath: cacheFile,
      fetchFn: failingFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("[offline] Showing cached info");
    expect(output).toContain("io.github.test/cached-tool");
    expect(output).toContain("https://github.com/test/cached-tool");
  });

  it("displays curated agent skill details and handles unknown skill errors", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const code = await infoCommand("skill:database-architect", {
      cachePath: cacheFile,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    const out = stdout.join("\n");
    expect(out).toContain("database-architect");
    expect(out).toContain("[skill]");
    expect(out).toContain("upakara/curated");

    const missingCode = await infoCommand("skill:not-a-real-skill", {
      cachePath: cacheFile,
      fetchFn: (async () =>
        new Response(JSON.stringify({ total_count: 0, items: [] }), { status: 200 })) as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });
    expect(missingCode).toBe(1);
    expect(stderr.join("\n")).toContain('Skill "not-a-real-skill" not found.');
    process.exitCode = undefined;
  });
});
