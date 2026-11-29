# Verified Data Sources

This document contains facts verified directly from live endpoints and official specifications.
All external data must be treated as untrusted input.

---

## 1. Official MCP Registry

- **Base URL**: `https://registry.modelcontextprotocol.io`
- **Documentation**: `https://registry.modelcontextprotocol.io/docs` (OpenAPI: `https://registry.modelcontextprotocol.io/openapi.yaml`)
- **Specification Schema**: `https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json`
- **Date Checked**: 2026-11-17

### Endpoints

| Method | Endpoint | Description | Auth Required? |
|---|---|---|---|
| `GET` | `/v0/servers` | Paginated list of servers. Filters: `search`, `version=latest`, `cursor`, `limit` | No |
| `GET` | `/v0/servers/{serverName}/versions` | List all available versions for a specific server | No |
| `GET` | `/v0/servers/{serverName}/versions/{version}` | Detailed manifest for a specific version (use `latest` for latest) | No |
| `POST` | `/v0/publish` | Publish or update a server | Yes (Registry JWT) |
| `PATCH` | `/v0/servers/{serverName}/status` | Update server status | Yes (Registry JWT) |

### Query Parameters for `/v0/servers`
- `search` (string, optional): Search query matching server names, descriptions, or titles.
- `version` (string, optional): Setting `version=latest` is **critical**. Without this filter, the registry returns every historical version of each matching server, and versions are string-sorted rather than semver-sorted.
- `cursor` (string, optional): Pagination cursor obtained from `metadata.nextCursor`.
- `limit` (integer, optional): Page size (default ~30).

### Authentication & Rate Limits
- **Authentication**: None required for read endpoints (`/v0/servers`, `/v0/servers/{name}/versions/{version}`).
- **Rate Limits**: Served via reverse proxy (nginx). No `x-ratelimit-*` headers are exposed on public GET requests. Standard HTTP 429 response is returned if traffic exceeds CDN/proxy thresholds.
- **Cache Header**: Exposes `x-registry-cache: HIT | MISS | STALE`.

### Response Shape (Live Sample from `/v0/servers?search=postgres&version=latest`)
```json
{
  "servers": [
    {
      "server": {
        "$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
        "name": "io.github.contextflo/postgres-mcp",
        "description": "Read-only Postgres: drop-in for the archived server-postgres, with schema context.",
        "title": "Postgres (read-only)",
        "repository": {
          "url": "https://github.com/contextflo/postgres-mcp",
          "source": "github"
        },
        "version": "0.1.4",
        "websiteUrl": "https://contextflo.com/postgres-mcp",
        "packages": [
          {
            "registryType": "npm",
            "identifier": "@contextflo/postgres-mcp",
            "version": "0.1.4",
            "transport": {
              "type": "stdio"
            },
            "environmentVariables": [
              {
                "description": "Postgres connection string. Use a read-only role.",
                "isRequired": true,
                "format": "string",
                "isSecret": true,
                "name": "DATABASE_URL"
              }
            ]
          }
        ],
        "remotes": [
          {
            "type": "streamable-http",
            "url": "https://example.com/mcp"
          }
        ]
      },
      "_meta": {
        "io.modelcontextprotocol.registry/official": {
          "status": "active",
          "statusChangedAt": "2026-09-28T04:40:23.837581Z",
          "publishedAt": "2026-09-28T04:40:23.837581Z",
          "updatedAt": "2026-09-28T04:40:23.837581Z",
          "isLatest": true
        }
      }
    }
  ],
  "metadata": {
    "nextCursor": "io.github.edelciomolina/postgres-mcp:1.7.0",
    "count": 30
  }
}
```

### Server Manifest Schema Highlights (`server.json`)
- `name` (string, required): Reverse-domain or namespaced server identifier (e.g., `io.github.owner/repo` or `ai.getvda/service`).
- `description` (string, required): Human-readable summary of the MCP server.
- `version` (string, required): Semver or release tag string.
- `packages` (array, optional): Local execution definitions:
  - `registryType`: `"npm"` | `"pypi"` | `"oci"` | etc.
  - `identifier`: Package name (e.g. `@contextflo/postgres-mcp`, `whoop-postgres-mcp`).
  - `version`: Package version string.
  - `transport`: `{ "type": "stdio" | "streamable-http" | "sse" }`.
  - `runtimeHint`: Optional runner hint (e.g., `"npx"`, `"uvx"`).
  - `packageArguments`: Array of arguments (positional or flags).
  - `environmentVariables`: Array of `{ name, description, isRequired, isSecret, format }`.
- `remotes` (array, optional): Remote endpoints:
  - `type`: `"streamable-http"` | `"sse"`.
  - `url`: Direct HTTP URL to the MCP endpoint (e.g. `https://example.com/mcp`).

---

## 2. Agent Skills Specification

- **Specification URL**: `https://agentskills.io/specification.md` (Index: `https://agentskills.io/llms.txt`)
- **Date Checked**: 2026-11-17

### Format & Layout
A skill is a directory containing a required `SKILL.md` file:
```text
skill-name/
├── SKILL.md          # Required: YAML frontmatter + markdown instructions
├── scripts/          # Optional: executable code (bash, python, node)
├── references/       # Optional: detailed technical docs
└── assets/           # Optional: templates, schemas, static resources
```

### `SKILL.md` Frontmatter Specification

