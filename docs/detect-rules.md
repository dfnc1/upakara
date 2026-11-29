# Project Detection Rules

Detection rules map workspace file signatures to recommended MCP servers and agent skills.

| Signal (File / Dependency) | Match Type | Suggested Tool | Tool Type | Verified Identifier / Source | Notes |
|---|---|---|---|---|---|
| `package.json`: `"pg"`, `"postgres"`, `"prisma"`, `"typeorm"`, `"knex"`, `"sequelize"` | Dependency | Postgres MCP + Database Architect | `mcp` + `skill` | `io.github.contextflo/postgres-mcp`, `skill:database-architect` | Read-only SQL inspection + schema/migration best practices. |
| `docker-compose.yml` with `postgres` image | File content | Postgres MCP + Database Architect | `mcp` + `skill` | `io.github.contextflo/postgres-mcp`, `skill:database-architect` | Local containerized postgres detected. |
| `prisma/schema.prisma` | Path exists | Postgres MCP + Database Architect | `mcp` + `skill` | `io.github.contextflo/postgres-mcp`, `skill:database-architect` | Prisma schema detected. |
| `.github/` directory | Path exists | GitHub MCP | `mcp` | `io.github.github/github-mcp-server` | Repository PR, issue, and branch management. |
| `Dockerfile` or `docker-compose.yml` | Path exists | Docker MCP | `mcp` | `io.github.alisaitteke/docker-mcp` | Container and volume lifecycle inspection. |
| `package.json`: `"redis"`, `"ioredis"`, `"@redis/client"` or compose `redis` image | Dependency / File content | Redis MCP | `mcp` | `io.github.redis/mcp-redis` | Key-value store exploration and cache inspection. |
| `*.docx`, `*.xlsx`, `*.pptx`, `*.pdf` | Glob pattern | Document Processing | `skill` | `skill:document-processing` | Extract text, tables, and convert formats. |
| `package.json`: `next`, `nuxt`, `vite`, `vue`, `svelte`, `@sveltejs/kit`, `astro`, `react` or framework config (`next.config.*`, `vite.config.*`, `svelte.config.js`, `nuxt.config.*`, `astro.config.*`) | Dependency / Path | Chrome DevTools MCP + Context7 Docs MCP + Frontend UI | `mcp` + `skill` | `io.github.ChromeDevTools/chrome-devtools-mcp`, `io.github.upstash/context7`, `skill:frontend-ui` | Verified official Chrome DevTools & Context7 MCP servers + UI skill. |
| `pyproject.toml`, `requirements.txt`, `Pipfile`, `setup.py` | Path exists | Context7 Docs MCP + Python Engineer | `mcp` + `skill` | `io.github.upstash/context7`, `skill:python-engineer` | Up-to-date Python docs + Python engineering skill. |
| `go.mod` | Path exists | Context7 Docs MCP + Go Engineer | `mcp` + `skill` | `io.github.upstash/context7`, `skill:go-engineer` | Up-to-date Go docs + Go engineering skill. |
| `Cargo.toml` | Path exists | Context7 Docs MCP + Rust Engineer | `mcp` + `skill` | `io.github.upstash/context7`, `skill:rust-engineer` | Up-to-date Rust crate docs + Rust engineering skill. |
| `package.json`: `"@playwright/test"`, `"playwright"` or `playwright.config.{ts,js,mjs}` | Dependency / Path | Playwright MCP + Webapp Testing | `mcp` + `skill` | `io.github.microsoft/playwright-mcp`, `skill:webapp-testing` | Browser automation and E2E Playwright workflows. |
| `package.json`: `"@supabase/supabase-js"`, `"@supabase/ssr"`, `"supabase"` or `supabase/config.toml` | Dependency / Path | Supabase MCP + Database Architect | `mcp` + `skill` | `com.supabase/mcp`, `skill:database-architect` | Supabase management, SQL, and schema best practices. |
| `package.json`: `"mongodb"`, `"mongoose"` or compose `mongo` image | Dependency / File content | MongoDB MCP | `mcp` | `io.github.fean-developer/mongodb-readonly-mcp` | Read-only MongoDB collection inspection. |
| `package.json`: `"better-sqlite3"`, `"sqlite3"`, `"@libsql/client"`, `"sql.js"` or `*.sqlite` / `*.db` | Dependency / Glob | SQLite MCP | `mcp` | `io.github.arifulislamat/database-mcp-sqlite` | SQLite schema exploration and query inspection. |
| `package.json`: `"wrangler"`, `"@cloudflare/workers-types"` or `wrangler.{toml,json,jsonc}` | Dependency / Path | Cloudflare MCP | `mcp` | `com.cloudflare.mcp/mcp` | Cloudflare Workers docs, KV/D1/R2 bindings, and observability. |

---

## Evaluation Strategy
1. **Rule Engine**: `src/core/detect/rules.ts` evaluates signals deterministically.
2. **Deduplication**: `src/core/detect/scanner.ts` deduplicates signals by `identifier` and merges `matchedFile` and `reason` across rules (for example, `io.github.upstash/context7` across polyglot stacks or `skill:database-architect` across Postgres and Supabase).
3. **Installed Awareness**: `scan` checks the target agent's configured MCP servers and installed skills to annotate already-active tools (`✓ installed`).
