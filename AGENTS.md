# Project: Upakara

## One-line summary
A CLI (and embedded read-only MCP server) that detects which MCP servers and agent skills a project needs, diagnoses setup health, and installs them into the user's AI coding agent after explicit confirmation.

## Name & philosophy
"Upakara" is inspired by Sanskrit/Old Javanese *upakāra* (aid, service; in Bali
also associated with the preparations and offerings made before a rite).
The project's reading: *prepare everything needed before the work begins.*
- TODO(owner): verify the exact Old Javanese meaning in Zoetmulder's
  Old Javanese-English Dictionary / KBBI before publishing a definition.
- Keep tone calm, prepared, purposeful. Be respectful of the term's religious
  and cultural usage in Bali; never joke about it.
- CLI binary: `upakara`, short alias `upk`. Command names stay plain English.

## Problem & context
People building with AI agents don't know which MCP servers / skills exist or
which fit their project. Sources are scattered (official MCP registry, GitHub,
curated skill repositories). This tool is NOT a catalog host: it
fetches metadata from existing sources, caches it locally, matches it to the
user's project, and installs safely.
It also exposes read-only discovery/diagnostics over stdio (`upakara serve`) so
an AI agent can ask "what tools does this project need?" without memorizing them.

## Target agents
Supported via `AgentAdapter` (`src/core/install/adapter.ts`), with both `project` (plugin/project bundle) and `global` scopes:
- `agy` (Google Antigravity CLI, default) — global `~/.gemini/config/mcp_config.json`, project plugin `.agents/plugins/upakara/mcp_config.json` (+ auto `plugin.json`), skills `.agents/skills/<name>/` & `~/.gemini/config/skills/<name>/`
- `opencode` (OpenCode) — global `~/.config/opencode/opencode.json`, project `opencode.json` (`mcp.servers`), skills `.opencode/skills/<name>/` & `~/.config/opencode/skills/<name>/`
- `claude` (Claude Code) — global `~/.claude.json`, project `.mcp.json` (`mcpServers`), skills `.claude/skills/<name>/` & `~/.claude/skills/<name>/`
- `cursor` (Cursor) — global `~/.cursor/mcp.json`, project `.cursor/mcp.json` (`mcpServers`, `${env:VAR}`), skills `.cursor/skills/<name>/` & `~/.cursor/skills/<name>/`
- `codex` (OpenAI Codex CLI) — global `~/.codex/config.toml` (`$CODEX_HOME`), project `.codex/config.toml` (`[mcp_servers.<name>]`, `env_vars`, `bearer_token_env_var`, `env_http_headers`), skills `.agents/skills/<name>/` & `~/.codex/skills/<name>/`, hooks `.codex/hooks.json` / `~/.codex/hooks.json` & inline `[hooks]`

## Commands (v0.1.0)
1. `search <query> [--all] [--type all|mcp|skill]`: search MCP servers from the official registry (with pagination and cache fallback) and Agent Skills (`SKILL.md`).
2. `info <name>`: description, install method, required auth, source URL for MCP servers or `skill:<name>`.
3. `install <name> [--agent agy|opencode|claude|cursor|codex] [--scope project|global] [--dry-run]`: inspect security warnings, show exact diff/target, ask y/N, back up existing files, then write config (project bundle/plugin or global) or `SKILL.md`.
4. `uninstall <name> [--agent agy|opencode|claude|cursor|codex] [--scope project|global] [--dry-run]`: remove MCP server or skill after diff/backup/confirmation.
5. `list` / `ls [--agent agy|opencode|claude|cursor|codex] [--type all|mcp|skill] [--scope all|project|global] [--json]`: inspect installed MCP servers (project + global), shell env vars, and skills.
6. `scan [dir] [-i] [--agent agy|opencode|claude|cursor|codex] [--scope project|global] [--dry-run]`: read project files, mark installed tools, and suggest/install MCP servers and skills via deterministic rules.
7. `new`: paginate official registry and list entries not seen since last check (local cache diff sorted by `publishedAt`).
8. `doctor [--agent agy|opencode|claude|cursor|codex] [--scope all|project|global] [--json]`: validate agent config JSON/TOML, PATH executables, unfilled placeholders, env vars (`${VAR}`, `{env:VAR}`, `${env:VAR}`, `env_vars`, `bearer_token_env_var`, `env_http_headers`), skill slugs/manifests, and cache freshness.
9. `audit [target] [--agent agy|opencode|claude|cursor|codex] [--scope all|project|global] [--offline] [--json]`: deterministic security audit across MCP configs (plaintext secrets, unpinned versions, over-privileged flags), full skill directories (`SKILL.md` + `scripts/` + `references/`), read-only agent hook files (`hooks.json` / Claude `settings.json` / Codex inline `[hooks]`), and optional npm supply-chain checks (`preinstall`/`postinstall`, deprecated).
10. `serve`: run Upakara as a read-only stdio JSON-RPC MCP server exposing `upakara_scan`, `upakara_search`, `upakara_info`, `upakara_doctor`, and `upakara_audit`.

