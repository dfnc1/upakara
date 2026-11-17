import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type CacheData,
  getNewServers,
  isCacheValid,
  loadCache,
  saveCache,
  updateCacheWithServers,
} from "../../src/core/cache.js";
import type { RegistryServerEntry } from "../../src/core/types.js";

describe("cache manager", () => {
  let tmpDir: string;
  let cacheFile: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-cache-test-"));
    cacheFile = path.join(tmpDir, "cache.json");
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("checks cache validity based on TTL", () => {
    expect(isCacheValid(null)).toBe(false);

    const now = Date.now();
    const freshCache: CacheData = {
      version: 1,
      lastSyncedAt: new Date(now - 1000 * 60).toISOString(), // 1 minute ago
      servers: [],
    };
    expect(isCacheValid(freshCache)).toBe(true);

    const expiredCache: CacheData = {
      version: 1,
      lastSyncedAt: new Date(now - 25 * 60 * 60 * 1000).toISOString(), // 25 hours ago
      servers: [],
    };
    expect(isCacheValid(expiredCache)).toBe(false);
  });

  it("returns null when cache file does not exist", async () => {
    const loaded = await loadCache(cacheFile);
    expect(loaded).toBeNull();
  });

  it("saves and loads cache correctly", async () => {
    const sampleCache: CacheData = {
      version: 1,
      lastSyncedAt: new Date().toISOString(),
      servers: [
        {
          id: "test-server",
          name: "test-server",
          version: "1.0.0",
          description: "A test server",
          manifest: {
            name: "test-server",
            description: "A test server",
            version: "1.0.0",
          },
          firstSeenAt: new Date().toISOString(),
        },
      ],
    };

    await saveCache(sampleCache, cacheFile);
    const loaded = await loadCache(cacheFile);

    expect(loaded).not.toBeNull();
    expect(loaded?.version).toBe(1);
    expect(loaded?.servers).toHaveLength(1);
    expect(loaded?.servers[0].id).toBe("test-server");
  });

  it("returns null when cache file content is invalid", async () => {
    await fs.writeFile(cacheFile, "invalid json content", "utf-8");
    const loaded = await loadCache(cacheFile);
    expect(loaded).toBeNull();
  });

  it("updates cache with new servers while preserving firstSeenAt", () => {
    const firstSyncTime = "2026-11-17T10:00:00.000Z";
    const initialEntry: RegistryServerEntry = {
      server: {
        name: "test.server/one",
        description: "Initial description",
        version: "1.0.0",
      },
    };

    const { updatedCache, newlyAdded } = updateCacheWithServers(
      null,
      [initialEntry],
      firstSyncTime
    );

    expect(updatedCache.servers).toHaveLength(1);
    expect(newlyAdded).toHaveLength(1);
    expect(updatedCache.servers[0].firstSeenAt).toBe(firstSyncTime);

    // Second sync with an update to existing server and a new server
    const secondSyncTime = "2026-11-17T12:00:00.000Z";
    const updatedEntries: RegistryServerEntry[] = [
      {
        server: {
          name: "test.server/one",
          description: "Updated description",
          version: "1.1.0",
        },
      },
      {
        server: {
          name: "test.server/two",
          description: "Brand new server",
          version: "0.0.1",
        },
      },
    ];

    const result2 = updateCacheWithServers(
      updatedCache,
      updatedEntries,
      secondSyncTime
    );

    expect(result2.updatedCache.servers).toHaveLength(2);
    expect(result2.newlyAdded).toHaveLength(1);
    expect(result2.newlyAdded[0].id).toBe("test.server/two");

    const server1 = result2.updatedCache.servers.find((s) => s.id === "test.server/one");
    expect(server1?.firstSeenAt).toBe(firstSyncTime); // preserved!
    expect(server1?.updatedAt).toBe(secondSyncTime);
    expect(server1?.version).toBe("1.1.0");
    expect(server1?.description).toBe("Updated description");
  });

  it("filters new servers based on timestamp", () => {
    const cache: CacheData = {
      version: 1,
      lastSyncedAt: "2026-11-17T14:00:00.000Z",
      servers: [
        {
          id: "old-server",
          name: "old-server",
          version: "1.0.0",
          description: "Old",
          manifest: { name: "old-server", description: "Old", version: "1.0.0" },
          firstSeenAt: "2026-11-17T10:00:00.000Z",
        },
        {
          id: "new-server",
          name: "new-server",
          version: "1.0.0",
          description: "New",
          manifest: { name: "new-server", description: "New", version: "1.0.0" },
          firstSeenAt: "2026-11-17T13:00:00.000Z",
        },
      ],
    };

    const newSince11 = getNewServers(cache, "2026-11-17T11:00:00.000Z");
    expect(newSince11).toHaveLength(1);
    expect(newSince11[0].id).toBe("new-server");

    const newSinceNone = getNewServers(cache);
    expect(newSinceNone).toEqual([]);
  });
});
