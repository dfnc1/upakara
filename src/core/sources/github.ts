import {
  isLocalHostname,
  readResponseJsonSafe,
  readResponseTextSafe,
} from "../install/security.js";
import { parseSkillMarkdown } from "../skills/parser.js";
import type { SkillManifest, SkillSearchResult } from "../skills/types.js";
import { CURATED_SKILLS } from "./curated-skills.js";

export interface GithubSearchOptions {
  token?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export const GITHUB_API_BASE = "https://api.github.com";

const BLOCKED_PRIVATE_HOST_PATTERN =
  /^(?:10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.0\.0\.0|metadata\.google\.internal)/i;

function assertSafeRemoteSkillUrl(sourceUrl: string): void {
  const parsed = new URL(sourceUrl);
  if (parsed.protocol === "https:") {
    if (BLOCKED_PRIVATE_HOST_PATTERN.test(parsed.hostname)) {
      throw new Error(`Refusing private/metadata skill URL host: ${parsed.hostname}`);
    }
    return;
  }
  if (parsed.protocol === "http:" && isLocalHostname(parsed.hostname)) {
    return;
  }
  throw new Error(`Refusing non-HTTPS skill URL: ${parsed.origin}`);
}

/**
 * Converts a GitHub blob HTML URL (e.g. https://github.com/org/repo/blob/<sha>/path/SKILL.md)
 * into its raw.githubusercontent.com equivalent without assuming a `main` branch.
 */
export function githubHtmlUrlToRawUrl(
  htmlUrl: string | undefined,
  repoFullName: string,
  itemPath: string
): string {
  if (htmlUrl) {
    const match = htmlUrl.match(
      /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/
    );
    if (match) {
      const [, owner, repo, ref, filePath] = match;
      return `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${filePath}`;
    }
  }
  return `https://raw.githubusercontent.com/${repoFullName}/HEAD/${itemPath}`;
}

interface GithubCodeSearchItem {
  name: string;
  path: string;
  html_url: string;
  repository: {
    full_name: string;
    owner: {
      login: string;
    };
    description: string | null;
  };
}

interface GithubCodeSearchResponse {
  total_count: number;
  items: GithubCodeSearchItem[];
}

/**
 * Searches skills from GitHub code search API, falling back to curated list if unavailable.
 */
export async function searchSkills(
  query: string,
  options: GithubSearchOptions = {}
): Promise<SkillSearchResult> {
  const trimmed = query.trim().toLowerCase();
  const token = options.token || process.env.GITHUB_TOKEN;
  const timeoutMs = options.timeoutMs ?? 10000;
  const fetchImpl = options.fetchFn || globalThis.fetch;

  // 1. Check curated list matches first
  const curatedMatches = CURATED_SKILLS.filter(
    (s) =>
      s.name.toLowerCase().includes(trimmed) ||
      s.description.toLowerCase().includes(trimmed)
  );

  // 2. Query GitHub Search API
  const searchUrl = new URL("/search/code", GITHUB_API_BASE);
  searchUrl.searchParams.set("q", `filename:SKILL.md ${trimmed}`);
  searchUrl.searchParams.set("per_page", "5");

  const headers: Record<string, string> = {
    Accept: "application/vnd.github.v3+json",
    "User-Agent": "upakara/0.1.0",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(searchUrl.toString(), {
      signal: controller.signal,
      headers,
    });

    if (!res.ok) {
      // Non-200 (rate limit or auth) -> fall back gracefully to curated skills
      return {
        skills: curatedMatches,
        source: "curated",
      };
    }

    const data = (await readResponseJsonSafe(res)) as GithubCodeSearchResponse;
    const githubSkills: SkillManifest[] = (data.items || []).map((item) => {
      const repoFullName = item.repository?.full_name || "unknown/repo";
      const parts = item.path.split("/");
      // E.g., skills/database/SKILL.md -> database
      const folderName = parts.length > 1 ? parts[parts.length - 2] : parts[0].replace(".md", "");

      const rawUrl = githubHtmlUrlToRawUrl(item.html_url, repoFullName, item.path);

      return {
        name: folderName,
        description: item.repository?.description || `Skill from ${repoFullName}`,
        repository: repoFullName,
        author: item.repository?.owner?.login,
        sourceUrl: rawUrl,
      };
    });

    // Merge GitHub results with curated matches, avoiding duplicates by name
    const combined = [...curatedMatches];
    for (const gh of githubSkills) {
      if (!combined.some((s) => s.name.toLowerCase() === gh.name.toLowerCase())) {
        combined.push(gh);
      }
    }

    return {
      skills: combined,
      source: "github",
    };
  } catch {
    // On network failure, fall back to curated skills
    return {
      skills: curatedMatches,
      source: "curated",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches the raw SKILL.md markdown content from source URL and parses it.
 */
export async function fetchSkillManifest(
  sourceUrl: string,
  options: { timeoutMs?: number; fetchFn?: typeof fetch } = {}
): Promise<SkillManifest> {
  assertSafeRemoteSkillUrl(sourceUrl);

  const fetchImpl = options.fetchFn || globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 10000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(sourceUrl, {
      signal: controller.signal,
      redirect: "error",
      headers: {
        "User-Agent": "upakara/0.1.0",
      },
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch skill from ${sourceUrl}: HTTP ${res.status}`);
    }

    const markdown = await readResponseTextSafe(res);
    return parseSkillMarkdown(markdown, { sourceUrl });
  } finally {
    clearTimeout(timer);
  }
}
