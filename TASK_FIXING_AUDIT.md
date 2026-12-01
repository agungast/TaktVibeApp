# TASK FIXING - Sprint Audit (Must Fix + Should Fix)

> **Audit ulang: 2026-12-01**
> Legenda: `[x]` = terverifikasi di kode, `[~]` = sebagian / bukan implementasi nyata, `[ ]` = belum ada.
> Validasi dijalankan ulang 2026-12-01: `npm run test` (22 test lulus) dan `npm run build` (sukses, dengan warning).

## MUST FIX

### 1. Pecah `taskStore.ts` jadi modul kecil + tambah tes kritis — **DONE**
- **File**: `app/stores/taskStore.ts` (sekarang composer ~500 baris) + 3 modul aktif
- **Fix**:
  - [x] `app/stores/modules/taskCore.ts` — fetch/add/edit/toggle/status/focus/delete/due-date (kode aktif, bukan salinan lama)
  - [x] `app/stores/modules/taskAttachments.ts` — storage helpers, upload, download, lampiran, lightbox
  - [x] `app/stores/modules/taskProjectsNotesTemplates.ts` — projects, notes, templates
  - [x] `taskStore.ts` jadi composer: state/getters/detail modal tetap di store, `...attachments`, `...core`, `...extras` di-return. Semua nama action lama tetap tersedia.
  - [x] `test/taskCore.spec.ts` — `addTask` sukses, gagal, dan cleanup storage saat insert gagal
  - [x] `test/taskStatus.spec.ts` — toggle, payload `{status, is_completed}`, optimistic + rollback
- **Priority**: P0
- **Effort**: L
- **Risk**: Tinggi (bisa break seluruh CRUD)

### 2. Tambah server test untuk AI endpoints (chat/briefing/quick-parse/breakdown) — **DONE**
- **Files**: `server/utils/aiFallbacks.ts` + `server/api/ai/*.post.ts`
- **Fix**:
  - [x] Ekstrak 4 fallback murni ke `server/utils/aiFallbacks.ts`; handler memanggil fungsi yang sama (tidak ada duplikasi logika).
  - [x] `test/server/ai-chat.spec.ts` — URGENT ada/tidak ada + jawaban umum
  - [x] `test/server/ai-briefing.spec.ts` — ringkasan, prioritas tinggi, varian harian/mingguan
  - [x] `test/server/ai-quick-parse.spec.ts` — urgent/high/low/default, jam & menit, struktur fallback
  - [x] `test/server/ai-breakdown.spec.ts` — cabang bug/auth/api/generik
  - [x] Hapus `test/quick-parse.spec.ts` yang duplikat placeholder.
  - Catatan: test menguji fungsi fallback Nyata yang dipakai endpoint, bukan mock `GoogleGenAI`. Path AI live belum diuji.
- **Priority**: P0
- **Effort**: M
- **Risk**: Sedang

### 3. Perbaiki CSV export agar aman (escaping + size limit) — **DONE**
- **File**: `app/pages/analytics.vue` (lines ~84-96)
- **Problem**: Title dengan koma/enter/quote bisa merusak CSV. Tidak ada batasan.
- **Fix**:
  - [x] Tambah helper `escapeCsv(val)` (quote + double-quote) — `analytics.vue:90`
  - [x] Escape semua field (title, status, priority, dll.) — `analytics.vue:107-113`
  - [x] Batasi export max 1000 baris + warning — `analytics.vue:100-103` (menggunakan `alert`, bukan toast)
  - [ ] Pertimbangkan export filtered saja (opsional) — tidak diimplementasi
- **Priority**: P0
- **Effort**: S
- **Risk**: Rendah

## SHOULD FIX

### 4. Pastikan CommandPalette load data detail tugas dengan aman — **DONE**
- **File**: `app/components/CommandPalette.vue:58`
- **Problem**: `taskStore.openDetailModal(t)` bisa tampil stale jika modal tidak fetch subtasks/attachments
- **Fix**:
  - [x] Ubah jadi `taskStore.openDetailModal(t)` tetap aman, atau fetch ulang saat modal dibuka — `CommandPalette.vue:65` memanggil `await taskStore.openDetailModal(t)`; `taskStore.ts:1040-1043` men-set `selectedTaskForDetail` lalu `await fetchSubtasksForTask(task.id)`.
  - [x] Cek `TaskDetailModal.vue` - pastikan load subtasks jika belum ada — `activeTask` computed dari `selectedTaskForDetail`, `watch` sinkronisasi form, `subtasksList` memakai `activeTask.value?.subtasks` yang sudah di-fetch saat modal dibuka.
- **Priority**: P1
- **Effort**: S
- **Risk**: Sedang

### 5. Tambahkan Install PWA button — **DONE**
- **Files**: `nuxt.config.ts` (sudah ada pwa config) + UI
- **Problem**: Manifest ada tapi tidak ada UI install prompt
- **Fix**:
  - [x] Tambah composable `app/composables/usePwaInstall.ts` (beforeinstallprompt) — lengkap dengan `appinstalled`, `checkInstalled`.
  - [x] Tambah tombol "Install Aplikasi" di `AppHeader.vue` atau sidebar footer — `AppHeader.vue:121-128`.
  - [x] Tampilkan hanya jika bisa di-install + belum installed — `v-if="canInstall && !isInstalled"`.
- **Priority**: P1
- **Effort**: S
- **Risk**: Rendah

### 6. Optimasi landing page `/` (code-split) — **SELESAI DENGAN CATATAN**
- `FeatureTour.vue` ternyata tidak dipakai dan isinya duplikat 3 story statis yang sudah ada di `index.vue`, jadi komponen 912 baris itu dihapus, bukan dipasang (menambahnya justru duplicate content).
- Tidak ada `defineAsyncComponent` lain yang dipasang: semua konten landing sudah inline dan dipakai, splitting tambahan tidak mengurangi payload halaman awal.
- [ ] CSS landing belum dipisah ke file terpisah — tidak dikerjakan (tidak ada dampak gzip yang jelas).
- **Priority**: P1
- **Effort**: S
- **Risk**: Rendah

## VALIDATION
- [x] `npm run test` lulus — 7 file, 22 test passed (`vitest v3.2.7`).
- [x] `npm run build` sukses tanpa error — Nuxt 4.5.2, client + server + Nitro + PWA sukses. Warning: `database.types.ts` tidak ditemukan (memakai `Database = unknown`) dan `PLUGIN_TIMINGS`.
- [ ] Manual test: CRUD, AI fallback, export CSV, CommandPalette, PWA install — tidak dijalankan pada audit ini (perlu verifikasi di browser).
- [ ] Tidak ada perubahan schema Supabase yang merusak RLS — migrasi `00`–`14` ada, tapi tidak diverifikasi ke database remote pada audit ini.

## NOTES
- Jangan hapus fitur yang sudah ada (Sprint 1-8)
- Gunakan pola kode existing (TypeScript strict, vanilla CSS, Nuxt 4)
- Test minimal cukup, bukan coverage 100%
- Split store hati-hati - pastikan semua action ter-export
- **Sisa kerja prioritas**: verifikasi manual browser (CRUD lanjutan, lampiran, template, AI, CSV, CommandPalette, PWA), push migrasi DB remote, dan konfirmasi redirect OAuth.
