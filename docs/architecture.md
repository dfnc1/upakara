# Architecture: Upakara

## 1. System Overview & Data Flow

Upakara separates command-line user interaction from core business logic, enabling future interfaces (such as an embedded MCP server wrapper) to reuse core functions without modification.

```
       CLI Layer (src/cli/)
  [commander + @clack/prompts]
                |
                v
       Core Layer (src/core/)
  +-------------+--------------+
  |             |              |
  v             v              v
Detect       Install        Sources
(detect/)   (install/)     (sources/)
  |             |              |
  |             |              +---------> [Official MCP Registry]
  |             |              |           (fetch + Zod validation)
  |             v              v
  |         Target Config   Local Cache (~/.upakara/)
  |         (~/.gemini/)    (cache.json)
  +-------------+--------------+
```

### Data Flow Steps
1. **User Request**: User runs CLI command (e.g. `upakara scan` or `upakara search postgres`).
2. **CLI Layer (`src/cli/`)**:
   - Parses flags and arguments using Commander.
   - Delegates business execution to appropriate Core service.
   - Handles interactive user prompts (@clack/prompts) and terminal output formatting.
3. **Core Services (`src/core/`)**:
   - **`sources/`**: Communicates with external APIs (Official MCP Registry). Validates untrusted responses using Zod v4 schemas.
   - **`cache.ts`**: Persists fetched registries and manifests in `~/.upakara/cache.json`. Returns cached records on network failure or offline mode.
   - **`detect/`**: Reads project workspace files (e.g. `package.json`, `Dockerfile`) and evaluates deterministic signal rules.
   - **`install/`**: Generates exact config modifications for the target agent (`agy`), executes backups, and writes atomic updates.

---

## 2. Module Boundaries & Directory Layout

```text
src/
├── cli/                        # Thin CLI handlers; handles terminal I/O only
│   ├── commands/
│   │   ├── audit.ts
│   │   ├── doctor.ts
│   │   ├── info.ts
│   │   ├── install.ts
│   │   ├── list.ts
│   │   ├── new.ts
│   │   ├── scan.ts
│   │   ├── search.ts
│   │   ├── serve.ts
│   │   └── uninstall.ts
│   ├── format.ts
│   └── index.ts                # Commander program entry point
├── core/                       # Pure TypeScript business logic (no CLI prompt coupling)
│   ├── audit.ts                # Security audit engine (MCP, full skills, hooks, npm supply-chain)
│   ├── cache.ts                # Cache reading, writing, TTL validation, and diffing
│   ├── doctor.ts               # Diagnostic checks across config, PATH, env, skills, cache
│   ├── types.ts                # Shared TypeScript interfaces & Zod schemas
│   ├── sources/
│   │   ├── registry.ts         # Official MCP Registry client (/v0/servers)
│   │   ├── github.ts           # GitHub SKILL.md search & raw markdown fetcher
│   │   └── curated-skills.ts   # Verified curated Agent Skills catalog
│   ├── skills/
│   │   ├── parser.ts           # SKILL.md YAML frontmatter & description parser
│   │   └── types.ts
│   ├── detect/
│   │   ├── rules.ts            # Deterministic signal matching table (14 rules)
│   │   └── scanner.ts          # Project scanner runner with deduplication
│   └── install/
│       ├── adapter.ts          # AgentAdapter registry (agy, opencode, claude, cursor)
│       ├── agy.ts              # Antigravity CLI config, project plugin & skill adapter
│       ├── claude.ts           # Claude Code (.mcp.json / ~/.claude.json) adapter
│       ├── cursor.ts           # Cursor (.cursor/mcp.json, ${env:VAR}) adapter
│       ├── opencode.ts         # OpenCode (opencode.json, mcp.servers) adapter
│       ├── skill.ts            # Skill installer, lister, and uninstaller
│       ├── security.ts         # Slug traversal guard, risk scanner, streaming 2MB HTTP cap
│       ├── backup.ts           # Config/skill backup helper with timestamping
│       ├── diff.ts             # JSON diff calculator for review display
│       └── types.ts
└── mcp/                        # Read-only stdio JSON-RPC MCP server wrapper
    └── server.ts               # Exposes upakara_scan, _search, _info, _doctor, _audit
```

---

## 3. Cache Storage & Invalidation

### Location & Format
- **Path**: `~/.upakara/cache.json` (created automatically if missing).
- **Structure**:
  ```json
  {
    "version": 1,
    "lastSyncedAt": "2026-11-17T12:00:00.000Z",
    "servers": [
      {
        "id": "io.github.contextflo/postgres-mcp",
        "name": "io.github.contextflo/postgres-mcp",
        "version": "0.1.4",
        "description": "...",
        "manifest": { ... },
        "firstSeenAt": "2026-11-17T12:00:00.000Z"
      }
    ]
  }
  ```

### Cache Invalidation Strategy
- **TTL (Time to Live)**: Default 24 hours.
- **Stale-While-Revalidate**:
  - If network is available and TTL expired, fetch fresh data and update cache in background or inline.
  - If network fails, serve existing cache regardless of age and notify user (`[offline] Using cached data`).
- **Diff Detection for `new`**:
  - The `new` command tracks `firstSeenAt` and compares entries against `lastSyncedAt`.

---

## 4. Error Handling Strategy

1. **Network Failures**:
   - Wrap `fetch` calls in timeout controllers (default 10000ms).
   - If HTTP error or network timeout occurs, catch and attempt cache lookup. If cache exists, succeed with warning. If no cache exists, throw human-readable `RegistryConnectionError`.
2. **Untrusted Data & Schema Parsing**:
   - All external JSON must pass `zod` schema parsing (`safeParse`).
   - If schema validation fails, log warning with error details, skip invalid item or return `InvalidRegistryDataError`, never crash the entire CLI.
3. **File System & Permission Errors**:
   - Check write permissions before creating backups or updating configs.
   - If target directory does not exist (e.g. `~/.gemini/config/`), create parent directories with mode `0700`.

---

## 5. Embedded Read-Only MCP Server (`src/mcp/server.ts`)

Because `src/core/` has zero dependency on Commander or terminal stdout:
- `src/mcp/server.ts` exposes `upakara_scan`, `upakara_search`, `upakara_info`, and `upakara_doctor` over stdio JSON-RPC 2.0 via `upakara serve`.
- All exposed MCP tools are strictly read-only (no automatic configuration writes or installs).
