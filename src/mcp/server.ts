import path from "node:path";
import { z } from "zod";
import { runAudit } from "../core/audit.js";
import { loadCache } from "../core/cache.js";
import { scanWorkspace } from "../core/detect/scanner.js";
import { type DoctorOptions, runDoctor } from "../core/doctor.js";
import { buildAgyServerConfig } from "../core/install/agy.js";
import { assertSafeRealTarget } from "../core/install/fs-safe.js";
import {
  inspectServerManifestRisks,
  inspectSkillContentRisks,
  SkillSecurityError,
} from "../core/install/security.js";
import type { SkillManifest } from "../core/skills/types.js";
import { CURATED_SKILLS } from "../core/sources/curated-skills.js";
import { fetchSkillManifest, searchSkills } from "../core/sources/github.js";
import {
  type ClientOptions,
  fetchServerDetails,
  fetchServers,
} from "../core/sources/registry.js";
import type { ServerManifest } from "../core/types.js";

export const MCP_PROTOCOL_VERSION = "2024-11-05";
export const UPAKARA_VERSION = "0.1.0";
export const MAX_MCP_LINE_BYTES = 256 * 1024; // 256 KB max JSON-RPC frame
export const MAX_PENDING_MCP_FRAMES = 64;

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpServerContext extends ClientOptions {
  workspaceDir?: string;
  cachePath?: string;
  configPath?: string;
  projectSkillsDir?: string;
  globalSkillsDir?: string;
  env?: Record<string, string | undefined>;
  commandExistsFn?: DoctorOptions["commandExistsFn"];
}

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: "upakara_scan",
    description:
      "Inspect a project directory for deterministic stack signals and recommend matching MCP servers and Agent Skills.",
    inputSchema: {
      type: "object",
      properties: {
        workspaceDir: {
          type: "string",
          description: "Workspace directory path to scan (defaults to current working directory).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "upakara_search",
    description:
      "Search the official MCP Registry and Agent Skills catalog by keyword, with automatic offline cache fallback.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search query keyword (e.g. 'postgres', 'playwright', 'security').",
        },
        type: {
          type: "string",
          enum: ["all", "mcp", "skill"],
          description: "Filter results by ecosystem type (default: 'all').",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "upakara_info",
    description:
      "Retrieve detailed metadata, install configuration preview, environment variables, and security findings for an MCP server or Agent Skill.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description:
            "Exact MCP server identifier (e.g. 'io.github.contextflo/postgres-mcp') or skill identifier (e.g. 'skill:database-architect').",
        },
      },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: "upakara_doctor",
    description:
      "Run diagnostic checks on the target AI coding agent's MCP config, PATH runtimes, environment variables, installed skills, and local cache.",
    inputSchema: {
      type: "object",
      properties: {
        agent: {
          type: "string",
          enum: ["agy", "opencode", "claude", "cursor", "codex"],
          description: "Target coding agent to diagnose (default: 'agy').",
        },
        scope: {
          type: "string",
          enum: ["all", "project", "global"],
          description: "Config and skill scope to check (default: 'all').",
        },
        workspaceDir: {
          type: "string",
          description: "Project workspace directory for project-scoped checks.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "upakara_audit",
    description:
      "Run a read-only security audit on configured MCP servers, installed agent skills (including bundled scripts), agent hooks, or a specific target path/identifier.",
    inputSchema: {
      type: "object",
      properties: {
        agent: {
          type: "string",
          enum: ["agy", "opencode", "claude", "cursor", "codex"],
          description: "Target coding agent to audit (default: 'agy').",
        },
        scope: {
          type: "string",
          enum: ["all", "project", "global"],
          description: "Scope to audit (default: 'all').",
        },
        target: {
          type: "string",
          description:
            "Optional local path (within workspace), skill identifier (skill:<name>), or MCP server name to audit directly.",
        },
        offline: {
          type: "boolean",
          description: "Skip online npm registry supply-chain checks (default: false).",
        },
        workspaceDir: {
          type: "string",
          description: "Project workspace directory for project-scoped checks.",
        },
      },
      additionalProperties: false,
    },
  },
];

const ScanArgsSchema = z
  .object({
    workspaceDir: z.string().max(512).optional(),
  })
  .strict();

const SearchArgsSchema = z
  .object({
    query: z.string().trim().min(1, "query must be a non-empty string").max(256),
    type: z.enum(["all", "mcp", "skill"]).optional().default("all"),
  })
  .strict();

const InfoArgsSchema = z
  .object({
    name: z.string().trim().min(1, "name must be a non-empty string").max(256),
  })
  .strict();

const DoctorArgsSchema = z
  .object({
    agent: z.enum(["agy", "opencode", "claude", "cursor", "codex"]).optional().default("agy"),
    scope: z.enum(["all", "project", "global"]).optional().default("all"),
    workspaceDir: z.string().max(512).optional(),
  })
  .strict();

const AuditArgsSchema = z
  .object({
    agent: z.enum(["agy", "opencode", "claude", "cursor", "codex"]).optional().default("agy"),
    scope: z.enum(["all", "project", "global"]).optional().default("all"),
    target: z.string().max(512).optional(),
    offline: z.boolean().optional().default(false),
    workspaceDir: z.string().max(512).optional(),
  })
  .strict();

const ToolCallParamsSchema = z
  .object({
    name: z.string().min(1).max(128),
    arguments: z.record(z.string(), z.unknown()).optional().default({}),
  })
  .strict();

function makeToolResult(payload: unknown, isError = false) {
  return {
    content: [
      {
        type: "text",
        text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2),
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

/**
 * Ensures any filesystem path supplied by an MCP client stays within the server's
 * allowed workspace root (preventing arbitrary filesystem probing, symlink escapes,
 * or device-file OOM).
 */
async function resolveScopedWorkspacePath(
  requestedPath: string | undefined,
  context: McpServerContext
): Promise<string> {
  const allowedRoot = path.resolve(context.workspaceDir || process.cwd());

  if (!requestedPath) {
    return allowedRoot;
  }

  const trimmed = requestedPath.trim();
  if (trimmed.startsWith("~") || trimmed.includes("\\") || /^[a-zA-Z]:/.test(trimmed)) {
    throw new Error(
      `Access denied: path "${requestedPath}" is outside the allowed workspace root.`
    );
  }

  const resolvedCandidate = path.resolve(allowedRoot, trimmed);
  try {
    await assertSafeRealTarget(resolvedCandidate, allowedRoot);
  } catch (err: unknown) {
    if (err instanceof SkillSecurityError) {
      throw new Error(
        `Access denied: path "${requestedPath}" is outside the allowed workspace root.`
      );
    }
    throw err;
  }

  return resolvedCandidate;
}

/**
 * Validates that an audit target cannot traverse or symlink-escape outside `workspaceDir`.
 * Registry names (e.g. `io.github.foo/bar`) and skill identifiers (`skill:foo`) pass through
 * cleanly because their lexical resolution stays inside `workspaceDir` and does not traverse
 * any symlink.
 */
async function assertAuditTargetWithinWorkspace(
  target: string,
  workspaceDir: string
): Promise<void> {
  const trimmed = target.trim();
  if (!trimmed) return;

  if (trimmed.startsWith("~") || trimmed.includes("\\") || /^[a-zA-Z]:/.test(trimmed)) {
    throw new Error(`Access denied: path "${target}" is outside the allowed workspace root.`);
  }

  const candidate = path.resolve(workspaceDir, trimmed);
  try {
    await assertSafeRealTarget(candidate, workspaceDir);
  } catch (err: unknown) {
    if (err instanceof SkillSecurityError) {
      throw new Error(`Access denied: path "${target}" is outside the allowed workspace root.`);
    }
    throw err;
  }
}

async function callTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  context: McpServerContext
) {
  switch (toolName) {
    case "upakara_scan": {
      const parsed = ScanArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return makeToolResult(`Invalid arguments for upakara_scan: ${parsed.error.message}`, true);
      }
      const targetDir = await resolveScopedWorkspacePath(parsed.data.workspaceDir, context);
      const result = await scanWorkspace(targetDir);
      return makeToolResult(result);
    }

    case "upakara_search": {
      const parsed = SearchArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return makeToolResult(
          `Invalid arguments for upakara_search: ${parsed.error.message}`,
          true
        );
      }
      const { query, type } = parsed.data;
      let mcpServers: ServerManifest[] = [];
      let skills: SkillManifest[] = [];
      let offlineFallback = false;

      if (type === "all" || type === "mcp") {
        try {
          const response = await fetchServers(
            { search: query, version: "latest" },
            {
              baseUrl: context.baseUrl,
              timeoutMs: context.timeoutMs,
              fetchFn: context.fetchFn,
            }
          );
          mcpServers = response.servers.map((entry) => entry.server);
        } catch {
          const cache = await loadCache(context.cachePath);
          if (cache) {
            offlineFallback = true;
            const lower = query.toLowerCase();
            mcpServers = cache.servers
              .filter(
                (s) =>
                  s.name.toLowerCase().includes(lower) ||
                  s.description.toLowerCase().includes(lower)
              )
              .map((s) => s.manifest);
          } else {
            return makeToolResult(
              "Unable to reach official MCP Registry and local cache is empty.",
              true
            );
          }
        }
      }

      if (type === "all" || type === "skill") {
        const skillResult = await searchSkills(query, {
          timeoutMs: context.timeoutMs,
          fetchFn: context.fetchFn,
        });
        skills = skillResult.skills;
      }

      return makeToolResult({
        query,
        type,
        offlineFallback,
        mcpServers,
        skills,
      });
    }

    case "upakara_info": {
      const parsed = InfoArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return makeToolResult(`Invalid arguments for upakara_info: ${parsed.error.message}`, true);
      }
      const trimmed = parsed.data.name;
      const isSkillExplicit = trimmed.startsWith("skill:") || trimmed.startsWith("skills/");
      const skillSlug = isSkillExplicit
        ? trimmed.replace(/^(?:skill:|skills\/)/, "")
        : trimmed;
      const curated = CURATED_SKILLS.find(
        (s) => s.name.toLowerCase() === skillSlug.toLowerCase()
      );

      if (isSkillExplicit || curated) {
        let skill = curated;
        if (!skill) {
          const gh = await searchSkills(skillSlug, {
            timeoutMs: context.timeoutMs,
            fetchFn: context.fetchFn,
          });
          skill = gh.skills.find((s) => s.name.toLowerCase() === skillSlug.toLowerCase());
        }
        if (!skill) {
          return makeToolResult(`Skill "${skillSlug}" not found.`, true);
        }
        if (skill.sourceUrl) {
          try {
            const fetched = await fetchSkillManifest(skill.sourceUrl, {
              timeoutMs: context.timeoutMs,
              fetchFn: context.fetchFn,
            });
            skill = {
              ...fetched,
              name: skillSlug,
              repository: fetched.repository || skill.repository,
            };
          } catch {
            // Keep curated/fallback metadata
          }
        }
        const securityFindings = inspectSkillContentRisks(skill);
        const hasHighRisk = securityFindings.some((f) => f.severity === "high");
        const safeManifest: SkillManifest = hasHighRisk
          ? {
              ...skill,
              rawContent:
                "[redacted from MCP response due to high-risk security findings; run `upakara audit` locally to inspect safely]",
            }
          : skill;
        return makeToolResult({
          type: "skill",
          manifest: safeManifest,
          securityFindings,
        });
      }

      let manifest: ServerManifest | undefined;
      let fromCache = false;
      try {
        manifest = await fetchServerDetails(trimmed, "latest", {
          baseUrl: context.baseUrl,
          timeoutMs: context.timeoutMs,
          fetchFn: context.fetchFn,
        });
      } catch {
        const cache = await loadCache(context.cachePath);
        const cached = cache?.servers.find((s) => s.id === trimmed || s.name === trimmed);
        if (cached) {
          manifest = cached.manifest;
          fromCache = true;
        }
      }

      if (!manifest) {
        return makeToolResult(`Tool "${trimmed}" not found.`, true);
      }

      const generatedConfig = buildAgyServerConfig(manifest);
      const securityFindings = inspectServerManifestRisks(manifest, generatedConfig.config);
      return makeToolResult({
        type: "mcp",
        fromCache,
        manifest,
        suggestedConfig: generatedConfig,
        securityFindings,
      });
    }

    case "upakara_doctor": {
      const parsed = DoctorArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return makeToolResult(
          `Invalid arguments for upakara_doctor: ${parsed.error.message}`,
          true
        );
      }
      const workspaceDir = await resolveScopedWorkspacePath(parsed.data.workspaceDir, context);
      const report = await runDoctor({
        agent: parsed.data.agent,
        scope: parsed.data.scope,
        workspaceDir,
        configPath: context.configPath,
        projectSkillsDir: context.projectSkillsDir,
        globalSkillsDir: context.globalSkillsDir,
        cachePath: context.cachePath,
        env: context.env,
        commandExistsFn: context.commandExistsFn,
      });
      return makeToolResult(report);
    }

    case "upakara_audit": {
      const parsed = AuditArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return makeToolResult(
          `Invalid arguments for upakara_audit: ${parsed.error.message}`,
          true
        );
      }
      const workspaceDir = await resolveScopedWorkspacePath(parsed.data.workspaceDir, context);
      const safeTarget = parsed.data.target;
      if (safeTarget) {
        await assertAuditTargetWithinWorkspace(safeTarget, workspaceDir);
      }

      const report = await runAudit({
        agent: parsed.data.agent,
        scope: parsed.data.scope,
        target: safeTarget,
        offline: parsed.data.offline,
        workspaceDir,
        configPath: context.configPath,
        projectSkillsDir: context.projectSkillsDir,
        globalSkillsDir: context.globalSkillsDir,
        cachePath: context.cachePath,
        baseUrl: context.baseUrl,
        timeoutMs: context.timeoutMs,
        fetchFn: context.fetchFn,
      });
      return makeToolResult(report);
    }

    default:
      return makeToolResult(`Unknown tool: "${toolName}"`, true);
  }
}

