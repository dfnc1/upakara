# Project: Upakara

## One-line summary
A CLI that detects which MCP servers and agent skills a project needs,
and installs them into the user's AI coding agent after explicit confirmation.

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
skill directories such as skills.sh). This tool is NOT a catalog host: it
fetches metadata from existing sources, caches it locally, matches it to the
user's project, and installs.
Later it will also be exposed to AI agents (MCP server and/or skill) so an
agent can ask "what tools does this project need?" without memorizing them.

## Target agent (OWNER MUST FILL IN)
TARGET_AGENT = [TODO(owner): e.g. the AI coding agent you use daily]
Everywhere this file says TARGET_AGENT, it means this single agent.
MVP supports exactly one target agent. Pick the one the owner uses daily,
because `install` must be tested on a real setup. Once chosen, replace
TARGET_AGENT in all files (AGENTS.md, docs/, prompts/) with its real name.
This file (AGENTS.md) is agent-neutral; if the chosen agent expects a
different context file name, create a thin file that points to this one.

## Goals (MVP)
1. `search <query>`: search MCP servers from the official registry.
2. `info <name>`: description, install method, required auth, source URL.
3. `install <name>`: show exactly what will be written/run, ask y/n, then write
   config for ONE target agent: TARGET_AGENT.
4. `scan`: read project files, suggest tools using simple rules.
5. `new`: list entries not seen since last run (local cache diff).

## Non-goals (do NOT build in MVP)
- Hosting our own registry/database server, web UI, accounts, telemetry
- Agents other than TARGET_AGENT
- AI-based recommendation (rules only for now)
- Auto-running installs without confirmation. Never.

## Users
Developers who use AI coding agents (starting with TARGET_AGENT) and don't know
which MCP servers/skills their project needs. [TODO(owner): refine]

## Tech stack
- TypeScript, Node 20+, ESM
- CLI: commander + @clack/prompts
- Validation: zod (external data shapes change; always validate)
- HTTP: native fetch
- Cache: JSON files in ~/.upakara/ (SQLite only if needed)
- Build/test: tsup, vitest
- Distribution: npm (`npx upakara`)
- (Rust rewrite is a possible future option; keep core logic free of
  Node-specific coupling where cheap.)

## Architecture
Core is separate from interfaces so an MCP server wrapper can be added later.
- src/cli/        thin command handlers, no business logic
- src/core/sources/  one file per source (registry.ts, github.ts)
- src/core/detect/   project detection rules
- src/core/install/  per-agent config writers
- src/core/cache.ts
- src/mcp/        (later) MCP server wrapper calling core

## Data sources (VERIFY before use; do not guess)
- Official MCP Registry: https://registry.modelcontextprotocol.io
  (REST API; entries described by server.json manifests)
- Agent Skills spec: https://agentskills.io (SKILL.md format)
- GitHub API (search SKILL.md / server.json / marketplace.json), optional token
- Skill directory: skills.sh
Record verified findings in docs/sources.md before coding against them.

## Safety rules (non-negotiable)
- Listings are NOT safety endorsements. Malicious skills have been found in marketplaces.
- Before any install: print source, version, exact config diff / commands.
- Require explicit confirmation. Support `--dry-run`.
- Flag suspicious patterns (curl | sh, obfuscated scripts, overly broad access).
- Never store or echo secrets. Use env vars; ask the user to set them.
- Back up existing agent config before modifying it.

## Detection rules (starting set; extend in docs/detect-rules.md)
- package.json has `pg`, or docker-compose has postgres -> Postgres MCP
- .github/ present -> GitHub MCP
- Dockerfile / docker-compose.yml -> Docker MCP
- .docx/.xlsx/.pptx/.pdf files -> document skills

## Conventions
- Code, comments, docs in English. CLI output: English first (i18n later).
- Small commits, one feature each. Tests for core/, not CLI glue.
- Human-readable errors; network failures fall back to cache.
- Minimal dependencies; justify each one.

## Definition of done (MVP)
- All 5 commands work on a clean machine via npx
- `install` tested against a real TARGET_AGENT setup, with backup and dry-run
- README with install, usage, safety model
- Core has tests; registry responses validated by schema

## Open questions (agent: ask the owner, don't assume)
- Final npm package name availability (`upakara`?) and license
- Exact TARGET_AGENT config locations/formats (verify from official docs)
- Output language for CLI (English vs Indonesian)

## Working agreement for the AI agent
- Before coding: read this file, propose a short plan, wait for approval.
- If something is unknown, say so and look it up. Never invent APIs or flags.
- After each milestone: summarize changes, what's untested, what's next.
- Log decisions in docs/decisions.md.
