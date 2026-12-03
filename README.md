# Klang Valley Malls Map

An independent interactive Progressive Web App (PWA) that helps everyday commuters discover shopping malls and nearby public transport stations (**LRT, MRT, KTM Komuter, ERL, Monorail & BRT**) across the Klang Valley, including estimated walking distances (`≤1km`) and bus/car alternatives.

- **Live Website:** https://kvmallsmap.github.io/
- **Status:** Independent community project (not officially affiliated with Rapid KL, Prasarana, MRT Corp, KTMB, ERL, or shopping mall operators).

---

## Features

- **Dual Map Modes:**
  - **Peta Transit (Default):** Interactive schematic view layered on the RapidKL V2 transit map with all 213 aligned station hotspots (including stations without nearby malls), clamped zoom/pan bounds, pinch-to-zoom, and double-tap zoom. Works **100% offline** after install.
  - **Peta GPS (Lazy-Loaded):** Street-level geographic map powered by MapLibre GL JS + OpenFreeMap vector tiles, dynamically loaded only when selected, with exact curved rail tracks, interchange connectors, unified bottom-right `+`/`−`/`⟲` controls, and a drag-to-minimize station sheet.
- **Bilingual Interface (`BM | EN`):** Instant site-wide Bahasa Melayu & English language toggle (persisted in `localStorage`).
- **Station Popup & Access Grouping:** Click any station to view nearby malls grouped consistently by the `WALK_THRESHOLD_M = 1000` (`≤1km`) threshold:
  - **Walking (`≤1km`):** Estimated footpath distance and walking minutes.
  - **Bus / Car (`> 1km`):** Feeder/trunk/shuttle route codes (e.g., `Bas T804`, `GOKL`, `Shuttle`) and estimated bus/car travel times.
  - **Direct Google Maps Directions (`Maps ↗`):** Launches Google Maps from the station's coordinates to the selected mall using the appropriate travel mode.
  - **Smart Interchange Hop & Drag Handle:** Tap any line badge on an interchange station (e.g., LRT `5` vs MRT `12`) to switch Prev/Next navigation direction, and drag the centered top handle bar down/up to minimize or expand the popup.
- **Intuitive Search:** Search across all 213 stations and 228 malls (all within `≤20km` of transit) with spelling-variation handling (e.g., `one utama` / `1 utama`, `tesco` / `lotus's`, `klia2`), keyboard navigation (`ArrowUp`, `ArrowDown`, `Enter`, `Escape`), single clean clear button, and helpful empty-state hints.
- **Honest GPS Nearest Station:** Finds the closest transit station locally in your browser without sending coordinates to analytics. Gracefully handles denied permissions, timeouts, and unsupported browsers without silently substituting unrelated locations.
- **Direct Web Feedback, What's New & Share:**
  - Native Web Share API with automatic clipboard fallback and confirmation toast.
  - **Terkini / What's New** changelog modal with unread indicator dot for release updates.
  - Direct on-web Feedback modal (no GitHub account required) with 7 structured categories, optional contact details, pre-filled station context from station popups, hidden honeypot + cooldown anti-spam guards, and JSON POST delivery via `VITE_FEEDBACK_ENDPOINT`.
- **Unified Info Popup:** Single **Info** dialog combining About, concise Disclaimer, and Privacy Policy.
- **Privacy-Safe Google Analytics 4 (GA4):** Lightweight aggregate analytics with IP anonymization and ad tracking disabled; never sends GPS coordinates, raw search queries, or PII.
- **Offline-Capable PWA:** Versioned Service Worker with Network-First dataset updates, offline indicator, install prompt, and non-intrusive "Update available" prompt when a new version is deployed.

---

## Tech Stack

- **Frontend:** TypeScript, Vite 8, Vanilla DOM/SVG (zero UI framework overhead)
- **Geographic Map:** MapLibre GL JS (`^6.20.0`, lazy-loaded chunk) + OpenFreeMap vector tiles
- **Deployment:** Static build on GitHub Pages via GitHub Actions (`.github/workflows/deploy.yml`)

---

## Local Development & Build

```bash
npm install
npm run dev      # Start local Vite dev server
npm run build    # Type-check (tsc) and build production bundle to dist/
npm run preview  # Preview production dist/ bundle locally
```

---

## Configuration (Environment Variables)

