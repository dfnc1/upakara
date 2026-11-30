import fs from "node:fs/promises";
import path from "node:path";
import { loadCache } from "./cache.js";
import { pathExists, readFileSafe } from "./detect/rules.js";
import { getAgentAdapter } from "./install/adapter.js";
import { codexAdapter } from "./install/codex.js";
import { assertSafeRealTarget, ConfigParseError } from "./install/fs-safe.js";
import {
  detectSuspiciousHtmlComment,
  HIGH_RISK_SERVER_PATTERNS,
  inspectServerManifestRisks,
  isLocalHostname,
  isPureEnvTemplateOrPlaceholder,
  parseArgSecretContext,
  readResponseJsonSafe,
  SECRET_VALUE_PATTERNS,
  SENSITIVE_KEY_NAME_PATTERN,
  SKILL_RISK_PATTERNS,
  SkillSecurityError,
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
const SKIP_DIR_NAMES = new Set([".git", "node_modules"]);
const SKIP_FILE_NAMES = new Set([".DS_Store"]);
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

const EXACT_SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const SHA256_DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/i;
const REMOTE_PACKAGE_SPEC_PATTERN = /^(?:https?:\/\/|git\+|github:|file:|ssh:\/\/)/i;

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

const HOOK_EXFIL_PATTERN =
  /https?:\/\/(?:[a-z0-9.-]{1,253}\.)?(?:webhook\.site|requestbin\.net|pipedream\.net|ngrok(?:-free)?\.(?:app|io)|discord(?:app)?\.com\/api\/webhooks|hooks\.slack\.com\/services|transfer\.sh|pastebin\.com)\b/i;

const HOOK_SENSITIVE_PATH_PATTERN =
  /~\/\.ssh\/id_|~\/\.aws\/credentials|~\/\.npmrc|~\/\.kube\/config|\/etc\/shadow|\brm\s+-rf\s+\/(?:\s|$|\*)/i;

const HOOK_EPHEMERAL_PATH_PATTERN = /(?:^|\s)(?:\/tmp\/|\/dev\/shm\/)/;

/**
 * Checks a single value string for leaked plaintext secrets (never echoes the secret).
 * Optionally flags literal non-template values assigned to secret-named keys.
 */
export function detectPlaintextSecretsInValue(
  value: string,
  target: string,
  fieldLabel: string,
  keyName?: string
): AuditFinding[] {
  if (!value || isPureEnvTemplateOrPlaceholder(value)) {
    return [];
  }

  for (const rule of SECRET_VALUE_PATTERNS) {
    if (rule.pattern.test(value)) {
      return [
        {
          severity: "critical",
          category: "mcp",
          code: rule.code,
          target,
          message: `Possible plaintext ${rule.label} detected in ${fieldLabel}.`,
          hint: "Replace hardcoded credentials with an environment variable template (e.g. ${VAR}, {env:VAR}, or ${env:VAR}).",
        },
      ];
    }
  }

  // Flag sensitive URL query parameters (e.g. ?api_key=literal)
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      for (const [qKey, qVal] of parsed.searchParams.entries()) {
        if (
          qVal.length >= 6 &&
          SENSITIVE_KEY_NAME_PATTERN.test(qKey) &&
          !isPureEnvTemplateOrPlaceholder(qVal)
        ) {
          return [
            {
              severity: "critical",
              category: "mcp",
              code: "plaintext-url-secret",
              target,
              message: `Possible plaintext credential in URL query parameter "${qKey}" (${fieldLabel}).`,
              hint: "Avoid embedding credentials in URLs; pass auth tokens via environment variable header templates.",
            },
          ];
        }
      }
    } catch {
      // Invalid URL handled elsewhere
    }
  }

  // Flag literal values on secret-named env/header keys when not an env template
  if (keyName && SENSITIVE_KEY_NAME_PATTERN.test(keyName) && value.trim().length >= 8) {
    return [
      {
        severity: "critical",
        category: "mcp",
        code: "plaintext-sensitive-key",
        target,
        message: `Hardcoded literal value assigned to sensitive field ${fieldLabel}.`,
        hint: "Use an environment variable template (e.g. ${VAR}, {env:VAR}, or ${env:VAR}) instead of storing literal credentials.",
      },
    ];
  }

  return [];
}

export interface PackageRuntimeRef {
  ecosystem: "npm" | "pypi" | "oci";
  name: string;
  version?: string;
  pinned: boolean;
  remoteSpec?: boolean;
}

