# Roadmap & Milestones (M0 - M5)

| Milestone | Title | Scope | Status | Done When |
|---|---|---|---|---|
| **M0** | **Foundations & Research** | API verification, architecture design, PRD, security model, target agent config (`agy`). | **Completed** | All docs in `docs/` complete, verified against live endpoints, test plan defined. |
| **M1** | **Core Registry Client & Cache** | `src/core/sources/registry.ts`, `src/core/cache.ts`, Zod v4 schemas, tests with fixtures. | **Completed** | Can fetch and validate servers from registry; saves to cache; offline fallback passes tests. |
| **M2** | **CLI `search`, `info`, `new`** | Implement `search`, `info`, and `new` commands in `src/cli/` wiring to core registry & cache. | **Completed** | `upakara search`, `info <name>`, and `new` work smoothly in terminal with formatted output. |
| **M3** | **Project Detection (`scan`)** | `src/core/detect/rules.ts`, `scanner.ts`, and `upakara scan` command. | **Completed** | Running `scan` in repo with `package.json: pg` or `Dockerfile` suggests appropriate MCP servers. |
| **M4** | **Safe Installer (`install`)** | `src/core/install/agy.ts`, backup manager, diff viewer, `--dry-run`, interactive prompt. | **In Progress** | `upakara install <name>` prompts y/N, shows diff, creates `.bak`, safely updates `mcp_config.json`. Tested on real `agy`. |
| **M4** | **Safe Installer (`install`)** | `src/core/install/agy.ts`, backup manager, diff viewer, `--dry-run`, interactive prompt. | Planned | `upakara install <name>` prompts y/N, shows diff, creates `.bak`, safely updates `mcp_config.json`. Tested on real `agy`. |
| **M5** | **Packaging, Polish & Release** | `README.md`, packaging check, clean npx test run, safety audit, release v0.1.0 on npm. | Planned | `npx upakara` works on a clean machine without errors. |