function isValidJsonRpcId(id: unknown): id is JsonRpcId {
  return id === null || typeof id === "string" || typeof id === "number";
}

/**
 * Handles a parsed JSON-RPC 2.0 request and returns a response object,
 * or null for notifications.
 */
export async function handleMcpRequest(
  req: JsonRpcRequest,
  context: McpServerContext = {}
): Promise<JsonRpcResponse | null> {
  // JSON-RPC notifications omit `id` and expect no reply frame
  if (req.id === undefined) {
    return null;
  }

  const id = req.id;

  switch (req.method) {
    case "initialize":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: "upakara",
            version: UPAKARA_VERSION,
          },
        },
      };

    case "ping":
      return {
        jsonrpc: "2.0",
        id,
        result: {},
      };

    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: TOOL_DEFINITIONS,
        },
      };

    case "tools/call": {
      const parsedParams = ToolCallParamsSchema.safeParse(req.params);
      if (!parsedParams.success) {
        return {
          jsonrpc: "2.0",
          id,
          error: {
            code: -32602,
            message: `Invalid params: ${parsedParams.error.message}`,
          },
        };
      }
      try {
        const result = await callTool(
          parsedParams.data.name,
          parsedParams.data.arguments,
          context
        );
        return {
          jsonrpc: "2.0",
          id,
          result,
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          jsonrpc: "2.0",
          id,
          result: makeToolResult(msg, true),
        };
      }
    }

    default:
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32601,
          message: `Method not found: ${req.method}`,
        },
      };
  }
}

