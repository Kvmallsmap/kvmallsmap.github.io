# Klang Valley Malls Map

An independent interactive Progressive Web App (PWA) that helps everyday commuters discover shopping malls and nearby public transport stations (**LRT, MRT, KTM Komuter, ERL, Monorail & BRT**) across the Klang Valley, including estimated walking distances (`≤750m`) and bus/Grab alternatives.

- **Live Website:** https://afnanhuzaifi.github.io/klang-valley-malls-map/
- **Status:** Independent community project (not officially affiliated with Rapid KL, Prasarana, MRT Corp, KTMB, ERL, or shopping mall operators).

---

## Features

- **Dual Map Modes:**
  - **Peta Rasmi (Default):** Interactive schematic view layered on the RapidKL V2 transit map with 153 aligned station hotspots, pinch-to-zoom, pan, and double-tap zoom. Works **100% offline** after install.
  - **Peta GPS (Lazy-Loaded):** Street-level geographic map powered by MapLibre GL JS + OpenFreeMap vector tiles, dynamically loaded only when selected (keeping initial load fast and lightweight).
- **Station Popup & Access Grouping:** Click any station to view nearby malls grouped consistently by the `WALK_THRESHOLD_M = 750` threshold:
  - **Walking (`≤750m`):** Estimated footpath distance and walking minutes.
  - **Bus / Grab (`> 750m`):** Feeder/trunk/shuttle route codes (e.g., `Bas T804`, `GOKL`, `Shuttle`) and estimated bus/Grab travel times.
  - **Direct Google Maps Directions (`Maps ↗`):** Launches Google Maps from the station's coordinates to the selected mall using the appropriate travel mode.
  - **Prev / Next Station Hop:** Navigate sequentially along any transit line.
- **Intuitive Search:** Search across 153 stations and 231 malls with spelling-variation handling (e.g., `one utama` / `1 utama`, `tesco` / `lotus's`, `klia2`), keyboard navigation (`ArrowUp`, `ArrowDown`, `Enter`, `Escape`), clear reset button, and helpful empty-state hints.
- **Honest GPS Nearest Station:** Finds the closest transit station locally in your browser without sending coordinates to analytics. Gracefully handles denied permissions, timeouts, and unsupported browsers without silently substituting unrelated locations.
- **Share & Feedback:**
  - Native Web Share API with automatic clipboard fallback and confirmation toast.
  - Accessible Feedback modal with 7 structured categories, optional contact details, pre-filled station context from station popups, duplicate-submission guard, and transparent submission via pre-filled GitHub Issues + copy-report fallback (or an optional configured HTTPS endpoint).
- **Bilingual Info & Legal Dialog (BM / EN):** Dedicated **About**, **Disclaimer**, and **Privacy Policy** tabs accessible from the footer, including live analytics consent controls.
- **Privacy-First Google Analytics 4 (GA4):** Consent-gated opt-in banner; zero analytics scripts loaded or events transmitted before consent.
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
| `VITE_FEEDBACK_ENDPOINT` | Optional | An HTTPS JSON POST endpoint (e.g., Formspree or Cloudflare Worker) for direct feedback submission. If omitted, the feedback form transparently opens a pre-filled GitHub Issue and offers a one-click copy-report fallback. |

### Google Analytics 4 Setup & Reporting
See [`docs/GA4_ANALYTICS.md`](docs/GA4_ANALYTICS.md) for:
- Exact GA4 setup steps for local dev and GitHub Pages.
- The complete list of 14 tracked events and privacy-safe categorical parameters.
- Custom dimensions to register and how to build reports in GA4 Explore.

> **Privacy Guarantees:** GA4 never loads before explicit user consent. Precise GPS coordinates, raw search queries, feedback descriptions, and contact information are **never** transmitted to GA4. Consent preferences (`kv_malls_analytics_consent`) and theme preferences (`kv_malls_theme`) are stored locally in `localStorage`.

---

## Dataset Coverage, Sources & Maintenance

Current coverage (`public/data/klang_valley_malls_transit.json`):
- **13** rail & BRT lines
- **153** transit stations
- **231** shopping malls, hypermarkets & hubs
- **340** station–mall access links

### Data Sources
- RapidKL / APAD Integrated Transit Map V2 (schematic rail map background)
- Transit Map Malls Edition 2025 HD (initial station–mall curation)
- OpenStreetMap & Nominatim (mall and station building coordinates)
- RapidKL & KTMB GTFS feeds (rail station coordinates)
- Valhalla OpenStreetMap routing engine (estimated pedestrian and road distances)

### Updating Malls, Stations, or Thresholds
1. **Add / Edit / Remove Malls or Links:** Edit `public/data/klang_valley_malls_transit.json` (`malls` and `station_mall_links`), update `meta.last_updated`, and keep `public/data/malls.geojson` & `public/data/stations.geojson` in sync.
2. **Walking Distance Threshold:** Defined once in `WALK_THRESHOLD_M` (`750` meters) inside `src/types.ts` and reflected dynamically in popup labels.
3. **Key Source Modules:**
   - `src/main.ts` — App orchestration, search, GPS, station popup, lazy map loading, PWA lifecycle
   - `src/schematicMap.ts` — Interactive RapidKL SVG pan/zoom & station hotspots
   - `src/geoMap.ts` — Lazy-loaded MapLibre GL street map controller
   - `src/analytics.ts` — Opt-in consent manager & GA4 event tracking
   - `src/modals.ts` — Accessible Feedback form & bilingual (BM/EN) About, Disclaimer, Privacy modal
   - `src/share.ts` — Web Share API + clipboard fallback
   - `src/toast.ts` — Non-blocking status & update notifications
   - `public/sw.js` & `vite.config.ts` — Offline-capable Service Worker & build precache manifest

> **Accuracy Disclaimer:** Walking distances and travel times are approximate estimates derived from OpenStreetMap routing data. Actual pedestrian access may differ due to construction, road crossings, gates, or weather. Always verify critical transit details with official operator sources.

---

## Deployment (GitHub Pages)

The repository includes `.github/workflows/deploy.yml`, which automatically builds and deploys `dist/` to GitHub Pages whenever changes are pushed to `main` (or triggered manually via **Actions → Deploy to GitHub Pages → Run workflow**).

To enable GitHub Pages on a fork or new repo:
1. Go to **Settings → Pages** and select **Source: GitHub Actions**.
2. (Optional) Add `VITE_GA_MEASUREMENT_ID` under **Settings → Secrets and variables → Actions → Variables**.
3. Push to `main` or run the workflow manually.
