# Upakara (`upk`)

> **"Prepare everything needed before the work begins."**  
> Scan your repo, bundle project-scoped Model Context Protocol (MCP) servers & agent skills (`SKILL.md`) for your AI coding agent (`agy`, `opencode`, `claude`, `cursor`, `codex`), and audit them safely before anything runs.

---

## Features

- **Unified Project Detection (`scan`)**: Inspects workspace files (`package.json`, framework configs, `Dockerfile`, `.github/`, `pyproject.toml`, `go.mod`, `Cargo.toml`, documents) and recommends matching **MCP servers** and **Agent Skills** together.
- **Multi-Source Search (`search`)**: Searches both the official MCP Registry (with `--all` pagination and offline cache fallback) and Agent Skills (`SKILL.md` via GitHub + curated catalog), filterable via `--type`.
- **Detailed Metadata (`info`)**: Displays runtime commands, package identifiers, required permissions, and environment variables (flagging secrets).
- **New Tool Discovery (`new`)**: Tracks local registry snapshots and highlights tools published since your last check.
- **Multi-Agent & Project-Scoped Bundles (`--agent`, `--scope`)**: Modular `AgentAdapter` architecture supporting **`agy`** (Google Antigravity CLI, including native `.agents/plugins/upakara/` project plugins), **`opencode`** (OpenCode `opencode.json`), **`claude`** (Claude Code `.mcp.json` / `~/.claude.json`), **`cursor`** (Cursor `.cursor/mcp.json`), and **`codex`** (OpenAI Codex CLI `.codex/config.toml` / `~/.codex/config.toml`).
- **Deterministic Security Audit (`audit`)**: Scans MCP configs for leaked plaintext secrets, unpinned versions (rug-pull risk), over-privileged flags, and npm `postinstall` hooks; recursively audits skill folders (`SKILL.md` + `scripts/` + `references/`) for prompt injection and exfiltration; and audits agent hook configs read-only.
- **100% Safe Installer (`install` & `uninstall`)**:
  - Always displays an exact configuration diff or skill target preview.
  - Requires explicit `y/N` confirmation (defaults to `No`) for both MCP servers and skills.
  - Supports `--dry-run` for risk-free inspection.
  - Automatically creates timestamped backups (`.bak`) before modifying existing agent configs or `SKILL.md` files.
  - Never stores plain-text secrets; formats environment variables using `${VAR}` templates.

---

## Quick Start

Run directly via `npx` (no prior installation needed):

```bash
npx upakara scan
```

Or install globally:

```bash
npm install -g upakara
upakara --help
# Short alias
upk --help
```

---

## Commands

### 1. `upakara scan [dir]`
Scans the current workspace (or specified directory) for project signals across 14 deterministic rules (PostgreSQL, Docker, GitHub, Redis, Document files, Web Frameworks like Next.js/Vite/Vue/Svelte/Astro, Python, Go, Rust, Playwright, Supabase, MongoDB, SQLite, and Cloudflare) and marks tools that are already installed:

```bash
# Inspect recommendations
upakara scan

# Interactive onboarding: select and install both MCP servers and skills
upakara scan --interactive --agent agy
upakara scan -i --agent opencode --scope project

# Preview interactive installations without writing files
upakara scan -i --dry-run
```

*Example output:*
```text
Scanning workspace: /home/user/my-project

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

### 2. `upakara search <query>`
Search official MCP servers and Agent Skills with offline cache fallback:

```bash
# Search both MCP servers and skills
upakara search postgres

# Filter by type (all | mcp | skill)
upakara search security --type skill
upakara search postgres --type mcp --all
```

### 3. `upakara info <name>`
Inspect full manifest details, runtime arguments, and required variables for MCP servers or Agent Skills:

```bash
upakara info io.github.contextflo/postgres-mcp
upakara info skill:database-architect
```

### 4. `upakara new`
Discover tools published to the registry since your previous check (sorted by publish date):

```bash
upakara new
```

### 5. `upakara install <name>`
Safely preview and install an MCP server or Agent Skill into your AI coding agent:

```bash
# Preview changes without modifying files
upakara install io.github.contextflo/postgres-mcp --dry-run

# Install MCP server into a project-scoped bundle/plugin (recommended to avoid global tool bloat)
upakara install io.github.contextflo/postgres-mcp --agent agy --scope project
upakara install io.github.contextflo/postgres-mcp --agent claude --scope project
upakara install io.github.upstash/context7 --agent opencode --scope project
upakara install io.github.microsoft/playwright-mcp --agent cursor --scope project
upakara install io.github.contextflo/postgres-mcp --agent codex --scope project

# Or install into global agent config
upakara install io.github.contextflo/postgres-mcp --agent agy --scope global

# Install an Agent Skill (project or global scope)
upakara install skill:database-architect --agent agy --scope project
upakara install skill:security-audit --agent opencode --scope global
```

### 6. `upakara uninstall <name>` (alias `remove`)
Safely remove an MCP server or Agent Skill from agent configuration (creates a backup first):

```bash
# Preview removal diff without writing
upakara uninstall postgres-mcp --dry-run

