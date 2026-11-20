import fs from "node:fs/promises";
import path from "node:path";

export interface DetectionSignal {
  ruleId: string;
  matchedFile: string;
  reason: string;
  toolName: string;
  toolType: "mcp" | "skill";
  identifier: string;
  description: string;
}

export interface DetectionRule {
  id: string;
  name: string;
  evaluate: (workspaceDir: string) => Promise<DetectionSignal[]>;
}

export async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function readJsonSafe<T = unknown>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function readFileSafe(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, "utf-8");
  } catch {
    return null;
  }
}

export async function findFilesWithExtensions(
  dir: string,
  extensions: string[],
  maxDepth = 2
): Promise<string[]> {
  const matches: string[] = [];

  async function walk(currentDir: string, currentDepth: number) {
    if (currentDepth > maxDepth) return;
    let entries: string[] = [];
    try {
      entries = await fs.readdir(currentDir);
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.startsWith(".") || entry === "node_modules" || entry === "dist") {
        continue;
      }
      const fullPath = path.join(currentDir, entry);
      let stats;
      try {
        stats = await fs.stat(fullPath);
      } catch {
        continue;
      }

      if (stats.isDirectory()) {
        await walk(fullPath, currentDepth + 1);
      } else if (stats.isFile()) {
        const ext = path.extname(entry).toLowerCase();
        if (extensions.includes(ext)) {
          matches.push(fullPath);
        }
      }
    }
  }

  await walk(dir, 1);
  return matches;
}

/**
 * Built-in detection rules defined according to docs/detect-rules.md
 */
