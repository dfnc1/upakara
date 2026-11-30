import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { writeFileAtomicSafe } from "./install/fs-safe.js";
import {
  type CacheData,
  CacheDataSchema,
  type CacheServerEntry,
  type RegistryServerEntry,
} from "./types.js";

export type { CacheData, CacheServerEntry } from "./types.js";

export const DEFAULT_CACHE_DIR = path.join(os.homedir(), ".upakara");
export const DEFAULT_CACHE_FILE = path.join(DEFAULT_CACHE_DIR, "cache.json");
export const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const MAX_CACHE_BYTES = 10 * 1024 * 1024; // 10 MB

export function getCacheFilePath(customPath?: string): string {
  if (customPath) return customPath;
  if (process.env.UPAKARA_CACHE_FILE) return process.env.UPAKARA_CACHE_FILE;
  return DEFAULT_CACHE_FILE;
}

/**
 * Checks whether the cache is within the TTL window.
 */
export function isCacheValid(cache: CacheData | null, ttlMs: number = DEFAULT_TTL_MS): boolean {
  if (!cache || !cache.lastSyncedAt) return false;
  const lastSyncTime = new Date(cache.lastSyncedAt).getTime();
  if (Number.isNaN(lastSyncTime)) return false;
  return Date.now() - lastSyncTime < ttlMs;
}

/**
 * Reads and validates cache from disk with a 10 MB size guard. Returns null if missing or invalid.
 */
export async function loadCache(customPath?: string): Promise<CacheData | null> {
  const filePath = getCacheFilePath(customPath);
  try {
    const stat = await fs.stat(filePath);
    if (stat.size > MAX_CACHE_BYTES) {
      return null;
    }
    const raw = await fs.readFile(filePath, "utf-8");
    const json = JSON.parse(raw);
    const parsed = CacheDataSchema.safeParse(json);
    if (!parsed.success) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

/**
 * Saves cache to disk atomically with 0o600 permissions.
 */
export async function saveCache(cache: CacheData, customPath?: string): Promise<void> {
  const filePath = getCacheFilePath(customPath);
  const serialized = JSON.stringify(cache, null, 2);
  await writeFileAtomicSafe(filePath, serialized, { mode: 0o600, dirMode: 0o700 });
}

/**
 * Merges freshly fetched servers into the cache, preserving firstSeenAt and recording newly seen servers.
 */
export function updateCacheWithServers(
  existingCache: CacheData | null,
  newEntries: RegistryServerEntry[],
  now: string = new Date().toISOString()
): { updatedCache: CacheData; newlyAdded: CacheServerEntry[] } {
  const serverMap = new Map<string, CacheServerEntry>();

  if (existingCache) {
    for (const server of existingCache.servers) {
      serverMap.set(server.id, server);
    }
  }

  const newlyAdded: CacheServerEntry[] = [];

  for (const entry of newEntries) {
    const manifest = entry.server;
    const id = manifest.name;
    const existing = serverMap.get(id);
    const officialMeta = entry._meta?.["io.modelcontextprotocol.registry/official"] as
      | { publishedAt?: string }
      | undefined;
    const publishedAt = officialMeta?.publishedAt;

    if (!existing) {
      const newEntry: CacheServerEntry = {
        id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        manifest,
        firstSeenAt: now,
        updatedAt: now,
        publishedAt,
      };
      serverMap.set(id, newEntry);
      newlyAdded.push(newEntry);
    } else {
      // Update manifest and version, keep firstSeenAt
      serverMap.set(id, {
        ...existing,
        version: manifest.version,
        description: manifest.description,
        manifest,
        updatedAt: now,
        publishedAt: publishedAt || existing.publishedAt,
      });
    }
  }

  const updatedCache: CacheData = {
    version: 1,
    lastSyncedAt: now,
    servers: Array.from(serverMap.values()),
  };

  return { updatedCache, newlyAdded };
}

/**
 * Filters servers that were first seen after a given timestamp (e.g. for `upakara new`).
 */
export function getNewServers(cache: CacheData, sinceDate?: string): CacheServerEntry[] {
  if (!sinceDate) {
    return [];
  }
  const sinceTime = new Date(sinceDate).getTime();
  if (Number.isNaN(sinceTime)) return [];

  return cache.servers.filter((server) => {
    const firstSeenTime = new Date(server.firstSeenAt).getTime();
    return firstSeenTime > sinceTime;
  });
}
