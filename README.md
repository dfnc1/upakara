# Upakara (`upk`)

> **"Prepare everything needed before the work begins."**  
> A safe CLI assistant that detects which Model Context Protocol (MCP) servers and agent skills your project needs, and installs them into your AI coding agent (`agy`) after explicit confirmation.

---

## Features

- **Project Detection (`scan`)**: Inspects workspace files (`package.json`, `Dockerfile`, `.github/`, compose files) and recommends matching MCP servers and agent skills.
- **Ecosystem Search (`search`)**: Queries the official MCP registry with automatic offline caching and local fallback.
- **Detailed Metadata (`info`)**: Displays runtime commands, package identifiers, required permissions, and environment variables (flagging secrets).
- **New Tool Discovery (`new`)**: Tracks local registry snapshots and highlights tools published since your last check.
- **100% Safe Installer (`install`)**:
  - Always displays an exact configuration diff.
  - Requires explicit `y/N` confirmation (defaults to `No`).
  - Supports `--dry-run` for risk-free inspection.
  - Automatically creates timestamped backups (`.bak`) before touching agent configs.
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
Scans the current workspace (or specified directory) for project signals:

```bash
upakara scan
```

*Example output:*
```text
Scanning workspace: /home/user/my-project

Detected 2 project signals:

  ● Postgres MCP [mcp] (io.github.contextflo/postgres-mcp)
    Matched:     package.json
    Reason:      Found "pg" dependency in package.json
    Description: Read-only SQL query & schema inspection.

  ● Docker MCP [mcp] (github.com/modelcontextprotocol/servers/tree/main/src/docker)
    Matched:     Dockerfile
    Reason:      Found Dockerfile in workspace root
    Description: Container and volume lifecycle inspection.

To inspect or install a detected tool, run:
  upakara info <identifier>
  upakara install <identifier>
```

### 2. `upakara search <query>`
Search official MCP servers with automatic offline cache fallback:

```bash
upakara search postgres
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

### 5. `upakara install <name> [--dry-run]`
Safely preview and install tools into your AI coding agent (`agy`):

```bash
# Preview changes without modifying files:
upakara install io.github.contextflo/postgres-mcp --dry-run

# Interactive installation (shows diff and asks confirmation):
upakara install io.github.contextflo/postgres-mcp
```

### 6. `upakara uninstall <name> [--dry-run]` (alias `remove`)
Safely remove a tool from your AI coding agent (`agy`):

```bash
# Preview removal diff without writing:
upakara uninstall postgres-mcp --dry-run

# Remove with confirmation (creates backup first):
upakara uninstall postgres-mcp
```

### 7. `upakara list` (alias `ls`)
Inspect all MCP servers currently configured in your AI coding agent (`agy`):

```bash
upakara list
# Or with alias:
upakara ls

# Machine-readable JSON output:
upakara list --json
```

### 8. Interactive Onboarding (`scan -i`)
Scan the workspace and immediately select which detected tools to install:

```bash
upakara scan --interactive
```

---

## Safety Model

1. **No Silent Installs**: Upakara will **never** write configuration or execute scripts without your explicit interactive confirmation.
2. **Automatic Backups**: Every config modification creates an immutable backup copy (e.g. `mcp_config.json.20261117_143000.bak`).
3. **Secret Hygiene**: Required credentials (like database connection strings or API keys) are configured as environment variable references (`${DATABASE_URL}`), preventing secrets from ever being stored on disk in plain text.
4. **Offline Resilience**: Network failures automatically fall back to cached manifests in `~/.upakara/cache.json`.

---

## Target Agent

For the MVP, Upakara targets **Google Antigravity CLI (`agy`)**:
- Global MCP configuration: `~/.gemini/config/mcp_config.json`
- Skills directory: `~/.gemini/skills/`

*(Support for additional agents such as Cursor, Windsurf, Claude Code, and Cline is planned for post-MVP).*

---

## Name Origin

Inspired by Sanskrit/Old Javanese *upakāra* (aid, service; preparation before an undertaking).  
The project's philosophy: *prepare everything needed before the work begins.*

---

## License

[MIT](LICENSE)
