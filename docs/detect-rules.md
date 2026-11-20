# Project Detection Rules

Detection rules map workspace file signatures to recommended MCP servers and agent skills.

| Signal (File / Dependency) | Match Type | Suggested Tool | Tool Type | Verified Identifier / Source | Notes |
|---|---|---|---|---|---|
| `package.json`: `"pg"`, `"postgres"`, `"prisma"`, `"typeorm"`, `"knex"`, `"sequelize"` | Dependency | Postgres MCP + Database Architect | `mcp` + `skill` | `io.github.contextflo/postgres-mcp`, `skill:database-architect` | Read-only SQL inspection + schema/migration best practices. |
| `docker-compose.yml` with `postgres` image | File content | Postgres MCP + Database Architect | `mcp` + `skill` | `io.github.contextflo/postgres-mcp`, `skill:database-architect` | Local containerized postgres detected. |
| `prisma/schema.prisma` | Path exists | Postgres MCP + Database Architect | `mcp` + `skill` | `io.github.contextflo/postgres-mcp`, `skill:database-architect` | Prisma schema detected. |
| `.github/` directory | Path exists | GitHub MCP | `mcp` | `github.com/modelcontextprotocol/servers/tree/main/src/github` | Repository PR, issue, and branch management. |
| `Dockerfile` or `docker-compose.yml` | Path exists | Docker MCP | `mcp` | `github.com/modelcontextprotocol/servers/tree/main/src/docker` | Container and volume lifecycle inspection. |
| `package.json`: `"redis"`, `"ioredis"`, `"@redis/client"` or compose `redis` image | Dependency / File content | Redis MCP | `mcp` | `github.com/modelcontextprotocol/servers/tree/main/src/redis` | Key-value store exploration and cache inspection. |
| `*.docx`, `*.xlsx`, `*.pptx`, `*.pdf` | Glob pattern | Document Processing | `skill` | `skills/document-processing` | Extract text, tables, and convert formats. |
| `package.json`: `next`, `nuxt`, `vite`, `vue`, `svelte`, `@sveltejs/kit`, `astro`, `react` or framework config (`next.config.*`, `vite.config.*`, `svelte.config.js`, `nuxt.config.*`, `astro.config.*`) | Dependency / Path | Chrome DevTools MCP + Context7 Docs MCP + Frontend UI | `mcp` + `skill` | `io.github.ChromeDevTools/chrome-devtools-mcp`, `io.github.upstash/context7`, `skill:frontend-ui` | Verified official Chrome DevTools & Context7 MCP servers + UI skill. |
| `pyproject.toml`, `requirements.txt`, `Pipfile`, `setup.py` | Path exists | Context7 Docs MCP + Python Engineer | `mcp` + `skill` | `io.github.upstash/context7`, `skill:python-engineer` | Up-to-date Python docs + Python engineering skill. |
| `go.mod` | Path exists | Context7 Docs MCP + Go Engineer | `mcp` + `skill` | `io.github.upstash/context7`, `skill:go-engineer` | Up-to-date Go docs + Go engineering skill. |
| `Cargo.toml` | Path exists | Context7 Docs MCP + Rust Engineer | `mcp` + `skill` | `io.github.upstash/context7`, `skill:rust-engineer` | Up-to-date Rust crate docs + Rust engineering skill. |

---

## Evaluation Strategy
1. **Rule Engine**: `src/core/detect/rules.ts` evaluates signals in priority order.
2. **Deterministic Only**: In MVP, matching is strictly deterministic (file existence, regex on package.json, or glob matching). No heuristic LLM inference.
3. **Multi-match Aggregation**: Multiple signals can trigger simultaneously (e.g. both Docker and Postgres). Upakara groups suggestions clearly in `upakara scan`.
