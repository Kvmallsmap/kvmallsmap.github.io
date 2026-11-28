# Peta Mall Berhampiran Stesen Transit Lembah Klang (RapidKL)

Aplikasi web interaktif berasaskan **Peta Transit Berintegrasi Lembah Klang (RapidKL V2)** untuk menyemak pusat beli-belah berhampiran mana-mana stesen LRT, MRT, KTM, ERL, Monorel dan BRT.

## Ciri Utama
- **Antaramuka Peta Rasmi RapidKL V2 (`Peta Rasmi`)** dengan **153 hotspot stesen** interaktif yang diselaraskan tepat pada kedudukan lencana stesen rasmi, serta pilihan suis ke **Peta GPS (`Peta GPS`)** berasaskan MapLibre GL JS + OpenFreeMap.
- **Popup Stesen Tanpa Serabut:** Tekan mana-mana stesen untuk melihat mall terdekat dikumpulkan mengikut jarak:
  - **Ikon Jalan Kaki** (`<= 550m`, sekitar 500m) lengkap dengan jarak meter dan anggaran minit berjalan.
  - **Ikon Bas** (`> 500m`) lengkap dengan kod laluan bas pengantara / utama / shuttle (contoh `Bas T804`, `GOKL-14`, `Free Shuttle`).
  - **Ikon Grab / Kereta** (`> 500m` tanpa bas terus atau zon `Grab / DRT`).
- **Arah Terus (`Maps ↗` & `Waze ↗`)** dari koordinat GPS stesen ke mall mengikut mod perjalanan.
- **Lompat Stesen Sebelum / Seterusnya** sepanjang laluan, carian segera stesen & mall, togol **`Jalan Kaki (≤500m)`**, dan **`Stesen Terdekat`** (GPS).

## Cara Tambah / Buang / Kemas Kini Kandungan

### 1. Tambah atau Buang Mall / Laluan Bas
Semua data berada dalam satu fail JSON: [`public/data/klang_valley_malls_transit.json`](public/data/klang_valley_malls_transit.json).

- **Buang mall:** Padam entri mall daripada senarai `malls` dan padam pautannya daripada `station_mall_links`.
- **Tambah mall baharu:** Tambah objek baharu ke dalam `malls` (nama, daerah, `lat`, `lng`) dan tambah sambungannya ke dalam `station_mall_links` (`station_id`, `mall_id`, `access_mode`, `route_codes`, `est_distance_m`).
- **Kemas kini laluan bas / jarak:** Sunting `route_codes` atau `est_distance_m` pada objek berkenaan dalam `station_mall_links`.

### 2. Ubah Ambang Jarak Jalan Kaki atau Logik Ikon
Sunting `WALK_THRESHOLD_M` dan fungsi `classifyLink` dalam [`src/types.ts`](src/types.ts).

### 3. Ubah Paparan Popup / Gaya UI
- Logik popup, carian & navigasi: [`src/main.ts`](src/main.ts)
- Peta rasmi RapidKL & hotspot stesen: [`src/schematicMap.ts`](src/schematicMap.ts)
- Peta GPS MapLibre: [`src/geoMap.ts`](src/geoMap.ts)
- Warna, saiz & susun atur responsif: [`src/styles.css`](src/styles.css)

## Pembangunan Tempatan & Deploy

```bash
npm install
npm run dev      # Pratonton tempatan
npm run build    # Binaan produksi ke folder dist/
```

### Deploy Percuma & Sokongan PWA (Offline)
- Aplikasi ini ialah **Progressive Web App (PWA)** — selepas dilancarkan melalui HTTPS (GitHub Pages / Vercel / Netlify), pengguna boleh tekan **"Pasang App"** (Android / Desktop) atau **Share → Add to Home Screen** (iOS Safari).
- Peta rasmi RapidKL V2 dan keseluruhan pangkalan data 153 stesen & 219 mall di-cache secara automatik melalui Service Worker (`sw.js`) supaya tetap boleh dibuka **tanpa sambungan internet** (termasuk di stesen MRT bawah tanah).
- **GitHub Pages:** Pergi ke **Settings → Pages → Source: GitHub Actions**. Setiap `push` ke `main` akan dibina dan diterbitkan secara automatik melalui `.github/workflows/deploy.yml`.
- **Vercel / Netlify / Cloudflare Pages:** Import terus repositori ini (Build command: `npm run build`, Output directory: `dist`).
- **Tukar ke APK Android (pilihan):** Masukkan URL laman PWA yang sudah *live* ke [PWABuilder](https://www.pwabuilder.com/) untuk menjana pakej `.apk` / `.aab` tanpa mengubah kod.
