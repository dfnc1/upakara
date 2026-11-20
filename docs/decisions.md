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



