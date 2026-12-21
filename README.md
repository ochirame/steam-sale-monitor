# Steam Sale Monitor

Pemantau diskon game **Steam Store resmi** (region Indonesia, bahasa Indonesian, mata uang IDR) yang mengirim notifikasi langsung ke **Discord Incoming Webhook**.

Proyek ini **tidak memakai** SteamDB, IsThereAnyDeal, CheapShark, atau API/agregator pihak ketiga. Semua harga dan diskon diambil dari endpoint Steam Store berikut:

- `https://store.steampowered.com/api/featuredcategories/?cc=id&l=indonesian` — sumber utama daftar diskon
- `https://store.steampowered.com/search/?specials=1&cc=id` — fallback bila endpoint utama kosong/gagal
- `https://store.steampowered.com/api/appdetails/?appids={APPID}&cc=id&l=indonesian` — validasi opsional bahwa produk benar-benar `game` (bukan DLC/bundle), serta skor Metacritic/jumlah ulasan
- `https://store.steampowered.com/appreviews/{APPID}?json=1` — persentase ulasan positif, hanya dipanggil saat filter ulasan aktif (tetap server resmi Steam)

> Endpoint storefront Steam bukan API dengan jaminan stabilitas. Klien sudah menerapkan validasi struktur, timeout, retry exponential backoff (termasuk HTTP 429 + `Retry-After`), rate limiting, caching, dan penanganan error.

## Fitur

- Ambil nama, App ID, gambar, harga normal, harga diskon, persentase diskon, dan URL resmi Steam.
- Deteksi diskon baru, diskon naik/turun, perubahan harga, dan diskon berakhir.
- Deduplikasi notifikasi berdasarkan App ID + signature harga/diskon.
- Simpan riwayat perubahan di `state.json`.
- Filter diskon minimum, harga minimum/maksimum (`MIN_DISCOUNT_PERCENT`, `MIN_PRICE_IDR`, `MAX_PRICE_IDR`).
- Filter kualitas dari data Steam: persentase ulasan positif, jumlah ulasan minimum, dan skor Metacritic minimum.
- Whitelist kata kunci: game incaran lolos walau diskon kecil dan memicu ping role.
- Ping role Discord otomatis untuk diskon besar (`PING_DISCOUNT_PERCENT`).
- Kirim maksimal 5 embed per pesan dengan header grup dan tombol Steam.
- Peringatan otomatis kalau Steam gagal dicek 3 siklus berturut-turut, plus notifikasi saat pulih.
- Ringkasan harian sekali sehari pukul 09.00 WIB (bisa diubah).
- Discord Embed dengan thumbnail, harga Rupiah, regional, jenis notifikasi, dan tombol ke halaman Steam.
- Dijalankan tiap 30 menit lewat GitHub Actions (`schedule` + `workflow_dispatch`).

## Cara kerja singkat

1. Baca `state.json` (baseline pada run pertama: **tidak mengirim notifikasi massal**).
2. Ambil data diskon dari Steam, validasi harga IDR, lalu opsional validasi `appdetails` (maks. 25 App ID per run, di-cache).
3. Bandingkan snapshot terbaru dengan state sebelumnya memakai App ID sebagai kunci unik.
4. Kirim hanya perubahan yang belum pernah dinotifikasi (signature berbeda).
5. Tulis `state.json` hanya jika ada perubahan; workflow GitHub Actions melakukan commit otomatis.

Jika daftar diskon turun drastis (misalnya API sedang gangguan), run dibatalkan total: **tanpa notifikasi dan tanpa perubahan state**. Diskon yang tidak muncul juga baru dianggap berakhir setelah 2 run berturut-turut (`MISSED_RUNS_BEFORE_ENDED`).

## Instalasi lokal

Butuh Node.js **18.17+** (disarankan 20 LTS).

```bash
npm ci
cp .env.example .env
# Isi DISCORD_WEBHOOK_URL di .env
npm run build
npm run monitor
```

