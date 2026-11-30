import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { assertSafeRealTarget } from "./fs-safe.js";
import { SkillSecurityError } from "./security.js";

export interface BackupResult {
  backupPath: string;
  originalPath: string;
  timestamp: string;
}

/**
 * Creates a timestamped, owner-only (0o600) backup copy of an existing file before modifying it.
 * Refuses to dereference or copy symbolic links to prevent host secret leakage.
 */
export async function createConfigBackup(
  configFilePath: string,
  options: { boundaryDir?: string } = {}
): Promise<BackupResult | null> {
  const resolved = path.resolve(configFilePath);

  let stat;
  try {
    stat = await fs.lstat(resolved);
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null;
    }
    throw err;
  }

  if (stat.isSymbolicLink()) {
    throw new SkillSecurityError(
      `Refusing to back up symbolic link "${resolved}".`
    );
  }

  if (options.boundaryDir) {
    await assertSafeRealTarget(resolved, options.boundaryDir);
  }

  const date = new Date();
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  const timestamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(
    date.getHours()
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}_${pad(date.getMilliseconds(), 3)}`;
  const suffix = crypto.randomBytes(3).toString("hex");

  const backupPath = `${resolved}.${timestamp}.${suffix}.bak`;
  const content = await fs.readFile(resolved);
  await fs.writeFile(backupPath, content, { mode: 0o600, flag: "wx" });

  return {
    backupPath,
    originalPath: resolved,
    timestamp,
  };
}
