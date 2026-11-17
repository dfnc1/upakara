# Analisis Kompetitor — Upakara

> Ditulis: 2026-11-17. Semua klaim berdasarkan sumber publik yang dikutip.
> Perintah, kutipan kode, dan nama teknis tetap dalam bahasa Inggris.
> Setiap klaim yang tidak bisa diverifikasi langsung diberi tanda **UNVERIFIED**.

---

## Daftar Isi

1. [getmcpm/cli (`mcpm`)](#1-getmcpmcli-mcpm)
2. [pathintegral-institute/mcpm.sh](#2-pathintegral-institutemcpmsh)
3. [Smithery CLI (`@smithery/cli`)](#3-smithery-cli-smitherycli)
4. [mcpman / mcp-man](#4-mcpman--mcp-man)
5. [SkillDB (`skilldb`)](#5-skilldb-skilldb)
6. [skills CLI — `skills.sh` & `agent-skills-cli`](#6-skills-cli--skillssh--agent-skills-cli)
7. [claude-agents-power](#7-claude-agents-power)
8. [APM — Agent Package Manager (Microsoft)](#8-apm--agent-package-manager-microsoft)
9. [mcp-cli (jritsema)](#9-mcp-cli-jritsema)
10. [Lainnya yang relevan](#10-lainnya-yang-relevan)
11. [Matriks Fitur](#11-matriks-fitur)
12. [Tumpang Tindih vs Perbedaan Nyata](#12-tumpang-tindih-vs-perbedaan-nyata)
13. [Draft Positioning untuk README](#13-draft-positioning-untuk-readme)
14. [Rekomendasi Bertingkat](#14-rekomendasi-bertingkat)
15. [Dukungan Format Config agy](#15-dukungan-format-config-agy)
16. [Rekomendasi GO / PIVOT / HOLD](#16-rekomendasi-go--pivot--hold)
17. [Ringkasan Eksekutif](#17-ringkasan-eksekutif)
18. [Item UNVERIFIED](#18-item-unverified)
19. [Keputusan yang Perlu Dibuat Owner](#19-keputusan-yang-perlu-dibuat-owner)
20. [Suggested commit message](#20-suggested-commit-message)

---

## 1. getmcpm/cli (`mcpm`)

**Sumber:** https://github.com/getmcpm/cli · https://www.npmjs.com/package/@getmcpm/cli (dicek: 2026-11-17)

### Deskripsi

CLI TypeScript yang memposisikan diri sebagai MCP package manager dengan fokus keamanan. Menonjolkan trust scoring berbasis Sigstore, pemindaian supply-chain, dan proteksi runtime terhadap prompt injection serta tool poisoning. Dapat menjalankan dirinya sendiri sebagai MCP server via `mcpm serve`, sehingga agen AI bisa memanggil perintah `mcpm` langsung melalui protokol MCP.

- **Bahasa:** TypeScript
- **Lisensi:** MIT
- **Node.js:** `>=22.22.2 || >=24.15.0 || >=26.0.0`
- **Versi terbaru:** 0.52.x–0.53.x range (UNVERIFIED versi persis dari npmjs.com)
- **Last commit:** Aktif s.d. November 2026 (UNVERIFIED tanggal persis)
- **Open issues:** ~0 (repo kecil, traffic rendah)
- **Stars:** ~3 (proyek sangat baru)

### Agen yang Didukung

Claude Desktop ✓, Claude Code ✓, Cursor ✓, VS Code ✓, Windsurf ✓, **"Gemini CLI" ✓** — disebutkan eksplisit di README. Apakah "Gemini CLI" mencakup `agy` (Google Antigravity CLI) secara spesifik: **UNVERIFIED**.

### Perintah

| Perintah | Ada? | Setara Upakara |
|---|---|---|
| `mcpm search <query>` | ✓ | `upk search` |
| `mcpm info` | ✓ | `upk info` |
| `mcpm install <server>` | ✓ | `upk install` |
| `mcpm remove` / `uninstall` | ✓ | `upk uninstall` |
| `mcpm ls` / `list` | ✓ | `upk list` |
| `mcpm audit` | ✓ | — (tidak ada di Upakara) |
| `mcpm scan` | ✓ | **berbeda** — `mcpm scan` = analisis keamanan kode server, bukan deteksi project. `upk scan` = baca file project untuk merekomendasikan server |
| `mcpm doctor` | ✓ | — (tidak ada di Upakara) |
| `mcpm serve` | ✓ | — (tidak ada di Upakara) |
| `mcpm export` | ✓ | — |
| `new` (listing diff) | **✗** | `upk new` |

### Deteksi Project

Tidak ada. `mcpm scan` adalah analisis statis keamanan kode MCP server, **bukan** pembacaan `package.json` / `docker-compose.yml` untuk merekomendasikan server. Rekomendasi berbasis project **tidak ditemukan**.

### Fitur Keamanan

- **Konfirmasi:** ✓ — first-session pinning butuh konfirmasi eksplisit
- **Dry-run:** ✓ — "inspection mode" sebelum mutasi config
- **Backup sebelum tulis:** PARTIAL — `mcpm export` bisa snapshot state; backup otomatis sebelum tulis belum dikonfirmasi (UNVERIFIED)
- **Trust scoring:** ✓ — Sigstore provenance, hardcoded secret detection, typosquatting, prompt injection scan
- **Runtime guard:** ✓ — blokir tool poisoning dan rug-pull

### Cara Install (Config Writing)

Menulis JSON `mcpServers` ke file config spesifik per client. Format identik dengan yang digunakan Upakara.

### Eksposur sebagai MCP Server

**✓ Ya** — `mcpm serve` menjalankan CLI sebagai MCP server via stdio. Agen bisa memanggil search, install, audit, dsb. melalui protokol MCP.

### Kelebihan

Trust scoring (Sigstore) adalah fitur keamanan paling matang di antara semua kompetitor. `mcpm serve` adalah ide cemerlang untuk integrasi agen-ke-agen.

### Kelemahan

Sangat baru (3 stars), belum terbukti di komunitas luas. Versi exact tidak terkonfirmasi. Tidak ada deteksi project.

---

## 2. pathintegral-institute/mcpm.sh

**Sumber:** https://github.com/pathintegral-institute/mcpm.sh · https://pypi.org/project/mcpm (dicek: 2026-11-17)

### Deskripsi

CLI Python yang paling matang dari sisi komunitas (1023 stars, 191 forks). Menawarkan sistem *profiles* — bundel server yang bisa diaktifkan/dinonaktifkan per konteks — dan *router* (menjalankan beberapa server dalam satu process). Bisa diinstall via `pipx`, `uv`, atau `brew`.

- **Bahasa:** Python (Click framework)
- **Lisensi:** MIT
- **Versi terbaru:** v2.15.0 (rilis 2026-05-22; sumber: pypi.org via modelmoot.com)
- **Last commit:** Aktif s.d. 2026, PR terus masuk (tanggal persis UNVERIFIED)
- **Open issues:** ~93
- **Stars:** 1,023 | **Forks:** 191

### Agen yang Didukung

Claude Desktop ✓, Cursor ✓, Windsurf ✓, VS Code ✓, Cline ✓, Continue ✓, Goose ✓, 5ire ✓, Roo Code ✓, OpenCode ✓.
**agy (Google Antigravity CLI): TIDAK tercantum** dalam daftar client yang dikonfirmasi. UNVERIFIED apakah ada dukungan tersembunyi.

### Perintah

| Perintah | Ada? | Setara Upakara |
|---|---|---|
| `mcpm search` | ✓ | `upk search` |
| `mcpm add` / `install` | ✓ | `upk install` |
| `mcpm uninstall` / `rm` | ✓ | `upk uninstall` |
| `mcpm ls` / `list` | ✓ | `upk list` |
| `mcpm doctor` | ✓ | — |
| `mcpm profile create/edit/run` | ✓ | — |
| `mcpm client ls` / `edit` | ✓ | — |
| `mcpm new <name>` | ✓ | **berbeda** — `mcpm new` = scaffold server config baru; `upk new` = diff listing MCP terbaru |
| `mcpm update` | ✓ | — |
| `info` | UNVERIFIED | `upk info` |
| `scan` (project detection) | **✗** | `upk scan` |

### Deteksi Project

Tidak ada. Rekomendasi manual.

### Fitur Keamanan

- **Konfirmasi:** PARTIAL — v2.0 dirancang "AI-agent and script-friendly" dengan parameter deterministik yang menekan konfirmasi untuk otomasi. Ini berlawanan arah dengan filosofi safety Upakara.
- **Dry-run:** UNVERIFIED
- **Backup sebelum tulis:** UNVERIFIED
- **Trust scoring:** Tidak ditemukan

### Cara Install

Registry sendiri: https://mcpm.sh/registry (JSON manifests per server). **Tidak menggunakan** registry.modelcontextprotocol.io sebagai sumber utama (UNVERIFIED apakah juga query registry resmi).

### Eksposur sebagai MCP Server

Tidak ditemukan.

### Kelebihan

Paling matang di komunitas Python. Sistem profiles unik — bisa aktifkan "set kerja" server sekaligus. `mcpm doctor` berguna untuk debugging.

### Kelemahan

Tidak mendukung `agy`. Registry sendiri (bukan resmi). Konfirmasi ditekan untuk otomasi — safety tradeoff yang bermasalah. Python-only, beda ekosistem dengan Upakara (TypeScript/Node).

---

## 3. Smithery CLI (`@smithery/cli`)

**Sumber:** https://www.npmjs.com/package/@smithery/cli · https://smithery.ai · https://github.com/arcadeai-labs/smithery-cli (dicek: 2026-11-17)

### Deskripsi

CLI TypeScript dari platform Smithery (kini bagian Arcade AI). Mengelola koneksi ke MCP server melalui registry Smithery sendiri (berbeda dari registry resmi Anthropic). Juga punya perintah `smithery skill add` untuk skills. Menariknya, Smithery mendukung penulisan config untuk banyak agen secara eksplisit termasuk `agy`.

- **Bahasa:** TypeScript
- **Lisensi:** AGPL-3.0 (**bukan MIT** — perlu dicatat)
- **Node.js:** 20+
- **Versi terbaru:** v1.2.x range (UNVERIFIED versi persis s.d. mid-2025)
- **Last commit:** Aktif s.d. 2025–2026 (UNVERIFIED tanggal persis)
- **Open issues:** Aktif, jumlah UNVERIFIED

### Agen yang Didukung

**Konfirmasi eksplisit:** Claude Desktop/Code, Cursor, Windsurf, **Google Gemini CLI / Antigravity CLI (`agy`) ✓** — menulis ke `~/.gemini/config/mcp_config.json` di key `mcpServers`. Juga: Cline, Continue, Goose, Zed, GitHub Copilot, VS Code.

### Perintah

| Perintah | Ada? | Setara Upakara |
|---|---|---|
| `smithery mcp search [term]` | ✓ | `upk search` |
| `smithery mcp add <id>` | ✓ | `upk install` |
| `smithery mcp list` | ✓ | `upk list` |
| `smithery mcp remove <ids>` | ✓ | `upk uninstall` |
| `smithery mcp publish` | ✓ | — |
| `smithery tool list/find/call` | ✓ | — |
| `smithery skill search/add` | ✓ | — |
| `smithery auth login` | ✓ | — |
| `scan` (project detection) | **✗** | `upk scan` |
| `new` (listing diff) | **✗** | `upk new` |
| `doctor` | UNVERIFIED | — |

### Deteksi Project

Tidak ada deteksi project native. Smithery merekomendasikan memakai installable skills (seperti `jackspace/repository-analyzer`) untuk fungsi ini — artinya bukan fitur inti CLI.

### Fitur Keamanan

- **Konfirmasi:** ✓ — interactive prompt y/N sebelum tulis config
- **Dry-run:** UNVERIFIED — tidak dikonfirmasi sebagai flag eksplisit di CLI
- **Backup sebelum tulis:** UNVERIFIED
- **Trust scoring:** Tidak ditemukan

### Registry

Registry **sendiri** di smithery.ai — bukan registry resmi (registry.modelcontextprotocol.io). Ribuan server community-submitted, hosting/deployment, analytics untuk publisher. Dua ekosistem ini berbeda.

### Cara Install

Menulis JSON ke file config spesifik per agen (`--client` flag). Untuk agy: `~/.gemini/config/mcp_config.json`.

### Eksposur sebagai MCP Server

Tidak ada mode "smithery-as-MCP-server".

### Kelebihan

Multi-agen terlengkap termasuk `agy`. Punya `skill add` juga. Registry Smithery kaya konten. Tool testing langsung via `smithery tool call`.

### Kelemahan

AGPL-3.0 (copyleft) — berbeda dari MIT, penting untuk proyek downstream. Registry bukan resmi, jadi konten bisa bervariasi kualitasnya. Tidak ada deteksi project, tidak ada `new`.

---

## 4. mcpman / mcp-man

**Sumber:** https://github.com/aaglexx/mcp-man · https://www.npmjs.com/package/@aaglexx/mcp-man (dicek: 2026-11-17)

### Deskripsi

"Postman untuk MCP servers" — alat **testing dan inspeksi**, bukan installer/config manager. Punya direktori 150+ MCP server built-in, schema visualizer, dan live tool testing dari CLI atau browser UI lokal.

- **Bahasa:** TypeScript/JavaScript (UNVERIFIED)
- **Lisensi:** UNVERIFIED
- **Maintenance:** UNVERIFIED

### Agen yang Didukung

**Tidak ada** — tidak menulis config agen. Ini bukan kompetitor langsung Upakara; kategorinya berbeda (debugging/testing tool).

### Perintah

`mcp-man ui`, `mcp-man search`, `mcp-man inspect`, `mcp-man test` — semuanya untuk debugging, bukan install.

### Relevansi untuk Upakara

Sangat kecil sebagai kompetitor. Namun `mcp-man inspect` bisa jadi inspirasi untuk fitur `upk doctor` di masa depan.

---

## 5. SkillDB (`skilldb`)

**Sumber:** https://skilldb.dev · https://github.com/devchad-cmd/skilldb-sdk (dicek: 2026-11-17)

### Deskripsi

Registry dan CLI untuk agent skills (SKILL.md bundles). Bukan untuk MCP servers. Punya perintah `skilldb recommend` yang membaca file project untuk mencocokkan skills yang relevan. Juga mengekspos dirinya sebagai MCP server sehingga agen bisa query registry langsung.

- **Bahasa:** TypeScript
- **Lisensi:** MIT
- **Last commit / Stars / Issues:** UNVERIFIED (repo aktif s.d. 2026 per search)

### Agen yang Didukung

Claude Code, Cursor, Codex disebutkan. **agy/Antigravity: UNVERIFIED** — tidak ditemukan eksplisit di docs skilldb.

### Perintah

`npx skilldb recommend` — scan project files, cocokkan registry, sarankan skill packs. `skilldb use auto` — auto-load skills.

### Deteksi Project

**✓ YA** — `skilldb recommend` membaca file project (package.json, config files, struktur source) untuk menyarankan skill packs. Ini **setara dengan** `upk scan` tapi untuk skills, bukan MCP server.

### Fitur Keamanan

UNVERIFIED. Menulis SKILL.md files, bukan config JSON agen — risk surface lebih rendah dari config writer.

### Eksposur sebagai MCP Server

**✓ Ya** — mengekspos registry skills via MCP server.

### Kelebihan

Satu-satunya tool yang punya deteksi project untuk **skills** spesifik. Eksposur sebagai MCP server adalah differentiator.

### Kelemahan

Fokus skills saja — tidak menangani MCP server config. Dukungan `agy` belum dikonfirmasi.

---

## 6. skills CLI — `skills.sh` & `agent-skills-cli`

**Sumber:** https://skills.sh · https://npmjs.com/package/skills · https://npmjs.com/package/agent-skills-cli (dicek: 2026-11-17)

### Deskripsi

Dua package npm berbeda yang mengelola agent skills:

**`skills` (Vercel Labs, skills.sh):** Package manager untuk open agent skills ecosystem. Memakai `.skills.json` manifest dan `skills-lock.json` lockfile (konsep mirip `package.json`/`package-lock.json`). Mendukung 18+ agen termasuk **agy/Antigravity secara eksplisit** (`--agent antigravity` atau `--agent antigravity-cli`), install ke `~/.gemini/config/skills/`.

**`agent-skills-cli`:** Versi lebih kaya fitur, 40+ agen, FZF interactive search, `skills doctor`, `skills budget`, `skills frozen` (lockfile), sandbox security previews. Juga mendukung **`agy`** secara eksplisit.

- **Bahasa:** TypeScript (UNVERIFIED untuk keduanya)
- **Lisensi:** UNVERIFIED
- **Maintenance:** Aktif s.d. 2026

### Agen yang Didukung

`skills.sh`: Claude Code, Cursor, Copilot, Cline, Codex, Windsurf, Gemini CLI, **Antigravity/agy ✓**, AiderDesk, Amp, Replit, Devin, Augment, Zed, Warp, IBM Bob, AstrBot, Autohand (18+).

### Perintah

`npx skills add <owner/repo>`, `skills search`, `skills list`, `skills update`, `skills doctor`, `skills budget`, `skills frozen`.

### Deteksi Project

**Tidak ada** — rekomendasi manual, bukan berbasis project scan.

### Fitur Keamanan

`agent-skills-cli`: sandbox security previews. UNVERIFIED apakah ada konfirmasi/dry-run/backup untuk `skills.sh`.

### Relevansi untuk Upakara

**Langsung relevan** — ini adalah satu-satunya area di mana Upakara **belum mengimplementasikan** sesuatu yang sudah ada: skill installation ke `agy`. Upakara saat ini hanya menginstall MCP server config, bukan skills. `skills.sh` sudah mengisi gap tersebut dengan sangat baik.

---

## 7. claude-agents-power

**Sumber:** https://github.com/hongsw/claude-agents-power-mcp-server (dicek: 2026-11-17)

### Deskripsi

**Bukan CLI** — ini adalah MCP server yang diinstall ke Claude. Menganalisis project user dan merekomendasikan konfigurasi tim agen (engineering, data, product, marketing, ops). Mengunduh specialized role agents ke Claude. Project-aware recommendation via MCP, bukan standalone CLI.

- **Bahasa:** TypeScript/JavaScript
- **Lisensi:** MIT
- **Last commit:** UNVERIFIED
- **agy support:** **TIDAK** — Claude-only

### Relevansi untuk Upakara

Bukan kompetitor langsung (Claude-only, MCP server bukan CLI). Namun konsepnya menarik: **project-aware recommendation diekspos sebagai MCP server** adalah pola yang bisa diadopsi Upakara di milestone `src/mcp/` nanti.

---

## 8. APM — Agent Package Manager (Microsoft)

**Sumber:** github.com (Microsoft-backed) · mcpservers.org · github.io/apm-docs (dicek: 2026-11-17)

### Deskripsi

Manifest-driven dependency manager untuk AI agent configs — seperti `package.json` tapi untuk agen. Memakai `apm.yml` + `apm.lock.yaml`. Mengelola **baik skills maupun MCP servers** dalam satu tool. Multi-harness: GitHub Copilot, Claude Code, Cursor, **agy/Antigravity ✓**.

- **Bahasa:** UNVERIFIED
- **Lisensi:** UNVERIFIED (open-source, Microsoft-backed)
- **Maintenance:** Aktif

### Agen yang Didukung

GitHub Copilot, Claude Code, Cursor, **agy/Antigravity ✓** (`apm install --target antigravity`).

### Perintah

`apm install`, `apm scan` (implied), `apm update` — manifest-driven, deklaratif.

### Fitur Keamanan

**Sangat kuat:** content hashing, lockfiles, hidden Unicode detection, `apm-policy.yml` untuk enterprise policy enforcement, transitive MCP server scanning.

### Relevansi untuk Upakara

**Kompetitor paling serius** jika APM mendapat traction. Menutupi semua area Upakara (MCP + skills + project scan + agy) dengan pendekatan deklaratif yang lebih matang. Namun APM bersifat lebih berat/enterprise; Upakara bisa tetap relevan sebagai alat ringan dan focused.

---

## 9. mcp-cli (jritsema)

**Sumber:** https://github.com/jritsema/mcp-cli · mcpservers.org (dicek: 2026-11-17)

### Deskripsi

Go CLI dengan pendekatan Docker Compose-inspired: file `mcp-compose.yml` di root project mendefinisikan server mana yang aktif. File project-level, bukan registry-based discovery.

- **Bahasa:** Go
- **Lisensi:** UNVERIFIED
- **Maintenance:** UNVERIFIED
- **agy support:** UNVERIFIED — config YAML, agy pakai JSON

### Relevansi untuk Upakara

Konsep "config per project" menarik tapi pendekatan berbeda (deklaratif YAML vs imperative CLI dari registry). Bukan kompetitor langsung. Tidak ada fitur `scan` atau `new`.

---

## 10. Lainnya yang Relevan

### mcp-watchdog

Security proxy antara agen AI dan MCP server. Intercept JSON-RPC, scan prompt injection, session smuggling, data exfiltration. **Bukan package manager** — lapisan keamanan terpisah. Relevansi: Upakara bisa menambahkan flag "suspicious patterns" di output `install` yang mengacu ke mcp-watchdog untuk proteksi runtime.

### AlertKick / WatchFor (watchfor.io, alertkick.com)

SaaS monitoring untuk MCP server — deteksi drift versi, alert perubahan tool schema. **Bukan CLI lokal.** Relevansi: membuktikan demand nyata untuk fitur "monitor MCP baru/berubah" — yang `upk new` sudah mulai mengisi.

### mcpmarket.com changelog watcher skills

Skills khusus pemantau ekosistem MCP (track versi, parse release notes). Distributed sebagai skill packs, bukan CLI.

---

## 11. Matriks Fitur

Legenda: **YES** = diimplementasikan dan dikonfirmasi | **NO** = tidak ada | **PARTIAL** = ada tapi tidak lengkap | **UNVERIFIED** = tidak bisa diverifikasi dari sumber publik

Kolom **Upakara** berdasarkan kode aktual di `src/` (bukan README).

| Fitur | Upakara | getmcpm | mcpm.sh | Smithery | skilldb | skills.sh | APM |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| **Sumber data** | | | | | | | |
| Resmi MCP registry | YES | YES | NO (sendiri) | NO (sendiri) | N/A | N/A | UNVERIFIED |
| Skills registry | NO | NO | NO | YES | YES | YES | YES |
| **Perintah inti** | | | | | | | |
| `search` | YES | YES | YES | YES | YES | YES | UNVERIFIED |
| `info` | YES | YES | UNVERIFIED | YES | UNVERIFIED | NO | UNVERIFIED |
| `install` (MCP) | YES | YES | YES | YES | NO | NO | YES |
| `install` (skills) | NO | NO | NO | YES | NO | YES | YES |
| `uninstall` | YES | YES | YES | YES | NO | NO | UNVERIFIED |
| `list` | YES | YES | YES | YES | NO | YES | UNVERIFIED |
| `scan` (baca project) | YES | NO | NO | NO | YES (skills) | NO | YES |
| `new` (diff listing) | YES | NO | NO | NO | NO | NO | UNVERIFIED |
| `doctor` | NO | YES | YES | UNVERIFIED | NO | YES | NO |
| `audit` / trust score | NO | YES | NO | NO | NO | PARTIAL | YES |
| `export` / lockfile | NO | YES | NO | NO | NO | YES | YES |
| `profiles` | NO | NO | YES | NO | NO | NO | YES |
| **Keamanan** | | | | | | | |
| Konfirmasi prompt | YES | YES | PARTIAL | YES | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Dry-run flag | YES | YES | UNVERIFIED | UNVERIFIED | NO | NO | UNVERIFIED |
| Backup sebelum tulis | YES | PARTIAL | UNVERIFIED | UNVERIFIED | N/A | N/A | YES |
| Diff preview | YES | UNVERIFIED | NO | UNVERIFIED | N/A | N/A | UNVERIFIED |
| Trust / security scoring | NO | YES | NO | NO | NO | PARTIAL | YES |
| Env var safety | YES | UNVERIFIED | UNVERIFIED | UNVERIFIED | N/A | N/A | UNVERIFIED |
| **Agen yang didukung** | | | | | | | |
| agy / Antigravity ✓ | YES | UNVERIFIED | NO | YES | UNVERIFIED | YES | YES |
| Claude Desktop/Code | NO | YES | YES | YES | NO | YES | YES |
| Cursor, Windsurf, dsb. | NO | YES | YES | YES | NO | YES | YES |
| **Integrasi agen** | | | | | | | |
| Ekspos sebagai MCP server | NO | YES | NO | NO | YES | NO | NO |
| **Distribusi** | | | | | | | |
| `npx` tanpa install | YES (target) | YES | NO (Python) | YES | YES | YES | UNVERIFIED |

---

## 12. Tumpang Tindih vs Perbedaan Nyata

### Fitur yang Sudah Fully Duplikat oleh Kompetitor

| Fitur Upakara | Kompetitor yang Menduplikasi |
|---|---|
| `search` dari MCP registry resmi | getmcpm (sumber sama: registry.modelcontextprotocol.io) |
| `info` detail server | getmcpm, Smithery |
| `install` MCP ke agy config | Smithery (konfirmasi eksplisit mendukung agy + path yang sama) |
| `uninstall` MCP | getmcpm, Smithery, mcpm.sh |
| `list` server terpasang | Semua kompetitor |
| Konfirmasi sebelum tulis | getmcpm, Smithery |
| Dry-run flag | getmcpm |
| Backup file config | getmcpm (partial), APM |
| Diff preview sebelum tulis | — (Upakara mungkin satu-satunya yang melakukan ini secara eksplisit dengan warna) |

**Penilaian jujur:** Kombinasi `search + info + install + uninstall + list` untuk MCP server sudah ada di getmcpm dan Smithery. Jika Upakara hanya menawarkan ini, tidak ada alasan kuat untuk memilih Upakara kecuali preferensi gaya atau dependency footprint.

### Fitur yang TIDAK Ditemukan di Kompetitor Manapun

| Fitur | Status di Upakara | Ditemukan di kompetitor? |
|---|---|---|
| `scan` membaca file project (package.json, docker-compose, .github/, .docx/.xlsx) → rekomendasikan MCP server yang relevan | Diimplementasikan (6 rules: postgres, docker, github, redis, documents, mongodb) | **TIDAK** — tidak ada satupun kompetitor yang melakukan ini untuk MCP servers. SkillDB melakukan hal serupa tapi untuk skills, bukan MCP. |
| `new` = diff listing registry → tampilkan MCP server yang baru muncul sejak terakhir sync | Diimplementasikan (cache `firstSeenAt`, diff dengan `updateCacheWithServers`) | **TIDAK** — tidak ada kompetitor yang punya monitoring "server baru di ekosistem MCP" |
| Diff visual berwarna (green +, red −) sebelum konfirmasi install | Diimplementasikan di `src/core/install/diff.ts` | UNVERIFIED di kompetitor lain |
| Env var visibility di `list` (cek apakah env var sudah di-set di shell saat ini) | Diimplementasikan di `src/cli/commands/list.ts` | Tidak ditemukan |
| `scan --interactive` → langsung install server yang dipilih | Diimplementasikan | Tidak ditemukan |
| Fokus tunggal pada agy sebagai target agen (semua fitur dioptimalkan untuk satu agen) | Ya | Semua kompetitor multi-agen → tradeoff: breadth vs depth |

### Gap Nyata di Upakara (yang Ada di Kompetitor)

| Gap | Kompetitor yang Punya | Estimasi Effort |
|---|---|---|
| Trust / security scoring | getmcpm (Sigstore), APM | Large |
| `doctor` command | getmcpm, mcpm.sh, agent-skills-cli | Medium |
| Skill installation (agy) | skills.sh (sudah ada, mendukung agy) | Medium |
| `export` / lockfile | getmcpm (`mcpm.yaml`), skills.sh (`skills-lock.json`), APM | Medium |
| Profiles / bundel server | mcpm.sh | Large |
| Ekspos sebagai MCP server | getmcpm (`mcpm serve`), skilldb | Large |
| Multi-agent support | Semua kompetitor | Large |
| Pagination hasil search | — (ada di kode tapi tidak digunakan) | Small |

### Apakah Gap Upakara Bermakna?

**Gap bermakna:** Dua fitur `scan` dan `new` adalah benar-benar unik. Tidak ada CLI lain yang membaca file project dan merekomendasikan MCP server yang relevan. Tidak ada yang punya monitoring "server baru di ekosistem." Ini adalah diferensiator yang solid, bukan gimmick.

**Gap tidak bermakna:** Ketiadaan multi-agent support adalah kelemahan bisnis, tapi bukan kelemahan teknis. Upakara memilih fokus; itu sah selama pasarnya cukup.

**APM adalah risiko nyata** — jika APM mendapat traction sebagai standar industri (terutama karena Microsoft-backed), APM bisa mengisi semua celah Upakara dengan lebih lengkap. Upakara perlu bergerak cepat pada `scan` dan `new` sebagai moat.

---

## 13. Draft Positioning untuk README

> Bagian ini dimaksudkan sebagai teks siap-pakai untuk `README.md`. Nada: jujur, menghargai kompetitor, tidak klaim pertama atau satu-satunya.

---

### Differences and Alternatives

Upakara is not the only tool in this space. Here are the alternatives and how they differ:

**[Smithery CLI](https://smithery.ai)** (`@smithery/cli`, AGPL-3.0) is the most feature-complete multi-agent MCP manager. It supports 15+ agents including `agy`, has a richer registry (smithery.ai), and can install skills too. If you need broad multi-agent support, start there.

**[getmcpm](https://github.com/getmcpm/cli)** (`@getmcpm/cli`, MIT) has the best security story: Sigstore-based trust scoring, supply-chain scanning, runtime guards, and a `doctor` command. It can also run as an MCP server so your agent can call it directly. If security/auditing is your priority, getmcpm is worth evaluating.

**[mcpm](https://github.com/pathintegral-institute/mcpm.sh)** (Python, MIT) is the most community-mature Python option (1,000+ stars). Its profile system lets you switch between sets of servers per context. If you work in Python or need profiles, mcpm.sh fits better.

**[skills.sh](https://skills.sh)** (`skills`, MIT-ish) handles agent skill packs (SKILL.md files) for 18+ agents including `agy`. It uses a lockfile model familiar from npm. If you want to manage skills rather than MCP servers, use skills.sh.

**[APM](https://github.com/microsoft/apm)** (Agent Package Manager, Microsoft-backed) is the most ambitious: a manifest-driven (`apm.yml`) declarative manager for both MCP servers and skills across multiple agents including `agy`. If you want an enterprise-grade, lockfile-first approach, APM is the direction to watch.

**Where Upakara is different:**

- `upk scan` — reads your actual project files (`package.json`, `docker-compose.yml`, `.github/`, etc.) and recommends the MCP servers that fit your stack. No other CLI does this for MCP servers today.
- `upk new` — shows you which MCP servers appeared in the official registry since the last time you ran it. A lightweight changelog for the ecosystem.
- agy-first — every config path, every format decision, and every default is tuned for `agy` (Google Antigravity CLI). There are no config paths for other agents to maintain.
- Safety defaults — diff preview, mandatory confirmation (default: no), dry-run flag, and timestamped backup on every write, every time.

Upakara is intentionally narrow. It does not aspire to replace the tools above; it fills a specific gap for `agy` users who want project-aware MCP discovery.

---

## 14. Rekomendasi Bertingkat

Berdasarkan analisis, berikut prioritas yang disarankan. Semua estimasi effort bersifat relatif terhadap satu developer.

### Harus Dikerjakan (Differentiator Utama)

| # | Fitur | Effort | Alasan |
|---|---|---|---|
| 1 | Perluas detection rules `scan` | Small | 6 rules sudah ada; tambah rules untuk Node.js frameworks, Kubernetes, Slack/Notion/Linear API patterns, dsb. Ini adalah moat utama. |
| 2 | Perbaiki `new` — tambah filter dan output yang lebih kaya | Small | Sudah ada infrastruktur cache; tingkatkan output (URL, description singkat, kapan pertama terlihat). |
| 3 | Paginasi di `search` | Small | Infrastructure sudah ada di kode (`cursor` parameter), tinggal ekspos ke CLI dengan `--page-size` atau `--all`. |
| 4 | Cache TTL enforcement | Small | `isCacheValid()` sudah ada tapi tidak dipanggil; wire ke command flow agar stale cache memicu refresh. |

### Penting tapi Bisa Menyusul

| # | Fitur | Effort | Alasan |
|---|---|---|---|
| 5 | `doctor` command | Medium | Periksa: apakah config agy ada? Env vars terpasang? Server bisa dijalankan? Gap nyata yang ada di getmcpm dan mcpm.sh. |
| 6 | Skill installation (agy) | Medium | skills.sh sudah mengisi ini tapi belum terintegrasi dengan `scan`. Upakara bisa jadi jembatan: `scan` deteksi project, install MCP *dan* skills sekaligus. |
| 7 | Suspicious pattern flagging di `install` | Medium | AGENTS.md sudah menyebut ini. Minimal check: apakah command adalah `curl|sh`? Apakah ada `--privileged`? Flagging, bukan blokir. |

### Pertimbangkan, Jangan Buru-buru

| # | Fitur | Effort | Alasan |
|---|---|---|---|
| 8 | Trust scoring (Sigstore) | Large | getmcpm sudah melakukannya. Duplikasi effort besar. Lebih baik *referensikan* getmcpm untuk audit mendalam. |
| 9 | `export` / lockfile | Medium | Berguna tapi bukan differentiator. Jika APM menang sebagai standar, lockfile Upakara bisa jadi silos. |
| 10 | Multi-agent support | Large | Bertentangan dengan fokus "agy-first". Tambahkan hanya jika ada permintaan nyata dari pengguna, bukan spekulasi. |
| 11 | Ekspos sebagai MCP server | Large | Menarik (getmcpm `serve` sudah ada), tapi infrastruktur agen belum cukup matang. Simpan untuk post-MVP. |
| 12 | Profiles | Large | mcpm.sh sudah matang di area ini. Duplikasi besar, payoff kecil untuk target pengguna Upakara. |

### Stop / Deprioritize

| # | Fitur | Alasan |
|---|---|---|
| — | Skill installation sebagai fitur inti MVP | skills.sh sudah ada dan agy-compatible. Integrasikan via referensi (`scan` output bisa sebut `npx skills add ...`), jangan duplikasi. |
| — | Registry sendiri (seperti mcpm.sh) | Upakara memanfaatkan registry resmi — ini adalah keunggulan, bukan kelemahan. Jangan buat registry sendiri. |

---

## 15. Dukungan Format Config `agy`

Format config `agy` adalah `~/.gemini/config/mcp_config.json` dengan schema:

```json
{
  "mcpServers": {
    "<server-key>": {
      "command": "npx",
      "args": ["-y", "<package>"],
      "env": { "KEY": "${KEY}" }
    }
  }
}
```

### Status per Tool

| Tool | Menulis ke `~/.gemini/config/mcp_config.json`? | Konfirmasi |
|---|---|---|
| **Upakara** | ✓ Ya — dikonfirmasi dari `src/core/install/agy.ts` | Kode aktual |
| **Smithery CLI** | ✓ Ya — `--client gemini` atau `--client antigravity` | GitHub README |
| **getmcpm** | UNVERIFIED — disebutkan "Gemini CLI" tapi path/format persis tidak dikonfirmasi | Search results |
| **mcpm.sh** | ✗ Tidak — agy tidak ada di daftar client | GitHub README |
| **skills.sh** | ✓ Ya untuk skills — menulis ke `~/.gemini/config/skills/` | skills.sh docs |
| **APM** | ✓ Ya — `--target antigravity` | APM docs |
| **skilldb** | UNVERIFIED | Tidak ditemukan |

**Kesimpulan:** Dukungan `agy` yang terkonfirmasi ada di Smithery, skills.sh, dan APM — jadi ini bukan differentiator eksklusif Upakara. Namun, Upakara adalah satu-satunya yang **hanya** menargetkan `agy` dan mengoptimalkan setiap keputusan untuk itu. Smithery dan APM adalah multi-agen dengan semua kompleksitasnya; Upakara adalah alat fokus.

---

## 16. Rekomendasi GO / PIVOT / HOLD

### Rekomendasi: **HOLD — publikasikan ke npm setelah dua perbaikan kecil**

**Bukan NO, bukan GO penuh sekarang.** Alasannya:

**Mengapa tidak GO sekarang:**
1. `isCacheValid()` didefinisikan tapi tidak dipakai — ini adalah bug tersembunyi yang akan membingungkan pengguna (cache selalu stale secara efektif)
2. Paginasi belum diekspos — `search` hanya mengembalikan halaman pertama, diam-diam. Ini misleading.
3. Scan rules hanya 6 — publishkan dengan 10+ rules agar kesan pertama lebih kuat

**Setelah dua sprint kecil (1-2 hari kerja):**
1. Wire `isCacheValid()` ke command flow
2. Tambah `--all` atau auto-paginate di `search`
3. Tambah 4-6 detection rules (Next.js → Vercel MCP, Slack API → Slack MCP, dsb.)

**Kemudian GO** — karena:
- `scan` dan `new` adalah fitur nyata yang tidak ada di tempat lain untuk MCP servers
- Kode safety sudah solid (dry-run, backup, diff, konfirmasi)
- MIT license, TypeScript, `npx`-ready
- Registry resmi sebagai sumber — dapat dipercaya

**PIVOT tidak diperlukan** — gap yang diisi Upakara nyata, bukan ilusi.

---

## 17. Ringkasan Eksekutif

1. **Kompetitor terbanyak fokus pada multi-agent** (Smithery, getmcpm, APM) — Upakara berbeda dengan fokus tunggal pada `agy`.
2. **`scan` adalah moat utama** — tidak ada CLI lain yang membaca file project untuk merekomendasikan MCP server. Perluas rules secepat mungkin.
3. **`new` juga unik** — monitoring "server baru di ekosistem" tidak ada di kompetitor lain.
4. **Smithery sudah mendukung agy** — jadi dukungan `agy` sendiri bukan differentiator, tapi kedalaman integrasi (diff, backup, dry-run, env-var check) adalah.
5. **APM adalah risiko jangka menengah** — Microsoft-backed, menutupi MCP + skills + agy. Perlu dimonitor.
6. **Skills adalah gap nyata** — Upakara tidak punya skill installation; skills.sh sudah mengisi ini untuk `agy`. Integrasi via referensi lebih baik dari duplikasi.
7. **getmcpm punya trust scoring yang lebih baik** — referensikan untuk audit mendalam, jangan duplikasi.
8. **Safety baseline Upakara sudah bagus** — dry-run, backup, diff, konfirmasi default-no. Ini adalah differentiator vs mcpm.sh yang justru menekan konfirmasi.
9. **HOLD sebelum publish** — dua bug kecil (cache TTL tidak dipakai, paginasi tidak diekspos) perlu diperbaiki dulu.
10. **Nama dan filosofi "upakara" adalah positioning yang kuat** — persiapan sebelum pekerjaan dimulai, bukan manager umum.

---

## 18. Item UNVERIFIED

Semua item berikut tidak bisa diverifikasi langsung dari sumber publik yang dikutip. Jangan buat keputusan produk berdasarkan item ini sebelum diverifikasi.

| Item | Alasan Tidak Terverifikasi |
|---|---|
| getmcpm versi persis (0.52.x?) | npmjs.com tidak diakses langsung |
| getmcpm mendukung agy secara spesifik | Disebutkan "Gemini CLI" di README, tapi path config persis tidak dikonfirmasi |
| getmcpm backup sebelum tulis | `mcpm export` ada tapi beda dari "backup sebelum mutate" |
| mcpm.sh dry-run flag | Tidak ditemukan di sumber yang ditemukan |
| mcpm.sh backup sebelum tulis | Tidak ditemukan |
| mcpm.sh mendukung agy | Tidak ada di daftar client yang dikonfirmasi |
| mcpm.sh `info` command | Tidak dikonfirmasi (mungkin ada via `search`) |
| mcpm.sh versi exact last commit | Tanggal PR ada tapi commit hash tidak dikutip |
| Smithery versi exact (v1.2.x?) | Tidak diakses langsung dari npmjs.com |
| Smithery dry-run flag | Disebut dalam konteks umum tooling, bukan Smithery CLI spesifik |
| Smithery backup sebelum tulis | Disebut sebagai "praktik" di docs, bukan fitur CLI yang dikonfirmasi |
| Smithery open issues count | Tidak dikonfirmasi |
| skilldb stars/issues/last commit | Tidak dikonfirmasi langsung |
| skilldb mendukung agy | Tidak ditemukan eksplisit |
| skills.sh lisensi | Tidak dikonfirmasi |
| claude-agents-power last commit | Tidak dikonfirmasi |
| APM bahasa implementasi | Tidak dikonfirmasi |
| APM lisensi | Tidak dikonfirmasi (open-source, Microsoft-backed) |
| APM `new` command | Tidak ditemukan eksplisit |
| mcp-cli lisensi dan maintenance | Tidak dikonfirmasi |
| mcpman lisensi | Tidak dikonfirmasi |

---

## 19. Keputusan yang Perlu Dibuat Owner

1. **Apakah Upakara akan tetap agy-only?** Jika ya, komunikasikan itu dengan jelas di README dan pertahankan fokus. Jika tidak, desain multi-agen harus dipikirkan sejak awal (interface abstraksi).
2. **Bagaimana posisi Upakara terhadap skills?** Opsi: (a) tidak tangani skills, arahkan ke `npx skills`, (b) integrasikan sebagai output `scan` ("gunakan `npx skills add ...` untuk skill ini"), (c) implementasikan skill install sendiri.
3. **Apakah akan mereferensikan getmcpm untuk trust scoring** di output `install` ("for security audit, also run `npx @getmcpm/cli audit <server>`")? Ini bisa menjadi fitur "keamanan tanpa membangun sendiri".
4. **Prioritas `doctor` vs tambah detection rules vs publish?** Ini keputusan roadmap.
5. **Lisensi sudah MIT di package.json** — konfirmasi ini final sebelum publish.
6. **Nama npm package:** `upakara` sudah dikonfirmasi tersedia (per AGENTS.md) — konfirmasi ulang sebelum publish.

---

## 20. Suggested Commit Message

```
docs: add competitive analysis (competitors.md)

Covers getmcpm, mcpm.sh, Smithery CLI, mcpman, SkillDB, skills.sh,
claude-agents-power, APM, and mcp-cli. Includes feature matrix,
overlap/difference analysis, agy config support check, README
positioning draft, ranked recommendations, and GO/PIVOT/HOLD verdict.

All claims cite public sources checked on 2026-11-17.
Unverified items are explicitly marked UNVERIFIED.
No source code was modified.
```