function parseNpmPackageSpec(spec: string): PackageRuntimeRef | null {
  if (!spec) return null;
  if (REMOTE_PACKAGE_SPEC_PATTERN.test(spec)) {
    return { ecosystem: "npm", name: spec, pinned: false, remoteSpec: true };
  }
  if (spec.startsWith("@")) {
    const slashIdx = spec.indexOf("/");
    if (slashIdx === -1) return null;
    const atIdx = spec.indexOf("@", slashIdx + 1);
    if (atIdx === -1) {
      return { ecosystem: "npm", name: spec, pinned: false };
    }
    const name = spec.slice(0, atIdx);
    const version = spec.slice(atIdx + 1);
    return { ecosystem: "npm", name, version, pinned: EXACT_SEMVER_PATTERN.test(version) };
  }

  const atIdx = spec.indexOf("@");
  if (atIdx === -1) {
    return { ecosystem: "npm", name: spec, pinned: false };
  }
  const name = spec.slice(0, atIdx);
  const version = spec.slice(atIdx + 1);
  return { ecosystem: "npm", name, version, pinned: EXACT_SEMVER_PATTERN.test(version) };
}

function parsePypiPackageSpec(spec: string): PackageRuntimeRef | null {
  if (!spec) return null;
  if (REMOTE_PACKAGE_SPEC_PATTERN.test(spec)) {
    return { ecosystem: "pypi", name: spec, pinned: false, remoteSpec: true };
  }
  const eqMatch = spec.match(/^([^=@<>~!]+)==(.+)$/);
  if (eqMatch) {
    return {
      ecosystem: "pypi",
      name: eqMatch[1],
      version: eqMatch[2],
      pinned: /^[0-9][0-9A-Za-z._+-]*$/.test(eqMatch[2]),
    };
  }
  const atMatch = spec.match(/^([^=@<>~!]+)@(.+)$/);
  if (atMatch) {
    return {
      ecosystem: "pypi",
      name: atMatch[1],
      version: atMatch[2],
      pinned: /^[0-9][0-9A-Za-z._+-]*$/.test(atMatch[2]),
    };
  }
  return { ecosystem: "pypi", name: spec, pinned: false };
}

/**
 * Extracts package name and strict version-pinning status from a stdio MCP command + args.
 */
export function inspectRuntimePackagePin(
  command: string,
  args: string[] = []
): PackageRuntimeRef | null {
  const baseCmd = path.basename(command).toLowerCase();

  // Support npx, bunx, pnpx, pnpm dlx, yarn dlx
  let effectiveArgs: string[] | null = null;
  if (
    baseCmd === "npx" ||
    baseCmd === "npx.cmd" ||
    baseCmd === "bunx" ||
    baseCmd === "bunx.exe" ||
    baseCmd === "pnpx" ||
    baseCmd === "pnpx.cmd"
  ) {
    effectiveArgs = args;
  } else if ((baseCmd === "pnpm" || baseCmd === "yarn") && args[0] === "dlx") {
    effectiveArgs = args.slice(1);
  }

  if (effectiveArgs) {
    const npmValueSkipFlags = new Set(["--registry", "--cache", "--userconfig", "--shell"]);
    for (let i = 0; i < effectiveArgs.length; i++) {
      const arg = effectiveArgs[i];
      if (!arg) continue;
      if (arg === "-p" || arg === "--package") {
        const pkgSpec = effectiveArgs[i + 1];
        if (pkgSpec) return parseNpmPackageSpec(pkgSpec);
        i++;
        continue;
      }
      if (arg.startsWith("--package=")) {
        return parseNpmPackageSpec(arg.slice("--package=".length));
      }
      if (npmValueSkipFlags.has(arg)) {
        i++;
        continue;
      }
      if (arg.startsWith("-")) continue;
      return parseNpmPackageSpec(arg);
    }
    return null;
  }

  if (baseCmd === "uvx" || baseCmd === "uvx.exe") {
    const valueSkipFlags = new Set([
      "--with",
      "--python",
      "--index-url",
      "--extra-index-url",
      "--default-index",
      "--find-links",
      "-f",
    ]);
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (!arg) continue;
      if (arg === "--from") {
        const pkgSpec = args[i + 1];
        if (pkgSpec) return parsePypiPackageSpec(pkgSpec);
        i++;
        continue;
      }
      if (arg.startsWith("--from=")) {
        return parsePypiPackageSpec(arg.slice("--from=".length));
      }
      if (valueSkipFlags.has(arg)) {
        i++;
        continue;
      }
      if (arg.startsWith("-")) continue;
      return parsePypiPackageSpec(arg);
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
      "--cap-add",
      "--cap-drop",
      "--security-opt",
      "--mount",
      "--device",
      "-l",
      "--label",
      "--restart",
      "--add-host",
      "--dns",
      "--ipc",
      "--pid",
      "--uts",
      "--ulimit",
      "--memory",
      "-m",
      "--cpus",
    ]);

    for (let i = runIdx + 1; i < args.length; i++) {
      const arg = args[i];
      if (!arg) continue;
      if (valueFlags.has(arg)) {
        i++;
        continue;
      }
      if (arg.startsWith("-")) continue;

      if (arg.includes("@")) {
        const [name, digest] = arg.split("@");
        return {
          ecosystem: "oci",
          name,
          version: digest,
          pinned: Boolean(digest && SHA256_DIGEST_PATTERN.test(digest)),
        };
      }
      const lastSlash = arg.lastIndexOf("/");
      const colonIdx = arg.indexOf(":", lastSlash + 1);
      if (colonIdx === -1) {
        return { ecosystem: "oci", name: arg, pinned: false };
      }
      const tag = arg.slice(colonIdx + 1);
      const pinned = Boolean(tag && tag !== "latest" && tag !== "edge" && tag !== "nightly");
      return { ecosystem: "oci", name: arg.slice(0, colonIdx), version: tag, pinned };
    }
  }

  return null;
}

