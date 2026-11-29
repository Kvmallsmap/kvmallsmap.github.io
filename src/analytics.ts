/**
 * Privacy-first Google Analytics 4 (GA4) manager with explicit opt-in consent.
 *
 * Guarantees:
 * - Reads Measurement ID strictly from `import.meta.env.VITE_GA_MEASUREMENT_ID` (never hardcoded).
 * - Never injects gtag.js or transmits any network request until the user explicitly accepts analytics.
 * - Functions gracefully as a no-op if VITE_GA_MEASUREMENT_ID is unset or invalid.
 * - Prevents duplicate page views.
 * - Transmits only predefined categorical parameters (never GPS coordinates, raw search text, or PII).
 */

export type ConsentStatus = "accepted" | "rejected";

export interface ConsentRecord {
  status: ConsentStatus;
  updatedAt: string;
}

export type AnalyticsEventMap = {
  mall_search: {
    result_count_bucket: "1" | "2-5" | "6-15" | "16+";
    query_length_bucket: "1-2" | "3-5" | "6-12" | "13+";
    has_station_hits: "yes" | "no";
    has_mall_hits: "yes" | "no";
  };
  search_no_result: {
    query_length_bucket: "1-2" | "3-5" | "6-12" | "13+";
    has_digits: "yes" | "no";
  };
  mall_select: {
    mall_id: string;
    district: string;
    access_bucket: "walk" | "bus" | "grab" | "unknown";
    source: "search" | "popup" | "map";
  };
  station_select: {
    station_id: string;
    primary_line: string;
    mall_count_bucket: "0" | "1-2" | "3-5" | "6+";
    source: "map" | "search" | "hop" | "gps";
  };
  map_view_change: {
    view_mode: "rapidkl" | "geo";
  };
  gps_request: {
    trigger: "button";
  };
  gps_result: {
    status: "success" | "denied" | "unavailable" | "timeout" | "unsupported";
    distance_bucket?: "<500m" | "500m-2km" | "2km-10km" | ">10km";
  };
  walk_filter_toggle: {
    enabled: "on" | "off";
  };
  directions_click: {
    mall_id: string;
    access_bucket: "walk" | "bus" | "grab";
    travel_mode: "walking" | "transit" | "driving";
  };
  share_click: {
    method: "web_share" | "clipboard" | "manual";
    outcome: "success" | "cancelled" | "failed";
  };
  feedback_click: {
    source: "header" | "footer" | "popup" | "about";
  };
  feedback_submit: {
    category: string;
    method: "endpoint" | "github_issue" | "copy";
    outcome: "success" | "failed";
  };
  pwa_install: {
    outcome: "accepted" | "dismissed" | "installed";
  };
  consent_update: {
    status: ConsentStatus;
    source: "banner" | "settings";
  };
};

export type AnalyticsEventName = keyof AnalyticsEventMap;

const CONSENT_STORAGE_KEY = "kv_malls_analytics_consent";
const GA_ID_PATTERN = /^G-[A-Z0-9]{4,20}$/i;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

const RAW_GA_ID = (import.meta.env.VITE_GA_MEASUREMENT_ID ?? "").trim();
const MEASUREMENT_ID = GA_ID_PATTERN.test(RAW_GA_ID) ? RAW_GA_ID : "";

let initialized = false;
let scriptInjected = false;
let memoryConsent: ConsentRecord | null = null;
const consentListeners = new Set<(record: ConsentRecord | null) => void>();

export function isAnalyticsConfigured(): boolean {
  return MEASUREMENT_ID.length > 0;
}

export function getStoredConsent(): ConsentRecord | null {
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return memoryConsent;
    const parsed = JSON.parse(raw) as Partial<ConsentRecord>;
    if (parsed.status === "accepted" || parsed.status === "rejected") {
      return {
        status: parsed.status,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      };
    }
  } catch {
    return memoryConsent;
  }
  return memoryConsent;
}

function saveConsent(record: ConsentRecord): void {
  memoryConsent = record;
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Storage may be disabled in private browsing; keep in-memory state.
  }
}

export function onConsentChange(listener: (record: ConsentRecord | null) => void): () => void {
  consentListeners.add(listener);
  return () => consentListeners.delete(listener);
}