Create a `.env.local` file for local testing (gitignored), or configure repository **Variables** / **Secrets** in GitHub (**Settings → Secrets and variables → Actions**):

| Variable | Required | Purpose |
|---|---|---|
| `VITE_GA_MEASUREMENT_ID` | Optional | Your GA4 Measurement ID (e.g. `G-XXXXXXXXXX`). Never hardcoded. The site works normally if omitted. |
| `VITE_FEEDBACK_ENDPOINT` | Optional | An HTTPS JSON POST endpoint (e.g., FormSubmit AJAX, Formspree, or Cloudflare Worker) for direct web feedback delivery. Stored as a GitHub Actions Secret so the recipient address is never committed to git. |

### Google Analytics 4 Setup & Reporting
See [`docs/GA4_ANALYTICS.md`](docs/GA4_ANALYTICS.md) for:
- Exact GA4 setup steps for local dev and GitHub Pages.
- The complete list of 13 tracked events and privacy-safe categorical parameters.
- Custom dimensions to register and how to build reports in GA4 Explore.

> **Privacy Guarantees:** Precise GPS coordinates, raw search queries, feedback descriptions, and contact information are **never** transmitted to GA4. Ad tracking & Google Signals are disabled, and IP anonymization is enabled. Only theme (`kv_malls_theme`) and language (`kv_malls_lang`) preferences are stored locally in `localStorage`.

---

## Dataset Coverage, Sources & Maintenance

Current coverage (`public/data/klang_valley_malls_transit.json`, filtered to malls within `≤20km` of Klang Valley transit):
- **13** rail & BRT lines
- **213** transit stations (100% of RapidKL V2 Transit Map)
- **228** shopping malls, hypermarkets & hubs
- **352** station–mall access links

### Data Sources
- RapidKL / APAD Integrated Transit Map V2 (schematic rail map background)
- Transit Map Malls Edition 2025 HD (initial station–mall curation)
- OpenStreetMap & Nominatim (mall and station building coordinates)
- RapidKL & KTMB GTFS feeds (`api.data.gov.my`, official rail station coordinates)
- Valhalla OpenStreetMap routing engine (estimated pedestrian and road distances)

### Updating Malls, Stations, or Thresholds
1. **Add / Edit / Remove Malls or Links:** Edit `public/data/klang_valley_malls_transit.json` (`malls` and `station_mall_links`), update `meta.last_updated`, and keep `public/data/malls.geojson` & `public/data/stations.geojson` in sync.
2. **Walking Distance Threshold:** Defined once in `WALK_THRESHOLD_M` (`1000` meters / `1km`) inside `src/types.ts` and reflected dynamically in popup labels.
3. **Key Source Modules:**
   - `src/main.ts` — App orchestration, search, GPS, station popup, lazy map loading, PWA lifecycle
   - `src/i18n.ts` — Bilingual (`BM | EN`) UI dictionary & language state store
   - `src/schematicMap.ts` — Interactive RapidKL SVG pan/zoom (with clamped view bounds) & station hotspots
   - `src/geoMap.ts` — Lazy-loaded MapLibre GL street map controller
   - `src/analytics.ts` — Opt-in consent manager & GA4 event tracking
   - `src/modals.ts` — Accessible direct Feedback form & unified Info (About, Disclaimer, Privacy) modal
   - `src/share.ts` — Web Share API + clipboard fallback
   - `src/toast.ts` — Non-blocking status & update notifications
   - `public/sw.js` & `vite.config.ts` — Offline-capable Service Worker & build precache manifest

> **Accuracy Disclaimer:** Walking distances and travel times are approximate estimates derived from OpenStreetMap routing data. Actual pedestrian access may differ due to construction, road crossings, gates, or weather. Always verify critical transit details with official operator sources.

---

## Deployment (GitHub Pages)

The repository includes `.github/workflows/deploy.yml`, which automatically builds and deploys `dist/` to GitHub Pages whenever changes are pushed to `main` (or triggered manually via **Actions → Deploy to GitHub Pages → Run workflow**).

To enable GitHub Pages on a fork or new repo:
1. Go to **Settings → Pages** and select **Source: GitHub Actions**.
2. (Optional) Add `VITE_GA_MEASUREMENT_ID` (Variable) and `VITE_FEEDBACK_ENDPOINT` (Secret) under **Settings → Secrets and variables → Actions**.
3. Push to `main` or run the workflow manually.
