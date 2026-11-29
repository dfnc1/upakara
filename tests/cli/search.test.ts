import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { searchCommand } from "../../src/cli/commands/search.js";
import { saveCache } from "../../src/core/cache.js";
import type { CacheData } from "../../src/core/types.js";

describe("CLI searchCommand", () => {
  let tempDir: string;
  let cacheFile: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-cli-search-"));
    cacheFile = path.join(tempDir, "cache.json");
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("fails with exit code 1 when query is empty or whitespace", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const code = await searchCommand("   ", {
      cachePath: cacheFile,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(1);
    expect(stderr.join("\n")).toContain("Search query cannot be empty");
  });

  it("fetches servers from registry and prints results", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const mockFetch = async () => {
      return new Response(
        JSON.stringify({
          servers: [
            {
              server: {
                name: "io.github.test/pg-mcp",
                description: "Postgres server for test",
                version: "1.0.0",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const code = await searchCommand("postgres", {
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("Found");
    expect(output).toContain("io.github.test/pg-mcp");
    expect(output).toContain("Postgres server for test");
  });

  it("prints message when no tools match query", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const mockFetch = async () => {
      return new Response(JSON.stringify({ servers: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const code = await searchCommand("nonexistent-tool", {
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    expect(stdout.join("\n")).toContain('No tools found matching "nonexistent-tool"');
  });

  it("falls back to local cache when network request fails", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const initialCache: CacheData = {
      version: 1,
      lastSyncedAt: new Date().toISOString(),
      servers: [
        {
          id: "io.github.test/cached-postgres",
          name: "io.github.test/cached-postgres",
          version: "0.5.0",
          description: "Cached Postgres MCP server",
          manifest: {
            name: "io.github.test/cached-postgres",
            version: "0.5.0",
            description: "Cached Postgres MCP server",
          },
          firstSeenAt: new Date().toISOString(),
        },
      ],
    };
    await saveCache(initialCache, cacheFile);

    const failingFetch = async () => {
      throw new Error("Network unreachable");
    };

    const code = await searchCommand("postgres", {
      cachePath: cacheFile,
      fetchFn: failingFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("[offline] Showing results from local cache");
    expect(output).toContain("io.github.test/cached-postgres");
    expect(output).toContain("database-architect");
  });

  it("fails with exit code 1 when offline and local cache is empty", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const failingFetch = async () => {
      throw new Error("Network unreachable");
    };

    const code = await searchCommand("postgres", {
      cachePath: cacheFile,
      fetchFn: failingFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(1);
    expect(stderr.join("\n")).toContain(
      "Unable to connect to registry and local cache is empty"
    );
  });
});
