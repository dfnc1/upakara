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

  it("cancels installation without writing when user declines confirmation", async () => {
    const stdout: string[] = [];
    const skill: SkillManifest = {
      name: "declined-skill",
      description: "Should not be written",
      version: "1.0.0",
      sourceUrl: "https://example.com/declined/SKILL.md",
    };

    const code = await installSkill(skill, agyAdapter, {
      targetDir: tmpDir,
      confirmFn: async () => false,
      stdout: (msg) => stdout.push(msg),
    });

    expect(code).toBe(0);
    expect(stdout.join("\n")).toContain("Skill installation cancelled.");
    await expect(fs.access(path.join(tmpDir, "declined-skill", "SKILL.md"))).rejects.toThrow();
  });

  it("creates backup before overwriting an existing SKILL.md", async () => {
    const existingDir = path.join(tmpDir, "existing-skill");
    const existingFile = path.join(existingDir, "SKILL.md");
    await fs.mkdir(existingDir, { recursive: true });
    await fs.writeFile(existingFile, "# Old Skill Content\n", "utf-8");

    const skill: SkillManifest = {
      name: "existing-skill",
      description: "Updated skill description",
      version: "2.0.0",
      sourceUrl: "https://example.com/existing/SKILL.md",
    };

    const code = await installSkill(skill, agyAdapter, {
      targetDir: tmpDir,
      confirmFn: async () => true,
    });

    expect(code).toBe(0);
    const entries = await fs.readdir(existingDir);
    const backupFile = entries.find((f) => f.startsWith("SKILL.md.") && f.endsWith(".bak"));
    expect(backupFile).toBeDefined();

    const updated = await fs.readFile(existingFile, "utf-8");
    expect(updated).toContain("Updated skill description");
  });

  it("resolves project skill directory relative to workspaceDir", async () => {
    const skill: SkillManifest = {
      name: "workspace-skill",
      description: "Scoped to workspaceDir",
      version: "1.0.0",
      sourceUrl: "https://example.com/workspace/SKILL.md",
    };

    const code = await installSkill(skill, agyAdapter, {
      scope: "project",
      workspaceDir: tmpDir,
      confirmFn: async () => true,
    });

    expect(code).toBe(0);
    const expectedPath = path.join(tmpDir, ".agents", "skills", "workspace-skill", "SKILL.md");
    const content = await fs.readFile(expectedPath, "utf-8");
    expect(content).toContain("workspace-skill");
  });
});
