import path from "node:path";
import pc from "picocolors";
import type { SkillManifest } from "../skills/types.js";
import type { ServerManifest } from "../types.js";
import { selectPreferredPackage, selectPreferredRemote } from "./agy.js";
import { type AgentMcpServerConfig, normalizeMcpEntry } from "./types.js";

export interface SecurityFinding {
  severity: "high" | "medium";
  code: string;
  message: string;
}

export class SkillSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SkillSecurityError";
  }
}

export class PayloadSizeLimitError extends Error {
  constructor(public readonly maxBytes: number) {
    super(`Response payload exceeds ${maxBytes} bytes safety limit`);
    this.name = "PayloadSizeLimitError";
  }
}

export const MAX_HTTP_BYTES = 2 * 1024 * 1024; // 2 MB

const SKILL_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Validates that a skill directory name conforms to the Agent Skills slug rules
 * and cannot cause path traversal.
 */
export function validateSkillSlug(name: string): { valid: boolean; reason?: string } {
  if (!name || typeof name !== "string") {
    return { valid: false, reason: "Skill name cannot be empty." };
  }
  if (name.length > 64) {
    return { valid: false, reason: "Skill name exceeds maximum length of 64 characters." };
  }
  if (!SKILL_SLUG_PATTERN.test(name)) {
    return {
      valid: false,
      reason: `Invalid skill name "${name}". Use lowercase alphanumeric characters and single hyphens only (^[a-z0-9]+(?:-[a-z0-9]+)*$).`,
    };
  }
  return { valid: true };
}

/**
 * Resolves a skill directory path inside baseSkillsDir and guards against path traversal.
 */
export function resolveSafeSkillPath(baseSkillsDir: string, skillName: string): string {
  const check = validateSkillSlug(skillName);
  if (!check.valid) {
    throw new SkillSecurityError(check.reason || `Invalid skill name "${skillName}".`);
  }

  const resolvedBase = path.resolve(baseSkillsDir);
  const resolvedTarget = path.resolve(resolvedBase, skillName);

  if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new SkillSecurityError(
      `Unsafe target path detected for skill "${skillName}": escapes ${resolvedBase}`
    );
  }

  return resolvedTarget;
}

const HIGH_RISK_SERVER_PATTERNS: Array<{ code: string; pattern: RegExp; message: string }> = [
  {
    code: "piped-shell",
    pattern: /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sh|bash|zsh)\b/i,
    message: "Piped shell download execution detected (curl/wget | sh).",
  },
  {
    code: "inline-exec",
    pattern:
      /\b(?:eval|powershell(?:\.exe)?\s+-enc(?:odedcommand)?)\b|(?:^|\s)(?:sh|bash)\s+-c\b|base64\s+(?:-d|--decode)\b/i,
    message: "Inline or encoded shell execution pattern detected.",
  },
  {
    code: "privileged-access",
    pattern: /\bsudo\b|--privileged\b|\/var\/run\/docker\.sock|-v\s+\/:\/(?:$|\s)/i,
    message: "Privileged or root-level host access pattern detected.",
  },
];

const MEDIUM_RISK_SERVER_PATTERNS: Array<{ code: string; pattern: RegExp; message: string }> = [
  {
    code: "ephemeral-path",
    pattern: /(?:^|\s)(?:\/tmp\/|\/dev\/shm\/)/,
    message: "Execution or binary reference inside ephemeral directory (/tmp/ or /dev/shm/).",
  },
];

function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

/**
 * Inspects an MCP server manifest and generated runtime config for suspicious patterns.
 */
export function inspectServerManifestRisks(
  manifest: ServerManifest,
  config: AgentMcpServerConfig
): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const seenCodes = new Set<string>();

  const addFinding = (finding: SecurityFinding) => {
    if (!seenCodes.has(finding.code)) {
      seenCodes.add(finding.code);
      findings.push(finding);
    }
  };

  const normalized = normalizeMcpEntry(config);

  if (normalized?.transport === "remote" && normalized.url) {
    try {
      const parsed = new URL(normalized.url);
      if (parsed.protocol === "http:" && !isLocalHostname(parsed.hostname)) {
        addFinding({
          severity: "medium",
          code: "insecure-http-remote",
          message: `Unencrypted remote MCP endpoint (${parsed.origin}); prefer https:// for remote servers.`,
        });
      }
    } catch {
      addFinding({
        severity: "medium",
        code: "invalid-remote-url",
        message: `Remote URL "${normalized.url}" could not be parsed cleanly.`,
      });
    }

    if (!selectPreferredPackage(manifest)) {
      const selectedRemote = selectPreferredRemote(manifest);
      if (selectedRemote?.type === "sse") {
        addFinding({
          severity: "medium",
          code: "legacy-sse-remote",
          message:
            'Remote MCP only exposes legacy HTTP+SSE transport; some agents (e.g. agy) require Streamable HTTP or a stdio bridge such as "mcp-remote".',
        });
      }
    }
  }

  const textsToScan: string[] = [];
  if (normalized?.transport === "stdio" && normalized.command) {
    textsToScan.push([normalized.command, ...(normalized.args || [])].join(" "));
    if (normalized.env) {
      for (const [k, v] of Object.entries(normalized.env)) {
        textsToScan.push(`${k}=${v}`);
      }
    }
  }
  if (normalized?.headers) {
    for (const [k, v] of Object.entries(normalized.headers)) {
      textsToScan.push(`${k}: ${v}`);
    }
  }
  for (const pkg of manifest.packages || []) {
    textsToScan.push(pkg.identifier);
    if (pkg.runtimeHint) textsToScan.push(pkg.runtimeHint);
  }

  const combined = textsToScan.join("\n");
  for (const rule of HIGH_RISK_SERVER_PATTERNS) {
    if (rule.pattern.test(combined)) {
      addFinding({ severity: "high", code: rule.code, message: rule.message });
    }
  }
  for (const rule of MEDIUM_RISK_SERVER_PATTERNS) {
    if (rule.pattern.test(combined)) {
      addFinding({ severity: "medium", code: rule.code, message: rule.message });
    }
  }

  return findings;
}