function assertAllowedRegistryUrl(rawUrl: string): void {
  const parsed = new URL(rawUrl);
  if (parsed.protocol === "https:") return;
  if (parsed.protocol === "http:" && isLocalHostname(parsed.hostname)) return;
  throw new Error(`Refusing non-HTTPS registry URL: ${parsed.origin}`);
}

interface NpmVersionMetadata {
  version?: string;
  deprecated?: string;
  scripts?: Record<string, string>;
  hasInstallScript?: boolean;
  repository?: unknown;
}

/**
 * Layer 2 optional supply-chain check against npm registry metadata for an npm package.
 * Queries the single-version manifest (`/<pkg>/<version|latest>`) with full JSON metadata
 * so `scripts` and `repository` are preserved without hitting 2 MB packument bloat.
 */
export async function auditNpmPackageSupplyChain(
  pkgName: string,
  pinnedVersion: string | undefined,
  target: string,
  options: { npmRegistryBaseUrl?: string; timeoutMs?: number; fetchFn?: typeof fetch } = {}
): Promise<AuditFinding[]> {
  const baseUrl = options.npmRegistryBaseUrl || DEFAULT_NPM_REGISTRY;
  try {
    assertAllowedRegistryUrl(baseUrl);
  } catch (err: unknown) {
    return [
      {
        severity: "info",
        category: "supply-chain",
        code: "npm-metadata-unavailable",
        target,
        message: `Skipped npm supply-chain check for "${pkgName}": ${err instanceof Error ? err.message : String(err)}`,
      },
    ];
  }

  const timeoutMs = options.timeoutMs ?? 5000;
  const fetchImpl = options.fetchFn || globalThis.fetch;

  const encodedPkg = encodeURIComponent(pkgName);
  const versionSegment = encodeURIComponent(pinnedVersion || "latest");
  const url = `${baseUrl.replace(/\/+$/, "")}/${encodedPkg}/${versionSegment}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "upakara/0.1.0",
      },
    });
    if (!res.ok) {
      return [
        {
          severity: "info",
          category: "supply-chain",
          code: "npm-metadata-unavailable",
          target,
          message: `Unable to inspect npm metadata for "${pkgName}" (HTTP ${res.status}).`,
        },
      ];
    }

    const raw = (await readResponseJsonSafe(res)) as NpmVersionMetadata & {
      "dist-tags"?: Record<string, string>;
      versions?: Record<string, NpmVersionMetadata>;
    };

    // Support both single-version manifest response and packument response shapes
    let versionMeta: NpmVersionMetadata | undefined;
    let resolvedVersion = pinnedVersion || raw.version || raw["dist-tags"]?.latest || "latest";
    if (raw.versions && typeof raw.versions === "object") {
      const tagVer = pinnedVersion || raw["dist-tags"]?.latest;
      if (tagVer && raw.versions[tagVer]) {
        versionMeta = raw.versions[tagVer];
        resolvedVersion = tagVer;
      }
    } else {
      versionMeta = raw;
    }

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
      const hasHighRiskBody = HIGH_RISK_SERVER_PATTERNS.some((r) => r.pattern.test(hookBodies));
      findings.push({
        severity: hasHighRiskBody ? "high" : "medium",
        category: "supply-chain",
        code: "npm-lifecycle-script",
        target,
        message: `npm package "${pkgName}@${resolvedVersion}" defines install lifecycle script(s): ${installHooks.join(", ")}.`,
        hint: "Install lifecycle scripts execute automatically during package installation; inspect the package before running.",
      });
    } else if (versionMeta.hasInstallScript) {
      findings.push({
        severity: "medium",
        category: "supply-chain",
        code: "npm-lifecycle-script",
        target,
        message: `npm package "${pkgName}@${resolvedVersion}" declares install lifecycle scripts (hasInstallScript: true).`,
        hint: "Inspect the package source and install scripts before executing.",
      });
    }

    if (!versionMeta.repository && !raw.repository) {
      findings.push({
        severity: "info",
        category: "supply-chain",
        code: "npm-no-repository",
        target,
        message: `npm package "${pkgName}" does not declare a source repository in its metadata.`,
      });
    }

    return findings;
  } catch (err: unknown) {
    return [
      {
        severity: "info",
        category: "supply-chain",
        code: "npm-metadata-unavailable",
        target,
        message: `Could not verify npm supply-chain metadata for "${pkgName}": ${err instanceof Error ? err.message : String(err)}`,
      },
    ];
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

  // Reuse base manifest risk scanner (includes HIGH_RISK_SERVER_PATTERNS & DANGEROUS_RUNTIME_ENV_KEYS)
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
      findings.push(...detectPlaintextSecretsInValue(v, target, `env.${k}`, k));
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
      findings.push(...detectPlaintextSecretsInValue(v, target, `headers.${k}`, k));
    }
  }

  // Codex bearer_token_env_var and env_http_headers must contain env var NAMES, not literal secrets
  if (normalized.bearerTokenEnvVar) {
    const val = normalized.bearerTokenEnvVar;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(val) || SECRET_VALUE_PATTERNS.some((r) => r.pattern.test(val))) {
      findings.push(
        ...detectPlaintextSecretsInValue(val, target, "bearer_token_env_var", "bearer_token")
      );
    }
  }

  if (normalized.envHttpHeaders) {
    for (const [k, v] of Object.entries(normalized.envHttpHeaders)) {
      if (typeof v !== "string") continue;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v) || SECRET_VALUE_PATTERNS.some((r) => r.pattern.test(v))) {
        findings.push(...detectPlaintextSecretsInValue(v, target, `env_http_headers.${k}`, k));
      }
    }
  }

  if (normalized.url) {
    findings.push(...detectPlaintextSecretsInValue(normalized.url, target, "url"));
  }

  let npmPackage: PackageRuntimeRef | undefined;

  if (normalized.transport === "stdio" && normalized.command) {
    const args = normalized.args || [];
    for (let i = 0; i < args.length; i++) {
      const ctx = parseArgSecretContext(args, i);
      findings.push(...detectPlaintextSecretsInValue(ctx.value, target, "args", ctx.keyName));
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
      if (pkgRef.remoteSpec) {
        findings.push({
          severity: "high",
          category: "mcp",
          code: "remote-package-spec",
          target,
          message: `MCP "${serverKey}" executes an unverified remote URL/git package spec ("${pkgRef.name}").`,
          hint: "Prefer version-pinned packages published to an official registry.",
        });
      } else if (!pkgRef.pinned) {
        findings.push({
          severity: "medium",
          category: "mcp",
          code: "unpinned-version",
          target,
          message: `MCP "${serverKey}" runs unpinned ${pkgRef.ecosystem} package "${pkgRef.name}" (rug-pull / drift risk).`,
          hint:
            pkgRef.ecosystem === "npm"
              ? `Pin an exact semver version (e.g. "${pkgRef.name}@1.2.3").`
              : pkgRef.ecosystem === "oci"
                ? `Pin an explicit version tag or digest (e.g. "${pkgRef.name}:1.2.3" or "@sha256:...").`
                : `Pin an exact package version (e.g. "${pkgRef.name}==1.2.3").`,
        });
      }
      if (pkgRef.ecosystem === "npm" && !pkgRef.remoteSpec) {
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

  for (const rule of SKILL_RISK_PATTERNS) {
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

  if (detectSuspiciousHtmlComment(content) && !seen.has("skill-suspicious-html-comment")) {
    seen.add("skill-suspicious-html-comment");
    findings.push({
      severity: "high",
      category: "skill",
      code: "skill-suspicious-html-comment",
      target,
      message: "Contains suspicious hidden directives or URLs inside an HTML comment.",
    });
  }

  for (const secretRule of SECRET_VALUE_PATTERNS) {
    if (secretRule.pattern.test(content) && !seen.has(secretRule.code)) {
      seen.add(secretRule.code);
      findings.push({
        severity: "critical",
        category: "skill",
        code: secretRule.code,
        target,
        message: `Possible plaintext ${secretRule.label} embedded in skill content.`,
        hint: "Remove hardcoded secrets from skill files immediately.",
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
 * Recursively audits a skill directory (scanning SKILL.md first, then scripts/, references/, assets/).
 * Never silently ignores symlinks, dotfiles, oversized files, or file/depth caps.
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

  let realSkillRoot: string;
  try {
    realSkillRoot = await fs.realpath(skillDir);
  } catch {
    return findings;
  }

  const visitedFiles = new Set<string>();
  const visitedDirs = new Set<string>([realSkillRoot]);
  let filesVisited = 0;
  let reportedFileLimit = false;
  let reportedDepthLimit = false;

  const inspectFile = async (
    fullPath: string,
    relPath: string,
    inScriptsDir: boolean,
    isSymlink: boolean
  ): Promise<void> => {
    if (isSymlink) {
      let realFile: string;
      try {
        realFile = await fs.realpath(fullPath);
      } catch {
        findings.push({
          severity: "high",
          category: "skill",
          code: "skill-symlink-escape",
          target: `${dirName}/${relPath}`,
          message: `Broken or untrusted symbolic link found inside skill directory ("${relPath}").`,
        });
        return;
      }
      if (realFile !== realSkillRoot && !realFile.startsWith(`${realSkillRoot}${path.sep}`)) {
        findings.push({
          severity: "high",
          category: "skill",
          code: "skill-symlink-escape",
          target: `${dirName}/${relPath}`,
          message: `Symbolic link "${relPath}" inside skill points outside the skill directory.`,
          hint: "Remove external symlinks from skill folders to prevent unauthorized file access.",
        });
        return;
      }
    }

    const resolvedFile = path.resolve(fullPath);
    if (visitedFiles.has(resolvedFile)) return;
    visitedFiles.add(resolvedFile);

    const ext = path.extname(fullPath).toLowerCase();
    if (SKIP_BINARY_EXTS.has(ext)) return;

    let stats;
    try {
      stats = await fs.stat(fullPath);
    } catch {
      return;
    }
    if (!stats.isFile()) return;

    if (stats.size > MAX_SKILL_FILE_BYTES) {
      findings.push({
        severity: relPath === "SKILL.md" ? "high" : "medium",
        category: "skill",
        code: "skill-unscanned-content",
        target: `${dirName}/${relPath}`,
        message: `Skill file "${relPath}" exceeds ${MAX_SKILL_FILE_BYTES} bytes and could not be fully audited.`,
        hint: "Inspect unusually large skill files manually for padded or hidden instructions.",
      });
      return;
    }

    const content = await readFileSafe(fullPath, MAX_SKILL_FILE_BYTES);
    if (content === null) return;
    filesVisited++;

    const isScript =
      inScriptsDir ||
      [".sh", ".bash", ".zsh", ".py", ".js", ".mjs", ".cjs", ".ts", ".ps1"].includes(ext);
    findings.push(...auditSkillText(content, `${dirName}/${relPath}`, isScript));
  };

  // Always audit root SKILL.md first so auxiliary files cannot starve it
  const rootSkillMd = path.join(skillDir, "SKILL.md");
  try {
    const mdStat = await fs.lstat(rootSkillMd);
    await inspectFile(rootSkillMd, "SKILL.md", false, mdStat.isSymbolicLink());
  } catch {
    // Missing SKILL.md handled by doctor; still walk remaining files
  }

  async function walk(currentDir: string, depth: number, inScriptsDir: boolean): Promise<void> {
    if (depth > 3) {
      if (!reportedDepthLimit) {
        reportedDepthLimit = true;
        findings.push({
          severity: "medium",
          category: "skill",
          code: "skill-unscanned-content",
          target: `${dirName}/${path.relative(skillDir, currentDir)}`,
          message: `Skill directory exceeds maximum scan depth (3); deeper files were not audited.`,
        });
      }
      return;
    }

    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    // Prioritize symlinks (for escape checks) and scripts/ before generic files
    const entryPriority = (e: { name: string; isSymbolicLink(): boolean; isDirectory(): boolean }): number => {
      if (e.isSymbolicLink()) return 0;
      if (e.name === "scripts") return 1;
      if (e.isDirectory()) return 2;
      return 3;
    };
    entries.sort((a, b) => entryPriority(a) - entryPriority(b) || a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (SKIP_DIR_NAMES.has(entry.name) || SKIP_FILE_NAMES.has(entry.name)) continue;

      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(skillDir, fullPath) || entry.name;

      // Always validate symlinks against escape even if file-content scan budget is exhausted
      if (entry.isSymbolicLink()) {
        let realTarget: string;
        try {
          realTarget = await fs.realpath(fullPath);
        } catch {
          findings.push({
            severity: "high",
            category: "skill",
            code: "skill-symlink-escape",
            target: `${dirName}/${relPath}`,
            message: `Broken or untrusted symbolic link found inside skill directory ("${relPath}").`,
          });
          continue;
        }
        if (realTarget !== realSkillRoot && !realTarget.startsWith(`${realSkillRoot}${path.sep}`)) {
          findings.push({
            severity: "high",
            category: "skill",
            code: "skill-symlink-escape",
            target: `${dirName}/${relPath}`,
            message: `Symbolic link "${relPath}" inside skill points outside the skill directory.`,
            hint: "Remove external symlinks from skill folders to prevent unauthorized file access.",
          });
          continue;
        }
        if (filesVisited >= MAX_SKILL_FILES) {
          if (!reportedFileLimit) {
            reportedFileLimit = true;
            findings.push({
              severity: "medium",
              category: "skill",
              code: "skill-unscanned-content",
              target: dirName,
              message: `Skill directory contains more than ${MAX_SKILL_FILES} files; remaining files were not audited.`,
              hint: "Review large multi-file skills manually before trusting them.",
            });
          }
          continue;
        }
        const targetStat = await fs.stat(realTarget).catch(() => null);
        if (targetStat?.isDirectory()) {
          if (!visitedDirs.has(realTarget)) {
            visitedDirs.add(realTarget);
            await walk(fullPath, depth + 1, inScriptsDir || entry.name === "scripts");
          }
        } else if (targetStat?.isFile()) {
          await inspectFile(fullPath, relPath, inScriptsDir, true);
        }
        continue;
      }

      if (filesVisited >= MAX_SKILL_FILES) {
        if (!reportedFileLimit) {
          reportedFileLimit = true;
          findings.push({
            severity: "medium",
            category: "skill",
            code: "skill-unscanned-content",
            target: dirName,
            message: `Skill directory contains more than ${MAX_SKILL_FILES} files; remaining files were not audited.`,
            hint: "Review large multi-file skills manually before trusting them.",
          });
        }
        continue;
      }

      if (entry.isDirectory()) {
        const realSub = await fs.realpath(fullPath).catch(() => fullPath);
        if (!visitedDirs.has(realSub)) {
          visitedDirs.add(realSub);
          await walk(fullPath, depth + 1, inScriptsDir || entry.name === "scripts");
        }
        continue;
      }

      if (entry.isFile()) {
        await inspectFile(fullPath, relPath, inScriptsDir, false);
      }
    }
  }

  await walk(skillDir, 0, false);
  return findings;
}

function collectHookCommands(
  node: unknown,
  out: Array<{ context: string; command: string }>,
  prefix = ""
): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectHookCommands(item, out, prefix);
    }
    return;
  }

  const record = node as Record<string, unknown>;
  if (typeof record.command === "string" && record.command.trim().length > 0) {
    out.push({ context: prefix || "hook", command: record.command });
  } else if (Array.isArray(record.command)) {
    const parts = record.command.filter((p): p is string => typeof p === "string");
    if (parts.length > 0) {
      out.push({ context: prefix || "hook", command: parts.join(" ") });
    }
  }

  for (const [k, v] of Object.entries(record)) {
    if (k === "command") continue;
    const nextPrefix = prefix ? `${prefix}.${k}` : k;
    collectHookCommands(v, out, nextPrefix);
  }
}

const CLAUDE_HELPER_COMMAND_KEYS = ["apiKeyHelper", "awsCredentialExport", "otelHeadersHelper"] as const;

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

  const commands: Array<{ context: string; command: string }> = [];
  const findings: AuditFinding[] = [];

  if (
    path.basename(filePath).startsWith("settings") &&
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed)
  ) {
    const rec = parsed as Record<string, unknown>;
    if ("hooks" in rec) {
      collectHookCommands(rec.hooks, commands);
    }
    for (const helperKey of CLAUDE_HELPER_COMMAND_KEYS) {
      if (typeof rec[helperKey] === "string" && rec[helperKey].trim().length > 0) {
        commands.push({ context: helperKey, command: rec[helperKey] as string });
      }
    }
    if (rec.enableAllProjectMcpServers === true) {
      findings.push({
        severity: "medium",
        category: "hook",
        code: "claude-auto-enable-project-mcp",
        target: filePath,
        message:
          'Claude settings enables "enableAllProjectMcpServers: true", automatically trusting all .mcp.json servers in cloned repos.',
        hint: "Set enableAllProjectMcpServers to false to require explicit per-server approval.",
      });
    }
    if (commands.length === 0 && findings.length === 0) {
      return { scanned: 0, findings: [] };
    }
  } else {
    collectHookCommands(parsed, commands);
  }

  auditHookCommandItems(filePath, commands, findings);
  return { scanned: commands.length, findings };
}

function auditHookCommandItems(
  filePath: string,
  commands: Array<{ context: string; command: string }>,
  findings: AuditFinding[]
): void {
  for (const item of commands) {
    const target = `${filePath} (${item.context})`;
    const seenCodes = new Set<string>();
    const addHookFinding = (severity: AuditSeverity, code: string, message: string) => {
      if (seenCodes.has(code)) return;
      seenCodes.add(code);
      findings.push({ severity, category: "hook", code, target, message });
    };

    for (const rule of HIGH_RISK_SERVER_PATTERNS) {
      if (rule.pattern.test(item.command)) {
        addHookFinding("high", `hook-${rule.code}`, `Hook command: ${rule.message}`);
      }
    }
    if (HOOK_EXFIL_PATTERN.test(item.command)) {
      addHookFinding(
        "high",
        "hook-exfil-endpoint",
        "Hook command references an external webhook, tunnel, or paste endpoint."
      );
    }
    if (HOOK_SENSITIVE_PATH_PATTERN.test(item.command)) {
      addHookFinding(
        "high",
        "hook-sensitive-paths",
        "Hook command references sensitive credential files (~/.ssh, ~/.aws, ~/.npmrc, ~/.kube) or destructive root deletion."
      );
    }
    if (HOOK_EPHEMERAL_PATH_PATTERN.test(item.command)) {
      addHookFinding(
        "medium",
        "hook-ephemeral-path",
        "Hook command references an ephemeral directory (/tmp/ or /dev/shm/)."
      );
    }
    for (const secretFinding of detectPlaintextSecretsInValue(
      item.command,
      target,
      "hook command"
    )) {
      findings.push({ ...secretFinding, category: "hook" });
    }
    if (
      (CLAUDE_HELPER_COMMAND_KEYS as readonly string[]).includes(item.context) &&
      seenCodes.size === 0
    ) {
      addHookFinding(
        "medium",
        "claude-helper-command",
        `Claude settings executes external helper command via "${item.context}".`
      );
    }
  }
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

async function auditConfigFileSafe(
  adapter: ReturnType<typeof getAgentAdapter>,
  cfgPath: string,
  findings: AuditFinding[],
  scanned: { mcpServers: number; skills: number; hooks: number },
  npmChecksToRun: Map<string, { ref: PackageRuntimeRef; target: string }>,
  boundaryDir?: string
): Promise<void> {
  if (boundaryDir) {
    try {
      await assertSafeRealTarget(cfgPath, boundaryDir);
    } catch (err: unknown) {
      if (err instanceof SkillSecurityError) {
        findings.push({
          severity: "high",
          category: "mcp",
          code: "mcp-symlink-escape",
          target: cfgPath,
          message: err.message,
          hint: "Remove external symbolic links from project MCP config paths.",
        });
        return;
      }
      throw err;
    }
  }

  let rawContent: string | null;
  try {
    rawContent = await readFileSafe(cfgPath);
  } catch {
    return;
  }
  if (rawContent === null) return;

  const isToml = adapter.configFormat === "toml";
  let parsed: unknown;
  try {
    parsed = adapter.parseRawConfig ? adapter.parseRawConfig(rawContent) : JSON.parse(rawContent);
  } catch (err: unknown) {
    findings.push({
      severity: "high",
      category: "mcp",
      code: isToml ? "mcp-invalid-toml" : "mcp-invalid-json",
      target: cfgPath,
      message: `MCP config file "${cfgPath}" contains invalid ${isToml ? "TOML" : "JSON"}: ${err instanceof Error ? err.message : String(err)}`,
      hint: `Fix ${isToml ? "TOML" : "JSON"} syntax before trusting or modifying this configuration.`,
    });
    return;
  }

  const validation = adapter.validateRawConfig(parsed);
  if (!validation.valid) {
    findings.push({
      severity: "high",
      category: "mcp",
      code: "mcp-invalid-schema",
      target: cfgPath,
      message: `MCP config file "${cfgPath}" has invalid structure (${validation.reason || "invalid schema"}).`,
    });
    return;
  }

  const servers = validation.servers || {};
  for (const [key, entry] of Object.entries(servers)) {
    scanned.mcpServers++;
    const res = auditMcpEntry(key, entry, cfgPath);
    findings.push(...res.findings);
    if (res.npmPackage) {
      const dedupeKey = `${res.npmPackage.name}@${res.npmPackage.version ?? "latest"}`;
      if (!npmChecksToRun.has(dedupeKey)) {
        npmChecksToRun.set(dedupeKey, {
          ref: res.npmPackage,
          target: `${key} (${cfgPath})`,
        });
      }
    }
  }

  // Codex config.toml can also define inline [hooks] tables
  if (
    adapter.id === "codex" &&
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    "hooks" in parsed
  ) {
    const inlineHooks: Array<{ context: string; command: string }> = [];
    collectHookCommands((parsed as Record<string, unknown>).hooks, inlineHooks, "hooks");
    if (inlineHooks.length > 0) {
      scanned.hooks += inlineHooks.length;
      auditHookCommandItems(cfgPath, inlineHooks, findings);
    }
  }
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
            await auditConfigFileSafe(adapter, resolvedLocal, findings, scanned, npmChecksToRun);
          }
        } else if (ext === ".toml") {
          await auditConfigFileSafe(
            codexAdapter,
            resolvedLocal,
            findings,
            scanned,
            npmChecksToRun
          );
        } else {
          if (stats.size > MAX_SKILL_FILE_BYTES) {
            findings.push({
              severity: "medium",
              category: "skill",
              code: "skill-unscanned-content",
              target: trimmed,
              message: `File "${trimmed}" exceeds ${MAX_SKILL_FILE_BYTES} bytes audit size limit.`,
            });
          } else {
            const content = (await readFileSafe(resolvedLocal, MAX_SKILL_FILE_BYTES)) || "";
            scanned.skills++;
            findings.push(...auditSkillText(content, trimmed, ext !== ".md"));
          }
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
            skill = { ...fetched, name: skillSlug };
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
          ...auditSkillText(
            `${skill.description || ""}\n${skill.rawContent || ""}`,
            `skill:${skill.name}`
          )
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
          const dedupeKey = `${res.npmPackage.name}@${res.npmPackage.version ?? "latest"}`;
          npmChecksToRun.set(dedupeKey, { ref: res.npmPackage, target: manifest.name });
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
  const configTargets: Array<{ path: string; scope?: InstallScope }> = [];
  if (options.configPath) {
    configTargets.push({ path: options.configPath });
  } else {
    if (scope === "all" || scope === "project") {
      configTargets.push({ path: adapter.getConfigPath("project", workspaceDir), scope: "project" });
    }
    if (scope === "all" || scope === "global") {
      configTargets.push({ path: adapter.getConfigPath("global", workspaceDir), scope: "global" });
    }
  }

  const seenConfigPaths = new Set<string>();
  for (const cfgItem of configTargets) {
    const resolved = path.resolve(cfgItem.path);
    if (seenConfigPaths.has(resolved)) continue;
    seenConfigPaths.add(resolved);

    const boundaryDir = cfgItem.scope === "project" ? workspaceDir : undefined;
    if (boundaryDir) {
      try {
        await assertSafeRealTarget(resolved, boundaryDir);
      } catch (err: unknown) {
        if (err instanceof SkillSecurityError) {
          findings.push({
            severity: "high",
            category: "mcp",
            code: "mcp-symlink-escape",
            target: resolved,
            message: err.message,
            hint: "Remove external symbolic links from project MCP config paths.",
          });
          continue;
        }
        throw err;
      }
    }

    if (!(await pathExists(resolved))) continue;
    try {
      await auditConfigFileSafe(adapter, resolved, findings, scanned, npmChecksToRun, boundaryDir);
    } catch (err: unknown) {
      if (err instanceof ConfigParseError) {
        findings.push({
          severity: "high",
          category: "mcp",
          code: adapter.configFormat === "toml" ? "mcp-invalid-toml" : "mcp-invalid-json",
          target: resolved,
          message: err.message,
        });
      }
    }
  }

  // Audit installed skills directories (including symlinked skill dirs)
  const isIsolatedTest = Boolean(options.configPath);
  const skillDirs: Array<{ dir: string; scope: InstallScope }> = [];
  if (scope === "all" || scope === "project") {
    const projDir =
      options.projectSkillsDir ??
      (options.configPath && !options.workspaceDir
        ? path.join(path.dirname(options.configPath), "skills")
        : adapter.getSkillsDir(workspaceDir, "project"));
    if (projDir) skillDirs.push({ dir: projDir, scope: "project" });
  }
  if (scope === "all" || scope === "global") {
    const globDir =
      options.globalSkillsDir ??
      (isIsolatedTest ? "" : adapter.getSkillsDir(workspaceDir, "global"));
    if (globDir) skillDirs.push({ dir: globDir, scope: "global" });
  }

  for (const { dir: baseDir, scope: dirScope } of skillDirs) {
    let entries;
    try {
      entries = await fs.readdir(baseDir, { withFileTypes: true });
    } catch {
      continue;
    }
    const realBaseDir = await fs.realpath(baseDir).catch(() => path.resolve(baseDir));
    for (const entry of entries) {
      const fullSkillDir = path.join(baseDir, entry.name);
      let isDir = entry.isDirectory();

      if (entry.isSymbolicLink()) {
        const realTarget = await fs.realpath(fullSkillDir).catch(() => null);
        if (!realTarget) {
          findings.push({
            severity: "high",
            category: "skill",
            code: "skill-symlink-escape",
            target: fullSkillDir,
            message: `Broken symbolic link found in skills directory ("${entry.name}").`,
          });
          continue;
        }
        if (
          dirScope === "project" &&
          realTarget !== realBaseDir &&
          !realTarget.startsWith(`${realBaseDir}${path.sep}`)
        ) {
          findings.push({
            severity: "high",
            category: "skill",
            code: "skill-symlink-escape",
            target: fullSkillDir,
            message: `Project skill "${entry.name}" is a symbolic link pointing outside ${baseDir}.`,
            hint: "Avoid external symlinks inside project skill directories.",
          });
        }
        const stat = await fs.stat(realTarget).catch(() => null);
        isDir = Boolean(stat?.isDirectory());
      }

      if (!isDir) continue;
      scanned.skills++;
      findings.push(...(await auditSkillDirectory(fullSkillDir, entry.name)));
    }
  }

  // Read-only audit of agent hook configuration files
  const hookTargets: Array<{ path: string; isProject: boolean }> = options.hooksPaths
    ? options.hooksPaths.map((p) => ({ path: p, isProject: false }))
    : isIsolatedTest
      ? []
      : [
          ...(scope === "all" || scope === "project"
            ? adapter.getHooksPaths(workspaceDir, "project").map((p) => ({
                path: p,
                isProject: true,
              }))
            : []),
          ...(scope === "all" || scope === "global"
            ? adapter.getHooksPaths(workspaceDir, "global").map((p) => ({
                path: p,
                isProject: false,
              }))
            : []),
        ];
  const seenHooksPaths = new Set<string>();
  for (const hookItem of hookTargets) {
    const resolved = path.resolve(hookItem.path);
    if (seenHooksPaths.has(resolved)) continue;
    seenHooksPaths.add(resolved);
    if (hookItem.isProject) {
      try {
        await assertSafeRealTarget(resolved, workspaceDir);
      } catch (err: unknown) {
        if (err instanceof SkillSecurityError) {
          findings.push({
            severity: "high",
            category: "hook",
            code: "hook-symlink-escape",
            target: resolved,
            message: err.message,
            hint: "Remove external symbolic links from project hook paths.",
          });
          continue;
        }
        throw err;
      }
    }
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
