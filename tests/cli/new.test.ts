import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newCommand } from "../../src/cli/commands/new.js";
import { loadCache, saveCache } from "../../src/core/cache.js";
import type { CacheData } from "../../src/core/types.js";

describe("CLI newCommand", () => {
  let tempDir: string;
  let cacheFile: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-cli-new-"));
    cacheFile = path.join(tempDir, "cache.json");
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("initializes cache on first run and displays recent additions", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const mockFetch = async () => {
      return new Response(
        JSON.stringify({
          servers: [
            {
              server: {
                name: "io.github.test/first-mcp",
                version: "1.0.0",
                description: "First discovered tool",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const code = await newCommand({
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("Initialized local cache with 1 tools");
    expect(output).toContain("io.github.test/first-mcp");

    const saved = await loadCache(cacheFile);
    expect(saved).not.toBeNull();
    expect(saved?.servers).toHaveLength(1);
  });

  it("detects and displays newly added tools since last check", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    // Prepopulate cache with tool 1
    const initialCache: CacheData = {
      version: 1,
      lastSyncedAt: new Date(Date.now() - 3600000).toISOString(),
      servers: [
        {
          id: "io.github.test/tool-1",
          name: "io.github.test/tool-1",
          version: "1.0.0",
          description: "Tool 1",
          manifest: {
            name: "io.github.test/tool-1",
            version: "1.0.0",
            description: "Tool 1",
          },
          firstSeenAt: new Date(Date.now() - 3600000).toISOString(),
        },
      ],
    };
    await saveCache(initialCache, cacheFile);

    // Registry returns tool 1 and tool 2 (tool 2 is brand new)
    const mockFetch = async () => {
      return new Response(
        JSON.stringify({
          servers: [
            {
              server: {
                name: "io.github.test/tool-1",
                version: "1.0.0",
                description: "Tool 1",
              },
            },
            {
              server: {
                name: "io.github.test/tool-2",
                version: "1.0.0",
                description: "Brand new tool 2",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const code = await newCommand({
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("Found 1 new tool since last check");
    expect(output).toContain("io.github.test/tool-2");
    expect(output).not.toContain("io.github.test/tool-1");
  });

  it("informs user when no new tools have been added since last check", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const syncTime = new Date().toISOString();
    const initialCache: CacheData = {
      version: 1,
      lastSyncedAt: syncTime,
      servers: [
        {
          id: "io.github.test/tool-1",
          name: "io.github.test/tool-1",
          version: "1.0.0",
          description: "Tool 1",
          manifest: {
            name: "io.github.test/tool-1",
            version: "1.0.0",
            description: "Tool 1",
          },
          firstSeenAt: syncTime,
        },
      ],
    };
    await saveCache(initialCache, cacheFile);

    const mockFetch = async () => {
      return new Response(
        JSON.stringify({
          servers: [
            {
              server: {
                name: "io.github.test/tool-1",
                version: "1.0.0",
                description: "Tool 1",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const code = await newCommand({
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("No new tools since last check");
  });

  it("handles offline status gracefully when cache is available", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const initialCache: CacheData = {
      version: 1,
      lastSyncedAt: new Date().toISOString(),
      servers: [
        {
          id: "io.github.test/tool-1",
          name: "io.github.test/tool-1",
          version: "1.0.0",
          description: "Tool 1",
          manifest: {
            name: "io.github.test/tool-1",
            version: "1.0.0",
            description: "Tool 1",
          },
          firstSeenAt: new Date().toISOString(),
        },
      ],
    };
    await saveCache(initialCache, cacheFile);

    const failingFetch = async () => {
      throw new Error("DNS resolution failed");
    };

    const code = await newCommand({
      cachePath: cacheFile,
      fetchFn: failingFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("[offline] Unable to check latest updates from registry");
    expect(output).toContain("Last synchronized at:");
  });

  it("returns error exit code when offline and no cache exists", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const failingFetch = async () => {
      throw new Error("DNS resolution failed");
    };

    const code = await newCommand({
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

  it("paginates multiple registry pages and sorts additions by publishedAt descending", async () => {
    const stdout: string[] = [];
    const initialCache: CacheData = {
      version: 1,
      lastSyncedAt: "2026-11-20T00:00:00.000Z",
      servers: [
        {
          id: "io.github.test/existing",
          name: "io.github.test/existing",
          version: "1.0.0",
          description: "Existing",
          manifest: {
            name: "io.github.test/existing",
            version: "1.0.0",
            description: "Existing",
          },
          firstSeenAt: "2026-11-20T00:00:00.000Z",
        },
      ],
    };
    await saveCache(initialCache, cacheFile);

    let callCount = 0;
    const mockFetch = async (url: string) => {
      callCount++;
      if (!url.includes("cursor=page2")) {
        return new Response(
          JSON.stringify({
            servers: [
              {
                server: {
                  name: "io.github.test/older-new",
                  version: "1.0.0",
                  description: "Older addition",
                },
                _meta: {
                  "io.modelcontextprotocol.registry/official": {
                    publishedAt: "2026-11-21T00:00:00.000Z",
                  },
                },
              },
            ],
            metadata: { nextCursor: "page2" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({
          servers: [
            {
              server: {
                name: "io.github.test/newest-mcp",
                version: "1.0.0",
                description: "Newest addition",
              },
              _meta: {
                "io.modelcontextprotocol.registry/official": {
                  publishedAt: "2026-11-24T00:00:00.000Z",
                },
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const code = await newCommand({
      cachePath: cacheFile,
      fetchFn: mockFetch as unknown as typeof fetch,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    expect(callCount).toBe(2);
    const out = stdout.join("\n");
    expect(out).toContain("Found 2 new tools since last check:");
    expect(out.indexOf("io.github.test/newest-mcp")).toBeLessThan(
      out.indexOf("io.github.test/older-new")
    );
  });
});