/**
 * Parses and processes a single raw JSON-RPC newline frame.
 */
export async function handleMcpMessage(
  rawLine: string,
  context: McpServerContext = {}
): Promise<string | null> {
  if (Buffer.byteLength(rawLine, "utf-8") > MAX_MCP_LINE_BYTES) {
    return JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32600,
        message: `Frame exceeds maximum allowed size (${MAX_MCP_LINE_BYTES} bytes)`,
      },
    } satisfies JsonRpcResponse);
  }

  const trimmed = rawLine.trim();
  if (!trimmed) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32700,
        message: "Parse error",
      },
    } satisfies JsonRpcResponse);
  }

  const hasInvalidId =
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    "id" in parsed &&
    (parsed as { id?: unknown }).id !== undefined &&
    !isValidJsonRpcId((parsed as { id?: unknown }).id);

  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    (parsed as { jsonrpc?: unknown }).jsonrpc !== "2.0" ||
    typeof (parsed as { method?: unknown }).method !== "string" ||
    hasInvalidId
  ) {
    const rawId =
      parsed && typeof parsed === "object" && !Array.isArray(parsed) && "id" in parsed
        ? (parsed as { id?: unknown }).id
        : null;
    const id: JsonRpcId = isValidJsonRpcId(rawId) ? rawId : null;
    return JSON.stringify({
      jsonrpc: "2.0",
      id,
      error: {
        code: -32600,
        message: "Invalid Request",
      },
    } satisfies JsonRpcResponse);
  }

  const response = await handleMcpRequest(parsed as JsonRpcRequest, context);
  return response ? JSON.stringify(response) : null;
}

