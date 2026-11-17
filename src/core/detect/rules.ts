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
          signals.push({
            ruleId: "detect-postgres",
            matchedFile: "package.json",
            reason: `Found "${foundDep}" dependency in package.json`,
            toolName: "Postgres MCP",
            toolType: "mcp",
            identifier: "io.github.contextflo/postgres-mcp",
            description: "Read-only SQL query & schema inspection.",
          });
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
          signals.push({
            ruleId: "detect-postgres",
            matchedFile: candidate,
            reason: `Found PostgreSQL service image in ${candidate}`,
            toolName: "Postgres MCP",
            toolType: "mcp",
            identifier: "io.github.contextflo/postgres-mcp",
            description: "Read-only SQL query & schema inspection.",
          });
          return signals;
        }
      }

      // Check prisma schema
      const prismaPath = path.join(workspaceDir, "prisma", "schema.prisma");
      if (await pathExists(prismaPath)) {
        signals.push({
          ruleId: "detect-postgres",
          matchedFile: "prisma/schema.prisma",
          reason: "Found Prisma schema file",
          toolName: "Postgres MCP",
          toolType: "mcp",
          identifier: "io.github.contextflo/postgres-mcp",
          description: "Read-only SQL query & schema inspection.",
        });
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
];