# Remove with confirmation (creates backup first)
upakara uninstall postgres-mcp --agent agy
upakara uninstall skill:database-architect --agent agy --scope project
```

### 7. `upakara list` (alias `ls`)
Inspect all MCP servers and Agent Skills currently installed in your target agent:

```bash
upakara list --agent agy
upakara ls --agent opencode --type skill --scope project

# Machine-readable JSON output
upakara list --json
```

### 8. `upakara doctor`
Diagnose your agent setup: validates agent config JSON/TOML (`mcp_config.json`, `opencode.json`, `.mcp.json`, `mcp.json`, or `config.toml`), checks that `npx`/`uvx`/`docker` exist on `PATH`, flags unfilled `<arg>` placeholders and unset environment variables (`${VAR}`, `{env:VAR}`, `${env:VAR}`, or Codex `env_vars` / `bearer_token_env_var` / `env_http_headers`), checks installed skill manifests, and checks cache freshness:

```bash
upakara doctor --agent agy
upakara doctor --agent codex --scope project --json
```

### 9. `upakara audit [target]`
Audit configured MCP servers, installed skill directories (`SKILL.md` + `scripts/` + `references/`), agent hook files (`hooks.json`, Claude `settings.json`, or Codex inline `[hooks]`), or any local skill/MCP/TOML target before installing. Detects plaintext secrets, unpinned versions, prompt injection, hidden HTML comments/Unicode, exfil endpoints, and npm lifecycle scripts (`preinstall`/`postinstall`):

```bash
# Audit all configured MCPs, skills, and hooks for an agent
upakara audit --agent claude
upakara audit --agent agy --offline --json

# Audit a local skill directory or registry server before installing
upakara audit ./path/to/untrusted-skill
upakara audit io.github.contextflo/postgres-mcp
```

### 10. `upakara serve`
Run Upakara as a **read-only** stdio MCP server (`upakara_scan`, `upakara_search`, `upakara_info`, `upakara_doctor`, `upakara_audit`) so your AI coding agent can query project tool recommendations and security audits directly:

```bash
upakara serve
```

---

## Safety Model

1. **No Silent Installs**: Upakara will **never** write configuration, install skills, or execute scripts without your explicit interactive confirmation (defaulting to `No`). `upakara serve` is strictly read-only.
2. **Automatic Backups**: Every modification or removal creates an immutable timestamped backup copy (e.g. `mcp_config.json.20261121_024000.bak` or `SKILL.md.20261121_024000.bak`).
3. **Suspicious Pattern & Path Hardening**: Scans MCP manifests and `SKILL.md` contents for risky patterns (`curl | sh`, `eval`, `base64 -d`, `sudo`, `--privileged`, `/tmp/`, hidden Unicode), enforces strict skill slug validation against `../` path traversal, and caps HTTP payloads at 2 MB.
4. **Secret Hygiene**: Required credentials (like database connection strings or API keys) are configured as environment variable references (`${DATABASE_URL}`), preventing secrets from ever being stored on disk in plain text.
5. **Offline Resilience**: Network failures automatically fall back to cached manifests in `~/.upakara/cache.json` (with a 24-hour freshness notice).

---

## Supported Target Agents

| Agent | Flag | Project MCP Config (`--scope project`) | Global MCP Config (`--scope global`) | Skills Dir (Project / Global) | Env Syntax |
|---|---|---|---|---|---|
| **Google Antigravity CLI (`agy`)** | `--agent agy` *(default)* | `.agents/plugins/upakara/mcp_config.json` *(+ `plugin.json`)* | `~/.gemini/config/mcp_config.json` | `.agents/skills/` · `~/.gemini/config/skills/` | `${VAR}` |
| **OpenCode** | `--agent opencode` | `opencode.json` (`mcp.servers`) | `~/.config/opencode/opencode.json` | `.opencode/skills/` · `~/.config/opencode/skills/` | `{env:VAR}` |
| **Claude Code** | `--agent claude` | `.mcp.json` (`mcpServers`) | `~/.claude.json` | `.claude/skills/` · `~/.claude/skills/` | `${VAR}` |
| **Cursor** | `--agent cursor` | `.cursor/mcp.json` (`mcpServers`) | `~/.cursor/mcp.json` | `.cursor/skills/` · `~/.cursor/skills/` | `${env:VAR}` |
| **OpenAI Codex CLI** | `--agent codex` | `.codex/config.toml` (`[mcp_servers]`) | `~/.codex/config.toml` | `.agents/skills/` · `~/.codex/skills/` | `env_vars` / `bearer_token_env_var` |

---

## Name Origin

Inspired by Sanskrit/Old Javanese *upakāra* (aid, service; preparation before an undertaking).  
The project's philosophy: *prepare everything needed before the work begins.*

---

## License

[MIT](LICENSE)