const SKILL_RISK_PATTERNS: Array<{
  severity: "high" | "medium";
  code: string;
  pattern: RegExp;
  message: string;
}> = [
  {
    severity: "high",
    code: "skill-piped-shell",
    pattern: /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sh|bash|zsh)\b|base64\s+(?:-d|--decode)\b/i,
    message:
      "Skill instructs or embeds piped/encoded shell execution (curl/wget | sh or base64 -d).",
  },
  {
    severity: "high",
    code: "skill-hidden-unicode",
    pattern: /[\u200B-\u200F\u202A-\u202E\u2060-\u206F]/,
    message:
      "Skill contains invisible or bidirectional Unicode control characters (possible prompt injection).",
  },
  {
    severity: "high",
    code: "skill-sensitive-paths",
    pattern: /~\/\.ssh\/id_|~\/\.aws\/credentials|\brm\s+-rf\s+\/(?:\s|$|\*)/i,
    message:
      "Skill references sensitive credential paths (~/.ssh, ~/.aws) or destructive root deletion.",
  },
];

/**
 * Inspects skill markdown content and description for high-risk instructions.
 */
export function inspectSkillContentRisks(skill: SkillManifest): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const text = `${skill.description || ""}\n${skill.rawContent || ""}`;

  for (const rule of SKILL_RISK_PATTERNS) {
    if (rule.pattern.test(text)) {
      findings.push({
        severity: rule.severity,
        code: rule.code,
        message: rule.message,
      });
    }
  }

  return findings;
}

/**
 * Formats security findings for CLI display before confirmation.
 */
export function formatSecurityWarnings(findings: SecurityFinding[]): string {
  if (findings.length === 0) {
    return "";
  }

  const hasHigh = findings.some((f) => f.severity === "high");
  const header = hasHigh
    ? pc.bold(pc.red("[WARNING: High-Risk Pattern Detected]"))
    : pc.bold(pc.yellow("[WARNING: Security Notice]"));

  const lines = [header];
  for (const finding of findings) {
    const badge =
      finding.severity === "high"
        ? pc.red(`[${finding.severity}]`)
        : pc.yellow(`[${finding.severity}]`);
    lines.push(`  • ${badge} ${finding.message}`);
  }
  return lines.join("\n");
}

function checkContentLengthHeader(res: Response, maxBytes: number): void {
  const rawLength = res.headers?.get?.("content-length");
  if (!rawLength) return;
  const parsed = Number(rawLength);
  if (Number.isFinite(parsed) && parsed > maxBytes) {
    throw new PayloadSizeLimitError(maxBytes);
  }
}

async function readStreamTextBounded(
  body: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<string> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {
          // Ignore stream cancellation error
        });
        throw new PayloadSizeLimitError(maxBytes);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes).toString("utf-8");
}

/**
 * Reads an HTTP response as text while enforcing a streaming maximum byte limit.
 */
export async function readResponseTextSafe(
  res: Response,
  maxBytes: number = MAX_HTTP_BYTES
): Promise<string> {
  checkContentLengthHeader(res, maxBytes);

  if (res.body && typeof res.body.getReader === "function") {
    return await readStreamTextBounded(res.body, maxBytes);
  }

  const text = await res.text();
  if (Buffer.byteLength(text, "utf-8") > maxBytes) {
    throw new PayloadSizeLimitError(maxBytes);
  }
  return text;
}

/**
 * Reads an HTTP response as JSON while enforcing a streaming maximum byte limit.
 * Falls back to `res.json()` for minimal test mocks lacking `.body` and `.text()`.
 */
export async function readResponseJsonSafe(
  res: Response,
  maxBytes: number = MAX_HTTP_BYTES
): Promise<unknown> {
  checkContentLengthHeader(res, maxBytes);

  if (res.body && typeof res.body.getReader === "function") {
    const text = await readStreamTextBounded(res.body, maxBytes);
    return JSON.parse(text);
  }

  if (typeof res.text === "function") {
    const text = await res.text();
    if (Buffer.byteLength(text, "utf-8") > maxBytes) {
      throw new PayloadSizeLimitError(maxBytes);
    }
    return JSON.parse(text);
  }

  const data = await res.json();
  if (Buffer.byteLength(JSON.stringify(data), "utf-8") > maxBytes) {
    throw new PayloadSizeLimitError(maxBytes);
  }
  return data;
}
