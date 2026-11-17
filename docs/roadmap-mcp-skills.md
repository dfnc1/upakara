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
  * Global: `~/.gemini/antigravity-cli/skills/<skill-name>/`

### B. OpenCode
* **MCP Config:** Format JSON standard `mcpServers` pada direktori konfigurasi OpenCode (`~/.config/opencode/` atau setara).
* **Skills Location:** Direktori prompt/rules/skills proyek OpenCode.

---

## 4. Tahapan Pengerjaan (Action Plan)

### Fase 1: Perbaikan Fondasi & Multi-Agent Abstraction
- [ ] Buat interface `AgentAdapter` di `src/core/install/types.ts`.
- [ ] Pindahkan logika `agy.ts` saat ini agar mengimplementasikan `AgentAdapter`.
- [ ] Tambahkan adapter `opencode.ts`.
- [ ] Perbaiki bug fondasi yang ditemukan saat audit:
  - Wire fungsi `isCacheValid()` agar cache TTL berfungsi aktif.
  - Tambahkan penanganan pagination pada `src/core/sources/registry.ts`.

### Fase 2: Integrasi Pencarian & Instalasi Skills (GitHub)
- [ ] Buat modul sumber `src/core/sources/github.ts`:
  - Query GitHub Code Search API (`filename:SKILL.md`).
  - Parsing metadata frontmatter YAML dari `SKILL.md` (nama, deskripsi, requirements).
- [ ] Buat installer skill `src/core/install/skill.ts`:
  - Mengunduh file `SKILL.md` dan asset pendukung ke folder skill agen.
- [ ] Update perintah `upk search`:
  - Menampilkan hasil terpisah atau bertanda: `[mcp]` dan `[skill]`.

### Fase 3: Peningkatan `scan` (Deteksi Proyek)
- [ ] Tambahkan rule deteksi baru pada `src/core/detect/rules.ts`:
  - Deteksi web framework (Next.js, Vite, Vue, Svelte) -> Rekomendasi MCP / Skill front-end.
  - Deteksi Python/Go/Rust stack -> Rekomendasi MCP / Skill terkait bahasa.
- [ ] Pada perintah `scan`, berikan opsi rekomendasi terpadu:
  - *Tool yang direkomendasikan: [MCP] Postgres Server & [Skill] Database Architect.*
- [ ] Mode interaktif memungkinkan install kedua jenis langsung ke agen yang dipilih.

---

## 5. Ringkasan Prinsip Keamanan
- Selalu tampilkan preview apa yang akan diubah/diunduh.
- Jangan pernah jalankan kode untrusted tanpa konfirmasi user.
- Tampilkan warning keamanan dan edukasi dependency/audit.
