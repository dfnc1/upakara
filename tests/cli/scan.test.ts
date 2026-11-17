import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scanCommand } from "../../src/cli/commands/scan.js";

describe("CLI scanCommand", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-cli-scan-"));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("prints message and returns code 0 when no patterns are detected", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const code = await scanCommand(tempDir, {
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    expect(stdout.join("\n")).toContain("No known project patterns detected.");
  });

  it("prints detected signals and usage guidance when patterns match", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    await fs.writeFile(
      path.join(tempDir, "Dockerfile"),
      "FROM node:20\n",
      "utf-8"
    );
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({ dependencies: { pg: "^8.0.0" } }),
      "utf-8"
    );

    const code = await scanCommand(tempDir, {
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(0);
    const output = stdout.join("\n");
    expect(output).toContain("Detected 2 project signals");
    expect(output).toContain("Postgres MCP");
    expect(output).toContain("Docker MCP");
    expect(output).toContain("upakara info <identifier>");
    expect(output).toContain("upakara install <identifier>");
  });

  it("fails with exit code 1 if target workspace directory does not exist", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const nonExistentDir = path.join(tempDir, "does-not-exist");
    const code = await scanCommand(nonExistentDir, {
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    });

    expect(code).toBe(1);
    expect(stderr.join("\n")).toContain("Workspace directory does not exist");
  });
});
