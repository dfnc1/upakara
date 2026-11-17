# Project Detection Rules

Detection rules map workspace file signatures to recommended MCP servers and agent skills.

| Signal (File / Dependency) | Match Type | Suggested Tool | Tool Type | Verified Identifier / Source | Notes |
|---|---|---|---|---|---|
| `package.json`: `"pg"` or `"postgres"` | Dependency | Postgres MCP | `mcp` | `io.github.contextflo/postgres-mcp` | Read-only SQL query & schema inspection. |
| `docker-compose.yml` with `postgres` image | File content | Postgres MCP | `mcp` | `io.github.contextflo/postgres-mcp` | Local containerized postgres detected. |
| `.github/` directory | Path exists | GitHub MCP | `mcp` | `github.com/modelcontextprotocol/servers/tree/main/src/github` | Repository PR, issue, and branch management. |
| `Dockerfile` or `docker-compose.yml` | Path exists | Docker MCP | `mcp` | `github.com/modelcontextprotocol/servers/tree/main/src/docker` | Container and volume lifecycle inspection. |
| `*.docx`, `*.xlsx`, `*.pptx`, `*.pdf` | Glob pattern | Document Skills | `skill` | `skills/document-processing` | Extract text, tables, and convert formats. |
| `package.json`: `"prisma"` or `prisma/schema.prisma` | Dependency / Path | Prisma / Database MCP | `mcp` | `io.github.contextflo/postgres-mcp` | Database schema tooling. |
| `package.json`: `"redis"` or `ioredis` | Dependency | Redis MCP | `mcp` | `github.com/modelcontextprotocol/servers/tree/main/src/redis` | Key-value store exploration and cache inspection. |

---

## Evaluation Strategy
1. **Rule Engine**: `src/core/detect/rules.ts` evaluates signals in priority order.
2. **Deterministic Only**: In MVP, matching is strictly deterministic (file existence, regex on package.json, or glob matching). No heuristic LLM inference.
3. **Multi-match Aggregation**: Multiple signals can trigger simultaneously (e.g. both Docker and Postgres). Upakara groups suggestions clearly in `upakara scan`.
