# Decision log
- Name: Upakara (alias upk).
  - Meaning: Inspired by Sanskrit/Old Javanese upakāra ("aid, service; preparation"). Status: [UNVERIFIED] in Zoetmulder's Old Javanese-English Dictionary / KBBI until verified in physical/lexical dictionary.
  - npm availability: `upakara` verified available (HTTP 404 on registry.npmjs.org/upakara, checked 2026-11-17). `upk` exists as an unrelated package; binary alias `upk` in `package.json` `bin` is preserved locally.
- Stack: TypeScript 5, Node 20+ (tested on Node v24.22.1, bash 5.3.9 on WSL Linux), ESM, tsup, vitest, commander, @clack/prompts, zod v4.
- First target agent: `agy` (Google Antigravity CLI). One agent only for MVP.
- Install flow: always show diff and details, prompt for explicit y/N confirmation, then write. Full `--dry-run` support. Always create backups before editing agent configs.
- Output language: English first for CLI output, error messages, and documentation. Multi-language/Indonesian support deferred to post-MVP.
- Project License: Recommended MIT (standard permissive open-source license for developer tooling).

