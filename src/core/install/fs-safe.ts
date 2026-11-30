import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { SkillSecurityError } from "./security.js";

const FORBIDDEN_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function sanitizeParsedObject(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeParsedObject(item));
  }
  if (value && typeof value === "object") {
    if (value instanceof Date) {
      return value;
    }
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_OBJECT_KEYS.has(k)) continue;
      Object.defineProperty(clean, k, {
        value: sanitizeParsedObject(v),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return clean;
  }
  return value;
}

/**
 * Parses a TOML string into a prototype-safe plain object.
 */
export function parseTomlSafe(raw: string): Record<string, unknown> {
  const parsed = parseToml(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("TOML document must evaluate to a top-level table.");
  }
  return sanitizeParsedObject(parsed) as Record<string, unknown>;
}

export const MAX_CONFIG_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export class ConfigParseError extends Error {
  constructor(
    public readonly configPath: string,
    message: string
  ) {
    super(message);
    this.name = "ConfigParseError";
  }
}

async function lstatOrNull(targetPath: string) {
  try {
    return await fs.lstat(targetPath);
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

/**
 * Verifies that `targetPath` (and any existing ancestor within `boundaryDir`) is not a
 * symbolic link and resolves inside `boundaryDir` when a workspace boundary is enforced.
 */
export async function assertSafeRealTarget(
  targetPath: string,
  boundaryDir?: string
): Promise<void> {
  const resolvedTarget = path.resolve(targetPath);

  if (boundaryDir) {
    const resolvedBoundary = path.resolve(boundaryDir);
    const rel = path.relative(resolvedBoundary, resolvedTarget);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new SkillSecurityError(
        `Unsafe target path "${resolvedTarget}": escapes boundary "${resolvedBoundary}".`
      );
    }

    let realBoundary = resolvedBoundary;
    try {
      realBoundary = await fs.realpath(resolvedBoundary);
    } catch {
      // Boundary directory does not exist yet
    }

    // Walk each path component inside the boundary and reject any symbolic link
    const segments = rel ? rel.split(path.sep).filter(Boolean) : [];
    let current = resolvedBoundary;
    let nearestExisting = resolvedBoundary;

    const boundaryStat = await lstatOrNull(resolvedBoundary);
    if (boundaryStat?.isSymbolicLink()) {
      throw new SkillSecurityError(
        `Refusing to write through symbolic link workspace boundary "${resolvedBoundary}".`
      );
    }

    for (const segment of segments) {
      current = path.join(current, segment);
      const stat = await lstatOrNull(current);
      if (!stat) {
        break;
      }
      if (stat.isSymbolicLink()) {
        throw new SkillSecurityError(
          `Refusing to traverse symbolic link at "${current}" inside "${resolvedBoundary}".`
        );
      }
      nearestExisting = current;
    }

    try {
      const realExisting = await fs.realpath(nearestExisting);
      if (
        realExisting !== realBoundary &&
        !realExisting.startsWith(`${realBoundary}${path.sep}`)
      ) {
        throw new SkillSecurityError(
          `Resolved target "${realExisting}" escapes workspace boundary "${realBoundary}".`
        );
      }
    } catch (err: unknown) {
      if (err instanceof SkillSecurityError) {
        throw err;
      }
      // Nearest existing path not yet created
    }
    return;
  }

  // Even without a workspace boundary (global scope), refuse dangling or active symlinks at target
  const targetStat = await lstatOrNull(resolvedTarget);
  if (targetStat?.isSymbolicLink()) {
    throw new SkillSecurityError(
      `Refusing to overwrite or back up symbolic link "${resolvedTarget}".`
    );
  }
}

export interface AtomicWriteOptions {
  mode?: number;
  dirMode?: number;
  boundaryDir?: string;
}

/**
 * Atomically writes UTF-8 content to `targetPath` using an exclusive random temp file
 * while guarding against symlink traversal.
 */
export async function writeFileAtomicSafe(
  targetPath: string,
  content: string,
  options: AtomicWriteOptions = {}
): Promise<string> {
  const resolvedTarget = path.resolve(targetPath);
  await assertSafeRealTarget(resolvedTarget, options.boundaryDir);

  const dir = path.dirname(resolvedTarget);
  await fs.mkdir(dir, { recursive: true, mode: options.dirMode ?? 0o700 });

  // Re-verify after directory creation
  await assertSafeRealTarget(resolvedTarget, options.boundaryDir);

  const entropy = crypto.randomBytes(6).toString("hex");
  const tempPath = `${resolvedTarget}.tmp.${process.pid}.${entropy}`;

  try {
    await fs.writeFile(tempPath, content, {
      encoding: "utf-8",
      mode: options.mode ?? 0o600,
      flag: "wx",
    });

    const targetStat = await lstatOrNull(resolvedTarget);
    if (targetStat?.isSymbolicLink()) {
      throw new SkillSecurityError(
        `Refusing to replace symbolic link "${resolvedTarget}".`
      );
    }

    await fs.rename(tempPath, resolvedTarget);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {
      // Best-effort temp cleanup
    });
    throw err;
  }

  return resolvedTarget;
}