/**
 * Starts the Upakara read-only MCP server over stdio with bounded frame buffering
 * and resilient per-frame error isolation.
 */
export async function startMcpStdioServer(
  context: McpServerContext = {},
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout
): Promise<void> {
  let buffer = Buffer.alloc(0);
  let discardingOversizedLine = false;
  let pendingFrames = 0;
  let queue = Promise.resolve();

  const enqueueFrame = (line: string | null, oversizedError = false) => {
    if (pendingFrames >= MAX_PENDING_MCP_FRAMES) {
      output.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32000,
            message: "Server busy: too many pending frames",
          },
        })}\n`
      );
      return;
    }

    pendingFrames++;
    queue = queue
      .then(async () => {
        if (oversizedError) {
          output.write(
            `${JSON.stringify({
              jsonrpc: "2.0",
              id: null,
              error: {
                code: -32600,
                message: `Frame exceeds maximum allowed size (${MAX_MCP_LINE_BYTES} bytes)`,
              },
            })}\n`
          );
          return;
        }
        if (line === null) return;
        const reply = await handleMcpMessage(line, context);
        if (reply !== null) {
          output.write(`${reply}\n`);
        }
      })
      .catch(() => {
        // Isolate frame errors so subsequent requests never wedge the queue
      })
      .finally(() => {
        pendingFrames = Math.max(0, pendingFrames - 1);
      });
  };

  await new Promise<void>((resolve) => {
    input.on("data", (rawChunk: Buffer | string) => {
      const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk, "utf-8");
      let offset = 0;

      while (offset < chunk.length) {
        const nlIdx = chunk.indexOf(0x0a, offset); // '\n'

        if (discardingOversizedLine) {
          if (nlIdx === -1) {
            return;
          }
          discardingOversizedLine = false;
          offset = nlIdx + 1;
          enqueueFrame(null, true);
          continue;
        }

        if (nlIdx === -1) {
          const remaining = chunk.subarray(offset);
          if (buffer.length + remaining.length > MAX_MCP_LINE_BYTES) {
            buffer = Buffer.alloc(0);
            discardingOversizedLine = true;
          } else {
            buffer = buffer.length === 0 ? Buffer.from(remaining) : Buffer.concat([buffer, remaining]);
          }
          return;
        }

        const segment = chunk.subarray(offset, nlIdx);
        offset = nlIdx + 1;

        if (buffer.length + segment.length > MAX_MCP_LINE_BYTES) {
          buffer = Buffer.alloc(0);
          enqueueFrame(null, true);
          continue;
        }

        const lineBuf = buffer.length === 0 ? segment : Buffer.concat([buffer, segment]);
        buffer = Buffer.alloc(0);
        const lineStr = lineBuf.toString("utf-8").replace(/\r$/, "");
        enqueueFrame(lineStr);
      }
    });

    const finalize = () => {
      if (discardingOversizedLine) {
        discardingOversizedLine = false;
        enqueueFrame(null, true);
      } else if (buffer.length > 0) {
        const lineStr = buffer.toString("utf-8").replace(/\r$/, "");
        buffer = Buffer.alloc(0);
        enqueueFrame(lineStr);
      }
      void queue.then(() => resolve());
    };

    input.on("end", finalize);
    input.on("close", finalize);
  });
}
