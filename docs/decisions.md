# Decision log
- Name: Upakara (alias upk).
  - Meaning: Inspired by Sanskrit/Old Javanese upakāra ("aid, service; preparation"). Status: [UNVERIFIED] in Zoetmulder's Old Javanese-English Dictionary / KBBI until verified in physical/lexical dictionary.
  - npm availability: `upakara` verified available (HTTP 404 on registry.npmjs.org/upakara, checked 2026-11-17). `upk` exists as an unrelated package; binary alias `upk` in `package.json` `bin` is preserved locally.
- Stack: TypeScript 5, Node 20+ (tested on Node v24.22.1, bash 5.3.9 on WSL Linux), ESM, tsup, vitest, commander, @clack/prompts, zod v4.
- First target agent: `agy` (Google Antigravity CLI). One agent only for MVP.
- Install flow: always show diff and details, prompt for explicit y/N confirmation, then write. Full `--dry-run` support. Always create backups before editing agent configs.
- Output language: English first for CLI output, error messages, and documentation. Multi-language/Indonesian support deferred to post-MVP.
- Project License: Recommended MIT (standard permissive open-source license for developer tooling).
- Tech Stack Choice (2026-11-17): Keep TypeScript / Node for MVP rather than rewriting to Rust or Go immediately. Upakara is bound by network I/O and interactive prompt confirmation, and needs rapid Zod schema evolution and zero-friction `npx` distribution without cross-compilation matrix overhead.
- Schema Adaptations (2026-11-17): Accommodate official registry schema variations (`packageArguments` as objects with `valueHint`/`description`, `runtimeArguments`, optional package `version`, and `remotes.headers` as either key-value object or header array).
- Detection Rules (2026-11-17): Implemented deterministic workspace signal matching in `rules.ts` (PostgreSQL, Docker, GitHub, Redis, Document Processing) with deduplication by tool identifier.
- Safe Installer & Security (2026-11-17): Target agent `agy` writes to `~/.gemini/config/mcp_config.json`. Always creates a timestamped `.bak` copy prior to modification. Secrets are represented as `${NAME}` templates. Supports `--dry-run` and explicit confirmation.
- Multi-Agent & Skills Expansion (2026-11-17 / 2026-11-21): Introduced `AgentAdapter` abstraction supporting `agy` and `opencode`, added GitHub/curated `SKILL.md` search and installation, and enforced interactive default-`No` confirmation + `.bak` backup on skill overwrites in `src/core/install/skill.ts`.
- Phase 3 Scan Rules & Verified MCP Identifiers (2026-11-21): Extended deterministic detection rules to cover Web Frameworks (Next.js/Vite/Vue/Nuxt/Svelte/React/Astro) and Python/Go/Rust stacks, pairing verified official MCP Registry servers (`io.github.ChromeDevTools/chrome-devtools-mcp`, `io.github.upstash/context7`) with curated Agent Skills (`database-architect`, `frontend-ui`, `python-engineer`, `go-engineer`, `rust-engineer`, `document-processing`) and enabling unified `[mcp]` + `[skill]` interactive installation in `scan -i`.
- v0.1.0 Complete Upgrade (2026-11-25):
  - Fixed `agy` global skills directory from `~/.gemini/antigravity-cli/skills` to `~/.gemini/config/skills` to match Antigravity's actual global discovery path.
  - Enhanced `buildAgyServerConfig()` with `npm > pypi > oci` package priority, OCI `docker run -i --rm` generation, `{var}` -> `${VAR}` placeholder normalization, and optional empty `runtimeArguments` skipping.
  - Implemented `src/core/install/security.ts`: strict `^[a-z0-9]+(?:-[a-z0-9]+)*$` skill slug validation against `../` traversal, suspicious pattern flagging (`curl | sh`, `eval`, `base64 -d`, `sudo`, `--privileged`, `/tmp/`, hidden Unicode, credential paths), and 2 MB HTTP payload size enforcement.
  - Replaced dead placeholder MCP IDs (`docker`, `github`, `redis`) and curated skill URLs with live-verified Registry IDs (`io.github.alisaitteke/docker-mcp`, `io.github.github/github-mcp-server`, `io.github.redis/mcp-redis`) and verified `anthropics/skills` + self-contained `upakara/curated` `SKILL.md` guides.
  - Added full skill lifecycle support (`info`, `list`, `uninstall`), installed-tool badges in `scan`, multi-page `publishedAt`-sorted `new`, `upakara doctor`, 5 new detection rules (Playwright, Supabase, MongoDB, SQLite, Cloudflare), and embedded read-only stdio MCP server (`src/mcp/server.ts`, `upakara serve`).
- v0.1.0 Release Hardening (2026-11-29):
  - Aligned `openCodeAdapter` (`src/core/install/opencode.ts`) with OpenCode's official `https://opencode.ai/config.json` schema: targets `~/.config/opencode/opencode.json`, writes under `mcp.servers.<key>` (`type: "local" | "remote"`, array `command`, `environment`, `headers`, `{env:VAR}` templates), preserves non-MCP fields, and remains backward-compatible with legacy `mcp.<key>` reads/removals.
  - Fixed generic `/mcp` server key collisions in `generateServerKey()` (`com.supabase/mcp` -> `supabase-mcp`, `com.cloudflare.mcp/mcp` -> `cloudflare-mcp`).
  - Added remote `streamable-http` preference over legacy `sse`, remote auth `headers` generation & install display, OCI `-e VAR={placeholder}` Docker env forwarding (`-e VAR` + `env`/`environment` entry), streaming 2 MB HTTP body enforcement via `ReadableStream`, offline curated skill matching during `search` cache fallback, GitHub Actions CI, and npm package metadata.
- v0.1.0 Multi-Agent, Project Plugin/Bundle & Security Audit Expansion (2026-11-30):
  - Added verified `claude` (Claude Code: `.mcp.json` / `~/.claude.json`, `.claude/skills/`, explicit `type: "stdio"|"http"|"sse"`, `${VAR}`) and `cursor` (Cursor: `.cursor/mcp.json` / `~/.cursor/mcp.json`, `.cursor/skills/`, `${env:VAR}`) adapters alongside `agy` and `opencode`.
  - Enabled `--scope project | global` for MCP installations across all 4 agents, automatically generating a native Antigravity plugin scaffold (`.agents/plugins/upakara/plugin.json` + `mcp_config.json`) when using `--agent agy --scope project`.
  - Added `src/core/audit.ts`, `upakara audit [target]`, and read-only `upakara_audit` MCP tool covering plaintext secret detection, unpinned runtime versions, over-privileged flags, recursive skill directory inspection (`SKILL.md` + `scripts/` + `references/`), read-only hooks auditing (`hooks.json` / Claude `settings.json`), and optional Layer 2 npm supply-chain metadata checks.