export const defaultDetectionRules: DetectionRule[] = [
  // 1. PostgreSQL Rule
  {
    id: "detect-postgres",
    name: "PostgreSQL Detection",
    evaluate: async (workspaceDir: string): Promise<DetectionSignal[]> => {
      const signals: DetectionSignal[] = [];

      // Check package.json dependencies
      const pkgJsonPath = path.join(workspaceDir, "package.json");
      const pkg = await readJsonSafe<{
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      }>(pkgJsonPath);

      if (pkg) {
        const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
        const pgDeps = ["pg", "postgres", "@prisma/client", "prisma", "typeorm", "knex", "sequelize"];
        const foundDep = pgDeps.find((d) => d in allDeps);
        if (foundDep) {
          signals.push(
            {
              ruleId: "detect-postgres",
              matchedFile: "package.json",
              reason: `Found "${foundDep}" dependency in package.json`,
              toolName: "Postgres MCP",
              toolType: "mcp",
              identifier: "io.github.contextflo/postgres-mcp",
              description: "Read-only SQL query & schema inspection.",
            },
            {
              ruleId: "detect-postgres",
              matchedFile: "package.json",
              reason: `Found "${foundDep}" dependency in package.json`,
              toolName: "Database Architect",
              toolType: "skill",
              identifier: "skill:database-architect",
              description: "Database schema design, query optimization, and migration best practices.",
            }
          );
          return signals; // Avoid duplicate signals for postgres
        }
      }

      // Check docker-compose.yml / compose.yaml for postgres image
      const composeCandidates = [
        "docker-compose.yml",
        "docker-compose.yaml",
        "compose.yaml",
        "compose.yml",
      ];
      for (const candidate of composeCandidates) {
        const composePath = path.join(workspaceDir, candidate);
        const content = await readFileSafe(composePath);
        if (content && /image:\s*.*postgres/i.test(content)) {
          signals.push(
            {
              ruleId: "detect-postgres",
              matchedFile: candidate,
              reason: `Found PostgreSQL service image in ${candidate}`,
              toolName: "Postgres MCP",
              toolType: "mcp",
              identifier: "io.github.contextflo/postgres-mcp",
              description: "Read-only SQL query & schema inspection.",
            },
            {
              ruleId: "detect-postgres",
              matchedFile: candidate,
              reason: `Found PostgreSQL service image in ${candidate}`,
              toolName: "Database Architect",
              toolType: "skill",
              identifier: "skill:database-architect",
              description: "Database schema design, query optimization, and migration best practices.",
            }
          );
          return signals;
        }
      }

      // Check prisma schema
      const prismaPath = path.join(workspaceDir, "prisma", "schema.prisma");
      if (await pathExists(prismaPath)) {
        signals.push(
          {
            ruleId: "detect-postgres",
            matchedFile: "prisma/schema.prisma",
            reason: "Found Prisma schema file",
            toolName: "Postgres MCP",
            toolType: "mcp",
            identifier: "io.github.contextflo/postgres-mcp",
            description: "Read-only SQL query & schema inspection.",
          },
          {
            ruleId: "detect-postgres",
            matchedFile: "prisma/schema.prisma",
            reason: "Found Prisma schema file",
            toolName: "Database Architect",
            toolType: "skill",
            identifier: "skill:database-architect",
            description: "Database schema design, query optimization, and migration best practices.",
          }
        );
      }

      return signals;
    },
  },

  // 2. Docker Rule
  {
    id: "detect-docker",
    name: "Docker Detection",
    evaluate: async (workspaceDir: string): Promise<DetectionSignal[]> => {
      const dockerFiles = [
        "Dockerfile",
        "docker-compose.yml",
        "docker-compose.yaml",
        "compose.yaml",
        "compose.yml",
      ];

      for (const file of dockerFiles) {
        if (await pathExists(path.join(workspaceDir, file))) {
          return [
            {
              ruleId: "detect-docker",
              matchedFile: file,
              reason: `Found ${file} in workspace root`,
              toolName: "Docker MCP",
              toolType: "mcp",
              identifier: "github.com/modelcontextprotocol/servers/tree/main/src/docker",
              description: "Container and volume lifecycle inspection.",
            },
          ];
        }
      }
      return [];
    },
  },

  // 3. GitHub Rule
  {
    id: "detect-github",
    name: "GitHub Detection",
    evaluate: async (workspaceDir: string): Promise<DetectionSignal[]> => {
      const githubDir = path.join(workspaceDir, ".github");
      if (await pathExists(githubDir)) {
        return [
          {
            ruleId: "detect-github",
            matchedFile: ".github/",
            reason: "Found .github/ workflows and repository configurations",
            toolName: "GitHub MCP",
            toolType: "mcp",
            identifier: "github.com/modelcontextprotocol/servers/tree/main/src/github",
            description: "Repository PR, issue, and branch management.",
          },
        ];
      }
      return [];
    },
  },

  // 4. Redis Rule
  {
    id: "detect-redis",
    name: "Redis Detection",
    evaluate: async (workspaceDir: string): Promise<DetectionSignal[]> => {
      // Check package.json dependencies
      const pkgJsonPath = path.join(workspaceDir, "package.json");
      const pkg = await readJsonSafe<{
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      }>(pkgJsonPath);

      if (pkg) {
        const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
        const redisDeps = ["redis", "ioredis", "@redis/client"];
        const foundDep = redisDeps.find((d) => d in allDeps);
        if (foundDep) {
          return [
            {
              ruleId: "detect-redis",
              matchedFile: "package.json",
              reason: `Found "${foundDep}" dependency in package.json`,
              toolName: "Redis MCP",
              toolType: "mcp",
              identifier: "github.com/modelcontextprotocol/servers/tree/main/src/redis",
              description: "Key-value store exploration and cache inspection.",
            },
          ];
        }
      }

      // Check compose files for redis image
      const composeCandidates = [
        "docker-compose.yml",
        "docker-compose.yaml",
        "compose.yaml",
        "compose.yml",
      ];
      for (const candidate of composeCandidates) {
        const composePath = path.join(workspaceDir, candidate);
        const content = await readFileSafe(composePath);
        if (content && /image:\s*.*redis/i.test(content)) {
          return [
            {
              ruleId: "detect-redis",
              matchedFile: candidate,
              reason: `Found Redis service image in ${candidate}`,
              toolName: "Redis MCP",
              toolType: "mcp",
              identifier: "github.com/modelcontextprotocol/servers/tree/main/src/redis",
              description: "Key-value store exploration and cache inspection.",
            },
          ];
        }
      }

      return [];
    },
  },

  // 5. Document Processing Skill Rule
  {
    id: "detect-documents",
    name: "Document Processing Skill Detection",
    evaluate: async (workspaceDir: string): Promise<DetectionSignal[]> => {
      const docExtensions = [".docx", ".xlsx", ".pptx", ".pdf"];
      const matchedFiles = await findFilesWithExtensions(workspaceDir, docExtensions, 2);

      if (matchedFiles.length > 0) {
        const sampleFile = path.basename(matchedFiles[0]);
        const count = matchedFiles.length;
        return [
          {
            ruleId: "detect-documents",
            matchedFile: sampleFile,
            reason: `Found ${count} document file${count === 1 ? "" : "s"} (${docExtensions.join(", ")})`,
            toolName: "Document Processing",
            toolType: "skill",
            identifier: "skills/document-processing",
            description: "Extract text, tables, and convert document formats.",
          },
        ];
      }

      return [];
    },
  },

  // 6. Web Framework Rule (Next.js, Vite, Vue, Nuxt, Svelte, React, Astro)
  {
    id: "detect-web-framework",
    name: "Web Framework Detection",
    evaluate: async (workspaceDir: string): Promise<DetectionSignal[]> => {
      const pkgJsonPath = path.join(workspaceDir, "package.json");
      const pkg = await readJsonSafe<{
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      }>(pkgJsonPath);

      let matchedFile: string | null = null;
      let matchedReason: string | null = null;

      if (pkg) {
        const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
        const frameworkMap: Array<{ dep: string; label: string }> = [
          { dep: "next", label: "Next.js" },
          { dep: "nuxt", label: "Nuxt" },
          { dep: "vite", label: "Vite" },
          { dep: "vue", label: "Vue" },
          { dep: "@sveltejs/kit", label: "SvelteKit" },
          { dep: "svelte", label: "Svelte" },
          { dep: "astro", label: "Astro" },
          { dep: "react", label: "React" },
        ];
        const found = frameworkMap.find((fw) => fw.dep in allDeps);
        if (found) {
          matchedFile = "package.json";
          matchedReason = `Found ${found.label} ("${found.dep}") in package.json`;
        }
      }

      if (!matchedFile) {
        const configFiles = [
          "next.config.js",
          "next.config.mjs",
          "next.config.ts",
          "vite.config.ts",
          "vite.config.js",
          "vite.config.mjs",
          "svelte.config.js",
          "nuxt.config.ts",
          "nuxt.config.js",
          "astro.config.mjs",
          "astro.config.ts",
        ];
        for (const file of configFiles) {
          if (await pathExists(path.join(workspaceDir, file))) {
            matchedFile = file;
            matchedReason = `Found web framework config ${file}`;
            break;
          }
        }
      }

      if (!matchedFile || !matchedReason) {
        return [];
      }

      return [
        {
          ruleId: "detect-web-framework",
          matchedFile,
          reason: matchedReason,
          toolName: "Chrome DevTools MCP",
          toolType: "mcp",
          identifier: "io.github.ChromeDevTools/chrome-devtools-mcp",
          description: "Browser debugging, DOM inspection, and frontend performance profiling.",
        },
        {
          ruleId: "detect-web-framework",
          matchedFile,
          reason: matchedReason,
          toolName: "Context7 Docs MCP",
          toolType: "mcp",
          identifier: "io.github.upstash/context7",
          description: "Up-to-date framework and library documentation for AI agents.",
        },
        {
          ruleId: "detect-web-framework",
          matchedFile,
          reason: matchedReason,
          toolName: "Frontend UI",
          toolType: "skill",
          identifier: "skill:frontend-ui",
          description: "Web UI component architecture, responsive layout, and accessibility practices.",
        },
      ];
    },
  },

  // 7. Python Stack Rule
  {
    id: "detect-python",
    name: "Python Stack Detection",
    evaluate: async (workspaceDir: string): Promise<DetectionSignal[]> => {
      const pythonFiles = ["pyproject.toml", "requirements.txt", "Pipfile", "setup.py"];
      for (const file of pythonFiles) {
        if (await pathExists(path.join(workspaceDir, file))) {
          return [
            {
              ruleId: "detect-python",
              matchedFile: file,
              reason: `Found Python project file ${file}`,
              toolName: "Context7 Docs MCP",
              toolType: "mcp",
              identifier: "io.github.upstash/context7",
              description: "Up-to-date framework and library documentation for AI agents.",
            },
            {
              ruleId: "detect-python",
              matchedFile: file,
              reason: `Found Python project file ${file}`,
              toolName: "Python Engineer",
              toolType: "skill",
              identifier: "skill:python-engineer",
              description: "Pythonic architecture, typing, pytest workflows, and packaging best practices.",
            },
          ];
        }
      }
      return [];
    },
  },

  // 8. Go Stack Rule
  {
    id: "detect-go",
    name: "Go Stack Detection",
    evaluate: async (workspaceDir: string): Promise<DetectionSignal[]> => {
      if (await pathExists(path.join(workspaceDir, "go.mod"))) {
        return [
          {
            ruleId: "detect-go",
            matchedFile: "go.mod",
            reason: "Found Go module manifest go.mod",
            toolName: "Context7 Docs MCP",
            toolType: "mcp",
            identifier: "io.github.upstash/context7",
            description: "Up-to-date framework and library documentation for AI agents.",
          },
          {
            ruleId: "detect-go",
            matchedFile: "go.mod",
            reason: "Found Go module manifest go.mod",
            toolName: "Go Engineer",
            toolType: "skill",
            identifier: "skill:go-engineer",
            description: "Idiomatic Go concurrency, error handling, and go test verification workflows.",
          },
        ];
      }
      return [];
    },
  },

  // 9. Rust Stack Rule
  {
    id: "detect-rust",
    name: "Rust Stack Detection",
    evaluate: async (workspaceDir: string): Promise<DetectionSignal[]> => {
      if (await pathExists(path.join(workspaceDir, "Cargo.toml"))) {
        return [
          {
            ruleId: "detect-rust",
            matchedFile: "Cargo.toml",
            reason: "Found Rust package manifest Cargo.toml",
            toolName: "Context7 Docs MCP",
            toolType: "mcp",
            identifier: "io.github.upstash/context7",
            description: "Up-to-date framework and library documentation for AI agents.",
          },
          {
            ruleId: "detect-rust",
            matchedFile: "Cargo.toml",
            reason: "Found Rust package manifest Cargo.toml",
            toolName: "Rust Engineer",
            toolType: "skill",
            identifier: "skill:rust-engineer",
            description: "Ownership-safe Rust architecture, Cargo workspace hygiene, and clippy discipline.",
          },
        ];
      }
      return [];
    },
  },
];