| Field | Type | Required | Constraints & Description |
|---|---|---|---|
| `name` | string | **Yes** | 1-64 chars. Lowercase letters (`a-z`), numbers (`0-9`), and hyphens (`-`). No leading/trailing hyphen. No consecutive hyphens (`--`). Must match directory name. |
| `description` | string | **Yes** | 1-1024 chars. Non-empty. Describes what the skill does and when the agent should activate it. |
| `license` | string | No | Short license name (e.g. `Apache-2.0`, `MIT`) or reference to bundled license file. |
| `compatibility` | string | No | 1-500 chars. Environment requirements (e.g., `Requires git, docker, jq`). |
| `metadata` | object | No | Key-value mapping of string keys to string values (e.g. `author`, `version`). |
| `allowed-tools` | string | No | Space-separated list of pre-approved tools (Experimental). |

### Progressive Disclosure
1. **Discovery / Metadata** (~100 tokens): Agent reads only `name` and `description` to decide whether to activate.
2. **Instructions** (< 5000 tokens): Agent loads `SKILL.md` body only when activated.
3. **Resources**: Subdirectories (`references/`, `scripts/`, `assets/`) are loaded on-demand.

### Distribution
Distributed via git repositories, folder subdirectories in repos, or tar/zip archives. No central package registry exists yet; discovery is distributed.

---

## 3. GitHub API

- **Base URL**: `https://api.github.com`
- **Documentation**: `https://docs.github.com/rest`
- **Date Checked**: 2026-11-17

### Code Search API (`/search/code`)
- **Endpoint**: `GET https://api.github.com/search/code?q={query}`
- **Auth Requirement**: **STRICTLY REQUIRES AUTHENTICATION**. Unauthenticated calls return `HTTP 401 Unauthorized` (`{"message": "Requires authentication"}`).
- **Rate Limit**:
  - Authenticated with Personal Access Token (`GITHUB_TOKEN`): 30 requests per minute.
  - Unauthenticated: 0 (rejected).
- **Search Scope**: Requires scoped qualifiers (e.g., `q=filename:SKILL.md+repo:org/repo` or path qualifiers). Global unscoped search across all of GitHub is restricted.

### Repository Search API (`/search/repositories`)
- **Endpoint**: `GET https://api.github.com/search/repositories?q={query}`
- **Auth Requirement**: Optional (public).
- **Rate Limit**:
  - Authenticated: 30 requests per minute.
  - Unauthenticated: 10 requests per minute (and 60 requests per hour total core limit).
- **Raw URL Resolution**: When mapping GitHub Code Search `items`, Upakara converts `item.html_url` (`https://github.com/<owner>/<repo>/blob/<ref>/<path>`) into `https://raw.githubusercontent.com/<owner>/<repo>/<ref>/<path>` rather than hardcoding `main`.

### Verified Public Skill Catalog (`anthropics/skills` & `upakara/curated`)
- **Date Checked**: 2026-11-25
- Verified public `anthropics/skills` repository (`https://api.github.com/repos/anthropics/skills/contents/skills`, HTTP 200) for:
  - `frontend-design/SKILL.md` (mapped to `frontend-ui`)
  - `pdf/SKILL.md` (mapped to `document-processing`)
  - `mcp-builder/SKILL.md` (`mcp-builder`)
  - `webapp-testing/SKILL.md` (`webapp-testing`)
- Built-in curated skills (`antislop`, `security-audit`, `codebase-researcher`, `database-architect`, `python-engineer`, `go-engineer`, `rust-engineer`) ship full multi-section `SKILL.md` content in `src/core/sources/curated-skills.ts` (`upakara/curated`) so offline and online installs both write complete instructions.

---

## 4. skills.sh Directory

- **Website**: `https://www.skills.sh`
- **Host**: Vercel (Next.js Application)
- **Date Checked**: 2026-11-17

### API Availability
- **Public REST API**: **DOES NOT EXIST** (`[UNVERIFIED: No public API documented]`).
- **Data Transport**: Next.js App Router Server Components (RSC). The website embeds skill records directly inside React flight streaming chunks in HTML (`self.__next_f.push(...)`).
- **Fragility Warning**: Scraping `skills.sh` requires parsing private RSC flight payloads or HTML DOM. This is extremely fragile, violates standard API contracts, and will break whenever Vercel updates the frontend bundle or data pipeline.
- **Decision**: Upakara MVP **will not** scrape `skills.sh`. Skills will be sourced from standard git repositories or explicit registry manifests.

---

## 5. Competitive Landscape & Upakara Value Proposition

| Tool | Focus | Discovery Mechanism | Config Installation | Gap / Missing |
|---|---|---|---|---|
| `smithery` CLI | MCP servers only | Proprietary Smithery registry | Writes Claude / Cursor config | No project file scanning (`scan`); no Agent Skills support (`SKILL.md`). |
| `mcpm` / `mcp-get` | MCP servers only | Community lists / GitHub | Writes MCP config files | No project-based automatic recommendations; no skill lifecycle. |
| `skills` CLI (Vercel) | Skills only (`npx skills add`) | Curated GitHub repos | Copies skill folders to agent dirs | No MCP server support; no automatic project stack detection. |
| Agent built-in (e.g. `claude mcp`, `agy`) | Single agent internal config | Manual user commands | Local configuration | User must already know what server/skill exists and what flags to pass. |

### Upakara's Distinct Advantage
1. **Project-Aware Scanning (`upakara scan`)**: Analyzes existing project files (`package.json`, `Dockerfile`, `.github`, SQL migrations, documents) to suggest exact tools needed without manual searching.
2. **Dual Ecosystem Support**: Manages both **MCP Servers** and **Agent Skills (`SKILL.md`)** in a single tool.
3. **Safety-First Flow**: Always shows full configuration diff, environment variable prompts, and command strings, requiring explicit y/N confirmation with `--dry-run` and automatic config backups.
4. **Offline Cache Diffing (`upakara new`)**: Notifies users of newly published servers and skills without spamming remote networks.
