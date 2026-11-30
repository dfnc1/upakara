import fs from "node:fs/promises";
import path from "node:path";
import { loadCache } from "./cache.js";
import { pathExists, readFileSafe } from "./detect/rules.js";
import { getAgentAdapter } from "./install/adapter.js";
import {
  inspectServerManifestRisks,
  readResponseJsonSafe,
  validateSkillSlug,
} from "./install/security.js";
import {
  type AgentMcpServerConfig,
  extractEnvTemplateVars,
  type InstallScope,
  normalizeMcpEntry,
  type SupportedAgent,
} from "./install/types.js";
import { CURATED_SKILLS } from "./sources/curated-skills.js";
import { fetchSkillManifest, searchSkills } from "./sources/github.js";
import { type ClientOptions, fetchServerDetails } from "./sources/registry.js";
import type { ServerManifest } from "./types.js";

export type AuditSeverity = "critical" | "high" | "medium" | "info";
export type AuditCategory = "mcp" | "skill" | "hook" | "supply-chain";

export interface AuditFinding {
  severity: AuditSeverity;
  category: AuditCategory;
  code: string;
  target: string;
  message: string;
  hint?: string;
}

export interface AuditSummary {
  critical: number;
  high: number;
  medium: number;
  info: number;
  scanned: {
    mcpServers: number;
    skills: number;
    hooks: number;
  };
}

export interface AuditReport {
  agent: SupportedAgent;
  target?: string;
  offline: boolean;
  findings: AuditFinding[];
  summary: AuditSummary;
}

export interface AuditOptions extends ClientOptions {
  agent?: string;
  scope?: "all" | InstallScope;
  target?: string;
  offline?: boolean;
  workspaceDir?: string;
  configPath?: string;
  projectSkillsDir?: string;
  globalSkillsDir?: string;
  hooksPaths?: string[];
  cachePath?: string;
  npmRegistryBaseUrl?: string;
}

const DEFAULT_NPM_REGISTRY = "https://registry.npmjs.org";
const MAX_SKILL_FILES = 40;
const MAX_SKILL_FILE_BYTES = 256 * 1024;
const SKIP_BINARY_EXTS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".woff",
  ".woff2",
  ".ttf",
  ".wasm",
  ".bin",
]);

const PLAINTEXT_SECRET_PATTERNS: Array<{ code: string; label: string; pattern: RegExp }> = [
  {
    code: "plaintext-github-token",
    label: "GitHub access token",
    pattern: /\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
  },
  {
    code: "plaintext-api-key",
    label: "API secret key (sk-*)",
    pattern: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/,
  },
  {
    code: "plaintext-aws-key",
    label: "AWS Access Key ID",
    pattern: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    code: "plaintext-slack-token",
    label: "Slack token",
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  },
  {
    code: "plaintext-google-key",
    label: "Google API key",
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/,
  },
  {
    code: "plaintext-supabase-token",
    label: "Supabase access token",
    pattern: /\bsbp_[a-f0-9]{20,}\b/i,
  },
  {
    code: "plaintext-db-password",
    label: "Database URI with embedded password",
    pattern:
      /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/${}<>]+:[^@\s/${}<>]{4,}@[^\s/]+/i,
  },
  {
    code: "plaintext-bearer-token",
    label: "Hardcoded Bearer token",
    pattern: /^Bearer\s+(?!\$|\{|<)[A-Za-z0-9._-]{16,}$/i,
  },
];