Mode pengembangan (tanpa build, menjalankan TypeScript langsung):

```bash
npm run dev        # sekali jalan
npm run dev:loop   # tiap 30 menit, sesuai MONITOR_INTERVAL_MINUTES
```

Jalankan pengecekan lengkap:

```bash
npm run check      # typecheck + unit test + build
```

File `.env` tidak perlu dibuat di GitHub Actions karena environment variable disuntikkan dari Secrets.

## Membuat Discord Webhook

1. Buka server Discord → **Server Settings** → **Integrations** → **Webhooks** → **New Webhook**.
2. Beri nama, misalnya `Steam Sale Monitor`.
3. Pilih channel tujuan, lalu klik **Copy Webhook URL**.
4. Simpan URL tersebut sebagai Secret GitHub `DISCORD_WEBHOOK_URL` (atau di `.env` untuk lokal).
5. Jangan pernah menaruh URL ini di file yang di-commit. Log aplikasi sudah menyaringnya otomatis.

Format URL yang diterima:

```text
https://discord.com/api/webhooks/<id>/<token>
```

## Konfigurasi GitHub Secrets

Di repository GitHub: **Settings → Secrets and variables → Actions → New repository secret**.

| Secret | Wajib | Contoh | Keterangan |
| --- | --- | --- | --- |
| `DISCORD_WEBHOOK_URL` | Ya | `https://discord.com/api/webhooks/...` | URL webhook Discord. Analognya untuk mode lokal: `.env`. |
| `MIN_DISCOUNT_PERCENT` | Tidak | `20` | Diskon minimal yang dinotifikasi. Kosong/ tidak di-set = `1`. |
| `MAX_PRICE_IDR` | Tidak | `150000` | Harga diskon maksimum dalam Rupiah, tanpa titik. `0` = tanpa batas. |

Pengaturan tambahan (filter kualitas, whitelist, ping role) memakai **Repository variables**, bukan Secrets, karena bukan kredensial: **Settings → Secrets and variables → Actions → Variables → New repository variable**. Semua sudah punya default aman, jadi bisa dikosongkan.

Secrets lain tidak diperlukan; GitHub menyediakan `GITHUB_TOKEN` otomatis untuk commit state.

### Variabel opsional (`.env` / environment variable)

| Variable | Default | Fungsi |
| --- | --- | --- |
| `STEAM_COUNTRY_CODE` | `id` | Region Steam |
| `STEAM_LANGUAGE` | `indonesian` | Bahasa Steam |
| `STEAM_CURRENCY` | `IDR` | Mata uang yang diterima |
| `MONITOR_INTERVAL_MINUTES` | `30` | Interval mode `dev:loop` |
| `MISSED_RUNS_BEFORE_ENDED` | `2` | Run berturut-turut sebelum diskon dinyatakan berakhir |
| `MIN_PRICE_IDR` | `0` | Harga diskon minimum (Rupiah). `0` = tanpa batas |
| `WHITELIST_KEYWORDS` | kosong | Kata kunci incaran, pisahkan koma. Lolos dari minimum diskon & memicu ping |
| `PING_DISCOUNT_PERCENT` | `80` | Ping role jika diskon ≥ nilai ini. `0` = nonaktif |
| `ROLE_ID_DISCOUNT` | kosong | ID role Discord yang di-mention saat ping |
| `MIN_REVIEW_PERCENT` | `0` | Minimum persentase ulasan positif. `0` = nonaktif |
| `MIN_REVIEW_COUNT` | `20000` | Persentase ulasan baru dinilai jika ulasan ≥ angka ini |
| `MIN_METACRITIC` | `0` | Skor Metacritic minimum. `0` = nonaktif |
| `ALLOW_UNRATED` | `true` | Izinkan game tanpa data ulasan |
| `VALIDATE_WITH_APPDETAILS` | `true` | Validasi tipe produk via `appdetails` |
| `APPDETAILS_VALIDATION_LIMIT` | `25` | Maks. validasi `appdetails` per run |
| `ENABLE_DAILY_SUMMARY` | `true` | Aktifkan ringkasan harian |
| `DAILY_SUMMARY_HOUR_WIB` | `9` | Jam pengiriman ringkasan (WIB) |
| `STEAM_REQUEST_TIMEOUT_MS` | `15000` | Timeout per request |
| `STEAM_MAX_RETRIES` | `3` | Jumlah percobaan |
| `STEAM_RETRY_BASE_MS` | `500` | Backoff awal |
| `STEAM_MIN_REQUEST_INTERVAL_MS` | `700` | Jarak minimal antar request |
| `STEAM_MAX_REQUESTS_PER_MINUTE` | `80` | Batas request Steam per menit |
| `STEAM_CACHE_TTL_MINUTES` | `10` | TTL cache response storefront |
| `APPDETAILS_CACHE_TTL_MINUTES` | `720` | TTL cache validasi `appdetails` |
| `STATE_FILE` | `state.json` | Lokasi file state |
| `MAX_HISTORY_ENTRIES` | `500` | Maks. entri riwayat |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |

## Deploy ke GitHub Actions

1. Buat repository baru di GitHub, lalu inisialisasi Git dan push:

   ```bash
   git init
   git add .
   git commit -m "Initial Steam Sale Monitor"
   git branch -M main
   git remote add origin https://github.com/<USER>/<REPO>.git
   git push -u origin main
   ```

2. Tambahkan tiga Secrets seperti tabel di atas.
3. Buka tab **Actions** → izinkan workflow jika diminta.
4. Tes manual: **Actions → Steam Sale Monitor → Run workflow**.
5. Jadwal otomatis berjalan setiap 30 menit. **Cron GitHub Actions memakai UTC**; jadwal hanya berjalan pada branch default dan bisa delay beberapa menit saat sistem sedang sibuk.
6. Setiap kali `state.json` berubah, workflow melakukan commit dengan author `github-actions[bot]`. Pastikan **Settings → Actions → General → Workflow permissions → Read and write permissions** aktif bila push ditolak.

## Arsitektur

```text
src/
├── config.ts              # Konfigurasi & validasi environment
├── types.ts               # Tipe data bersama
├── detector.ts            # Deteksi perubahan diskon/harga (pure function)
├── tracker.ts             # Apply snapshot, dedup, riwayat, state
├── storage.ts             # Baca/tulis state.json + backup saat rusak
├── index.ts               # Orchestration & daily summary
├── steam/
│   ├── client.ts          # Fetch featuredcategories/search/appdetails
│   ├── parser.ts          # Validasi JSON & parsing HTML specials
│   └── validation.ts      # Validasi snapshot & URL gambar
├── discord/
│   ├── embed.ts           # Discord Embed Builder + formatter Rupiah
│   └── webhook.ts         # Pengirim Incoming Webhook
└── utils/
    ├── http.ts            # Timeout, retry/backoff, 429, rate limit, cache
    ├── keywords.ts        # Normalisasi & pencocokan whitelist
    ├── logger.ts          # Logger yang menyaring webhook URL
    ├── money.ts           # Parser & formatter IDR
    └── redact.ts          # Redaksi rahasia
```

## Unit test

```bash
npm test
```

Test mencakup pendeteksian diskon baru/perubahan/berakhir, filter, deduplikasi notifikasi, parsing respons Steam, dan builder Embed.

## Catatan keamanan

- Webhook URL hanya dibaca dari environment/Secret dan tidak pernah dicetak ke log (error juga disaring).
- Tidak ada token di repository. `state.json` hanya berisi data harga/diskon dan cache publik.
- Semua permintaan dibatasi dan di-cache; notifikasi tidak dikirim bila harga tidak valid atau sumber Steam gagal.
- `.env` masuk `.gitignore`, `.env.example` tidak mengandung kredensial asli.
