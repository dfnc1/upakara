# Product Requirements Document (PRD): Upakara

## 1. Problem Statement
Developers using AI coding agents struggle to discover, select, and safely configure the right Model Context Protocol (MCP) servers and Agent Skills for their projects. Ecosystem information is fragmented across official registries, GitHub repositories, and unofficial lists. Furthermore, manual configuration editing is error-prone, risks leaking secrets, and risks executing untrusted installation scripts without oversight.

Upakara solves this by acting as an intelligent setup assistant: it inspects local project files to detect needed capabilities, discovers verified tools from trusted registries, presents explicit diffs for user confirmation, and automatically configures the user's AI coding agent (`agy`).

## 2. Target Users & Scenarios
- **Primary Persona**: Software engineers using AI coding agents (starting with `agy` on Linux/WSL/macOS) who want relevant tools installed without spending hours researching registry manifests or editing JSON config files.

### User Scenarios
1. **Scenario 1: Project Onboarding (`scan` -> `install`)**
   A developer clones an existing Node.js repo with PostgreSQL and Docker. They run `upakara scan`. Upakara detects `pg` in `package.json` and `Dockerfile` in the root, suggesting `@contextflo/postgres-mcp` and Docker tools. The developer confirms installation; Upakara backs up `~/.gemini/config/mcp_config.json`, prompts for the required `DATABASE_URL` environment variable reference, and safely writes the entry.
2. **Scenario 2: Searching for Specialized Tools (`search` -> `info`)**
   A developer needs a tool for querying Redis. They run `upakara search redis`. Upakara queries the cached MCP registry, displays matching servers, their versions, and descriptions. Running `upakara info <name>` displays transport type, author, repository URL, and required permissions.
3. **Scenario 3: Keeping Up with Ecosystem Additions (`new`)**
   A developer runs `upakara new` at the beginning of the week. Upakara compares the current registry state with the last cached snapshot and displays a concise list of newly published MCP servers and skills.

## 3. MVP Goals & Success Metrics
### Goals
- Deliver a fast, zero-dependency-runtime CLI (`npx upakara` or `upk`) with 5 core commands: `search`, `info`, `install`, `scan`, `new`.
- Target exactly one AI coding agent for MVP: **`agy` (Google Antigravity CLI)**.
- Ensure 100% human-in-the-loop safety: no write operations or executions occur without explicit user confirmation.
- Work reliably offline by falling back to local cache when network requests fail.

### Success Metrics
- Time to discover and configure a detected project tool < 30 seconds.
- Zero config corruptions: 100% of config modifications are backed up with timestamped `.bak` files.
- Zero secret exposures: secrets are never printed in plain text or logged to disk.

## 4. MVP Commands & Acceptance Criteria

### 4.1 `upakara search <query>`
- **Description**: Search MCP servers and skills by keyword.
- **Acceptance Criteria**:
  - Queries local cache or official MCP registry (`https://registry.modelcontextprotocol.io/v0/servers?search=<query>&version=latest`).
  - Displays table or formatted list with tool name, version, type (`mcp` / `skill`), and short description.
  - **Empty Results**: When no match is found, prints `No tools found matching "<query>".` with exit code 0.
  - **Bad Input**: If `<query>` is empty or whitespace, prints usage guidance and exits with code 1.
  - **Offline / Network Timeout**: If network request fails or times out (default 5s), automatically falls back to cached results and prints warning: `[offline] Showing results from local cache.`
  - If offline and cache is empty, prints clear error: `Unable to connect to registry and local cache is empty.` with exit code 1.

### 4.2 `upakara info <name>`
- **Description**: Display detailed metadata and installation preview for a specific tool.
- **Acceptance Criteria**:
  - Displays name, version, author, repository URL, transport method (`stdio` / `streamable-http`), package manager hint (`npm`, `pypi`), runtime arguments, and required environment variables (flagging secrets).
  - **Tool Not Found**: If `<name>` does not exist in registry or cache, prints `Tool "<name>" not found.` with exit code 1.
  - **Offline**: Uses cached details if previously fetched.

### 4.3 `upakara install <name> [--dry-run]`
- **Description**: Inspect, confirm, and install tool configuration into `agy`.
- **Acceptance Criteria**:
  - Fetches manifest, constructs the target configuration snippet for `agy` (`~/.gemini/config/mcp_config.json` for MCP or `.agents/skills/<name>/` for skills).
  - Identifies required environment variables (e.g. `DATABASE_URL`) and prompts user for env var names.
  - Displays full JSON diff or file addition plan to terminal.
  - In `--dry-run` mode: prints the exact changes and exits without writing any file or creating backups.
  - In normal mode: prompts with interactive confirmation `Install <name>? (y/N)`. Defaults to `No`.
  - If rejected: exits cleanly without writing.
  - If accepted:
    1. Creates timestamped backup of existing config (e.g., `mcp_config.json.20261117_120000.bak`).
    2. Atomically writes the updated JSON configuration (formatted with 2-space indentation).
    3. Prints success confirmation and verification steps for `agy`.

### 4.4 `upakara scan`
- **Description**: Inspect current workspace directory for known project patterns and suggest matching tools.
- **Acceptance Criteria**:
  - Evaluates rules from `detect/rules.ts` against workspace root (e.g., `package.json` dependencies, `Dockerfile`, `.github/`, database config files).
  - Outputs a table of detected project signals and recommended MCP servers / skills.
  - If no signals match: prints `No known project patterns detected.` and exit code 0.
  - Offers option or prompt to inspect or install recommended tools.

### 4.5 `upakara new`
- **Description**: List servers and skills published since the previous check.
- **Acceptance Criteria**:
  - Reads timestamp of last local sync from `~/.upakara/cache.json`.
  - Queries latest registry list and diffs against previously recorded tool identifiers.
  - Displays list of new tools added since previous run.
  - If no new items found: prints `No new tools since last check on <date>.`

## 5. Non-Goals (Out of Scope for MVP)
- Hosting custom registry servers or proprietary backend infrastructure.
- Multi-agent config writers (Cursor, Windsurf, Claude Code, Cline are deferred to post-MVP; only `agy` in MVP).
- AI/LLM-based heuristics or remote code analysis during `scan` (only deterministic rule matching).
- Automated execution of install commands without user confirmation.

## 6. Risks & Assumptions
- **Assumption**: User has Node 20+ and `agy` installed.
- **Risk**: Official MCP Registry schema changes or becomes unreachable.
  - *Mitigation*: Strict Zod validation on incoming JSON; automatic local cache fallback.
- **Risk**: Malicious third-party MCP packages hosted on npm/pypi.
  - *Mitigation*: Mandatory diff display, explicit y/N confirmation, warnings on untrusted packages, `--dry-run`.
