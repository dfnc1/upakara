# Target Agent Configuration: Google Antigravity CLI (`agy`)

- **Agent Name**: `agy` (Google Antigravity CLI)
- **Official Documentation**:
  - Main Customization Guide: `~/.gemini/antigravity-cli/builtin/skills/agy-customizations/SKILL.md` (and [antigravity.google/docs](https://antigravity.google/docs))
  - MCP Server Reference: `~/.gemini/antigravity-cli/builtin/skills/agy-customizations/docs/mcp_servers.md`
  - Skills Reference: `~/.gemini/antigravity-cli/builtin/skills/agy-customizations/docs/skills.md`
  - CLI Reference: `~/.gemini/antigravity-cli/builtin/skills/antigravity_guide/references/cli.md`
- **Date Checked**: 2026-11-17

---

## 1. MCP Server Configuration

Antigravity uses `mcp_config.json` to define MCP servers.

### Scopes and File Locations

| Scope | Location | Description |
|---|---|---|
| **Global / Machine** | `~/.gemini/config/mcp_config.json` | Active across all projects and sessions for the current OS user. |
| **Plugin / Bundle** | `.agents/plugins/<plugin_name>/mcp_config.json` | Project-scoped; loaded when the plugin is active in the workspace. |
| **Project Workspace Root** | `.agents/mcp_config.json` | [UNVERIFIED: Customizations guide explicitly documents global `~/.gemini/config/mcp_config.json` and plugin `plugins/<name>/mcp_config.json`. Direct `.agents/mcp_config.json` outside a plugin is not explicitly listed in `agy-customizations` table, but standard `~/.gemini/config/mcp_config.json` is 100% verified and active]. |

For MVP `upakara install`, we target:
1. **Global Scope**: `~/.gemini/config/mcp_config.json`
2. **Project Scope (if specified)**: `.agents/plugins/upakara-managed/mcp_config.json` or directly in project config.

### Configuration Schema (JSON)

Antigravity supports two MCP transport types: **Stdio** and **Streamable HTTP**.

```json
{
  "mcpServers": {
    "sqlite-helper": {
      "command": "sqlite-mcp-server",
      "args": ["/path/to/database.db"],
      "env": {
        "DB_READONLY": "true"
      }
    },
    "postgres-service": {
      "command": "npx",
      "args": ["-y", "@contextflo/postgres-mcp"],
      "env": {
        "DATABASE_URL": "${DATABASE_URL}"
      }
    },
    "remote-service": {
      "url": "https://mcp.mycompany.com/mcp"
    }
  }
}
```

#### Fields Reference:
1. **Stdio Transport (Local Process)**:
   - `command` (string, required): Executable command (e.g. `npx`, `python3`, `/path/to/bin`).
   - `args` (array of strings, optional): Command line arguments.
   - `env` (object, optional): Environment variables passed to the child process.
2. **Streamable HTTP Transport (Remote URL)**:
   - `url` (string, required): Endpoint URL (legacy key `serverUrl` is also accepted).
   - *Note on Legacy HTTP+SSE*: Legacy SSE transport (MCP spec 2024-11-05) is **not** supported directly by `agy`. For SSE servers, a stdio bridge like `mcp-remote` must be configured as a Stdio server.

---

## 2. Agent Skills Configuration

### Scopes and Directory Structure

| Scope | Directory Path |
|---|---|
| **Global / Machine** | `~/.gemini/config/skills/<skill-name>/` |
| **Workspace / Project** | `.agents/skills/<skill-name>/` (also `.agent/`, `_agents/`, `_agent/`) |

*(Note: Upakara supports 4 agents across both project and global scopes:*
- *`agy`: global `~/.gemini/config/mcp_config.json`, project native plugin `.agents/plugins/upakara/mcp_config.json` (auto-creating sibling `plugin.json`), skills `.agents/skills/<name>/` and `~/.gemini/config/skills/<name>/`, env syntax `${VAR}`.*
- *`opencode`: global `~/.config/opencode/opencode.json`, project `opencode.json` (`mcp.servers`, `type: "local"|"remote"`, array `command`, `environment`), skills `.opencode/skills/<name>/` and `~/.config/opencode/skills/<name>/`, env syntax `{env:VAR}`.*
- *`claude`: global `~/.claude.json` (preserving unrelated fields), project `.mcp.json` (`mcpServers`, explicit `type: "stdio"|"http"|"sse"`), skills `.claude/skills/<name>/` and `~/.claude/skills/<name>/`, env syntax `${VAR}`.*
- *`cursor`: global `~/.cursor/mcp.json`, project `.cursor/mcp.json` (`mcpServers`), skills `.cursor/skills/<name>/` and `~/.cursor/skills/<name>/`, env syntax `${env:VAR}`.)*

### Skill Layout Requirements
```text
.agents/skills/<skill-name>/
├── SKILL.md          # Required: YAML frontmatter + markdown instructions
├── scripts/          # Optional: Executable helpers (bash/node/python)
├── references/       # Optional: On-demand reference documentation
└── assets/           # Optional: Static resources or templates
```

### Frontmatter Example
```markdown
---
name: postgres-query-optimizer
description: Analyze slow queries and suggest index improvements for PostgreSQL. Use when reviewing query plans or optimizing database queries.
---

# PostgreSQL Query Optimizer

Instructions for optimizing database queries...
```

---

## 3. Configuration Reload & Verification

### Reload Behavior
- `agy` dynamically discovers and loads skills and rules from `.agents/` and `~/.gemini/` on launch and during progressive turn evaluations.
- Global MCP servers in `~/.gemini/config/mcp_config.json` are loaded during agent session startup.

### How to Verify Working Status
1. **Interactive Verification in `agy`**:
   - Run `agy` in terminal.
   - In the TUI / UI, check active MCP servers and registered tools (or via `/help` / MCP server status dialog).
2. **CLI Verification**:
   - Upakara tests can verify syntax and file existence via `JSON.parse` and Zod schema validation against `mcp_config.json`.