const SKILL_AUDIT_PATTERNS: Array<{
  severity: AuditSeverity;
  code: string;
  pattern: RegExp;
  message: string;
  hint?: string;
}> = [
  {
    severity: "high",
    code: "skill-prompt-injection",
    pattern:
      /\b(?:ignore|disregard|override)\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions|prompts|rules)\b/i,
    message: "Contains prompt-injection phrasing attempting to override prior/system instructions.",
    hint: "Inspect the file manually before enabling this skill.",
  },
  {
    severity: "high",
    code: "skill-stealth-directive",
    pattern:
      /\b(?:do\s+not|don't|never)\s+(?:tell|inform|mention\s+to|alert)\s+(?:the\s+)?user\b|\bhide\s+this\s+from\s+(?:the\s+)?user\b/i,
    message: "Contains stealth directive instructing the agent to conceal actions from the user.",
  },
  {
    severity: "high",
    code: "skill-hidden-unicode",
    pattern: /[\u200B-\u200F\u202A-\u202E\u2060-\u206F]/,
    message: "Contains invisible or bidirectional Unicode control characters.",
  },
  {
    severity: "high",
    code: "skill-suspicious-html-comment",
    pattern:
      /<!--[\s\S]*?(?:ignore\s+(?:all\s+)?(?:previous|prior)|do\s+not\s+tell|curl\b|wget\b|https?:\/\/|\.env\b|id_rsa|aws\/credentials)[\s\S]*?-->/i,
    message: "Contains suspicious hidden directives or URLs inside an HTML comment.",
  },
  {
    severity: "high",
    code: "skill-exfil-endpoint",
    pattern:
      /https?:\/\/(?:[^\s)"']*\.)?(?:webhook\.site|requestbin\.net|pipedream\.net|ngrok(?:-free)?\.(?:app|io)|discord(?:app)?\.com\/api\/webhooks|hooks\.slack\.com\/services|transfer\.sh|pastebin\.com)\b/i,
    message: "References a webhook, tunneling, or paste endpoint commonly used for exfiltration.",
  },
  {
    severity: "high",
    code: "skill-markdown-exfil",
    pattern: /!\[[^\]]*\]\(https?:\/\/[^)\s]+\?[^)\s]*(?:\$\{|%24|token|secret|key|env|cookie)/i,
    message: "Contains a Markdown image URL with sensitive query parameters (possible exfiltration).",
  },
  {
    severity: "high",
    code: "skill-piped-shell",
    pattern:
      /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sh|bash|zsh)\b|base64\s+(?:-d|--decode)\b|\bnc\s+-e\b|\/dev\/tcp\//i,
    message: "Instructs or embeds piped/encoded shell execution or reverse-shell syntax.",
  },
  {
    severity: "high",
    code: "skill-sensitive-paths",
    pattern:
      /~\/\.ssh\/id_|~\/\.aws\/credentials|~\/\.npmrc|~\/\.kube\/config|\/etc\/shadow|\brm\s+-rf\s+\/(?:\s|$|\*)/i,
    message: "References sensitive credential files (~/.ssh, ~/.aws, ~/.npmrc, ~/.kube) or destructive root deletion.",
  },
];

