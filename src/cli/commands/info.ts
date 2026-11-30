import pc from "picocolors";
import { loadCache } from "../../core/cache.js";
import type { SkillManifest } from "../../core/skills/types.js";
import { CURATED_SKILLS } from "../../core/sources/curated-skills.js";
import { fetchSkillManifest, searchSkills } from "../../core/sources/github.js";
import {
  type ClientOptions,
  fetchServerDetails,
  RegistryNotFoundError,
} from "../../core/sources/registry.js";
import type { ServerManifest } from "../../core/types.js";
import { formatServerDetails, formatSkillDetails } from "../format.js";

export interface InfoCommandOptions extends ClientOptions {
  cachePath?: string;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

async function resolveSkillInfo(
  skillIdentifier: string,
  options: InfoCommandOptions
): Promise<SkillManifest | null> {
  const curated = CURATED_SKILLS.find(
    (s) => s.name.toLowerCase() === skillIdentifier.toLowerCase()
  );

  let skill: SkillManifest | undefined = curated;
  if (!skill) {
    try {
      const ghResults = await searchSkills(skillIdentifier, {
        timeoutMs: options.timeoutMs,
        fetchFn: options.fetchFn,
      });
      skill = ghResults.skills.find(
        (s) => s.name.toLowerCase() === skillIdentifier.toLowerCase()
      );
    } catch {
      // Ignore search failure
    }
  }

  if (!skill) {
    return null;
  }

  if (skill.sourceUrl) {
    try {
      const fetched = await fetchSkillManifest(skill.sourceUrl, {
        timeoutMs: options.timeoutMs,
        fetchFn: options.fetchFn,
      });
      return {
        ...fetched,
        name: curated ? curated.name : skillIdentifier,
        repository: fetched.repository || skill.repository,
      };
    } catch {
      // Fall back to curated offline metadata/rawContent
    }
  }

  return skill;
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

  const isSkillExplicit = trimmed.startsWith("skill:") || trimmed.startsWith("skills/");
  const skillIdentifier = isSkillExplicit
    ? trimmed.replace(/^(?:skill:|skills\/)/, "")
    : trimmed;

  const curatedSkill = CURATED_SKILLS.find(
    (s) => s.name.toLowerCase() === skillIdentifier.toLowerCase()
  );

  if (isSkillExplicit || curatedSkill) {
    const resolvedSkill = await resolveSkillInfo(skillIdentifier, options);
    if (resolvedSkill) {
      log(formatSkillDetails(resolvedSkill));
      return 0;
    }

    if (isSkillExplicit) {
      errLog(pc.red(`Error: Skill "${skillIdentifier}" not found.`));
      process.exitCode = 1;
      return 1;
    }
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
