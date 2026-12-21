# Kontribusi

Terima kasih sudah mau memperbaiki Steam Sale Monitor. Proyek ini sengaja kecil: **Steam Store resmi → Discord Webhook**, tanpa agregator pihak ketiga.

## Sebelum mulai

```bash
npm ci
npm run check
```

`npm run check` menjalankan typecheck, unit test, dan build. Semua harus lolos.

## Aturan penting

- **Jangan tambahkan sumber harga pihak ketiga** (SteamDB, IsThereAnyDeal, CheapShark, Epic, dll).
- **Jangan tambahkan platform notifikasi lain** (Telegram, dashboard web, email, dll).
- Jangan pernah commit webhook URL, token, atau kredensial lain. Gunakan GitHub Secrets / environment variable.
- Perubahan perilaku notifikasi harus disertai unit test baru di `src/**/*.test.ts`.
- Jika menambah environment variable, update:
  - `.env.example`,
  - `src/config.ts`,
  - tabel konfigurasi di `README.md`,
  - `env:` pada `.github/workflows/steam-sale-monitor.yml` bila dipakai di Actions.

## Alur pull request

1. Fork repository.
2. Buat branch, mis. `fix/deteksi-diskon-berakhir`.
3. Lakukan perubahan + test.
4. Jalankan `npm run check`.
5. Buka pull request dengan penjelasan singkat: masalah, solusi, dan cara mengujinya.

## Melaporkan bug

Sertakan:

- versi Node.js,
- event/notifikasi yang salah,
- potongan log (tanpa webhook URL),
- App ID game yang terlibat (jika ada).

Jangan lampirkan webhook URL mentah.
