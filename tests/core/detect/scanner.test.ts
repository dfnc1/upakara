import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scanWorkspace } from "../../../src/core/detect/scanner.js";

describe("core scanner & detection rules", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "upakara-test-detect-"));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("returns empty signals when workspace has no known patterns", async () => {
    const result = await scanWorkspace(tempDir);
    expect(result.signals).toHaveLength(0);
  });

  it("detects PostgreSQL from package.json dependencies", async () => {
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({ dependencies: { pg: "^8.11.0", express: "^4.18.0" } }),
      "utf-8"
    );

    const result = await scanWorkspace(tempDir);
    expect(result.signals.length).toBeGreaterThanOrEqual(1);

    const pgSignal = result.signals.find((s) => s.toolName === "Postgres MCP");
    expect(pgSignal).toBeDefined();
    expect(pgSignal?.matchedFile).toBe("package.json");
    expect(pgSignal?.identifier).toBe("io.github.contextflo/postgres-mcp");

    const dbSkill = result.signals.find((s) => s.identifier === "skill:database-architect");
    expect(dbSkill).toBeDefined();
    expect(dbSkill?.toolType).toBe("skill");
  });

  it("detects PostgreSQL from docker-compose.yml", async () => {
    await fs.writeFile(
      path.join(tempDir, "docker-compose.yml"),
      `
version: '3.8'
services:
  db:
    image: postgres:15-alpine
    environment:
      POSTGRES_PASSWORD: secret
`,
      "utf-8"
    );

    const result = await scanWorkspace(tempDir);
    const pgSignal = result.signals.find((s) => s.toolName === "Postgres MCP");
    expect(pgSignal).toBeDefined();
    expect(pgSignal?.matchedFile).toContain("docker-compose.yml");

    // Also Dockerfile / compose triggers Docker MCP
    const dockerSignal = result.signals.find((s) => s.toolName === "Docker MCP");
    expect(dockerSignal).toBeDefined();
  });

  it("detects PostgreSQL from prisma schema", async () => {
    await fs.mkdir(path.join(tempDir, "prisma"), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, "prisma", "schema.prisma"),
      `datasource db { provider = "postgresql" }`,
      "utf-8"
    );

    const result = await scanWorkspace(tempDir);
    const pgSignal = result.signals.find((s) => s.toolName === "Postgres MCP");
    expect(pgSignal).toBeDefined();
    expect(pgSignal?.matchedFile).toBe("prisma/schema.prisma");
  });

  it("detects Docker from Dockerfile", async () => {
    await fs.writeFile(
      path.join(tempDir, "Dockerfile"),
      "FROM node:20-alpine\nWORKDIR /app\n",
      "utf-8"
    );

    const result = await scanWorkspace(tempDir);
    const dockerSignal = result.signals.find((s) => s.toolName === "Docker MCP");
    expect(dockerSignal).toBeDefined();
    expect(dockerSignal?.matchedFile).toBe("Dockerfile");
    expect(dockerSignal?.identifier).toBe("io.github.alisaitteke/docker-mcp");
  });

  it("detects GitHub MCP from .github directory", async () => {
    await fs.mkdir(path.join(tempDir, ".github"), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, ".github", "ci.yml"),
      "name: CI\non: push\n",
      "utf-8"
    );

    const result = await scanWorkspace(tempDir);
    const ghSignal = result.signals.find((s) => s.toolName === "GitHub MCP");
    expect(ghSignal).toBeDefined();
    expect(ghSignal?.matchedFile).toBe(".github/");
    expect(ghSignal?.identifier).toBe("io.github.github/github-mcp-server");
  });

  it("detects Redis MCP from package.json and compose", async () => {
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({ dependencies: { ioredis: "^5.3.0" } }),
      "utf-8"
    );

    const result = await scanWorkspace(tempDir);
    const redisSignal = result.signals.find((s) => s.toolName === "Redis MCP");
    expect(redisSignal).toBeDefined();
    expect(redisSignal?.matchedFile).toBe("package.json");
    expect(redisSignal?.identifier).toBe("io.github.redis/mcp-redis");
  });

  it("detects Document Processing skill from documents", async () => {
    await fs.writeFile(path.join(tempDir, "contract.pdf"), "dummy binary", "utf-8");
    await fs.writeFile(path.join(tempDir, "financials.xlsx"), "dummy binary", "utf-8");

    const result = await scanWorkspace(tempDir);
    const docSignal = result.signals.find((s) => s.toolType === "skill");
    expect(docSignal).toBeDefined();
    expect(docSignal?.identifier).toBe("skill:document-processing");
  });

  it("deduplicates signals when multiple files match the same tool", async () => {
    // Both package.json with pg AND docker-compose with postgres
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({ dependencies: { pg: "^8.11.0" } }),
      "utf-8"
    );
    await fs.writeFile(
      path.join(tempDir, "docker-compose.yml"),
      `services:\n  db:\n    image: postgres:16\n`,
      "utf-8"
    );

    const result = await scanWorkspace(tempDir);
    const pgMatches = result.signals.filter((s) => s.identifier === "io.github.contextflo/postgres-mcp");
    expect(pgMatches).toHaveLength(1);
  });

  it("detects Web Framework from package.json (Next.js / Vite / Vue / Svelte)", async () => {
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({ dependencies: { next: "15.0.0", react: "19.0.0" } }),
      "utf-8"
    );

    const result = await scanWorkspace(tempDir);
    expect(
      result.signals.find((s) => s.identifier === "io.github.ChromeDevTools/chrome-devtools-mcp")
    ).toBeDefined();
    expect(
      result.signals.find((s) => s.identifier === "io.github.upstash/context7")
    ).toBeDefined();
    expect(result.signals.find((s) => s.identifier === "skill:frontend-ui")).toBeDefined();
  });

  it("detects Web Framework from config file when package.json is absent", async () => {
    await fs.writeFile(path.join(tempDir, "vite.config.ts"), "export default {};\n", "utf-8");

    const result = await scanWorkspace(tempDir);
    const uiSkill = result.signals.find((s) => s.identifier === "skill:frontend-ui");
    expect(uiSkill).toBeDefined();
    expect(uiSkill?.matchedFile).toBe("vite.config.ts");
  });

  it("detects Python stack from pyproject.toml", async () => {
    await fs.writeFile(
      path.join(tempDir, "pyproject.toml"),
      '[project]\nname = "demo"\n',
      "utf-8"
    );

    const result = await scanWorkspace(tempDir);
    expect(result.signals.find((s) => s.identifier === "skill:python-engineer")).toBeDefined();
    expect(
      result.signals.find((s) => s.identifier === "io.github.upstash/context7")
    ).toBeDefined();
  });

  it("detects Go stack from go.mod", async () => {
    await fs.writeFile(path.join(tempDir, "go.mod"), "module example.com/app\n\ngo 1.23\n", "utf-8");

    const result = await scanWorkspace(tempDir);
    expect(result.signals.find((s) => s.identifier === "skill:go-engineer")).toBeDefined();
    expect(
      result.signals.find((s) => s.identifier === "io.github.upstash/context7")
    ).toBeDefined();
  });

  it("detects Rust stack from Cargo.toml", async () => {
    await fs.writeFile(
      path.join(tempDir, "Cargo.toml"),
      '[package]\nname = "demo"\nversion = "0.1.0"\n',
      "utf-8"
    );

    const result = await scanWorkspace(tempDir);
    expect(result.signals.find((s) => s.identifier === "skill:rust-engineer")).toBeDefined();
    expect(
      result.signals.find((s) => s.identifier === "io.github.upstash/context7")
    ).toBeDefined();
  });

  it("deduplicates shared MCP recommendations across polyglot stacks", async () => {
    await fs.writeFile(path.join(tempDir, "pyproject.toml"), '[project]\nname = "py"\n', "utf-8");
    await fs.writeFile(path.join(tempDir, "Cargo.toml"), '[package]\nname = "rs"\n', "utf-8");

    const result = await scanWorkspace(tempDir);
    const context7Matches = result.signals.filter(
      (s) => s.identifier === "io.github.upstash/context7"
    );
    expect(context7Matches).toHaveLength(1);
    expect(context7Matches[0].matchedFile).toContain("pyproject.toml");
    expect(context7Matches[0].matchedFile).toContain("Cargo.toml");
  });

  it("detects Playwright MCP and Webapp Testing skill", async () => {
    await fs.writeFile(path.join(tempDir, "playwright.config.ts"), "export default {};\n", "utf-8");

    const result = await scanWorkspace(tempDir);
    expect(
      result.signals.find((s) => s.identifier === "io.github.microsoft/playwright-mcp")
    ).toBeDefined();
    expect(result.signals.find((s) => s.identifier === "skill:webapp-testing")).toBeDefined();
  });

  it("detects Supabase MCP and deduplicates Database Architect with Postgres", async () => {
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({ dependencies: { pg: "^8.11.0", "@supabase/supabase-js": "^2.0.0" } }),
      "utf-8"
    );

    const result = await scanWorkspace(tempDir);
    expect(result.signals.find((s) => s.identifier === "com.supabase/mcp")).toBeDefined();
    expect(
      result.signals.filter((s) => s.identifier === "skill:database-architect")
    ).toHaveLength(1);
  });

  it("detects MongoDB, SQLite, and Cloudflare stacks", async () => {
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({ dependencies: { mongoose: "^8.0.0", "better-sqlite3": "^11.0.0" } }),
      "utf-8"
    );
    await fs.writeFile(path.join(tempDir, "wrangler.toml"), 'name = "worker"\n', "utf-8");

    const result = await scanWorkspace(tempDir);
    expect(
      result.signals.find((s) => s.identifier === "io.github.fean-developer/mongodb-readonly-mcp")
    ).toBeDefined();
    expect(
      result.signals.find((s) => s.identifier === "io.github.arifulislamat/database-mcp-sqlite")
    ).toBeDefined();
    expect(result.signals.find((s) => s.identifier === "com.cloudflare.mcp/mcp")).toBeDefined();
  });
});
