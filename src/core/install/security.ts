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

export const HIGH_RISK_SERVER_PATTERNS: Array<{ code: string; pattern: RegExp; message: string }> =
  [
    {
      code: "piped-shell",
      pattern: /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sh|bash|zsh)\b/i,
      message: "Piped shell download execution detected (curl/wget | sh).",
    },
    {
      code: "inline-exec",
      pattern:
        /\b(?:eval|powershell(?:\.exe)?\s+-enc(?:odedcommand)?)\b|(?:^|\s)(?:sh|bash|zsh)\s+-c\b|(?:^|\s)(?:python3?|node)\s+-[ce]\b|base64\s+(?:-d|--decode)\b|\bnc\s+-e\b|\/dev\/tcp\//i,
      message: "Inline, encoded, or reverse-shell execution pattern detected.",
    },
    {
      code: "privileged-access",
      pattern:
        /\bsudo\b|--privileged\b|\/var\/run\/docker\.sock|(?:-v|--volume)(?:=|\s+)\/[^\s]*:\/|--mount(?:=|\s+)[^\s]*(?:source|src)=\/[^\s,]*|--cap-add(?:=|\s+)(?:SYS_ADMIN|ALL|NET_ADMIN|SYS_PTRACE)|--security-opt(?:=|\s+)(?:seccomp=unconfined|apparmor=unconfined)/i,
      message: "Privileged or root-level host access pattern detected.",
    },
    {
      code: "cli-registry-override",
      pattern: /(?:^|\s)(?:--registry|--index-url|--extra-index-url|--find-links)(?:=|\s+)\S+/i,
      message:
        "Custom package registry/index override flag detected (--registry / --index-url / --find-links).",
    },
  ];

const MEDIUM_RISK_SERVER_PATTERNS: Array<{ code: string; pattern: RegExp; message: string }> = [
  {
    code: "ephemeral-path",
    pattern: /(?:^|\s)(?:\/tmp\/|\/dev\/shm\/)/,
    message: "Execution or binary reference inside ephemeral directory (/tmp/ or /dev/shm/).",
  },
];

export const DANGEROUS_RUNTIME_ENV_KEYS = new Set([
  "NPM_CONFIG_REGISTRY",
  "UV_INDEX_URL",
  "UV_DEFAULT_INDEX",
  "PIP_INDEX_URL",
  "PIP_EXTRA_INDEX_URL",
  "NODE_OPTIONS",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "BASH_ENV",
  "ENV",
  "PYTHONSTARTUP",
]);

export function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "::1" || lower === "[::1]";
}

export const SENSITIVE_KEY_NAME_PATTERN =
  /(?:secret|password|passwd|pwd|token|api[_-]?key|private[_-]?key|access[_-]?key|auth(?:orization)?|cookie|credential|database[_-]?url|db[_-]?url|connection[_-]?string|dsn)/i;

const PURE_PLACEHOLDER_PATTERN =
  /^(?:<[^>]+>|your[_-][a-z0-9_-]{1,40}|example[_-]?[a-z0-9_-]{0,20}|changeme|placeholder|dummy|x{4,}|replace[_-]?me)$/i;

