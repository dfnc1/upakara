<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/logo-light.svg">
    <img src="assets/logo-light.svg" alt="Upakara (upk)" width="141" height="46">
  </picture>
</p>

<p align="center">
  <strong>Upakara</strong> &middot; <em>Prepare everything needed before the work begins.</em>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/upakara"><img src="https://img.shields.io/npm/v/upakara.svg?style=flat-square&color=444444&labelColor=111111" alt="npm version"></a>
  <a href="https://github.com/dfnc1/upakara/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/dfnc1/upakara/ci.yml?branch=main&style=flat-square&label=CI&labelColor=111111" alt="CI status"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D20-444444?style=flat-square&labelColor=111111" alt="Node.js >= 20"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-444444?style=flat-square&labelColor=111111" alt="MIT License"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> &middot;
  <a href="#supported-agents">Agents</a> &middot;
  <a href="#commands">Commands</a> &middot;
  <a href="#security-audit">Audit</a> &middot;
  <a href="#mcp-server">MCP Server</a> &middot;
  <a href="#safety-guarantees">Safety</a>
</p>

<br>

Upakara is a CLI and read-only MCP server that inspects your repository, audits Model Context Protocol (MCP) servers and agent skills (`SKILL.md`), and installs them into your AI coding agent after explicit confirmation.

Each coding agent stores MCP servers and skills in different paths, formats, and secret syntaxes (`mcp_config.json`, `opencode.json`, `.mcp.json`, `.cursor/mcp.json`, `.codex/config.toml`). Installing everything globally adds tool noise to unrelated repositories, and third-party skills or MCP manifests can hide prompt injections, plaintext credentials, or unpinned packages. Upakara handles discovery, security auditing, and project-scoped installation from one command line.

---

## Quick Start

Install globally (Node 20+) to run `upakara` or the short alias `upk` from any repository:

```bash
npm install -g upakara
upk --help
```

Or run once without a global install using `npx`:

```bash
npx upakara scan
```

> Use `npx upakara`, not `npx upk`. On npm, `upk` is an unrelated package; the `upk` binary alias is only available after installing `upakara` globally.

Common commands on a repository:

```bash
# Detect matching MCP servers and agent skills for this repo
upk scan

# Audit your current agent config, installed skills, and hooks
upk audit --agent claude

# Preview and install into a project-scoped config (asks y/N before writing)
upk install io.github.contextflo/postgres-mcp --agent claude --scope project --dry-run
```

---

## Example Output

### Scanning a repository (`upk scan`)

Upakara evaluates 14 deterministic file and dependency rules locally without sending your code to an LLM, then marks tools already configured in your agent.

```text
Scanning workspace: /home/user/my-app

Detected 3 project signals (2 MCP, 1 Skill):

● Recommended MCP Servers (2)

  ● Postgres MCP [mcp] (io.github.contextflo/postgres-mcp)
    Matched:     package.json
    Reason:      Found "pg" dependency in package.json
    Description: Read-only SQL query & schema inspection.

  ● Docker MCP [mcp] (io.github.alisaitteke/docker-mcp)
    Matched:     Dockerfile
    Reason:      Found Dockerfile in workspace root
    Description: Container and volume lifecycle inspection.

● Recommended Agent Skills (1)

  ● Database Architect [skill] (skill:database-architect)
    Matched:     package.json
    Reason:      Found "pg" dependency in package.json
    Description: Database schema design, query optimization, and migration best practices.
```

### Auditing an existing setup (`upk audit`)

```text
Upakara Security Audit (agy)
Scanned: 3 MCP server(s), 7 skill(s), 0 hook(s) [offline]

  [medium] [mcp] MCP "postgres-mcp" runs unpinned npm package "@contextflo/postgres-mcp" (rug-pull / drift risk).
      Target: postgres-mcp (/home/user/.gemini/config/mcp_config.json)
      Hint:   Pin an exact semver version (e.g. "@contextflo/postgres-mcp@1.2.3").

Summary: 0 critical, 0 high, 1 medium, 0 info
```

`upk audit` exits with status `1` when it finds any `critical` or `high` issue, so you can gate local scripts or CI checks on it.

---

## Supported Agents

Pass `--agent <name>` (or `-a`) to target any supported agent, and `--scope project` or `--scope global` (or `-s`) to choose where files go. Using `--scope project` keeps repository tools isolated from the rest of your machine.

