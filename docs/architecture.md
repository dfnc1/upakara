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
│   │   ├── search.ts
│   │   ├── info.ts
│   │   ├── install.ts
│   │   ├── scan.ts
│   │   └── new.ts
│   └── index.ts                # Commander program entry point
├── core/                       # Pure TypeScript business logic (no CLI prompt coupling)
│   ├── cache.ts                # Cache reading, writing, and TTL invalidation
│   ├── types.ts                # Shared TypeScript interfaces & Zod schemas
│   ├── sources/
│   │   ├── registry.ts         # Official MCP Registry client (/v0/servers)
│   │   └── github.ts           # GitHub repository search / metadata fetcher
│   ├── detect/
│   │   ├── rules.ts            # Signal matching table & file inspection logic
│   │   └── scanner.ts          # Project scanner runner
│   └── install/
│       ├── agy.ts              # Antigravity CLI config generator & writer
│       ├── backup.ts           # Config backup helper with timestamping
│       └── diff.ts             # JSON diff calculator for review display
└── mcp/                        # (Post-MVP) MCP server wrapper exposing core tools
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
   - Wrap `fetch` calls in timeout controllers (default 5000ms).
   - If HTTP error or network timeout occurs, catch and attempt cache lookup. If cache exists, succeed with warning. If no cache exists, throw human-readable `RegistryConnectionError`.
2. **Untrusted Data & Schema Parsing**:
   - All external JSON must pass `zod` schema parsing (`safeParse`).
   - If schema validation fails, log warning with error details, skip invalid item or return `InvalidRegistryDataError`, never crash the entire CLI.
3. **File System & Permission Errors**:
   - Check write permissions before creating backups or updating configs.
   - If target directory does not exist (e.g. `~/.gemini/config/`), create parent directories with mode `0700`.

---

## 5. Future MCP Server Wrapper Reuse

Because `src/core/` has zero dependency on Commander or terminal stdout:
- A future `src/mcp/server.ts` can import `scanProject()`, `searchRegistry()`, `getToolInfo()`, and expose them as standard MCP tools (`upakara_scan`, `upakara_search`, `upakara_info`) to any AI agent.
- The core logic remains 100% reusable across CLI, IDE plugins, and agent servers.
