import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createConfigBackup } from "../../../src/core/install/backup.js";

describe("core install backup manager", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-backup-"));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("returns null if target file does not exist", async () => {
    const nonExistent = path.join(tempDir, "missing.json");
    const result = await createConfigBackup(nonExistent);
    expect(result).toBeNull();
  });

  it("creates a timestamped backup copy of existing file", async () => {
    const target = path.join(tempDir, "mcp_config.json");
    await fs.writeFile(target, JSON.stringify({ mcpServers: {} }), "utf-8");

    const result = await createConfigBackup(target);
    expect(result).not.toBeNull();
    expect(result?.originalPath).toBe(target);
    expect(result?.backupPath).toContain("mcp_config.json.");
    expect(result?.backupPath).toContain(".bak");

    const backupContent = await fs.readFile(result!.backupPath, "utf-8");
    expect(backupContent).toBe(JSON.stringify({ mcpServers: {} }));
  });
});