## Non-goals (do NOT build)
- Hosting our own registry/database server, web UI, accounts, telemetry
- AI-based recommendation (rules only for `scan`)
- Auto-running installs or writes without confirmation (including in `upakara serve`, which is strictly read-only).

## Users
Developers who use AI coding agents (`agy`, `opencode`) and don't know
which MCP servers/skills their project needs.

## Tech stack
- TypeScript, Node 20+, ESM
- CLI: commander + @clack/prompts + picocolors
- Validation: zod v4 (external data shapes change; always validate)
- HTTP: native fetch with 2MB payload cap
- Cache: JSON files in ~/.upakara/
- Build/test: tsup, vitest
- Distribution: npm (`npx upakara`, MIT license)

## Architecture
Core is separate from interfaces so CLI and MCP server wrappers share business logic cleanly.
- `src/cli/`           thin command handlers, no business logic
- `src/core/sources/`  one file per source (`registry.ts`, `github.ts`, `curated-skills.ts`)
- `src/core/skills/`   `SKILL.md` frontmatter parser & types
- `src/core/detect/`   deterministic project detection rules & scanner
- `src/core/install/`  `AgentAdapter` (`agy.ts`, `opencode.ts`, `claude.ts`, `cursor.ts`, `codex.ts`), `fs-safe.ts`, `skill.ts`, `security.ts`, `backup.ts`, `diff.ts`
- `src/core/doctor.ts` diagnostic engine
- `src/core/audit.ts`  security audit engine (static MCP/skill/hooks + optional npm supply-chain)
- `src/core/cache.ts`  local cache persistence, TTL, diff tracking
- `src/mcp/server.ts`  read-only stdio MCP server wrapper calling core

## Data sources (VERIFY before use; do not guess)
- Official MCP Registry: https://registry.modelcontextprotocol.io
  (REST API; entries described by server.json manifests)
- Agent Skills spec: https://agentskills.io (SKILL.md format)
- GitHub Code Search API (`filename:SKILL.md`), optional `GITHUB_TOKEN`, plus curated skills (`anthropics/skills` & `upakara/curated`)
Record verified findings in `docs/sources.md` before coding against them.

## Safety rules (non-negotiable)
- Listings are NOT safety endorsements. Malicious skills have been found in marketplaces.
- Before any install: print source, version, exact config diff / commands, and security warnings.
- Require explicit confirmation (default `No`). Support `--dry-run`.
- Flag suspicious patterns (`curl | sh`, `eval`, `base64 -d`, `sudo`, `--privileged`, `/tmp/`, hidden Unicode, credential paths).
- Enforce skill slug validation against `../` path traversal and 2MB max HTTP response size.
- Never store or echo secrets. Use `${VAR}` env templates; ask the user to export them.
- Back up existing agent config or `SKILL.md` before modifying or removing it.

## Conventions
- Code, comments, docs in English. CLI output: English first.
- Small commits, one feature each. Tests for `core/`, `cli/`, and `mcp/` using isolated temp directories and mocked fetch (never live network calls in tests).
- Human-readable errors; network failures fall back to cache.
- Minimal dependencies; justify each one.

## Working agreement for the AI agent
- Before coding: read this file, propose a short plan, wait for approval.
- If something is unknown, say so and look it up. Never invent APIs or flags.
- After each milestone: summarize changes, what's untested, what's next.
- Log decisions in `docs/decisions.md`.