| Agent | `--agent` | Project MCP Config (`--scope project`) | Global MCP Config (`--scope global`) | Skills Dir (Project / Global) | Secret Reference Syntax |
|---|---|---|---|---|---|
| **Google Antigravity CLI** | `agy` *(default)* | `.agents/plugins/upakara/mcp_config.json` *(auto-creates `plugin.json`)* | `~/.gemini/config/mcp_config.json` | `.agents/skills/` / `~/.gemini/config/skills/` | `${VAR}` |
| **OpenCode** | `opencode` | `opencode.json` (`mcp.servers`) | `~/.config/opencode/opencode.json` | `.opencode/skills/` / `~/.config/opencode/skills/` | `{env:VAR}` |
| **Claude Code** | `claude` | `.mcp.json` (`mcpServers`) | `~/.claude.json` | `.claude/skills/` / `~/.claude/skills/` | `${VAR}` |
| **Cursor** | `cursor` | `.cursor/mcp.json` (`mcpServers`) | `~/.cursor/mcp.json` | `.cursor/skills/` / `~/.cursor/skills/` | `${env:VAR}` |
| **OpenAI Codex CLI** | `codex` | `.codex/config.toml` (`[mcp_servers]`) | `~/.codex/config.toml` (`$CODEX_HOME`) | `.agents/skills/` / `~/.codex/skills/` | `env_vars`, `bearer_token_env_var`, `env_http_headers` |

Aliases `antigravity`, `claude-code`, `codex-cli`, and `openai-codex` are also accepted.

---

## Commands

| Command | Alias | Purpose |
|---|---|---|
| `upakara scan [dir]` | | Detect project stack signals and recommend matching MCP servers and skills |
| `upakara search <query>` | | Search the official MCP Registry and Agent Skills (`SKILL.md`) |
| `upakara info <name>` | | Inspect manifest metadata, runtime command, env variables, and security findings |
| `upakara new` | | Show MCP servers published since your previous cache sync |
| `upakara install <name>` | | Preview diff and security warnings, confirm `y/N`, back up existing files, and install |
| `upakara uninstall <name>` | `remove` | Preview removal diff, back up existing files, confirm `y/N`, and remove |
| `upakara list` | `ls` | List installed MCP servers (redacted), shell env status, and skills |
| `upakara doctor` | | Validate JSON/TOML configs, `PATH` executables, placeholders, env vars, skills, and cache |
| `upakara audit [target]` | | Run deterministic security checks on MCP configs, skills, scripts, hooks, and npm packages |
| `upakara serve` | | Run Upakara as a read-only stdio MCP server for AI agents |

<details>
<summary>Show full command examples</summary>

#### Discovery and onboarding

```bash
# Scan current repo and interactively pick MCP servers + skills to install
upk scan --interactive --agent agy --scope project
upk scan -i --agent codex --scope project --dry-run

# Search the official MCP Registry and Agent Skills (falls back to cache offline)
upk search postgres
upk search security --type skill
upk search postgres --type mcp --all

# Inspect an MCP server or skill before installing
upk info io.github.contextflo/postgres-mcp
upk info skill:database-architect

# List entries added to the official MCP Registry since your last check
upk new
```

#### Installing, listing, and removing

```bash
# Preview changes without touching disk
upk install io.github.contextflo/postgres-mcp --agent claude --scope project --dry-run

# Install project-scoped MCP configs across supported agents
upk install io.github.contextflo/postgres-mcp --agent agy --scope project
upk install io.github.upstash/context7 --agent opencode --scope project
upk install io.github.microsoft/playwright-mcp --agent cursor --scope project
upk install io.github.contextflo/postgres-mcp --agent codex --scope project

# Install an Agent Skill (project or global)
upk install skill:database-architect --agent agy --scope project
upk install skill:frontend-ui --agent codex --scope global

# List installed MCP servers and skills (secrets are redacted automatically)
upk list --agent codex
upk ls --agent claude --type skill --scope project --json

# Remove an MCP server or skill (creates a backup before modifying)
upk uninstall postgres-mcp --agent claude --scope project
upk remove skill:database-architect --agent agy --scope project
```

#### Diagnostics and security auditing

```bash
# Validate agent configs, PATH binaries (npx, uvx, docker), env vars, and skills
upk doctor --agent agy
upk doctor --agent codex --scope project --json

# Audit all MCP servers, skills, scripts, and hooks for an agent
upk audit --agent claude
upk audit --agent codex --scope project --offline --json

# Audit a local skill directory, config file, or registry entry before installing
upk audit ./path/to/untrusted-skill
upk audit .codex/config.toml
upk audit io.github.contextflo/postgres-mcp
```

</details>

---

## Security Audit

`upk audit` runs offline deterministic checks first, followed by optional online npm metadata checks (skip with `--offline`).

