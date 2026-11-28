# Google Analytics 4 (GA4) Setup & Reporting Guide

> **Important Note:** No GA4 property, custom dimensions, or dashboards have been created or configured on your Google Analytics account yet. This repository implements the client-side consent-gated GA4 instrumentation using `VITE_GA_MEASUREMENT_ID`. Complete the manual setup steps below to start collecting and viewing reports in your own GA4 account.

---

## 1. Environment Configuration

The Measurement ID is read exclusively from the `VITE_GA_MEASUREMENT_ID` environment variable at build time. It is **never hardcoded** in the repository, and the website runs normally when the variable is empty or unset.

### Local Development
Create a `.env.local` file (gitignored) in the repository root:

```bash
VITE_GA_MEASUREMENT_ID=G-XXXXXXXXXX
```

### GitHub Pages Deployment
The workflow in `.github/workflows/deploy.yml` injects `VITE_GA_MEASUREMENT_ID` from your repository **Variables** (recommended, as GA4 Measurement IDs are public client identifiers) or **Secrets**:

1. Open your GitHub repository → **Settings** → **Secrets and variables** → **Actions**.
2. Open the **Variables** tab → **New repository variable**.
3. Name: `VITE_GA_MEASUREMENT_ID`, Value: `G-XXXXXXXXXX`.
4. Trigger a deployment (push to `main` or run **Deploy to GitHub Pages** manually via **Actions** → **Run workflow**).

---

## 2. Privacy & Consent Guarantees

Implemented in `src/analytics.ts`:

- **Zero tracking before consent:** `https://www.googletagmanager.com/gtag/js` is **not loaded** and zero GA4 events are sent until a visitor clicks **Terima / Accept** on the consent banner.
- **Withdrawal support:** Visitors can reject or withdraw consent at any time via the **Privasi / Privacy** footer dialog. Withdrawing consent sets `window['ga-disable-<ID>'] = true` and sends `gtag('consent', 'update', { analytics_storage: 'denied' })`.
- **Single page view:** Guarded against duplicate `page_view` initialization.
- **No sensitive or personal data:** The application never sends precise GPS coordinates, raw search query text, free-text feedback descriptions, email addresses, or phone numbers to GA4.

---

## 3. Tracked Events & Parameters

| Event Name | Trigger | Parameters Sent |
|---|---|---|
| `mall_search` | Debounced search returning ≥1 match | `result_count_bucket`, `query_length_bucket`, `has_station_hits`, `has_mall_hits` |
| `search_no_result` | Debounced search returning 0 matches | `query_length_bucket`, `has_digits` |
| `mall_select` | User selects a mall (search, popup, or map) | `mall_id`, `district`, `access_bucket`, `source` |
| `station_select` | User selects a transit station | `station_id`, `primary_line`, `mall_count_bucket`, `source` |
| `map_view_change` | User switches between `Peta Rasmi` and `Peta GPS` | `view_mode` (`rapidkl` \| `geo`) |
| `gps_request` | User clicks `Stesen Terdekat` | `trigger` (`button`) |
| `gps_result` | Geolocation succeeds or fails | `status` (`success` \| `denied` \| `unavailable` \| `timeout` \| `unsupported`), `distance_bucket` (coarse range only, never coordinates) |
| `walk_filter_toggle` | User toggles `Jalan Kaki (≤750m)` | `enabled` (`on` \| `off`) |
| `directions_click` | User clicks `Maps ↗` on a mall row | `mall_id`, `access_bucket`, `travel_mode` |
| `share_click` | User clicks Share button | `method` (`web_share` \| `clipboard` \| `manual`), `outcome` (`success` \| `cancelled` \| `failed`) |
| `feedback_click` | User opens Feedback modal | `source` (`header` \| `footer` \| `popup` \| `about`) |
| `feedback_submit` | User submits or copies feedback | `category`, `method` (`endpoint` \| `github_issue` \| `copy`), `outcome` (`success` \| `failed`) |
| `pwa_install` | PWA install prompt response / app installed | `outcome` (`accepted` \| `dismissed` \| `installed`) |
| `consent_update` | User accepts analytics consent | `status` (`accepted`), `source` (`banner` \| `settings`) |

