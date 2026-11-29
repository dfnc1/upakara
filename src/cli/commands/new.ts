import pc from "picocolors";
import { loadCache, saveCache, updateCacheWithServers } from "../../core/cache.js";
import { type ClientOptions, fetchServers } from "../../core/sources/registry.js";
import type { RegistryServerEntry } from "../../core/types.js";
import { formatServerListItem } from "../format.js";

export interface NewCommandOptions extends ClientOptions {
  cachePath?: string;
  maxPages?: number;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

export async function newCommand(options: NewCommandOptions = {}): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;

  const existingCache = await loadCache(options.cachePath);

  const allEntries: RegistryServerEntry[] = [];
  const maxPages = options.maxPages ?? 3;

  try {
    let cursor: string | undefined;
    for (let page = 0; page < maxPages; page++) {
      const response = await fetchServers(
        { version: "latest", limit: 100, cursor },
        {
          baseUrl: options.baseUrl,
          timeoutMs: options.timeoutMs,
          fetchFn: options.fetchFn,
        }
      );

      allEntries.push(...response.servers);
      const nextCursor = response.metadata?.nextCursor;
      if (!nextCursor || response.servers.length === 0) {
        break;
      }
      cursor = nextCursor;
    }
  } catch {
    if (!existingCache || existingCache.servers.length === 0) {
      errLog(pc.red("Error: Unable to connect to registry and local cache is empty."));
      process.exitCode = 1;
      return 1;
    }

    log(pc.yellow("[offline] Unable to check latest updates from registry."));
    const lastSync = existingCache.lastSyncedAt
      ? new Date(existingCache.lastSyncedAt).toLocaleString()
      : "unknown";
    log(`Last synchronized at: ${lastSync}`);
    return 0;
  }

  const isInitialSync = !existingCache || existingCache.servers.length === 0;
  const previousSyncDate = existingCache?.lastSyncedAt;

  const { updatedCache, newlyAdded } = updateCacheWithServers(existingCache, allEntries);

  // Sort newest entries by publishedAt (or firstSeenAt) descending
  const sortedAdditions = [...newlyAdded].sort((a, b) => {
    const timeA = Date.parse(a.publishedAt || a.firstSeenAt) || 0;
    const timeB = Date.parse(b.publishedAt || b.firstSeenAt) || 0;
    return timeB - timeA;
  });

  try {
    await saveCache(updatedCache, options.cachePath);
  } catch {
    // Non-fatal cache write failure
  }

  if (isInitialSync) {
    log(
      pc.green(`Initialized local cache with ${updatedCache.servers.length} tools from registry.`)
    );
    log("");
    log(pc.bold("Recent tools:"));
    log("");
    for (const server of sortedAdditions.slice(0, 10)) {
      log(formatServerListItem(server.manifest));
      log("");
    }
    return 0;
  }

  if (sortedAdditions.length === 0) {
    const formattedDate = previousSyncDate
      ? new Date(previousSyncDate).toLocaleString()
      : "previous check";
    log(`No new tools since last check on ${formattedDate}.`);
    return 0;
  }

  log(
    pc.green(
      `Found ${sortedAdditions.length} new tool${sortedAdditions.length === 1 ? "" : "s"} since last check:`
    )
  );
  log("");
  for (const server of sortedAdditions) {
    log(formatServerListItem(server.manifest));
    log("");
  }

  return 0;
}