/**
 * Reads and parses an existing JSON object config file strictly.
 * Returns `null` only if the file does not exist (`ENOENT`).
 * Throws `ConfigParseError` if the file exists but cannot be parsed as a JSON object,
 * preventing accidental silent wipes of malformed/JSONC user configs.
 */
export async function readExistingJsonConfig<T extends Record<string, unknown>>(
  targetPath: string,
  options: { boundaryDir?: string; maxBytes?: number } = {}
): Promise<T | null> {
  const resolved = path.resolve(targetPath);
  if (options.boundaryDir) {
    await assertSafeRealTarget(resolved, options.boundaryDir);
  }
  const stat = await lstatOrNull(resolved);
  if (!stat) {
    return null;
  }
  const realStat = stat.isSymbolicLink() ? await fs.stat(resolved) : stat;
  const maxBytes = options.maxBytes ?? MAX_CONFIG_FILE_BYTES;
  if (realStat.size > maxBytes) {
    throw new ConfigParseError(
      resolved,
      `Config file "${resolved}" exceeds ${maxBytes} bytes safety limit.`
    );
  }

  const raw = await fs.readFile(resolved, "utf-8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err: unknown) {
    throw new ConfigParseError(
      resolved,
      `Existing config "${resolved}" contains invalid JSON: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ConfigParseError(
      resolved,
      `Existing config "${resolved}" must contain a top-level JSON object.`
    );
  }

  return parsed as T;
}

/**
 * Reads and parses an existing TOML config file strictly.
 * Returns `null` only if the file does not exist (`ENOENT`).
 * Throws `ConfigParseError` on syntax errors or oversized files so malformed user
 * configs (e.g. `~/.codex/config.toml`) are never silently wiped.
 */
export async function readExistingTomlConfig<T extends Record<string, unknown>>(
  targetPath: string,
  options: { boundaryDir?: string; maxBytes?: number } = {}
): Promise<T | null> {
  const resolved = path.resolve(targetPath);
  if (options.boundaryDir) {
    await assertSafeRealTarget(resolved, options.boundaryDir);
  }
  const stat = await lstatOrNull(resolved);
  if (!stat) {
    return null;
  }
  const realStat = stat.isSymbolicLink() ? await fs.stat(resolved) : stat;
  const maxBytes = options.maxBytes ?? MAX_CONFIG_FILE_BYTES;
  if (realStat.size > maxBytes) {
    throw new ConfigParseError(
      resolved,
      `Config file "${resolved}" exceeds ${maxBytes} bytes safety limit.`
    );
  }

  const raw = await fs.readFile(resolved, "utf-8");
  try {
    return parseTomlSafe(raw) as T;
  } catch (err: unknown) {
    throw new ConfigParseError(
      resolved,
      `Existing config "${resolved}" contains invalid TOML: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}
