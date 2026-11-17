import pc from "picocolors";
import { loadCache } from "../../core/cache.js";
import {
  type ClientOptions,
  fetchServerDetails,
  RegistryNotFoundError,
} from "../../core/sources/registry.js";
import type { ServerManifest } from "../../core/types.js";
import { formatServerDetails } from "../format.js";

export interface InfoCommandOptions extends ClientOptions {
  cachePath?: string;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

export async function infoCommand(
  name: string,
  options: InfoCommandOptions = {}
): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;

  const trimmed = name ? name.trim() : "";
  if (!trimmed) {
    errLog(pc.red("Error: Tool name cannot be empty. Usage: upakara info <name>"));
    process.exitCode = 1;
    return 1;
  }

  let manifest: ServerManifest | null = null;
  let isOffline = false;

  try {
    manifest = await fetchServerDetails(trimmed, "latest", {
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
      fetchFn: options.fetchFn,
    });
  } catch (err: unknown) {
    if (err instanceof RegistryNotFoundError) {
      // Also verify if it exists in cache before reporting not found
      const cache = await loadCache(options.cachePath);
      const cached = cache?.servers.find((s) => s.id === trimmed || s.name === trimmed);
      if (cached) {
        manifest = cached.manifest;
      } else {
        errLog(pc.red(`Error: Tool "${trimmed}" not found.`));
        process.exitCode = 1;
        return 1;
      }
    } else {
      // Network error or timeout: check cache
      const cache = await loadCache(options.cachePath);
      const cached = cache?.servers.find((s) => s.id === trimmed || s.name === trimmed);
      if (cached) {
        isOffline = true;
        manifest = cached.manifest;
      } else {
        errLog(pc.red(`Error: Tool "${trimmed}" not found in cache and unable to reach registry.`));
        process.exitCode = 1;
        return 1;
      }
    }
  }

  if (isOffline) {
    log(pc.yellow(`[offline] Showing cached info for "${trimmed}".`));
    log("");
  }

  log(formatServerDetails(manifest));
  return 0;
}
