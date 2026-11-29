import type { SkillManifest } from "../skills/types.js";

export const CURATED_SKILLS: SkillManifest[] = [
  {
    name: "antislop",
    description: "Anti Slop: Rules for AI Coding Agents to avoid generic and repetitive AI patterns.",
    version: "1.0.0",
    author: "upakara",
    repository: "upakara/curated",
    sourceUrl: "",
    rawContent: `---
name: antislop
description: Anti Slop: Rules for AI Coding Agents to avoid generic and repetitive AI patterns.
version: 1.0.0
author: upakara
---

# Anti Slop Engineering Rules

Keep edits concrete, minimal, and grounded in existing repository conventions.

## Core Guidelines
1. **No filler or speculative abstractions**: Solve the concrete requirement without creating unused wrapper layers, speculative configuration flags, or redundant helper classes.
2. **Respect existing style**: Match naming conventions, error-handling idioms, and module boundaries already established in the codebase.
3. **Verify before claiming**: Never assume APIs, flags, or file paths—read them directly and confirm with typechecks and tests.
4. **Concise comments only**: Explain *why* a non-obvious constraint exists rather than narrating obvious line-by-line code behavior.
`,
  },
  {
    name: "security-audit",
    description: "Security guidance and vulnerability review for codebases, APIs, CLI tools, and libraries.",
    version: "1.0.0",
    author: "upakara",
    repository: "upakara/curated",
    sourceUrl: "",
    rawContent: `---
name: security-audit
description: Security guidance and vulnerability review for codebases, APIs, CLI tools, and libraries.
version: 1.0.0
author: upakara
---

# Security Audit Workflow

Apply defensive review practices before shipping changes to APIs, CLI tools, or infrastructure code.

## Audit Checklist
1. **Input & Path Validation**: Validate external JSON/YAML/CLI inputs against explicit schemas; guard filesystem writes against \`../\` path traversal.
2. **Command & Injection Hygiene**: Avoid unescaped shell interpolation (\`sh -c\`, \`eval\`). Prefer parameterized APIs and argument arrays.
3. **Credential Hygiene**: Never hardcode tokens, API keys, or connection strings; reference environment variables (\`\${VAR}\`) and redact secrets from logs.
4. **Supply-Chain Review**: Inspect install scripts, postinstall hooks, remote endpoints, and required permissions before trusting third-party packages.
`,
  },
  {
    name: "codebase-researcher",
    description: "Systematic codebase exploration, architectural mapping, and dependency analysis for AI agents.",
    version: "1.0.0",
    author: "upakara",
    repository: "upakara/curated",
    sourceUrl: "",
    rawContent: `---
name: codebase-researcher
description: Systematic codebase exploration, architectural mapping, and dependency analysis for AI agents.
version: 1.0.0
author: upakara
---

# Codebase Research Protocol

Map unfamiliar codebases systematically before proposing or making modifications.

## Investigation Steps
1. **Start at Entry Points**: Inspect package manifests, CLI entry files, routers, or server startup modules to trace execution flow.
2. **Separate Core vs Glue**: Identify where pure business logic resides versus transport, CLI, or UI adapters.
3. **Trace Data Contracts**: Follow schemas, DTOs, and persistence formats across module boundaries.
4. **Cite Exact Evidence**: Ground findings in verified file paths, symbol names, and observed test results.
`,
  },
  {
    name: "database-architect",
    description: "Database schema design, query optimization, migration management, and PostgreSQL best practices.",
    version: "1.0.0",
    author: "upakara",
    repository: "upakara/curated",
    sourceUrl: "",
    rawContent: `---
name: database-architect
description: Database schema design, query optimization, migration management, and PostgreSQL best practices.
version: 1.0.0
author: upakara
---

# Database Architect

Design reliable relational schemas, safe migrations, and predictable query execution plans.

## Guidelines
1. **Safe Migrations**: Make schema changes additive and backward-compatible first; avoid destructive drops or long table locks in production paths.
2. **Indexing & Plans**: Inspect \`EXPLAIN (ANALYZE, BUFFERS)\` for hot queries; choose composite index column order carefully based on equality and range predicates.
3. **Data Integrity**: Enforce \`NOT NULL\`, foreign keys, \`CHECK\` constraints, and unique indexes at the database level rather than relying solely on application checks.
4. **Read-Only Exploration**: Use least-privilege read-only credentials when inspecting live schemas via MCP tools.
`,
  },
  {
    name: "document-processing",
    description: "Extract text, parse tables, and convert Office/PDF document formats safely.",
    version: "1.0.0",
    author: "anthropics",
    repository: "anthropics/skills",
    sourceUrl: "https://raw.githubusercontent.com/anthropics/skills/main/skills/pdf/SKILL.md",
    rawContent: `---
name: document-processing
description: Extract text, parse tables, and convert Office/PDF document formats safely.
version: 1.0.0
author: anthropics
---

# Document Processing

Extract structured text, tables, and metadata from PDF, DOCX, XLSX, and PPTX documents cleanly and reproducibly.

## Workflow
1. **Inspect Format & Encoding**: Determine whether a PDF contains selectable text or scanned images before choosing extraction tools.
2. **Preserve Structure**: Maintain headings, table column alignment, and numeric formatting when converting spreadsheets or documents to Markdown/JSON.
3. **Treat Documents as Untrusted Input**: Sanitize extracted filenames and avoid executing embedded macros or scripts in Office files.
`,
  },
  {
    name: "frontend-ui",
    description: "Modern web UI engineering, component architecture, responsive layout, and accessibility practices.",
    version: "1.0.0",
    author: "anthropics",
    repository: "anthropics/skills",
    sourceUrl: "https://raw.githubusercontent.com/anthropics/skills/main/skills/frontend-design/SKILL.md",
    rawContent: `---
name: frontend-ui
description: Modern web UI engineering, component architecture, responsive layout, and accessibility practices.
version: 1.0.0
author: anthropics
---

# Frontend UI Engineering

Build crisp, accessible, responsive web interfaces grounded in semantic HTML and clear visual hierarchy.

## Engineering Standards
1. **Semantic Accessibility**: Use native landmarks, buttons, labels, keyboard focus rings, and sufficient color contrast (WCAG AA).
2. **Responsive Layout**: Design mobile-first fluid grids without horizontal overflow; verify breakpoints and interactive states.
3. **Component Boundaries**: Keep presentation components pure, localize state, and avoid unnecessary layout shifts or render waterfalls.
`,
  },
  {
    name: "python-engineer",
    description: "Pythonic architecture, static typing, virtual environments, pytest workflows, and packaging best practices.",
    version: "1.0.0",
    author: "upakara",
    repository: "upakara/curated",
    sourceUrl: "",
    rawContent: `---
name: python-engineer
description: Pythonic architecture, static typing, virtual environments, pytest workflows, and packaging best practices.
version: 1.0.0
author: upakara
---

# Python Engineer

Write clean, type-checked, reproducible Python applications and libraries.

## Standards
1. **Environment Isolation**: Respect the project's configured environment manager (\`uv\`, \`poetry\`, \`venv\`, or \`pipenv\`) rather than modifying global site-packages.
2. **Static Typing**: Annotate public functions and data models with standard \`typing\` / \`pydantic\` / \`dataclasses\` and verify with \`mypy\` or \`pyright\`.
3. **Testing & Linting**: Run \`pytest\` on isolated fixtures without hitting external networks, and enforce formatting/linting with \`ruff\`.
`,
  },
  {
    name: "go-engineer",
    description: "Idiomatic Go design, concurrency safety, error handling, and go test/vet verification workflows.",
    version: "1.0.0",
    author: "upakara",
    repository: "upakara/curated",
    sourceUrl: "",
    rawContent: `---
name: go-engineer
description: Idiomatic Go design, concurrency safety, error handling, and go test/vet verification workflows.
version: 1.0.0
author: upakara
---

# Go Engineer

Build idiomatic, race-free Go services and CLI tools with explicit error handling.

## Standards
1. **Explicit Errors**: Wrap errors with context via \`fmt.Errorf("...: %w", err)\`; check and handle every returned error cleanly.
2. **Concurrency & Context**: Propagate \`context.Context\` for cancellation and timeouts; avoid goroutine leaks and verify shared state with \`go test -race ./...\`.
3. **Verification**: Run \`gofmt\`, \`go vet ./...\`, and table-driven tests before finishing changes.
`,
  },
  {
    name: "rust-engineer",
    description: "Ownership-safe Rust architecture, Cargo workspace hygiene, clippy linting, and zero-cost abstraction patterns.",
    version: "1.0.0",
    author: "upakara",
    repository: "upakara/curated",
    sourceUrl: "",
    rawContent: `---
name: rust-engineer
description: Ownership-safe Rust architecture, Cargo workspace hygiene, clippy linting, and zero-cost abstraction patterns.
version: 1.0.0
author: upakara
---

# Rust Engineer

Design memory-safe, ergonomic Rust crates with clean ownership boundaries and thorough compiler checks.

## Standards
1. **Fallible Paths**: Return \`Result<T, E>\` with structured error enums (\`thiserror\` / \`anyhow\`) instead of panicking with \`.unwrap()\` in library or CLI runtime code.
2. **Ownership & Borrowing**: Prefer borrowing slices (\`&str\`, \`&[T]\`) in function parameters over unnecessary \`.clone()\` allocations.
3. **Verification**: Validate changes with \`cargo fmt --check\`, \`cargo clippy --all-targets\`, and \`cargo test\`.
`,
  },
  {
    name: "mcp-builder",
    description: "Guide for creating high-quality Model Context Protocol (MCP) servers with clean tool schemas and error handling.",
    version: "1.0.0",
    author: "anthropics",
    repository: "anthropics/skills",
    sourceUrl: "https://raw.githubusercontent.com/anthropics/skills/main/skills/mcp-builder/SKILL.md",
    rawContent: `---
name: mcp-builder
description: Guide for creating high-quality Model Context Protocol (MCP) servers with clean tool schemas and error handling.
version: 1.0.0
author: anthropics
---

# MCP Server Builder

Build well-documented, deterministic MCP servers with clear tool boundaries and strict input validation.

## Design Rules
1. **Focused Tool Surface**: Expose cohesive, action-oriented tools with clear JSON Schemas and concise descriptions.
2. **Structured Errors**: Return actionable error messages with \`isError: true\` instead of crashing the stdio transport.
3. **Stdio Hygiene**: Never write human logs to \`stdout\` when using stdio transport; reserve \`stdout\` exclusively for JSON-RPC frames.
`,
  },
  {
    name: "webapp-testing",
    description: "Toolkit and workflow for verifying local web applications with Playwright browser automation and trace checks.",
    version: "1.0.0",
    author: "anthropics",
    repository: "anthropics/skills",
    sourceUrl: "https://raw.githubusercontent.com/anthropics/skills/main/skills/webapp-testing/SKILL.md",
    rawContent: `---
name: webapp-testing
description: Toolkit and workflow for verifying local web applications with Playwright browser automation and trace checks.
version: 1.0.0
author: anthropics
---

# Webapp Testing with Playwright

Verify frontend flows end-to-end using deterministic selectors, clean server lifecycle management, and console/network checks.

## Testing Practices
1. **Resilient Locators**: Prefer role, label, and \`data-testid\` locators over brittle CSS/XPath chains.
2. **Clean Startup/Teardown**: Ensure dev servers are started reliably and cleaned up after test execution.
3. **Assert Real Outcomes**: Verify visible UI state, HTTP responses, and absence of uncaught console errors.
`,
  },
];