| Surface | Checks performed |
|---|---|
| Plaintext secrets | Scans `env`, `environment`, `headers`, `http_headers`, URLs (userinfo and query params), CLI `args` (`--key=val`, `--api-key <val>`, `-H "X-API-Key: <val>"`), skill files, and Codex `bearer_token_env_var` / `env_http_headers` for hardcoded tokens and passwords. |
| Packages and registries | Checks `npx`, `bunx`, `pnpx`, `pnpm dlx`, `yarn dlx`, `uvx`, and `docker`/`podman` commands for unpinned versions, remote URL/git package specs, and custom registry overrides (`--registry`, `--index-url`, `--find-links`, `NPM_CONFIG_REGISTRY`, `UV_INDEX_URL`, `NODE_OPTIONS`, `LD_PRELOAD`). |
| Execution privileges | Flags `sudo`, `--privileged`, Docker socket mounts, host root mounts (`-v /:/host`, `--mount type=bind,source=/`), dangerous Linux capabilities (`--cap-add SYS_ADMIN`), `--allow-all`, `--no-sandbox`, and `NODE_TLS_REJECT_UNAUTHORIZED=0`. |
| Skill directories | Audits root `SKILL.md`, `scripts/`, dotfiles, and symlinks inside every skill folder. Flags prompt injection, piped shell downloads (`curl \| sh`), dynamic `eval`/`exec`, hidden HTML comments, invisible Unicode, external symlinks, and oversized or truncated content. |
| Agent hooks (read-only) | Inspects `.claude/settings.json` (hooks, `apiKeyHelper`, `awsCredentialExport`, `otelHeadersHelper`, `enableAllProjectMcpServers`), `.cursor/hooks.json`, `.codex/hooks.json`, and inline `[hooks]` tables in Codex `config.toml`. |
| npm supply chain | Queries single-version npm manifests to flag `preinstall`, `install`, and `postinstall` lifecycle scripts, deprecated packages, and missing repository metadata. |

---

## MCP Server

Run `upakara serve` to expose Upakara over stdio JSON-RPC so your coding agent can inspect your workspace, search tools, and run diagnostics without mutating any files.

Exposed read-only tools:
- `upakara_scan`: detect project signals and tool recommendations inside the workspace root.
- `upakara_search`: search the official MCP Registry and Agent Skills with offline cache fallback.
- `upakara_info`: inspect manifest metadata, config preview, env vars, and security findings.
- `upakara_doctor`: diagnose agent configs, `PATH` runtimes, env vars, skills, and cache health.
- `upakara_audit`: audit configured MCP servers, skills, hooks, or a workspace-scoped target.

<details>
<summary>Antigravity (<code>agy</code>), Claude Code (<code>.mcp.json</code>), or Cursor (<code>.cursor/mcp.json</code>)</summary>

```json
{
  "mcpServers": {
    "upakara": {
      "command": "npx",
      "args": ["-y", "upakara@0.1.0", "serve"]
    }
  }
}
```

</details>

<details>
<summary>OpenCode (<code>opencode.json</code>)</summary>

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "upakara": {
        "type": "local",
        "command": ["npx", "-y", "upakara@0.1.0", "serve"]
      }
    }
  }
}
```

</details>

<details>
<summary>OpenAI Codex CLI (<code>.codex/config.toml</code> or <code>~/.codex/config.toml</code>)</summary>

```toml
[mcp_servers.upakara]
command = "npx"
args = ["-y", "upakara@0.1.0", "serve"]
```

</details>

---

## Safety Guarantees

1. `install` and `uninstall` always print the target path, source metadata, security warnings, and exact diff, then prompt for explicit confirmation (defaulting to `No`). `upakara serve` is strictly read-only and never writes files or runs installs.
2. Before modifying or removing an existing config or `SKILL.md`, Upakara writes a timestamped `0o600` `.bak` backup and replaces the target through an exclusive random temp file (`wx`, `0o600`).
3. If an existing JSON or TOML config contains syntax errors, Upakara stops with a parse error instead of overwriting the file.
4. Project-scoped reads, writes, backups, and `upakara serve` targets reject ancestor or leaf symlinks that escape the workspace root. Skill slugs are validated against `^[a-z0-9]+(?:-[a-z0-9]+)*$`.
5. Generated configs store environment variable references instead of literal secrets, and `list`, `doctor`, and install diffs redact plaintext secrets before printing.
6. HTTP requests enforce HTTPS, timeouts, and a 2 MB response cap, and registry lookups fall back to `~/.upakara/cache.json` when offline.

---

## Project Detection Rules

`upk scan` ships with 14 deterministic rules covering PostgreSQL, Docker, GitHub Actions/workflows, Redis, Document files (`.pdf`, `.docx`, `.xlsx`, `.pptx`), Web Frameworks (Next.js, Vite, Vue, Nuxt, Svelte, React, Astro), Python, Go, Rust, Playwright, Supabase, MongoDB, SQLite, and Cloudflare Workers/Wrangler.

See the full rule matrix in [docs/detect-rules.md](https://github.com/dfnc1/upakara/blob/main/docs/detect-rules.md).

---

## Development

Requires Node.js 20+.

```bash
git clone https://github.com/dfnc1/upakara.git
cd upakara
npm ci
npm run typecheck
npm test
npm run build
```

---

## Name Origin

Upakara is inspired by the Sanskrit and Old Javanese word *upakāra* (aid, service; in Bali, also associated with the preparations made before a rite). The project follows a simple reading of that idea: prepare everything needed before the work begins.

## License

[MIT](LICENSE)