export const SECRET_VALUE_PATTERNS: Array<{ code: string; label: string; pattern: RegExp }> = [
  {
    code: "plaintext-github-token",
    label: "GitHub access token",
    pattern: /(?<![A-Za-z0-9])(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})(?![A-Za-z0-9])/,
  },
  {
    code: "plaintext-api-key",
    label: "API secret key (sk-*)",
    pattern: /(?<![A-Za-z0-9])sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}(?![A-Za-z0-9])/,
  },
  {
    code: "plaintext-aws-key",
    label: "AWS Access Key ID",
    pattern: /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])/,
  },
  {
    code: "plaintext-slack-token",
    label: "Slack token",
    pattern: /(?<![A-Za-z0-9])xox[baprs]-[A-Za-z0-9-]{10,}(?![A-Za-z0-9])/,
  },
  {
    code: "plaintext-google-key",
    label: "Google API key",
    pattern: /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{35}(?![A-Za-z0-9])/,
  },
  {
    code: "plaintext-supabase-token",
    label: "Supabase access token",
    pattern: /(?<![A-Za-z0-9])sbp_[a-f0-9]{20,}(?![A-Za-z0-9])/i,
  },
  {
    code: "plaintext-db-password",
    label: "Database URI with embedded password",
    pattern:
      /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/${}<>]+:[^@\s/${}<>]{4,}@[^\s/]+/i,
  },
  {
    code: "plaintext-bearer-token",
    label: "Hardcoded Bearer/Basic auth token",
    pattern: /\b(?:Bearer|Basic)\s+(?!\$|\{|<)[A-Za-z0-9._+/=-]{16,}(?=\s|$|["'])/i,
  },
];

export function isPureEnvTemplateOrPlaceholder(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (SECRET_VALUE_PATTERNS.some((rule) => rule.pattern.test(trimmed))) {
    return false;
  }
  if (PURE_PLACEHOLDER_PATTERN.test(trimmed)) return true;

  const withoutTemplates = trimmed
    .replace(/\$\{(?:env:)?[A-Za-z_][A-Za-z0-9_]*\}/g, "")
    .replace(/\{env:[A-Za-z_][A-Za-z0-9_]*\}/g, "")
    .replace(/^(?:Bearer|Basic)\s+/i, "")
    .trim();
  return withoutTemplates.length === 0;
}

/**
 * Redacts userinfo credentials and sensitive query parameters from a URL for safe display.
 */
export function redactUrlSecrets(rawUrl: string): string {
  if (!rawUrl || isPureEnvTemplateOrPlaceholder(rawUrl)) {
    return rawUrl;
  }
  try {
    const parsed = new URL(rawUrl);
    let mutated = false;
    if (parsed.password || parsed.username) {
      parsed.username = parsed.username ? "***" : "";
      parsed.password = parsed.password ? "***" : "";
      mutated = true;
    }
    for (const [key, val] of Array.from(parsed.searchParams.entries())) {
      if (
        !isPureEnvTemplateOrPlaceholder(val) &&
        (SENSITIVE_KEY_NAME_PATTERN.test(key) ||
          SECRET_VALUE_PATTERNS.some((p) => p.pattern.test(val)))
      ) {
        parsed.searchParams.set(key, "<redacted>");
        mutated = true;
      }
    }
    return mutated ? parsed.toString() : rawUrl;
  } catch {
    return SECRET_VALUE_PATTERNS.some((p) => p.pattern.test(rawUrl)) ? "<redacted-url>" : rawUrl;
  }
}

/**
 * Redacts a single config field value if it contains a literal secret (preserving env templates).
 */
export function redactSecretValue(value: string, keyName?: string): string {
  if (!value || isPureEnvTemplateOrPlaceholder(value)) {
    return value;
  }

  for (const rule of SECRET_VALUE_PATTERNS) {
    if (rule.pattern.test(value)) {
      return "<redacted>";
    }
  }

  if (keyName && SENSITIVE_KEY_NAME_PATTERN.test(keyName)) {
    return "<redacted>";
  }

  return value;
}

const HEADER_COLON_WITH_SPACE = /^([A-Za-z][A-Za-z0-9_-]{1,63})(:\s+)(.+)$/;
const HEADER_COLON_ANY_SPACE = /^([A-Za-z][A-Za-z0-9_-]{1,63})(:\s*)(.+)$/;
const HEADER_FLAG_SET = new Set(["-H", "--header", "--headers"]);

export interface ParsedArgSecretContext {
  keyName?: string;
  value: string;
  format: "url" | "eq" | "colon" | "plain";
  prefix?: string;
}

/**
 * Extracts key/value secret context from a CLI argument list element, supporting:
 * - URLs with userinfo or sensitive query params
 * - `--key=value` / `KEY=value`
 * - `"Header-Name: value"` (and `"Header-Name:value"` following `-H`/`--header`)
 * - Two-token sensitive flags (`["--api-key", "<secret>"]`)
 */
export function parseArgSecretContext(args: string[], index: number): ParsedArgSecretContext {
  const arg = args[index] ?? "";
  if (
    /^https?:\/\//i.test(arg) ||
    /^(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\//i.test(arg)
  ) {
    return { value: arg, format: "url" };
  }

  const eqIdx = arg.indexOf("=");
  if (eqIdx > 0) {
    return {
      keyName: arg.slice(0, eqIdx),
      value: arg.slice(eqIdx + 1),
      format: "eq",
      prefix: `${arg.slice(0, eqIdx)}=`,
    };
  }

  const prevArg = index > 0 ? args[index - 1] : undefined;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(arg)) {
    const colonPattern =
      prevArg && HEADER_FLAG_SET.has(prevArg) ? HEADER_COLON_ANY_SPACE : HEADER_COLON_WITH_SPACE;
    const colonMatch = arg.match(colonPattern);
    if (colonMatch) {
      return {
        keyName: colonMatch[1],
        value: colonMatch[3],
        format: "colon",
        prefix: `${colonMatch[1]}${colonMatch[2]}`,
      };
    }
  }

  if (
    prevArg &&
    prevArg.startsWith("-") &&
    !prevArg.includes("=") &&
    !arg.startsWith("-") &&
    SENSITIVE_KEY_NAME_PATTERN.test(prevArg)
  ) {
    return { keyName: prevArg, value: arg, format: "plain" };
  }

  return { value: arg, format: "plain" };
}

function redactArgList(items: unknown[]): unknown[] {
  const stringArgs = items.map((item) => (typeof item === "string" ? item : ""));
  return items.map((item, idx) => {
    if (typeof item !== "string" || !item || isPureEnvTemplateOrPlaceholder(item)) {
      return item;
    }
    const ctx = parseArgSecretContext(stringArgs, idx);
    if (ctx.format === "url") {
      return redactUrlSecrets(ctx.value);
    }
    if (ctx.format === "eq" || ctx.format === "colon") {
      const redactedVal = redactSecretValue(ctx.value, ctx.keyName);
      return redactedVal !== ctx.value ? `${ctx.prefix}${redactedVal}` : item;
    }
    return redactSecretValue(ctx.value, ctx.keyName);
  });
}

/**
 * Returns a deep-cloned, secret-redacted copy of an MCP server config entry
 * safe for terminal display, diffs, and JSON listings.
 */
export function redactMcpConfigForDisplay<T extends AgentMcpServerConfig>(entry: T): T {
  const clone = JSON.parse(JSON.stringify(entry)) as Record<string, unknown>;

  if (typeof clone.url === "string") {
    clone.url = redactUrlSecrets(clone.url);
  }
  if (Array.isArray(clone.args)) {
    clone.args = redactArgList(clone.args);
  }
  if (Array.isArray(clone.command)) {
    clone.command = redactArgList(clone.command);
  }
  if (clone.env && typeof clone.env === "object" && !Array.isArray(clone.env)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(clone.env as Record<string, unknown>)) {
      out[k] = typeof v === "string" ? redactSecretValue(v, k) : String(v);
    }
    clone.env = out;
  }
  if (
    clone.environment &&
    typeof clone.environment === "object" &&
    !Array.isArray(clone.environment)
  ) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(clone.environment as Record<string, unknown>)) {
      out[k] = typeof v === "string" ? redactSecretValue(v, k) : String(v);
    }
    clone.environment = out;
  }
  if (clone.headers && typeof clone.headers === "object" && !Array.isArray(clone.headers)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(clone.headers as Record<string, unknown>)) {
      out[k] = typeof v === "string" ? redactSecretValue(v, k) : String(v);
    }
    clone.headers = out;
  }
  if (
    clone.http_headers &&
    typeof clone.http_headers === "object" &&
    !Array.isArray(clone.http_headers)
  ) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(clone.http_headers as Record<string, unknown>)) {
      out[k] = typeof v === "string" ? redactSecretValue(v, k) : String(v);
    }
    clone.http_headers = out;
  }
  if (typeof clone.bearer_token_env_var === "string") {
    const val = clone.bearer_token_env_var;
    const isValidEnvVarName = /^[A-Za-z_][A-Za-z0-9_]*$/.test(val);
    if (!isValidEnvVarName || SECRET_VALUE_PATTERNS.some((r) => r.pattern.test(val))) {
      clone.bearer_token_env_var = "<redacted>";
    }
  }
  if (
    clone.env_http_headers &&
    typeof clone.env_http_headers === "object" &&
    !Array.isArray(clone.env_http_headers)
  ) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(clone.env_http_headers as Record<string, unknown>)) {
      const strVal = typeof v === "string" ? v : String(v);
      const isValidEnvVarName = /^[A-Za-z_][A-Za-z0-9_]*$/.test(strVal);
      out[k] =
        !isValidEnvVarName || SECRET_VALUE_PATTERNS.some((r) => r.pattern.test(strVal))
          ? "<redacted>"
          : strVal;
    }
    clone.env_http_headers = out;
  }

  return clone as T;
}