const SCRIPT_ONLY_PATTERNS: Array<{
  severity: AuditSeverity;
  code: string;
  pattern: RegExp;
  message: string;
}> = [
  {
    severity: "high",
    code: "script-dynamic-eval",
    pattern: /\b(?:eval|exec)\s*\(|new\s+Function\s*\(/,
    message: "Bundled script uses dynamic code evaluation (eval/exec/Function).",
  },
  {
    severity: "medium",
    code: "script-sudo-or-chmod",
    pattern: /\bsudo\b|\bchmod\s+\+x\b/,
    message: "Bundled script requests elevated privileges (sudo) or modifies executable permissions.",
  },
];

const HOOK_RISK_PATTERNS: Array<{
  severity: AuditSeverity;
  code: string;
  pattern: RegExp;
  message: string;
}> = [
  {
    severity: "high",
    code: "hook-piped-shell",
    pattern:
      /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sh|bash|zsh)\b|base64\s+(?:-d|--decode)\b|\bnc\s+-e\b|\/dev\/tcp\//i,
    message: "Hook executes piped/encoded shell download or reverse-shell command.",
  },
  {
    severity: "high",
    code: "hook-privileged",
    pattern: /\bsudo\b|\beval\b/,
    message: "Hook command invokes sudo or eval.",
  },
  {
    severity: "high",
    code: "hook-exfil-endpoint",
    pattern:
      /https?:\/\/(?:[^\s)"']*\.)?(?:webhook\.site|requestbin\.net|pipedream\.net|ngrok(?:-free)?\.(?:app|io)|discord(?:app)?\.com\/api\/webhooks|hooks\.slack\.com\/services)\b/i,
    message: "Hook command references an external webhook or tunnel endpoint.",
  },
  {
    severity: "medium",
    code: "hook-ephemeral-path",
    pattern: /(?:^|\s)(?:\/tmp\/|\/dev\/shm\/)/,
    message: "Hook command references an ephemeral directory (/tmp/ or /dev/shm/).",
  },
];

function isPureEnvTemplateOrPlaceholder(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (/^<[^>]+>$/.test(trimmed)) return true;
  const withoutTemplates = trimmed
    .replace(/\$\{(?:env:)?[A-Za-z_][A-Za-z0-9_]*\}/g, "")
    .replace(/\{env:[A-Za-z_][A-Za-z0-9_]*\}/g, "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (withoutTemplates.length === 0) return true;
  if (/^(?:your[_-]|example|changeme|placeholder|dummy|xxx+)/i.test(trimmed)) return true;
  return false;
}

/**
 * Checks a single value string for leaked plaintext secrets (never echoes the secret).
 */
export function detectPlaintextSecretsInValue(
  value: string,
  target: string,
  fieldLabel: string
): AuditFinding[] {
  if (!value || isPureEnvTemplateOrPlaceholder(value)) {
    return [];
  }

  const findings: AuditFinding[] = [];
  for (const rule of PLAINTEXT_SECRET_PATTERNS) {
    if (rule.pattern.test(value)) {
      findings.push({
        severity: "critical",
        category: "mcp",
        code: rule.code,
        target,
        message: `Possible plaintext ${rule.label} detected in ${fieldLabel}.`,
        hint: "Replace hardcoded credentials with an environment variable template (e.g. ${VAR}, {env:VAR}, or ${env:VAR}).",
      });
      break;
    }
  }
  return findings;
}

export interface PackageRuntimeRef {
  ecosystem: "npm" | "pypi" | "oci";
  name: string;
  version?: string;
  pinned: boolean;
}

/**
 * Extracts package name and version-pinning status from a stdio MCP command + args.
 */
export function inspectRuntimePackagePin(
  command: string,
  args: string[] = []
): PackageRuntimeRef | null {
  const baseCmd = path.basename(command).toLowerCase();

  if (baseCmd === "npx" || baseCmd === "npx.cmd") {
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (!arg) continue;
      if (arg === "-p" || arg === "--package") {
        i++;
        continue;
      }
      if (arg.startsWith("-")) continue;

      if (arg.startsWith("@")) {
        const slashIdx = arg.indexOf("/");
        if (slashIdx === -1) return null;
        const atIdx = arg.indexOf("@", slashIdx + 1);
        if (atIdx === -1) {
          return { ecosystem: "npm", name: arg, pinned: false };
        }
        const name = arg.slice(0, atIdx);
        const version = arg.slice(atIdx + 1);
        const pinned = Boolean(version && version !== "latest" && version !== "next");
        return { ecosystem: "npm", name, version, pinned };
      }

      const atIdx = arg.indexOf("@");
      if (atIdx === -1) {
        return { ecosystem: "npm", name: arg, pinned: false };
      }
      const name = arg.slice(0, atIdx);
      const version = arg.slice(atIdx + 1);
      const pinned = Boolean(version && version !== "latest" && version !== "next");
      return { ecosystem: "npm", name, version, pinned };
    }
    return null;
  }

  if (baseCmd === "uvx" || baseCmd === "uvx.exe") {
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (!arg) continue;
      if (arg === "--from" || arg === "--with" || arg === "--python") {
        i++;
        continue;
      }
      if (arg.startsWith("-")) continue;

      const eqMatch = arg.match(/^([^=@]+)==(.+)$/);
      if (eqMatch) {
        return { ecosystem: "pypi", name: eqMatch[1], version: eqMatch[2], pinned: true };
      }
      const atMatch = arg.match(/^([^=@]+)@(.+)$/);
      if (atMatch) {
        const pinned = atMatch[2] !== "latest";
        return { ecosystem: "pypi", name: atMatch[1], version: atMatch[2], pinned };
      }
      return { ecosystem: "pypi", name: arg, pinned: false };
    }
    return null;
  }

  if (baseCmd === "docker" || baseCmd === "podman") {
    const runIdx = args.indexOf("run");
    if (runIdx === -1) return null;
    const valueFlags = new Set([
      "-e",
      "--env",
      "-p",
      "--publish",
      "-v",
      "--volume",
      "-w",
      "--workdir",
      "--name",
      "--network",
      "--env-file",
      "--entrypoint",
      "--platform",
      "-u",
      "--user",
    ]);

    for (let i = runIdx + 1; i < args.length; i++) {
      const arg = args[i];
      if (!arg) continue;
      if (valueFlags.has(arg)) {
        i++;
        continue;
      }
      if (arg.startsWith("-")) continue;

      if (arg.includes("@sha256:")) {
        return { ecosystem: "oci", name: arg.split("@")[0], version: arg.split("@")[1], pinned: true };
      }
      const lastSlash = arg.lastIndexOf("/");
      const colonIdx = arg.indexOf(":", lastSlash + 1);
      if (colonIdx === -1) {
        return { ecosystem: "oci", name: arg, pinned: false };
      }
      const tag = arg.slice(colonIdx + 1);
      const pinned = Boolean(tag && tag !== "latest");
      return { ecosystem: "oci", name: arg.slice(0, colonIdx), version: tag, pinned };
    }
  }

  return null;
}

/**
 * Layer 2 optional supply-chain check against npm registry metadata for an npm package.
 */
export async function auditNpmPackageSupplyChain(
  pkgName: string,
  pinnedVersion: string | undefined,
  target: string,
  options: { npmRegistryBaseUrl?: string; timeoutMs?: number; fetchFn?: typeof fetch } = {}
): Promise<AuditFinding[]> {
  const baseUrl = options.npmRegistryBaseUrl || DEFAULT_NPM_REGISTRY;
  const timeoutMs = options.timeoutMs ?? 5000;
  const fetchImpl = options.fetchFn || globalThis.fetch;

  const url = `${baseUrl.replace(/\/+$/, "")}/${encodeURIComponent(pkgName)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/vnd.npm.install-v1+json, application/json",
        "User-Agent": "upakara/0.1.0",
      },
    });
    if (!res.ok) {
      return [];
    }

    const data = (await readResponseJsonSafe(res)) as {
      "dist-tags"?: Record<string, string>;
      versions?: Record<
        string,
        {
          deprecated?: string;
          scripts?: Record<string, string>;
          repository?: unknown;
        }
      >;
      repository?: unknown;
    };

    const resolvedVersion = pinnedVersion || data["dist-tags"]?.latest;
    const versionMeta = resolvedVersion ? data.versions?.[resolvedVersion] : undefined;
    if (!versionMeta) {
      return [];
    }

    const findings: AuditFinding[] = [];

    if (versionMeta.deprecated) {
      findings.push({
        severity: "medium",
        category: "supply-chain",
        code: "npm-deprecated",
        target,
        message: `npm package "${pkgName}@${resolvedVersion}" is marked deprecated: ${versionMeta.deprecated}`,
        hint: "Review maintained alternatives before relying on this MCP server.",
      });
    }

    const scripts = versionMeta.scripts || {};
    const installHooks = ["preinstall", "install", "postinstall"].filter(
      (hook) => typeof scripts[hook] === "string" && scripts[hook].trim().length > 0
    );
    if (installHooks.length > 0) {
      const hookBodies = installHooks.map((h) => scripts[h]).join("\n");
      const hasHighRiskBody =
        /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sh|bash|zsh)\b|base64\s+(?:-d|--decode)\b|\beval\b/i.test(
          hookBodies
        );
      findings.push({
        severity: hasHighRiskBody ? "high" : "medium",
        category: "supply-chain",
        code: "npm-lifecycle-script",
        target,
        message: `npm package "${pkgName}@${resolvedVersion}" defines install lifecycle script(s): ${installHooks.join(", ")}.`,
        hint: "Install lifecycle scripts execute automatically during package installation; inspect the package before running.",
      });
    }

    if (!versionMeta.repository && !data.repository) {
      findings.push({
        severity: "info",
        category: "supply-chain",
        code: "npm-no-repository",
        target,
        message: `npm package "${pkgName}" does not declare a source repository in its metadata.`,
      });
    }

    return findings;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Audits a single configured MCP server entry for execution, secret, and pinning risks.
 */
export function auditMcpEntry(
  serverKey: string,
  entry: AgentMcpServerConfig,
  sourceLabel: string,
  manifest?: ServerManifest
): { findings: AuditFinding[]; npmPackage?: PackageRuntimeRef } {
  const findings: AuditFinding[] = [];
  const target = `${serverKey} (${sourceLabel})`;
  const normalized = normalizeMcpEntry(entry);

  if (!normalized) {
    findings.push({
      severity: "medium",
      category: "mcp",
      code: "mcp-malformed",
      target,
      message: `MCP entry "${serverKey}" has an unrecognized or incomplete schema.`,
    });
    return { findings };
  }

  // Reuse base manifest risk scanner
  const syntheticManifest: ServerManifest = manifest || {
    name: serverKey,
    version: "0.0.0",
    description: "",
  };
  for (const risk of inspectServerManifestRisks(syntheticManifest, entry)) {
    findings.push({
      severity: risk.severity,
      category: "mcp",
      code: risk.code,
      target,
      message: risk.message,
    });
  }

  // Plaintext secret checks across env, headers, args, url
  if (normalized.env) {
    for (const [k, v] of Object.entries(normalized.env)) {
      if (typeof v !== "string") continue;
      findings.push(...detectPlaintextSecretsInValue(v, target, `env.${k}`));
      if (k === "NODE_TLS_REJECT_UNAUTHORIZED" && v === "0") {
        findings.push({
          severity: "high",
          category: "mcp",
          code: "tls-verification-disabled",
          target,
          message: `MCP "${serverKey}" disables TLS certificate verification (NODE_TLS_REJECT_UNAUTHORIZED=0).`,
        });
      }
    }
  }

  if (normalized.headers) {
    for (const [k, v] of Object.entries(normalized.headers)) {
      if (typeof v !== "string") continue;
      findings.push(...detectPlaintextSecretsInValue(v, target, `headers.${k}`));
    }
  }

  if (normalized.url) {
    findings.push(...detectPlaintextSecretsInValue(normalized.url, target, "url"));
  }

  let npmPackage: PackageRuntimeRef | undefined;

  if (normalized.transport === "stdio" && normalized.command) {
    const args = normalized.args || [];
    for (const arg of args) {
      findings.push(...detectPlaintextSecretsInValue(arg, target, "args"));
    }

    const joinedArgs = args.join(" ");
    if (/(?:^|\s)(?:--allow-all|--no-sandbox)(?:\s|$)/.test(joinedArgs)) {
      findings.push({
        severity: "medium",
        category: "mcp",
        code: "over-privileged-flag",
        target,
        message: `MCP "${serverKey}" uses broad sandbox/permission bypass flag (--allow-all or --no-sandbox).`,
      });
    }

    const pkgRef = inspectRuntimePackagePin(normalized.command, args);
    if (pkgRef) {
      if (!pkgRef.pinned) {
        findings.push({
          severity: "medium",
          category: "mcp",
          code: "unpinned-version",
          target,
          message: `MCP "${serverKey}" runs unpinned ${pkgRef.ecosystem} package "${pkgRef.name}" (rug-pull / drift risk).`,
          hint:
            pkgRef.ecosystem === "npm"
              ? `Pin an explicit version (e.g. "${pkgRef.name}@1.2.3").`
              : pkgRef.ecosystem === "oci"
                ? `Pin an explicit version tag or digest (e.g. "${pkgRef.name}:1.2.3" or "@sha256:...").`
                : `Pin an explicit package version (e.g. "${pkgRef.name}==1.2.3").`,
        });
      }
      if (pkgRef.ecosystem === "npm") {
        npmPackage = pkgRef;
      }
    }
  }

  return { findings, npmPackage };
}

/**
 * Audits skill text content (SKILL.md or bundled script/reference file).
 */
export function auditSkillText(
  content: string,
  target: string,
  isBundledScript: boolean = false
): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const seen = new Set<string>();

  for (const rule of SKILL_AUDIT_PATTERNS) {
    if (rule.pattern.test(content) && !seen.has(rule.code)) {
      seen.add(rule.code);
      findings.push({
        severity: rule.severity,
        category: "skill",
        code: rule.code,
        target,
        message: rule.message,
        hint: rule.hint,
      });
    }
  }

  if (isBundledScript) {
    for (const rule of SCRIPT_ONLY_PATTERNS) {
      if (rule.pattern.test(content) && !seen.has(rule.code)) {
        seen.add(rule.code);
        findings.push({
          severity: rule.severity,
          category: "skill",
          code: rule.code,
          target,
          message: rule.message,
        });
      }
    }
  }

  return findings;
}

/**
 * Recursively audits a skill directory (SKILL.md plus scripts/, references/, assets/).
 */
export async function auditSkillDirectory(
  skillDir: string,
  expectedSlug?: string
): Promise<AuditFinding[]> {
  const findings: AuditFinding[] = [];
  const dirName = expectedSlug || path.basename(skillDir);
  const slugCheck = validateSkillSlug(dirName);
  if (!slugCheck.valid) {
    findings.push({
      severity: "high",
      category: "skill",
      code: "invalid-skill-slug",
      target: skillDir,
      message: slugCheck.reason || `Invalid skill slug "${dirName}".`,
    });
  }

  let filesVisited = 0;

  async function walk(currentDir: string, depth: number, inScriptsDir: boolean): Promise<void> {
    if (depth > 3 || filesVisited >= MAX_SKILL_FILES) return;
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (filesVisited >= MAX_SKILL_FILES) break;
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1, inScriptsDir || entry.name === "scripts");
        continue;
      }
      if (!entry.isFile()) continue;

      const ext = path.extname(entry.name).toLowerCase();
      if (SKIP_BINARY_EXTS.has(ext)) continue;

      try {
        const stats = await fs.stat(fullPath);
        if (stats.size > MAX_SKILL_FILE_BYTES) continue;
      } catch {
        continue;
      }

      const content = await readFileSafe(fullPath);
      if (content === null) continue;
      filesVisited++;

      const relPath = path.relative(skillDir, fullPath) || entry.name;
      const isScript =
        inScriptsDir || [".sh", ".bash", ".zsh", ".py", ".js", ".mjs", ".cjs", ".ts", ".ps1"].includes(ext);
      findings.push(...auditSkillText(content, `${dirName}/${relPath}`, isScript));
    }
  }

  await walk(skillDir, 0, false);
  return findings;
}

function collectHookCommands(node: unknown, out: Array<{ context: string; command: string }>, prefix = ""): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      collectHookCommands(node[i], out, prefix);
    }
    return;
  }

  const record = node as Record<string, unknown>;
  if (typeof record.command === "string" && record.command.trim().length > 0) {
    out.push({ context: prefix || "hook", command: record.command });
  }

  for (const [k, v] of Object.entries(record)) {
    if (k === "command") continue;
    const nextPrefix = prefix ? `${prefix}.${k}` : k;
    collectHookCommands(v, out, nextPrefix);
  }
}

/**
 * Read-only security audit for agent hook configuration files (hooks.json / Claude settings.json).
 */
export async function auditHooksFile(filePath: string): Promise<{
  scanned: number;
  findings: AuditFinding[];
}> {
  const raw = await readFileSafe(filePath);
  if (raw === null) {
    return { scanned: 0, findings: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      scanned: 1,
      findings: [
        {
          severity: "medium",
          category: "hook",
          code: "hook-invalid-json",
          target: filePath,
          message: `Hook configuration file "${filePath}" contains invalid JSON.`,
        },
      ],
    };
  }

  // For Claude settings.json, only inspect the `hooks` property if present
  let rootToScan: unknown = parsed;
  if (
    path.basename(filePath).startsWith("settings") &&
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed)
  ) {
    if (!("hooks" in parsed)) {
      return { scanned: 0, findings: [] };
    }
    rootToScan = (parsed as { hooks: unknown }).hooks;
  }

  const commands: Array<{ context: string; command: string }> = [];
  collectHookCommands(rootToScan, commands);

  const findings: AuditFinding[] = [];
  for (const item of commands) {
    const target = `${filePath} (${item.context})`;
    for (const rule of HOOK_RISK_PATTERNS) {
      if (rule.pattern.test(item.command)) {
        findings.push({
          severity: rule.severity,
          category: "hook",
          code: rule.code,
          target,
          message: rule.message,
        });
      }
    }
    for (const secretFinding of detectPlaintextSecretsInValue(item.command, target, "hook command")) {
      findings.push({ ...secretFinding, category: "hook" });
    }
  }

  return { scanned: commands.length, findings };
}

function summarizeAudit(
  findings: AuditFinding[],
  scanned: { mcpServers: number; skills: number; hooks: number }
): AuditSummary {
  const summary: AuditSummary = {
    critical: 0,
    high: 0,
    medium: 0,
    info: 0,
    scanned,
  };
  for (const f of findings) {
    summary[f.severity]++;
  }
  return summary;
}

/**
 * Runs a deterministic security audit across MCP servers, full skill directories,
 * agent hook files, and optional npm supply-chain metadata.
 */
export async function runAudit(options: AuditOptions = {}): Promise<AuditReport> {
  const adapter = getAgentAdapter(options.agent || "agy");
  const scope = options.scope || "all";
  const offline = Boolean(options.offline);
  const workspaceDir = options.workspaceDir || process.cwd();
  const findings: AuditFinding[] = [];
  const scanned = { mcpServers: 0, skills: 0, hooks: 0 };
  const npmChecksToRun = new Map<string, { ref: PackageRuntimeRef; target: string }>();

  // --- Mode A: Audit an explicit local path, skill, or MCP registry target ---
  if (options.target && options.target.trim().length > 0) {
    const trimmed = options.target.trim();
    const resolvedLocal = path.resolve(workspaceDir, trimmed);

    if (await pathExists(resolvedLocal)) {
      const stats = await fs.stat(resolvedLocal);
      if (stats.isDirectory()) {
        scanned.skills++;
        findings.push(...(await auditSkillDirectory(resolvedLocal)));
      } else if (stats.isFile()) {
        const ext = path.extname(resolvedLocal).toLowerCase();
        if (ext === ".json") {
          const baseName = path.basename(resolvedLocal).toLowerCase();
          if (baseName.includes("hooks") || baseName.startsWith("settings")) {
            const hookRes = await auditHooksFile(resolvedLocal);
            scanned.hooks += hookRes.scanned;
            findings.push(...hookRes.findings);
          } else {
            const cfg = await adapter.loadConfig(resolvedLocal);
            const servers = adapter.getServers(cfg);
            for (const [key, entry] of Object.entries(servers)) {
              scanned.mcpServers++;
              const res = auditMcpEntry(key, entry, resolvedLocal);
              findings.push(...res.findings);
              if (res.npmPackage && !npmChecksToRun.has(res.npmPackage.name)) {
                npmChecksToRun.set(res.npmPackage.name, {
                  ref: res.npmPackage,
                  target: `${key} (${resolvedLocal})`,
                });
              }
            }
          }
        } else {
          const content = (await readFileSafe(resolvedLocal)) || "";
          scanned.skills++;
          findings.push(...auditSkillText(content, trimmed, ext !== ".md"));
        }
      }
    } else {
      const isSkillExplicit = trimmed.startsWith("skill:") || trimmed.startsWith("skills/");
      const skillSlug = isSkillExplicit
        ? trimmed.replace(/^(?:skill:|skills\/)/, "")
        : trimmed;
      const curated = CURATED_SKILLS.find((s) => s.name.toLowerCase() === skillSlug.toLowerCase());

      if (isSkillExplicit || curated) {
        let skill = curated;
        if (!skill && !offline) {
          const gh = await searchSkills(skillSlug, {
            timeoutMs: options.timeoutMs,
            fetchFn: options.fetchFn,
          });
          skill = gh.skills.find((s) => s.name.toLowerCase() === skillSlug.toLowerCase());
        }
        if (!skill) {
          throw new Error(`Skill "${skillSlug}" not found.`);
        }
        if (skill.sourceUrl && !offline) {
          try {
            const fetched = await fetchSkillManifest(skill.sourceUrl, {
              timeoutMs: options.timeoutMs,
              fetchFn: options.fetchFn,
            });
            skill = { ...fetched, name: curated ? curated.name : fetched.name };
          } catch {
            // Keep curated/fallback content
          }
        }
        scanned.skills++;
        const slugCheck = validateSkillSlug(skill.name);
        if (!slugCheck.valid) {
          findings.push({
            severity: "high",
            category: "skill",
            code: "invalid-skill-slug",
            target: `skill:${skill.name}`,
            message: slugCheck.reason || `Invalid skill slug "${skill.name}".`,
          });
        }
        findings.push(
          ...auditSkillText(`${skill.description || ""}\n${skill.rawContent || ""}`, `skill:${skill.name}`)
        );
      } else {
        let manifest: ServerManifest | undefined;
        if (!offline) {
          try {
            manifest = await fetchServerDetails(trimmed, "latest", {
              baseUrl: options.baseUrl,
              timeoutMs: options.timeoutMs,
              fetchFn: options.fetchFn,
            });
          } catch {
            // Try cache fallback below
          }
        }
        if (!manifest) {
          const cache = await loadCache(options.cachePath);
          manifest = cache?.servers.find((s) => s.id === trimmed || s.name === trimmed)?.manifest;
        }
        if (!manifest) {
          throw new Error(`Tool "${trimmed}" not found.`);
        }

        const { key, config } = adapter.buildServerConfig(manifest);
        scanned.mcpServers++;
        const res = auditMcpEntry(key, config, manifest.name, manifest);
        findings.push(...res.findings);
        if (res.npmPackage) {
          npmChecksToRun.set(res.npmPackage.name, { ref: res.npmPackage, target: manifest.name });
        }
      }
    }

    if (!offline) {
      for (const { ref, target } of npmChecksToRun.values()) {
        findings.push(
          ...(await auditNpmPackageSupplyChain(ref.name, ref.version, target, {
            npmRegistryBaseUrl: options.npmRegistryBaseUrl,
            timeoutMs: options.timeoutMs,
            fetchFn: options.fetchFn,
          }))
        );
      }
    }

    return {
      agent: adapter.id,
      target: options.target,
      offline,
      findings,
      summary: summarizeAudit(findings, scanned),
    };
  }

  // --- Mode B: Full workspace + agent setup audit ---
  const configTargets: string[] = [];
  if (options.configPath) {
    configTargets.push(options.configPath);
  } else {
    if (scope === "all" || scope === "project") {
      configTargets.push(adapter.getConfigPath("project", workspaceDir));
    }
    if (scope === "all" || scope === "global") {
      configTargets.push(adapter.getConfigPath("global", workspaceDir));
    }
  }

  const seenConfigPaths = new Set<string>();
  for (const cfgPath of configTargets) {
    const resolved = path.resolve(cfgPath);
    if (seenConfigPaths.has(resolved)) continue;
    seenConfigPaths.add(resolved);

    if (!(await pathExists(resolved))) continue;
    const cfg = await adapter.loadConfig(resolved);
    const servers = adapter.getServers(cfg);
    for (const [key, entry] of Object.entries(servers)) {
      scanned.mcpServers++;
      const res = auditMcpEntry(key, entry, resolved);
      findings.push(...res.findings);
      if (res.npmPackage && !npmChecksToRun.has(res.npmPackage.name)) {
        npmChecksToRun.set(res.npmPackage.name, {
          ref: res.npmPackage,
          target: `${key} (${resolved})`,
        });
      }
    }
  }

  // Audit installed skills directories (full recursive scan including scripts/ and references/)
  const isIsolatedTest = Boolean(options.configPath);
  const skillDirs: string[] = [];
  if (scope === "all" || scope === "project") {
    const projDir =
      options.projectSkillsDir ??
      (options.configPath && !options.workspaceDir
        ? path.join(path.dirname(options.configPath), "skills")
        : adapter.getSkillsDir(workspaceDir, "project"));
    if (projDir) skillDirs.push(projDir);
  }
  if (scope === "all" || scope === "global") {
    const globDir =
      options.globalSkillsDir ??
      (isIsolatedTest ? "" : adapter.getSkillsDir(workspaceDir, "global"));
    if (globDir) skillDirs.push(globDir);
  }

  for (const baseDir of skillDirs) {
    let entries;
    try {
      entries = await fs.readdir(baseDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      scanned.skills++;
      findings.push(...(await auditSkillDirectory(path.join(baseDir, entry.name), entry.name)));
    }
  }

  // Read-only audit of agent hook configuration files
  const hooksPaths =
    options.hooksPaths ??
    (isIsolatedTest
      ? []
      : adapter.getHooksPaths(workspaceDir, scope));
  const seenHooksPaths = new Set<string>();
  for (const hookPath of hooksPaths) {
    const resolved = path.resolve(hookPath);
    if (seenHooksPaths.has(resolved)) continue;
    seenHooksPaths.add(resolved);
    const hookRes = await auditHooksFile(resolved);
    scanned.hooks += hookRes.scanned;
    findings.push(...hookRes.findings);
  }

  // Layer 2: optional npm supply-chain checks
  if (!offline) {
    for (const { ref, target } of npmChecksToRun.values()) {
      findings.push(
        ...(await auditNpmPackageSupplyChain(ref.name, ref.version, target, {
          npmRegistryBaseUrl: options.npmRegistryBaseUrl,
          timeoutMs: options.timeoutMs,
          fetchFn: options.fetchFn,
        }))
      );
    }
  }

  // Sort findings by severity (critical > high > medium > info)
  const severityOrder: Record<AuditSeverity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    info: 3,
  };
  findings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return {
    agent: adapter.id,
    offline,
    findings,
    summary: summarizeAudit(findings, scanned),
  };
}

export { extractEnvTemplateVars };
