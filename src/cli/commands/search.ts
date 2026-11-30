import pc from "picocolors";
import { isCacheValid, loadCache, saveCache, updateCacheWithServers } from "../../core/cache.js";
import { CURATED_SKILLS } from "../../core/sources/curated-skills.js";
import { searchSkills } from "../../core/sources/github.js";
import { type ClientOptions, fetchServers } from "../../core/sources/registry.js";
import type { SkillManifest } from "../../core/skills/types.js";
import type { RegistryServerEntry, ServerManifest } from "../../core/types.js";
import { formatServerListItem } from "../format.js";

const MAX_SEARCH_PAGES = 20;

export interface SearchCommandOptions extends ClientOptions {
  cachePath?: string;
  fetchAll?: boolean;
  type?: "all" | "mcp" | "skill";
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

  const searchType = options.type || "all";
  let manifests: ServerManifest[] = [];
  let skills: SkillManifest[] = [];
  let isOfflineFallback = false;
  let hasMorePages = false;
  let mcpNetworkFailed = false;

  // 1. Search MCP Servers (if requested)
  if (searchType === "all" || searchType === "mcp") {
    try {
      let cursor: string | undefined = undefined;
      let keepFetching = true;
      let pagesFetched = 0;
      const seenCursors = new Set<string>();
      const allEntries: RegistryServerEntry[] = [];

      while (keepFetching) {
        const response = await fetchServers(
          { search: trimmed, version: "latest", cursor },
          {
            baseUrl: options.baseUrl,
            timeoutMs: options.timeoutMs,
            fetchFn: options.fetchFn,
          }
        );

        pagesFetched++;
        allEntries.push(...response.servers);
        const pageManifests = response.servers.map((s) => s.server);
        manifests.push(...pageManifests);

        const nextCursor = response.metadata?.nextCursor;
        if (
          options.fetchAll &&
          nextCursor &&
          !seenCursors.has(nextCursor) &&
          pagesFetched < MAX_SEARCH_PAGES
        ) {
          seenCursors.add(nextCursor);
          cursor = nextCursor;
        } else {
          if (nextCursor && !seenCursors.has(nextCursor)) {
            hasMorePages = true;
          }
          keepFetching = false;
        }
      }

      // Best-effort cache synchronization once per search
      if (allEntries.length > 0) {
        try {
          const existingCache = await loadCache(options.cachePath);
          const { updatedCache } = updateCacheWithServers(existingCache, allEntries);
          await saveCache(updatedCache, options.cachePath);
        } catch {
          // Non-fatal cache write failure
        }
      }
    } catch {
      mcpNetworkFailed = true;
      // Fall back to local cache
      const cache = await loadCache(options.cachePath);
      if (cache && cache.servers.length > 0) {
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
      } else {
        errLog(pc.red("Error: Unable to connect to registry and local cache is empty."));
        process.exitCode = 1;
        return 1;
      }
    }
  }

  // 2. Search Skills (if requested; use local curated catalog immediately on offline fallback)
  if (searchType === "all" || searchType === "skill") {
    if (mcpNetworkFailed && isOfflineFallback) {
      const lowerQuery = trimmed.toLowerCase();
      skills = CURATED_SKILLS.filter(
        (s) =>
          s.name.toLowerCase().includes(lowerQuery) ||
          s.description.toLowerCase().includes(lowerQuery)
      );
    } else if (!mcpNetworkFailed) {
      try {
        const skillResult = await searchSkills(trimmed, {
          timeoutMs: options.timeoutMs,
          fetchFn: options.fetchFn,
        });
        skills = skillResult.skills;
      } catch {
        // Non-fatal skill search error
      }
    }
  }

  if (isOfflineFallback) {
    log(pc.yellow("[offline] Showing results from local cache."));
  }

  const totalResults = manifests.length + skills.length;
  if (totalResults === 0) {
    log(`No tools found matching "${trimmed}".`);
    return 0;
  }

  if (skills.length === 0) {
    log(`Found ${manifests.length} tool${manifests.length === 1 ? "" : "s"}:`);
    log("");
    for (const manifest of manifests) {
      log(formatServerListItem(manifest));
      log("");
    }
  } else {
    log(`Found ${totalResults} match${totalResults === 1 ? "" : "es"} for "${trimmed}":`);
    log("");

    if (manifests.length > 0) {
      log(pc.bold(pc.green(`● MCP Servers (${manifests.length})`)));
      log("");
      for (const manifest of manifests) {
        log(formatServerListItem(manifest));
        log("");
      }
    }

    log(pc.bold(pc.magenta(`● Agent Skills (${skills.length})`)));
    log("");
    for (const skill of skills) {
      const authorText = skill.author ? pc.dim(` by @${skill.author}`) : "";
      log(`  ${pc.bold(pc.cyan(skill.name))} ${pc.magenta("[skill]")}${authorText}`);
      if (skill.description) {
        log(`    ${skill.description}`);
      }
      if (skill.repository) {
        log(`    ${pc.dim("Repo:")} ${skill.repository}`);
      }
      log("");
    }
  }

  if (hasMorePages && !options.fetchAll) {
    log(pc.dim('Note: More MCP results are available. Pass "--all" to view all pages.'));
    log("");
  }

  return 0;
}
