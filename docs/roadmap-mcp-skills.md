# Roadmap: Upakara (MCP & Agent Skills Multi-Source)

> Tanggal: 2026-11-17  
> Status: Disetujui (Arah Pengembangan Baru)  
> Target Agen: `agy` (Google Antigravity CLI) & `opencode`

---

## 1. Visi & Posisi Baru

Upakara adalah CLI penyiapan lingkungan AI Agent yang menghubungkan **dua kebutuhan pokok agen**:
1. **MCP Servers (Tools/Konektivitas):** Memberi agen kemampuan berinteraksi langsung dengan database, API eksternal, container, dan sistem file.
2. **Agent Skills (Keahlian/Prosedur):** Memberi agen paket instruksi kerja (`SKILL.md`) dan alur kerja spesialis sesuai kebutuhan proyek.

Upakara bertindak sebagai **aggregator multi-sumber**, menyatukan pencarian dan instalasi ke agen lokal (`agy` & `opencode`) dengan prinsip **keamanan eksplisit** (konfirmasi + diff preview + backup).

---

## 2. Peta Sumber Data (Multi-Source Strategy)

```
Upakara Core
├── Sources: MCP
│   ├── Official MCP Registry (registry.modelcontextprotocol.io) [Aktif]
│   └── GitHub Repositories (search "mcp-server" / server.json) [Tahap 2]
│
└── Sources: Skills
    ├── GitHub Code Search (q=filename:SKILL.md) [Tahap 1]
    ├── Curated Index / Awesome Lists (Community repos) [Tahap 1]
    └── Open Mirror Registries (skills.sh mirror / skilldb) [Tahap 2]
```

---

## 3. Strategi Target Agen (`agy` & `opencode`)

Format dan cara instalasi dibuat modular melalui interface `AgentAdapter`:

### A. agy (Google Antigravity CLI)
* **MCP Config:** `~/.gemini/config/mcp_config.json` (menambahkan blok ke `mcpServers`).
* **Skills Location:**
  * Project: `.agents/skills/<skill-name>/`
  * Global: `~/.gemini/config/skills/<skill-name>/`

### B. OpenCode
* **MCP Config:** `~/.config/opencode/opencode.json` (format native OpenCode `mcp.servers.<name>` dengan `type: "local" | "remote"`, `command: string[]`, `environment`, dan template `{env:VAR}` sesuai `https://opencode.ai/config.json`).
* **Skills Location:** `.opencode/skills/<skill-name>/` (project) atau `~/.config/opencode/skills/<skill-name>/` (global).

---

## 4. Tahapan Pengerjaan (Action Plan)

### Fase 1: Perbaikan Fondasi & Multi-Agent Abstraction
- [x] Buat interface `AgentAdapter` di `src/core/install/types.ts`.
- [x] Pindahkan logika `agy.ts` saat ini agar mengimplementasikan `AgentAdapter`.
- [x] Tambahkan adapter `opencode.ts`.
- [x] Perbaiki bug fondasi yang ditemukan saat audit:
  - Wire fungsi `isCacheValid()` agar cache TTL berfungsi aktif.
  - Tambahkan penanganan pagination pada `src/core/sources/registry.ts` / `search.ts` (`--all`).

### Fase 2: Integrasi Pencarian & Instalasi Skills (GitHub)
- [x] Buat modul sumber `src/core/sources/github.ts`:
  - Query GitHub Code Search API (`filename:SKILL.md`).
  - Parsing metadata frontmatter YAML dari `SKILL.md` (nama, deskripsi, requirements).
- [x] Buat installer skill `src/core/install/skill.ts`:
  - Mengunduh file `SKILL.md` dan menulis ke folder skill agen dengan konfirmasi eksplisit, `--dry-run`, dan backup otomatis.
- [x] Update perintah `upk search`:
  - Menampilkan hasil terpisah atau bertanda: `[mcp]` dan `[skill]`, plus filter `--type`.

### Fase 3: Peningkatan `scan` (Deteksi Proyek)
- [x] Tambahkan rule deteksi baru pada `src/core/detect/rules.ts`:
  - Deteksi web framework (Next.js, Vite, Vue, Nuxt, Svelte, React, Astro) -> Rekomendasi MCP (`Chrome DevTools MCP`, `Context7 Docs MCP`) & Skill (`Frontend UI`).
  - Deteksi Python/Go/Rust stack -> Rekomendasi MCP (`Context7 Docs MCP`) & Skill terkait bahasa (`Python Engineer`, `Go Engineer`, `Rust Engineer`).
- [x] Pada perintah `scan`, berikan opsi rekomendasi terpadu:
  - *Tool yang direkomendasikan: [MCP] Postgres Server & [Skill] Database Architect.*
- [x] Mode interaktif memungkinkan install kedua jenis (`[mcp]` dan `[skill]`) langsung ke agen yang dipilih (`agy` / `opencode`).

---

## 5. Ringkasan Prinsip Keamanan
- Selalu tampilkan preview apa yang akan diubah/diunduh.
- Jangan pernah jalankan kode untrusted tanpa konfirmasi user.
- Tampilkan warning keamanan dan edukasi dependency/audit.
