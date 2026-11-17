import pc from "picocolors";
import { isCacheValid, loadCache, saveCache, updateCacheWithServers } from "../../core/cache.js";
import { type ClientOptions, fetchServers } from "../../core/sources/registry.js";
import type { ServerManifest } from "../../core/types.js";
import { formatServerListItem } from "../format.js";

export interface SearchCommandOptions extends ClientOptions {
  cachePath?: string;
  fetchAll?: boolean;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

export async function searchCommand(
  query: string,
  options: SearchCommandOptions = {}
): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;

  const trimmed = query ? query.trim() : "";
  if (!trimmed) {
    errLog(pc.red("Error: Search query cannot be empty. Usage: upakara search <query>"));
    process.exitCode = 1;
    return 1;
  }

  let manifests: ServerManifest[] = [];
  let isOfflineFallback = false;
  let hasMorePages = false;

  try {
    let cursor: string | undefined = undefined;
    let keepFetching = true;

    while (keepFetching) {
      const response = await fetchServers(
        { search: trimmed, version: "latest", cursor },
        {
          baseUrl: options.baseUrl,
          timeoutMs: options.timeoutMs,
          fetchFn: options.fetchFn,
        }
      );

      const pageManifests = response.servers.map((s) => s.server);
      manifests.push(...pageManifests);

      // Best-effort cache synchronization
      try {
        const existingCache = await loadCache(options.cachePath);
        const { updatedCache } = updateCacheWithServers(existingCache, response.servers);
        await saveCache(updatedCache, options.cachePath);
      } catch {
        // Non-fatal cache write failure
      }

      const nextCursor = response.metadata?.nextCursor;
      if (options.fetchAll && nextCursor) {
        cursor = nextCursor;
      } else {
        if (nextCursor) {
          hasMorePages = true;
        }
        keepFetching = false;
      }
    }
  } catch (err: unknown) {
    // Fall back to local cache
    const cache = await loadCache(options.cachePath);
    if (!cache || cache.servers.length === 0) {
      errLog(pc.red("Error: Unable to connect to registry and local cache is empty."));
      process.exitCode = 1;
      return 1;
    }

    isOfflineFallback = true;
    const cacheFresh = isCacheValid(cache);
    const lowerQuery = trimmed.toLowerCase();
    const matched = cache.servers.filter(
      (s) =>
        s.name.toLowerCase().includes(lowerQuery) ||
        s.description.toLowerCase().includes(lowerQuery)
    );
    manifests = matched.map((s) => s.manifest);

    if (!cacheFresh) {
      log(pc.dim("Notice: Local cache is older than 24 hours. Connect online to refresh."));
    }
  }

  if (isOfflineFallback) {
    log(pc.yellow("[offline] Showing results from local cache."));
  }

  if (manifests.length === 0) {
    log(`No tools found matching "${trimmed}".`);
    return 0;
  }

  log(`Found ${manifests.length} tool${manifests.length === 1 ? "" : "s"}:`);
  log("");
  for (const manifest of manifests) {
    log(formatServerListItem(manifest));
    log("");
  }

  if (hasMorePages && !options.fetchAll) {
    log(pc.dim('Note: More results are available. Pass "--all" to view all pages.'));
    log("");
  }

  return 0;
}