---

## 4. Register Custom Dimensions in GA4 (Required for Parameter Breakdowns)

In GA4 (**Admin → Data display → Custom definitions → Create custom dimension**), register these **Event-scoped** custom dimensions so you can break down reports by parameter:

- `mall_id`
- `station_id`
- `district`
- `primary_line`
- `access_bucket`
- `source`
- `view_mode`
- `status`
- `distance_bucket`
- `enabled`
- `travel_mode`
- `method`
- `outcome`
- `category`
- `result_count_bucket`
- `query_length_bucket`

---

## 5. How to Answer Key Product Questions in GA4

Once your GA4 property is live and custom dimensions are registered (note: GA4 populates custom dimensions for data collected **after** registration):

| Question | Where in GA4 | Dimensions / Filters / Metrics |
|---|---|---|
| **Most selected malls** | **Explore → Free form** | Filter `Event name = mall_select`; Rows: `mall_id` (and optionally `district`); Values: `Event count`, `Total users`. |
| **Most selected transit stations** | **Explore → Free form** | Filter `Event name = station_select`; Rows: `station_id`, `primary_line`; Values: `Event count`, `Total users`. |
| **Popular search topics / demand** | **Explore → Free form** | Because raw search queries are **intentionally not transmitted** for privacy, measure search-driven demand via `Event name = mall_select` filtered by `source = search` (Rows: `mall_id`) and `Event name = station_select` filtered by `source = search` (Rows: `station_id`), alongside `mall_search` counts by `result_count_bucket`. |
| **Search failure rate** | **Explore → Free form** | Include `Event name` in (`mall_search`, `search_no_result`); compute `search_no_result / (mall_search + search_no_result)`. Break down by `query_length_bucket` to spot short vs. long failed queries. |
| **GPS usage and failure rate** | **Explore → Free form** | Filter `Event name = gps_result`; Rows: `status` (`success`, `denied`, `unavailable`, `timeout`, `unsupported`); Values: `Event count`. Failure rate = non-`success` ÷ total `gps_result`. |
| **Directions clicks** | **Reports → Engagement → Events → `directions_click`** (or Explore) | Rows: `mall_id`, `access_bucket`, `travel_mode`; Values: `Event count`. |
| **Share activity** | **Explore → Free form** | Filter `Event name = share_click`; Rows: `method`, `outcome`; Values: `Event count`. |
| **Feedback activity** | **Explore → Free form** | Compare `feedback_click` (Rows: `source`) vs. `feedback_submit` (Rows: `category`, `method`, `outcome`) to track completion rate and top issue categories. |
| **Returning visitors** | **Reports → Retention** (or Explore with `New / established` dimension) | Built-in GA4 metric comparing new vs. returning consented users over 7/28/30 days. |
| **Device categories** | **Reports → Tech → Tech details** | Dimension: `Device category` (`mobile`, `desktop`, `tablet`) — verify mobile ergonomics and PWA install rates (`pwa_install`). |
| **Most popular map modes** | **Explore → Free form** | Filter `Event name = map_view_change`; Rows: `view_mode` (`rapidkl` vs. `geo`); Values: `Event count`, `Total users`. (Default initial mode is `rapidkl`.) |

---

## 6. Verifying Implementation with GA4 DebugView

1. Build or run with a valid `VITE_GA_MEASUREMENT_ID`.
2. Open the site in Chrome with the [Google Analytics Debugger](https://chromewebstore.google.com/) extension or inspect DevTools **Network** tab (`collect?v=2`).
3. Confirm **zero** requests to `googletagmanager.com` or `google-analytics.com` occur before clicking **Terima / Accept**.
4. Click **Terima / Accept** and verify `gtag/js` loads once, `page_view` fires once, and interactions emit the events listed in Section 3 without any coordinates, search strings, or personal details.