function notifyConsentListeners(record: ConsentRecord | null): void {
  for (const fn of consentListeners) {
    try {
      fn(record);
    } catch {
      // Isolate listener errors
    }
  }
}

function ensureGtagInitialized(): boolean {
  if (!MEASUREMENT_ID) return false;
  const consent = getStoredConsent();
  if (consent?.status !== "accepted") return false;

  window[`ga-disable-${MEASUREMENT_ID}`] = false;

  if (!window.dataLayer) {
    window.dataLayer = [];
  }
  if (!window.gtag) {
    // Official Google tag queue pattern (must push `arguments` object)
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
  }

  if (!scriptInjected) {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src^="https://www.googletagmanager.com/gtag/js?id="]`
    );
    if (!existing) {
      const s = document.createElement("script");
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(MEASUREMENT_ID)}`;
      document.head.appendChild(s);
    }
    scriptInjected = true;
  }

  if (!initialized) {
    window.gtag("consent", "default", {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "granted",
    });
    window.gtag("js", new Date());
    window.gtag("config", MEASUREMENT_ID, {
      send_page_view: true,
      anonymize_ip: true,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
    initialized = true;
  } else {
    window.gtag("consent", "update", {
      analytics_storage: "granted",
    });
  }

  return true;
}

/**
 * Call once at startup. Initializes GA4 ONLY if the user has already granted consent
 * in a prior visit; otherwise stays completely dormant without injecting gtag.js.
 */
export function initAnalyticsIfConsented(): void {
  const consent = getStoredConsent();
  if (consent?.status === "accepted") {
    ensureGtagInitialized();
  } else if (MEASUREMENT_ID) {
    window[`ga-disable-${MEASUREMENT_ID}`] = true;
  }
}

/**
 * Update consent preference from the consent banner or Privacy settings.
 */
export function setAnalyticsConsent(
  status: ConsentStatus,
  source: "banner" | "settings"
): ConsentRecord {
  const record: ConsentRecord = {
    status,
    updatedAt: new Date().toISOString(),
  };
  saveConsent(record);

  if (status === "accepted") {
    if (ensureGtagInitialized()) {
      trackEvent("consent_update", { status: "accepted", source });
    }
  } else {
    // User rejected or withdrew consent: immediately disable GA4 and send no further events.
    if (MEASUREMENT_ID) {
      window[`ga-disable-${MEASUREMENT_ID}`] = true;
      if (initialized && typeof window.gtag === "function") {
        window.gtag("consent", "update", {
          analytics_storage: "denied",
        });
      }
    }
  }

  notifyConsentListeners(record);
  return record;
}

/**
 * Send a privacy-safe categorical event to GA4.
 * Silently no-ops if consent has not been accepted or VITE_GA_MEASUREMENT_ID is unset.
 */
export function trackEvent<K extends AnalyticsEventName>(
  eventName: K,
  params: AnalyticsEventMap[K]
): void {
  if (!MEASUREMENT_ID) return;
  const consent = getStoredConsent();
  if (consent?.status !== "accepted") return;
  if (!ensureGtagInitialized() || typeof window.gtag !== "function") return;

  window.gtag("event", eventName, { ...params });
}

/* ============================================================================
   Privacy-safe bucketing helpers (ensure no raw queries or precise GPS leak)
   ============================================================================ */

export function bucketQueryLength(len: number): "1-2" | "3-5" | "6-12" | "13+" {
  if (len <= 2) return "1-2";
  if (len <= 5) return "3-5";
  if (len <= 12) return "6-12";
  return "13+";
}

export function bucketResultCount(count: number): "1" | "2-5" | "6-15" | "16+" {
  if (count <= 1) return "1";
  if (count <= 5) return "2-5";
  if (count <= 15) return "6-15";
  return "16+";
}

export function bucketMallCount(count: number): "0" | "1-2" | "3-5" | "6+" {
  if (count <= 0) return "0";
  if (count <= 2) return "1-2";
  if (count <= 5) return "3-5";
  return "6+";
}

export function bucketGpsDistance(meters: number): "<500m" | "500m-2km" | "2km-10km" | ">10km" {
  if (meters < 500) return "<500m";
  if (meters < 2000) return "500m-2km";
  if (meters < 10000) return "2km-10km";
  return ">10km";
}
