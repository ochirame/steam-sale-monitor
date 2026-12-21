# Steam Sale Monitor

[![Node.js](https://img.shields.io/badge/node-%3E%3D18.17-brightgreen)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6)](https://www.typescriptlang.org/)
[![Source](https://img.shields.io/badge/source-Steam%20Store-1a9fff)](https://store.steampowered.com/)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Pemantau diskon game **Steam Store resmi** untuk region **Indonesia** (IDR, bahasa Indonesian) yang mengirim notifikasi langsung ke **Discord Incoming Webhook** lewat GitHub Actions.

Fork repo ini, isi satu webhook, dan biarkan bot-nya jalan tiap 30 menit. Cocok untuk pemakaian pribadi, tapi cukup rapi untuk dipakai siapa saja.

---

## Daftar isi

- [Kenapa proyek ini](#kenapa-proyek-ini)
- [Sumber data](#sumber-data)
- [Fitur](#fitur)
- [Cara kerja & jenis notifikasi](#cara-kerja--jenis-notifikasi)
- [Fork & pakai sendiri](#fork--pakai-sendiri)
- [Instalasi lokal](#instalasi-lokal)
- [Konfigurasi lengkap](#konfigurasi-lengkap)
- [Ketahanan & keamanan](#ketahanan--keamanan)
- [Arsitektur](#arsitektur)
- [Unit test](#unit-test)
- [Bukan fitur](#bukan-fitur)
- [Kontribusi](#kontribusi)
- [Lisensi](#lisensi)

---

## Kenapa proyek ini

- **100% Steam Store resmi.** Tidak ada SteamDB, IsThereAnyDeal, CheapShark, Epic, atau agregator lain.
- **Anti-spam.** Notifikasi hanya dikirim kalau harga/diskon benar-benar berubah dan signature belum pernah dikirim.
- **Aman untuk di-fork.** Kredensial hanya lewat GitHub Secrets; `.env.example` tidak berisi kredensial nyata.
- **State-based.** Riwayat dan deduplikasi disimpan di `state.json` dan di-commit otomatis oleh workflow.
- **Personal, tapi rapi.** Filter diskon, rentang harga, whitelist, ping role, dan filter kualitas bisa diatur lewat Secrets/Variables tanpa mengubah kode.

> Endpoint storefront Steam **bukan API dengan jaminan stabilitas**. Klien sudah melakukan validasi struktur, timeout, retry exponential backoff, penanganan HTTP 429 + `Retry-After`, rate limiting, dan caching.

## Sumber data

Semua permintaan ditujukan ke server resmi Steam:

| Endpoint | Fungsi |
| --- | --- |
| `GET /api/featuredcategories/?cc=id&l=indonesian` | Sumber utama daftar game diskon |
| `GET /search/?specials=1&cc=id` | Fallback saat endpoint utama kosong/gagal |
| `GET /api/appdetails/?appids={APPID}&cc=id&l=indonesian` | Validasi `type: game` (bukan DLC/bundle), nama, gambar, Metacritic, jumlah ulasan |
| `GET /appreviews/{APPID}?json=1` | Persentase ulasan positif; **hanya dipanggil saat filter ulasan aktif** |

Domain yang dipakai: `store.steampowered.com`. Tidak ada request ke domain pihak ketiga.

## Fitur

- Ambil **nama, App ID, gambar, harga normal, harga diskon, persentase diskon, URL resmi Steam**.
- Deteksi:
  - diskon baru,
  - diskon naik / turun,
  - perubahan harga walau persentase sama,
  - diskon berakhir (setelah 2 run tidak muncul),
  - perubahan yang sudah pernah dinotifikasi **tidak dikirim ulang**.
- Simpan riwayat dan state antarrun di `state.json` (commit otomatis).
- Filter:
  - diskon minimum,
  - harga diskon minimum & maksimum (Rupiah),
  - persentase ulasan positif minimum + jumlah ulasan minimum,
  - skor Metacritic minimum,
  - whitelist kata kunci (boleh lolos walau diskon kecil).
- Discord:
  - Embed dengan thumbnail, harga normal, harga sekarang, persentase, regional, jenis notifikasi, dan tombol ke Steam,
  - maksimal **5 embed per pesan** dengan header grup,
  - ping role otomatis untuk diskon besar atau game whitelist,
  - ringkasan harian sekali sehari pukul 09.00 WIB.
- Ketahanan:
  - timeout, retry backoff, HTTP 429/`Retry-After`, rate limit, cache, validasi JSON,
  - peringatan kalau Steam gagal 3 siklus berturut-turut + notifikasi saat pulih,
  - run dibatalkan total kalau data mencurigakan (tidak ada notifikasi palsu).

## Cara kerja & jenis notifikasi

1. Baca `state.json`.
2. Ambil dan validasi data diskon Steam.
3. Validasi `appdetails` maksimal 25 App ID per run (di-cache 12 jam).
4. Bandingkan snapshot terbaru dengan state sebelumnya memakai **App ID** sebagai identitas unik.
5. Kirim hanya event baru, lalu tulis `state.json` kalau ada perubahan.

| Jenis | Trigger |
| --- | --- |
| `Diskon baru` | App ID belum pernah ada / baru kembali diskon |
| `Diskon meningkat` | Persentase diskon naik |
| `Diskon menurun` | Persentase diskon turun |
| `Harga berubah` | Harga berubah tapi persentase sama |
| `Diskon berakhir` | Game tidak muncul 2 run berturut-turut |
| `Ringkasan harian` | Sekali sehari lewat jam yang dikonfigurasi (WIB) |
| `Peringatan Steam` | Gagal 3 siklus berturut-turut / saat pulih |

**Run pertama adalah baseline**: tidak mengirim notifikasi massal untuk semua diskon yang sudah berjalan.

## Fork & pakai sendiri

### 1. Fork atau clone

Klik **Fork** di GitHub, lalu clone hasil fork kamu:

```bash
git clone https://github.com/<USER>/steam-sale-monitor.git
cd steam-sale-monitor
npm ci
```

### 2. Mulai dari state bersih (opsional tapi disarankan)

`state.json` dari repo asli berisi baseline hasil run. Kalau kamu mau baseline kamu sendiri saja, kembalikan isinya menjadi:

```json
{
  "version": 1,
  "initialized": false,
  "games": {},
  "notifications": {
    "lastNotified": {},
    "history": []
  },
  "dailySummary": {},
  "health": {
    "consecutiveFailures": 0
  },
  "cache": {}
}
```

Lalu commit:

```bash
git add state.json
git commit -m "chore: reset state for fork"
git push
```

### 3. Isi GitHub Secrets

Buka **Settings → Secrets and variables → Actions → Secrets → New repository secret**:

| Secret | Wajib | Contoh | Keterangan |
| --- | --- | --- | --- |
| `DISCORD_WEBHOOK_URL` | **Ya** | `https://discord.com/api/webhooks/...` | Webhook Discord tujuan |
| `MIN_DISCOUNT_PERCENT` | Tidak | `20` | Diskon minimum. Kosong = `1` |
| `MAX_PRICE_IDR` | Tidak | `150000` | Harga diskon maksimum. `0` = tanpa batas |

### 4. Isi GitHub Variables (opsional)

Buka **Settings → Secrets and variables → Actions → Variables → New repository variable**:

| Variable | Default | Fungsi |
| --- | --- | --- |
| `MIN_PRICE_IDR` | `0` | Harga diskon minimum |
| `WHITELIST_KEYWORDS` | kosong | Kata kunci incaran, pisahkan koma, mis. `hades,elden ring` |
| `PING_DISCOUNT_PERCENT` | `80` | Ping role jika diskon ≥ angka ini. `0` = nonaktif |
| `ROLE_ID_DISCOUNT` | kosong | ID role Discord yang di-mention |
| `MIN_REVIEW_PERCENT` | `0` | Ulasan positif minimum. `0` = nonaktif |
| `MIN_REVIEW_COUNT` | `20000` | Persentase ulasan dinilai jika total ulasan ≥ angka ini |
| `MIN_METACRITIC` | `0` | Skor Metacritic minimum. `0` = nonaktif |
| `ALLOW_UNRATED` | `true` | Izinkan game tanpa data ulasan |

Semua variable bisa dikosongkan; aplikasi memakai default di atas.

### 5. Aktifkan & jalankan workflow

1. Buka tab **Actions**, klik **Enable workflows** bila diminta.
2. Cek **Settings → Actions → General → Workflow permissions → Read and write permissions** agar commit `state.json` bisa jalan.
3. Tes manual: **Actions → Steam Sale Monitor → Run workflow**.
4. Jadwal berjalan tiap 30 menit. **Cron GitHub Actions memakai UTC** dan hanya jalan di branch default.

Workflow sudah memiliki `permissions: contents: write` dan `concurrency` agar dua run tidak bentrok.

## Instalasi lokal

Butuh Node.js **18.17+** (disarankan 20 LTS).

```bash
npm ci
cp .env.example .env
# isi DISCORD_WEBHOOK_URL di .env
npm run build
npm run monitor
```

Mode pengembangan:

```bash
npm run dev        # jalan sekali
npm run dev:loop   # tiap MONITOR_INTERVAL_MINUTES menit
```

Pengecekan penuh:

```bash
npm run check      # typecheck + unit test + build
```

### Membuat Discord Webhook

1. Discord → **Server Settings** → **Integrations** → **Webhooks** → **New Webhook**.
2. Beri nama, pilih channel, klik **Copy Webhook URL**.
3. Simpan sebagai Secret `DISCORD_WEBHOOK_URL` (GitHub) atau di `.env` (lokal).
4. Jangan commit URL webhook. Logger sudah menyaringnya dari log dan pesan error.

Format: `https://discord.com/api/webhooks/<id>/<token>`.

Untuk ping role: klik kanan role di Discord → **Copy Role ID**, lalu isi Variable `ROLE_ID_DISCOUNT`.

## Konfigurasi lengkap

### Environment / `.env`

| Variable | Default | Fungsi |
| --- | --- | --- |
| `STEAM_COUNTRY_CODE` | `id` | Region Steam |
| `STEAM_LANGUAGE` | `indonesian` | Bahasa Steam |
| `STEAM_CURRENCY` | `IDR` | Mata uang yang diterima |
| `MONITOR_INTERVAL_MINUTES` | `30` | Interval mode `dev:loop` |
| `MISSED_RUNS_BEFORE_ENDED` | `2` | Run berturut-turut sebelum diskon dinyatakan berakhir |
| `VALIDATE_WITH_APPDETAILS` | `true` | Validasi tipe produk via `appdetails` |
| `APPDETAILS_VALIDATION_LIMIT` | `25` | Maks. validasi `appdetails` per run |
| `ENABLE_DAILY_SUMMARY` | `true` | Aktifkan ringkasan harian |
| `DAILY_SUMMARY_HOUR_WIB` | `9` | Jam ringkasan harian (WIB) |
| `STEAM_REQUEST_TIMEOUT_MS` | `15000` | Timeout tiap request |
| `STEAM_MAX_RETRIES` | `3` | Jumlah percobaan |
| `STEAM_RETRY_BASE_MS` | `500` | Backoff awal |
| `STEAM_MIN_REQUEST_INTERVAL_MS` | `700` | Jarak minimal antar request |
| `STEAM_MAX_REQUESTS_PER_MINUTE` | `80` | Batas request Steam per menit |
| `STEAM_CACHE_TTL_MINUTES` | `10` | TTL cache storefront |
| `APPDETAILS_CACHE_TTL_MINUTES` | `720` | TTL cache `appdetails`/`appreviews` |
| `STATE_FILE` | `state.json` | Lokasi file state |
| `MAX_HISTORY_ENTRIES` | `500` | Maks. entri riwayat |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |

Filter utama (`MIN_DISCOUNT_PERCENT`, `MIN_PRICE_IDR`, `MAX_PRICE_IDR`, `WHITELIST_KEYWORDS`, `PING_DISCOUNT_PERCENT`, `ROLE_ID_DISCOUNT`, `MIN_REVIEW_*`, `MIN_METACRITIC`, `ALLOW_UNRATED`) dibaca dari variabel yang sama seperti di tabel GitHub di atas.

### Contoh konfigurasi pribadi

```env
MIN_DISCOUNT_PERCENT=20
MIN_PRICE_IDR=10000
MAX_PRICE_IDR=1000000
WHITELIST_KEYWORDS=hades,elden ring,stardew
PING_DISCOUNT_PERCENT=75
ROLE_ID_DISCOUNT=123456789012345678
MIN_REVIEW_PERCENT=80
MIN_REVIEW_COUNT=1000
MIN_METACRITIC=70
ALLOW_UNRATED=false
```

Dengan konfigurasi ini:
- diskon < 20% dilewati, kecuali game mengandung kata `hades`, `elden ring`, atau `stardew`;
- harga setelah diskon harus Rp10.000–Rp1.000.000;
- game dengan ulasan < 80% positif (minimal 1.000 ulasan) atau Metacritic < 70 dilewati;
- role akan di-ping kalau diskon ≥ 75% atau game masuk whitelist.

## Ketahanan & keamanan

- Webhook URL hanya dibaca dari environment/Secret dan **tidak pernah dicetak ke log**.
- Tidak ada token di repository; `state.json` hanya berisi data publik Steam, riwayat, dan cache.
- `.env` masuk `.gitignore`; `.env.example` hanya placeholder.
- Semua request Steam dipacingkan, di-cache, dan diretry dengan backoff + `Retry-After`.
- Harga yang tidak valid (mata uang bukan IDR, harga kosong, diskon mustahil) dibuang, bukan dianggap Rp0.
- Kalau semua sumber gagal atau jumlah diskon turun drastis, run dihentikan: **tanpa notifikasi dan tanpa perubahan state**.
- Diskon yang hilang baru dianggap berakhir setelah 2 run, mencegah notifikasi palsu saat Steam gangguan.
- `state.json` ditulis atomik; kalau rusak, file cadangan `.corrupt-*` dibuat dan state kosong dipakai.

## Arsitektur

```text
src/
├── config.ts              # Konfigurasi & validasi environment
├── types.ts               # Tipe data bersama
├── detector.ts            # Deteksi perubahan diskon/harga (pure function)
├── tracker.ts             # Apply snapshot, dedup, riwayat, state
├── storage.ts             # Baca/tulis state.json + backup saat rusak
├── index.ts               # Orkestrasi, daily summary, health alert
├── steam/
│   ├── client.ts          # featuredcategories / search / appdetails / appreviews
│   ├── parser.ts          # Validasi JSON & parsing HTML specials
│   └── validation.ts      # Validasi snapshot & URL gambar
├── discord/
│   ├── embed.ts           # Embed Builder, batching, ping role, formatter Rupiah
│   └── webhook.ts         # Pengirim Incoming Webhook + retry
└── utils/
    ├── http.ts            # Timeout, retry/backoff, 429, rate limit, cache
    ├── keywords.ts        # Normalisasi & pencocokan whitelist
    ├── logger.ts          # Logger yang menyaring webhook URL
    ├── money.ts           # Parser & formatter IDR
    └── redact.ts          # Redaksi rahasia
```

Alur: `SteamClient → validator/filter → detector → tracker → embed builder → DiscordWebhook → Storage`.

## Unit test

```bash
npm test
# atau
npm run check
```

Cakupan test:

- pendeteksian diskon baru, naik/turun, perubahan harga, dan berakhir;
- filter diskon minimum, harga minimum/maksimum, dan whitelist;
- deduplikasi notifikasi (termasuk siklus diskon berakhir → mulai lagi);
- parsing JSON `featuredcategories` dan HTML halaman specials;
- builder Embed, batching 5 embed, dan ping role;
- redaksi URL webhook pada log/error.

## Bukan fitur

Proyek ini sengaja fokus. Tidak ada:

- dashboard web,
- Telegram Bot,
- Epic Games / toko lain,
- IsThereAnyDeal, CheapShark, SteamDB, atau layanan perantara harga,
- pengiriman notifikasi tanpa perubahan data yang valid.

## Kontribusi

Fork, buat branch, jalankan `npm run check`, lalu buka pull request. Lihat [CONTRIBUTING.md](CONTRIBUTING.md) untuk panduan singkat.

## Lisensi

MIT — lihat [LICENSE](LICENSE).