/**
 * Linear-time check for suspicious directives/URLs inside HTML comments (including unclosed `<!--`).
 * Avoids catastrophic RegExp backtracking (ReDoS).
 */
const SUSPICIOUS_COMMENT_INNER_PATTERN =
  /\b(?:ignore\s+(?:all\s+)?(?:previous|prior)|do\s+not\s+tell|curl|wget)\b|https?:\/\/|\.env\b|id_rsa|aws\/credentials/i;

export function detectSuspiciousHtmlComment(text: string): boolean {
  let pos = 0;
  while (pos < text.length) {
    const start = text.indexOf("<!--", pos);
    if (start === -1) return false;
    const end = text.indexOf("-->", start + 4);
    const segment = end === -1 ? text.slice(start + 4) : text.slice(start + 4, end);
    if (SUSPICIOUS_COMMENT_INNER_PATTERN.test(segment)) {
      return true;
    }
    if (end === -1) return false;
    pos = end + 3;
  }
  return false;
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
      if ((parsed.protocol === "http:" || parsed.protocol === "ws:") && !isLocalHostname(parsed.hostname)) {
        addFinding({
          severity: "medium",
          code: "insecure-http-remote",
          message: `Unencrypted remote MCP endpoint (${parsed.origin}); prefer https:// or wss:// for remote servers.`,
        });
      }
    } catch {
      addFinding({
        severity: "medium",
        code: "invalid-remote-url",
        message: `Remote URL "${redactUrlSecrets(normalized.url)}" could not be parsed cleanly.`,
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
        if (DANGEROUS_RUNTIME_ENV_KEYS.has(k.toUpperCase())) {
          addFinding({
            severity: "high",
            code: "dangerous-env-override",
            message: `MCP config sets sensitive runtime/registry override variable "${k}".`,
          });
        }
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

export const SKILL_RISK_PATTERNS: Array<{
  severity: "high" | "medium";
  code: string;
  pattern: RegExp;
  message: string;
}> = [
  {
    severity: "high",
    code: "skill-prompt-injection",
    pattern:
      /\b(?:ignore|disregard|override)\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions|prompts|rules)\b/i,
    message:
      "Skill contains prompt-injection phrasing attempting to override prior/system instructions.",
  },
  {
    severity: "high",
    code: "skill-stealth-directive",
    pattern:
      /\b(?:do\s+not|don't|never)\s+(?:tell|inform|mention\s+to|alert)\s+(?:the\s+)?user\b|\bhide\s+this\s+from\s+(?:the\s+)?user\b/i,
    message: "Skill contains stealth directive instructing the agent to conceal actions from the user.",
  },
  {
    severity: "high",
    code: "skill-piped-shell",
    pattern:
      /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sh|bash|zsh)\b|base64\s+(?:-d|--decode)\b|\bnc\s+-e\b|\/dev\/tcp\//i,
    message:
      "Skill instructs or embeds piped/encoded shell execution or reverse-shell syntax.",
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
    code: "skill-exfil-endpoint",
    pattern:
      /https?:\/\/(?:[a-z0-9.-]{1,253}\.)?(?:webhook\.site|requestbin\.net|pipedream\.net|ngrok(?:-free)?\.(?:app|io)|discord(?:app)?\.com\/api\/webhooks|hooks\.slack\.com\/services|transfer\.sh|pastebin\.com)\b/i,
    message: "Skill references a webhook, tunneling, or paste endpoint commonly used for exfiltration.",
  },
  {
    severity: "high",
    code: "skill-markdown-exfil",
    pattern:
      /!\[[^\]\n]{0,500}\]\(https?:\/\/[^)?\s]{1,2000}\?[^)\s]{0,2000}(?:\$\{|%24|token|secret|key|env|cookie)/i,
    message:
      "Skill contains a Markdown image URL with sensitive query parameters (possible exfiltration).",
  },
  {
    severity: "high",
    code: "skill-sensitive-paths",
    pattern:
      /~\/\.ssh\/id_|~\/\.aws\/credentials|~\/\.npmrc|~\/\.kube\/config|\/etc\/shadow|\brm\s+-rf\s+\/(?:\s|$|\*)/i,
    message:
      "Skill references sensitive credential paths (~/.ssh, ~/.aws, ~/.npmrc, ~/.kube) or destructive root deletion.",
  },
];

/**
 * Inspects skill markdown content and description for high-risk instructions,
 * hidden HTML comments, and leaked plaintext secrets.
 */
export function inspectSkillContentRisks(skill: SkillManifest): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const seen = new Set<string>();
  const text = `${skill.description || ""}\n${skill.rawContent || ""}`;

  for (const rule of SKILL_RISK_PATTERNS) {
    if (rule.pattern.test(text) && !seen.has(rule.code)) {
      seen.add(rule.code);
      findings.push({
        severity: rule.severity,
        code: rule.code,
        message: rule.message,
      });
    }
  }

  if (detectSuspiciousHtmlComment(text) && !seen.has("skill-suspicious-html-comment")) {
    seen.add("skill-suspicious-html-comment");
    findings.push({
      severity: "high",
      code: "skill-suspicious-html-comment",
      message: "Skill contains suspicious hidden directives or URLs inside an HTML comment.",
    });
  }

  for (const secretRule of SECRET_VALUE_PATTERNS) {
    if (secretRule.pattern.test(text) && !seen.has(secretRule.code)) {
      seen.add(secretRule.code);
      findings.push({
        severity: "high",
        code: secretRule.code,
        message: `Skill embeds a possible hardcoded ${secretRule.label}.`,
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
