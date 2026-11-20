# Upakara (`upk`)

> **"Prepare everything needed before the work begins."**  
> A safe CLI assistant that detects which Model Context Protocol (MCP) servers and agent skills (`SKILL.md`) your project needs, and installs them into your AI coding agent (`agy` or `opencode`) after explicit confirmation.

---

## Features

- **Unified Project Detection (`scan`)**: Inspects workspace files (`package.json`, framework configs, `Dockerfile`, `.github/`, `pyproject.toml`, `go.mod`, `Cargo.toml`, documents) and recommends matching **MCP servers** and **Agent Skills** together.
- **Multi-Source Search (`search`)**: Searches both the official MCP Registry (with `--all` pagination and offline cache fallback) and Agent Skills (`SKILL.md` via GitHub + curated catalog), filterable via `--type`.
- **Detailed Metadata (`info`)**: Displays runtime commands, package identifiers, required permissions, and environment variables (flagging secrets).
- **New Tool Discovery (`new`)**: Tracks local registry snapshots and highlights tools published since your last check.
- **Multi-Agent Support (`--agent`)**: Modular `AgentAdapter` architecture supporting **`agy`** (Google Antigravity CLI) and **`opencode`** (OpenCode).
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
Scans the current workspace (or specified directory) for project signals (PostgreSQL, Docker, GitHub, Redis, Document files, Web Frameworks like Next.js/Vite/Vue/Svelte/React, Python, Go, and Rust):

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

  ● Docker MCP [mcp] (github.com/modelcontextprotocol/servers/tree/main/src/docker)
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
Inspect full manifest details, runtime arguments, and required variables:

```bash
upakara info io.github.contextflo/postgres-mcp
```

### 4. `upakara new`
Discover tools published to the registry since your previous check:

```bash
upakara new
```

### 5. `upakara install <name>`
Safely preview and install an MCP server or Agent Skill into your AI coding agent:

```bash
# Preview changes without modifying files
upakara install io.github.contextflo/postgres-mcp --dry-run

# Install MCP server into agy (default) or opencode
upakara install io.github.contextflo/postgres-mcp --agent agy
upakara install io.github.upstash/context7 --agent opencode

# Install an Agent Skill (project or global scope)
upakara install skill:database-architect --agent agy --scope project
upakara install skill:security-audit --agent opencode --scope global
```

### 6. `upakara uninstall <name>` (alias `remove`)
Safely remove an MCP server from agent configuration:

```bash
# Preview removal diff without writing
upakara uninstall postgres-mcp --dry-run

# Remove with confirmation (creates backup first)
upakara uninstall postgres-mcp --agent agy
```

### 7. `upakara list` (alias `ls`)
Inspect all MCP servers currently configured in your target agent:

```bash
upakara list --agent agy
upakara ls --agent opencode

# Machine-readable JSON output
upakara list --json
```

---

## Safety Model

1. **No Silent Installs**: Upakara will **never** write configuration, install skills, or execute scripts without your explicit interactive confirmation (defaulting to `No`).
2. **Automatic Backups**: Every modification creates an immutable timestamped backup copy (e.g. `mcp_config.json.20261121_024000.bak` or `SKILL.md.20261121_024000.bak`).
3. **Secret Hygiene**: Required credentials (like database connection strings or API keys) are configured as environment variable references (`${DATABASE_URL}`), preventing secrets from ever being stored on disk in plain text.
4. **Offline Resilience**: Network failures automatically fall back to cached manifests in `~/.upakara/cache.json` (with a 24-hour freshness notice).

---

## Supported Target Agents

| Agent | Flag | MCP Config Path | Project Skills Dir | Global Skills Dir |
|---|---|---|---|---|
| **Google Antigravity CLI (`agy`)** | `--agent agy` *(default)* | `~/.gemini/config/mcp_config.json` | `.agents/skills/<name>/` | `~/.gemini/antigravity-cli/skills/<name>/` |
| **OpenCode** | `--agent opencode` | `~/.config/opencode/mcp_config.json` | `.opencode/skills/<name>/` | `~/.config/opencode/skills/<name>/` |

---

## Name Origin

Inspired by Sanskrit/Old Javanese *upakāra* (aid, service; preparation before an undertaking).  
The project's philosophy: *prepare everything needed before the work begins.*

---

## License

[MIT](LICENSE)
