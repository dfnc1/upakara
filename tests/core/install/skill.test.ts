import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agyAdapter } from "../../../src/core/install/agy.js";
import { installSkill } from "../../../src/core/install/skill.js";
import type { SkillManifest } from "../../../src/core/skills/types.js";

describe("Skill Installer", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-skill-install-"));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("installs skill into target directory correctly", async () => {
    const skill: SkillManifest = {
      name: "test-skill",
      description: "A skill for testing",
      version: "1.0.0",
      sourceUrl: "https://example.com/SKILL.md",
    };

    const code = await installSkill(skill, agyAdapter, {
      targetDir: tmpDir,
      confirmFn: async () => true,
    });

    expect(code).toBe(0);

    const installedFile = path.join(tmpDir, "test-skill", "SKILL.md");
    const content = await fs.readFile(installedFile, "utf-8");
    expect(content).toContain("name: test-skill");
    expect(content).toContain("A skill for testing");
  });

  it("does not write file in dryRun mode", async () => {
    const skill: SkillManifest = {
      name: "dry-run-skill",
      description: "Skill test dry run",
      sourceUrl: "https://example.com/SKILL.md",
    };

    const code = await installSkill(skill, agyAdapter, {
      targetDir: tmpDir,
      dryRun: true,
    });

    expect(code).toBe(0);
    const installedFile = path.join(tmpDir, "dry-run-skill", "SKILL.md");
    await expect(fs.access(installedFile)).rejects.toThrow();
  });
});
