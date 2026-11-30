import pc from "picocolors";
import { redactSecretValue } from "../core/install/security.js";
import type { SkillManifest } from "../core/skills/types.js";
import type { ServerManifest } from "../core/types.js";

export function formatServerListItem(manifest: ServerManifest): string {
  const name = pc.bold(pc.cyan(manifest.name));
  const version = pc.dim(`v${manifest.version}`);
  const tag = pc.green("[mcp]");
  const desc = pc.dim(manifest.description || "No description provided.");
  return `  ${name} ${version} ${tag}\n    ${desc}`;
}

export function formatServerDetails(manifest: ServerManifest): string {
  const lines: string[] = [];
  lines.push(`${pc.bold(pc.cyan(manifest.name))} ${pc.dim(`v${manifest.version}`)}`);
  if (manifest.title && manifest.title !== manifest.name) {
    lines.push(pc.bold(manifest.title));
  }
  lines.push("");
  lines.push(pc.white(manifest.description || "No description provided."));
  lines.push("");

  // Metadata
  lines.push(pc.bold("Metadata:"));
  if (manifest.repository?.url) {
    lines.push(`  ${pc.dim("Repository:")} ${manifest.repository.url}`);
  }
  if (manifest.websiteUrl) {
    lines.push(`  ${pc.dim("Website:")}    ${manifest.websiteUrl}`);
  }

  // Packages
  if (manifest.packages && manifest.packages.length > 0) {
    lines.push("");
    lines.push(pc.bold("Packages:"));
    for (const pkg of manifest.packages) {
      const type = pkg.registryType ? `(${pkg.registryType})` : "";
      lines.push(`  • ${pc.green(pkg.identifier)} ${type}`);
      if (pkg.transport?.type) {
        lines.push(`    Transport: ${pkg.transport.type}`);
      }
      if (pkg.runtimeHint) {
        lines.push(`    Runtime:   ${pkg.runtimeHint}`);
      }
      const allArgs = [...(pkg.runtimeArguments || []), ...(pkg.packageArguments || [])];
      if (allArgs.length > 0) {
        const formattedArgs = allArgs.map((a) =>
          typeof a === "string" ? a : a.value || `<${a.valueHint || a.name || a.type || "arg"}>`
        );
        lines.push(`    Args:      ${formattedArgs.join(" ")}`);
      }
      if (pkg.environmentVariables && pkg.environmentVariables.length > 0) {
        lines.push(`    Environment Variables:`);
        for (const env of pkg.environmentVariables) {
          const req = env.isRequired ? pc.red(" [required]") : "";
          const secret = env.isSecret ? pc.yellow(" [secret]") : "";
          const desc = env.description ? ` - ${env.description}` : "";
          lines.push(`      - ${pc.bold(env.name)}${req}${secret}${desc}`);
        }
      }
    }
  }

  // Remotes
  if (manifest.remotes && manifest.remotes.length > 0) {
    lines.push("");
    lines.push(pc.bold("Remotes:"));
    for (const remote of manifest.remotes) {
      lines.push(`  • ${pc.cyan(remote.url)} (${remote.type})`);
      if (remote.headers) {
        if (Array.isArray(remote.headers)) {
          for (const h of remote.headers) {
            const req = h.isRequired ? pc.red(" [required]") : "";
            const secret = h.isSecret ? pc.yellow(" [secret]") : "";
            const desc = h.description ? ` - ${h.description}` : "";
            lines.push(`    Header: ${pc.bold(h.name)}${req}${secret}${desc}`);
          }
        } else {
          for (const [k, v] of Object.entries(remote.headers)) {
            lines.push(`    Header: ${k}=${redactSecretValue(v, k)}`);
          }
        }
      }
    }
  }

  return lines.join("\n");
}

export function formatSkillDetails(skill: SkillManifest): string {
  const lines: string[] = [];
  const versionText = skill.version ? ` ${pc.dim(`v${skill.version}`)}` : "";
  lines.push(`${pc.bold(pc.cyan(skill.name))} ${pc.magenta("[skill]")}${versionText}`);
  lines.push("");
  lines.push(pc.white(skill.description || "No description provided."));
  lines.push("");

  lines.push(pc.bold("Metadata:"));
  if (skill.author) {
    lines.push(`  ${pc.dim("Author:")}     @${skill.author}`);
  }
  if (skill.repository) {
    lines.push(`  ${pc.dim("Repository:")} ${skill.repository}`);
  }
  if (skill.sourceUrl) {
    lines.push(`  ${pc.dim("Source URL:")} ${skill.sourceUrl}`);
  }

  if (skill.rawContent) {
    const lineCount = skill.rawContent.split(/\r?\n/).length;
    lines.push(`  ${pc.dim("Content:")}    SKILL.md (${lineCount} lines)`);
  }

  return lines.join("\n");
}
