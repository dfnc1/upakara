import pc from "picocolors";
import { loadCache, saveCache, updateCacheWithServers } from "../../core/cache.js";
import { type ClientOptions, fetchServers } from "../../core/sources/registry.js";
import { formatServerListItem } from "../format.js";

export interface NewCommandOptions extends ClientOptions {
  cachePath?: string;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

export async function newCommand(options: NewCommandOptions = {}): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;

  const existingCache = await loadCache(options.cachePath);

  let response;
  try {
    response = await fetchServers(
      { version: "latest", limit: 50 },
      {
        baseUrl: options.baseUrl,
        timeoutMs: options.timeoutMs,
        fetchFn: options.fetchFn,
      }
    );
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

  const { updatedCache, newlyAdded } = updateCacheWithServers(existingCache, response.servers);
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
    for (const server of newlyAdded.slice(0, 10)) {
      log(formatServerListItem(server.manifest));
      log("");
    }
    return 0;
  }

  if (newlyAdded.length === 0) {
    const formattedDate = previousSyncDate
      ? new Date(previousSyncDate).toLocaleString()
      : "previous check";
    log(`No new tools since last check on ${formattedDate}.`);
    return 0;
  }

  log(
    pc.green(
      `Found ${newlyAdded.length} new tool${newlyAdded.length === 1 ? "" : "s"} since last check:`
    )
  );
  log("");
  for (const server of newlyAdded) {
    log(formatServerListItem(server.manifest));
    log("");
  }

  return 0;
}
