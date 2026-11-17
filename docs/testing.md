# Testing Strategy & Guidelines

## 1. What Must Be Tested

Upakara enforces a clear boundary between pure core logic and CLI terminal glue:
- **Core Logic (`src/core/`)**: **Mandatory 100% test coverage** on critical paths.
  - Source fetching & Zod parsing (`sources/registry.ts`)
  - Cache persistence, TTL expiration, and diffing (`cache.ts`)
  - Project detection rules matching signals from files (`detect/rules.ts`, `detect/scanner.ts`)
  - Config generation, backup creation, and atomic writing (`install/agy.ts`, `install/backup.ts`)
- **CLI Glue (`src/cli/`)**: Thin wrappers around Commander and `@clack/prompts`. Manual verification and snapshot/integration smoke tests.

---

## 2. Test Execution Commands

```bash
# Run unit tests with Vitest
npm test

# Run tests in watch mode
npx vitest

# Run TypeScript typecheck without emitting
npm run typecheck

# Build CLI bundle
npm run build
```

---

## 3. Fixtures for External Data

Tests must **never** make live network requests to `registry.modelcontextprotocol.io` or GitHub.
Use static JSON fixtures in `tests/fixtures/`:

- `tests/fixtures/registry/search-postgres.json`: Real sample response from `/v0/servers?search=postgres&version=latest`.
- `tests/fixtures/registry/server-details.json`: Single server version details payload.
- `tests/fixtures/manifests/invalid-server.json`: Malformed JSON to test graceful Zod error handling.
- `tests/fixtures/workspaces/node-pg-project/`: Mock workspace containing dummy `package.json` with `"pg": "^8.0.0"`.
- `tests/fixtures/workspaces/docker-project/`: Mock workspace containing dummy `Dockerfile`.

Use Vitest's `vi.spyOn(globalThis, "fetch")` or mock responses using local fixture files.

---

## 4. Testing `install` Safely in Throwaway Directories

To test `upakara install` without touching the developer's real `~/.gemini/config/mcp_config.json`:
1. Use Node's `fs.mkdtempSync(path.join(os.tmpdir(), "upakara-test-"))` to create an isolated sandbox directory.
2. Parameterize config file paths in `src/core/install/agy.ts` so tests can pass a custom target directory.
3. Test assertions:
   - File was created with valid JSON and expected server keys.
   - Previous content was preserved (no keys lost).
   - Backup file `.bak` was generated when modifying existing config.
   - Clean up the temporary directory in `afterEach()`.
