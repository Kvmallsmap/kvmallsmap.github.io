import "./styles.css";
import {
  bucketGpsDistance,
  bucketMallCount,
  bucketQueryLength,
  bucketResultCount,
  getStoredConsent,
  initAnalyticsIfConsented,
  onConsentChange,
  setAnalyticsConsent,
  trackEvent,
} from "./analytics";
import type { GeoFeatureCollection, GeoMapController } from "./geoMap";
import { getLang, initLang, msg, onLangChange, setLang } from "./i18n";
import { ModalManager } from "./modals";
import { RAPIDKL_DEFAULT_VB, RapidKLMapController } from "./schematicMap";
import { shareWebsite } from "./share";
import { hideToast, showToast } from "./toast";
import { LINE_SEQS, WALK_THRESHOLD_M, classifyLink, fmtDist } from "./types";
import type {
  AccessBucket,
  AppState,
  Mall,
  Station,
  StationMallLink,
  TransitMallsDataset,
} from "./types";

const THEME_STORAGE_KEY = "kv_malls_theme";

function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function normSearch(s: string): string {
  return s
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/&/g, " and ")
    .replace(/\bone\s+utama\b/g, "1 utama")
    .replace(/\btesco\b/g, "lotuss")
    .replace(/\bklia\s*2\b/g, "klia t2")
    .replace(/\bklia\s*1\b/g, "klia t1")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const ICONS: Record<AccessBucket, string> = {
  walk: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13" cy="4" r="2"/><path d="m10 22 2-7 3 3v4"/><path d="m7 17 3-6 2-2 4 2 2-2"/></svg>`,
  bus: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/></svg>`,
  grab: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>`,
};

function escHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!)
  );
}

function getSavedTheme(): "light" | "dark" {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Ignore storage access errors
  }
  return "light";
}

function saveTheme(theme: "light" | "dark"): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage access errors
  }
}

async function boot() {
  initLang();
  initAnalyticsIfConsented();

  const initialTheme = getSavedTheme();
  document.documentElement.setAttribute("data-theme", initialTheme);

  let db: TransitMallsDataset;
  try {
    const dbRes = await fetch("./data/klang_valley_malls_transit.json");
    if (!dbRes.ok) throw new Error(`HTTP ${dbRes.status}`);
    db = (await dbRes.json()) as TransitMallsDataset;
  } catch {
    showToast({
      message: msg().dataLoadError,
      tone: "error",
      actionLabel: msg().reloadBtn,
      onAction: () => window.location.reload(),
      persistent: true,
    });
    return;
  }

  const stationsMap = new Map<string, Station>(db.stations.map((s) => [s.id, s]));
  const stationByName = new Map<string, Station>(db.stations.map((s) => [s.name, s]));
  const mallsMap = new Map<string, Mall>(db.malls.map((m) => [m.id, m]));
  const lineColorMap = new Map<string, string>(db.lines.map((l) => [l.code, l.color_hex]));
  const lineByCode = new Map(db.lines.map((l) => [l.code, l]));

  const linksByStation = new Map<string, StationMallLink[]>();
  const linksByMall = new Map<string, StationMallLink[]>();
  const walkableStationIds = new Set<string>();

  for (const l of db.station_mall_links) {
    if (!linksByStation.has(l.station_id)) linksByStation.set(l.station_id, []);
    linksByStation.get(l.station_id)!.push(l);
    if (!linksByMall.has(l.mall_id)) linksByMall.set(l.mall_id, []);
    linksByMall.get(l.mall_id)!.push(l);
    if (classifyLink(l).bucket === "walk") walkableStationIds.add(l.station_id);
  }
  const sortDist = (l: StationMallLink) => classifyLink(l).displayDistM ?? l.est_distance_m ?? 99999;
  for (const list of linksByStation.values()) {
    list.sort((a, b) => sortDist(a) - sortDist(b));
  }
  for (const list of linksByMall.values()) {
    list.sort((a, b) => {
      const aw = classifyLink(a).bucket === "walk" ? 0 : 1;
      const bw = classifyLink(b).bucket === "walk" ? 0 : 1;
      return aw !== bw ? aw - bw : sortDist(a) - sortDist(b);
    });
  }

  const state: AppState = {
    viewMode: "rapidkl",
    theme: initialTheme,
    walkOnly: false,
    selectedStationId: null,
    highlightMallId: null,
    popupMinimized: false,
    userLoc: null,
    gpsMatchedStationId: null,
    gpsDistanceM: null,
  };

  // DOM refs
  const canvasStage = document.querySelector<HTMLElement>(".canvas-stage")!;
  const rapidklContainer = document.getElementById("rapidkl-container")!;
  const rapidklSvg = document.getElementById("rapidkl-svg") as unknown as SVGSVGElement;
  const rklControls = document.getElementById("rkl-controls")!;
  const geoControls = document.getElementById("geo-controls")!;
  const geoContainer = document.getElementById("geo-container")!;
  const geoLoadingEl = document.getElementById("geo-loading")!;
  const tooltipEl = document.getElementById("map-tooltip")!;
  const hintPill = document.getElementById("hint-pill")!;
  const popupEl = document.getElementById("station-popup")!;
  const searchLabel = document.getElementById("search-label")!;
  const searchInput = document.getElementById("search-input") as HTMLInputElement;
  const clearSearchBtn = document.getElementById("btn-clear-search")!;
  const searchResultsEl = document.getElementById("search-results")!;
  const btnWalkOnly = document.getElementById("btn-walk-only")!;
  const walkOnlyLabel = document.getElementById("walk-only-label")!;
  const btnNearMe = document.getElementById("btn-near-me")!;
  const nearMeLabel = document.getElementById("near-me-label")!;
  const btnInstallPwa = document.getElementById("btn-install-pwa")!;
  const installPwaLabel = document.getElementById("install-pwa-label")!;
  const offlineBadge = document.getElementById("offline-badge")!;
  const btnRapidkl = document.getElementById("view-rapidkl")!;
  const btnGeo = document.getElementById("view-geo")!;
  const btnLangMs = document.getElementById("lang-ms")!;
  const btnLangEn = document.getElementById("lang-en")!;
  const btnTheme = document.getElementById("btn-theme")!;
  const btnRklZoomIn = document.getElementById("rkl-zoom-in")!;
  const btnRklZoomOut = document.getElementById("rkl-zoom-out")!;
  const btnRklZoomReset = document.getElementById("rkl-zoom-reset")!;
  const btnGeoZoomReset = document.getElementById("geo-zoom-reset")!;
  const footerInfoBtn = document.getElementById("footer-info-btn")!;
  const footerFeedbackBtn = document.getElementById("footer-feedback-btn")!;
  const footerShareBtn = document.getElementById("footer-share-btn")!;
  const consentBanner = document.getElementById("consent-banner")!;
  const consentCopy = document.getElementById("consent-copy")!;
  const btnConsentAccept = document.getElementById("btn-consent-accept")!;
  const btnConsentReject = document.getElementById("btn-consent-reject")!;
  const btnConsentPrivacy = document.getElementById("consent-open-privacy")!;
  const modalBackdrop = document.getElementById("modal-backdrop")!;
  const modalDialog = document.getElementById("modal-dialog")!;

  const modals = new ModalManager(modalBackdrop, modalDialog, db);

  function applyStaticTranslations() {
    const t = msg();
    const isMs = getLang() === "ms";
    btnLangMs.classList.toggle("active", isMs);
    btnLangMs.setAttribute("aria-pressed", String(isMs));
    btnLangEn.classList.toggle("active", !isMs);
    btnLangEn.setAttribute("aria-pressed", String(!isMs));

    searchLabel.textContent = t.searchLabel;
    searchInput.placeholder = t.searchPlaceholder;
    clearSearchBtn.setAttribute("aria-label", t.clearSearch);

    walkOnlyLabel.textContent = t.walkFilter(WALK_THRESHOLD_M);
    btnWalkOnly.title = t.walkFilterTitle(WALK_THRESHOLD_M);
    if (!btnNearMe.hasAttribute("disabled")) {
      nearMeLabel.textContent = t.nearMe;
    }
    btnNearMe.title = t.nearMeTitle;
    installPwaLabel.textContent = t.installApp;
    btnInstallPwa.title = t.installAppTitle;
    offlineBadge.textContent = t.offlineBadge;

    btnRapidkl.textContent = t.tabTransitMap;
    btnGeo.textContent = t.tabGpsMap;
    geoLoadingEl.textContent = t.geoLoading;

    btnTheme.title = t.themeTitle;
    btnTheme.setAttribute("aria-label", t.themeTitle);
    btnRklZoomIn.setAttribute("aria-label", t.zoomIn);
    btnRklZoomOut.setAttribute("aria-label", t.zoomOut);
    btnRklZoomReset.setAttribute("aria-label", t.zoomReset);
    btnGeoZoomReset.title = t.zoomReset;
    btnGeoZoomReset.setAttribute("aria-label", t.zoomReset);

    hintPill.innerHTML = t.hintHtml;

    footerInfoBtn.textContent = t.footerInfo;
    footerFeedbackBtn.textContent = t.footerFeedback;
    footerShareBtn.textContent = t.footerShare;

    consentCopy.innerHTML = t.consentHtml;
    btnConsentPrivacy.innerHTML = t.consentPolicyLink;
    btnConsentReject.textContent = t.consentReject;
    btnConsentAccept.textContent = t.consentAccept;
  }

  applyStaticTranslations();
  btnLangMs.addEventListener("click", () => setLang("ms"));
  btnLangEn.addEventListener("click", () => setLang("en"));
  onLangChange(() => {
    applyStaticTranslations();
    if (!searchResultsEl.classList.contains("hidden") && searchInput.value.trim()) {
      renderSearchDropdown(searchInput.value);
    }
    render();
  });

  // Consent Banner management
  const syncConsentBanner = () => {
    const decided = getStoredConsent() !== null;
    consentBanner.classList.toggle("hidden", decided);
  };
  syncConsentBanner();
  onConsentChange(syncConsentBanner);

  btnConsentAccept.addEventListener("click", () => {
    setAnalyticsConsent("accepted", "banner");
    showToast({ message: msg().consentSavedAccept, tone: "success" });
  });
  btnConsentReject.addEventListener("click", () => {
    setAnalyticsConsent("rejected", "banner");
    showToast({ message: msg().consentSavedReject, tone: "info" });
  });
  btnConsentPrivacy.addEventListener("click", () => {
    modals.openInfo("privacy");
  });

  // Single-CTA Footer actions (no duplicates in header)
  footerInfoBtn.addEventListener("click", () => modals.openInfo());
  footerShareBtn.addEventListener("click", () => void shareWebsite());
  footerFeedbackBtn.addEventListener("click", () => {
    const sel = state.selectedStationId ? stationsMap.get(state.selectedStationId) : undefined;
    modals.openFeedback({
      source: "footer",
      stationName: sel?.name,
      stationId: sel?.id,
    });
  });

  // Lazy-loaded GeoMapController
  let geoCtrl: GeoMapController | null = null;
  let geoInitPromise: Promise<GeoMapController | null> | null = null;

  const ensureGeoCtrlAsync = async (): Promise<GeoMapController | null> => {
    if (geoCtrl) return geoCtrl;
    if (geoInitPromise) return geoInitPromise;

    geoLoadingEl.classList.remove("hidden");
    geoInitPromise = (async () => {
      try {
        const [{ GeoMapController: GeoCtor }, linesRes] = await Promise.all([
          import("./geoMap"),
          fetch("./data/transit_lines.geojson"),
        ]);
        if (!linesRes.ok) throw new Error(`HTTP ${linesRes.status}`);
        const linesGeo: GeoFeatureCollection = await linesRes.json();

        geoCtrl = new GeoCtor(geoContainer, db, linesGeo, {
          onSelectStation: (id) => selectStation(id, null, true, "map"),
          onHighlightMall: (id) => highlightMall(id, "map"),
          onClear: () => clearSelection(false),
        });
        if (state.theme === "dark") geoCtrl.setTheme("dark", render);
        return geoCtrl;
      } catch {
        showToast({
          message: msg().geoLoadError,
          tone: "warn",
          durationMs: 6000,
        });
        return null;
      } finally {
        geoLoadingEl.classList.add("hidden");
        geoInitPromise = null;
      }
    })();

    return geoInitPromise;
  };

  const rklCtrl = new RapidKLMapController(rapidklSvg, tooltipEl, canvasStage, db, {
    onSelectStation: (id) => selectStation(id, null, true, "map"),
    onClear: () => clearSelection(false),
  });

  function hideAllTooltips() {
    rklCtrl.hideTooltip();
    geoCtrl?.hideTooltip();
  }

  function closeSearchDropdown() {
    searchResultsEl.classList.add("hidden");
    searchInput.setAttribute("aria-expanded", "false");
    activeSearchIdx = -1;
  }

  function getConnectedMallsForStation(stationId: string): Mall[] {
    const rawLinks = linksByStation.get(stationId) || [];
    const activeLinks = state.walkOnly
      ? rawLinks.filter((l) => classifyLink(l).bucket === "walk")
      : rawLinks;
    return activeLinks.map((l) => mallsMap.get(l.mall_id)).filter((m): m is Mall => !!m);
  }

  function selectStation(
    stationId: string,
    highlightMallId: string | null = null,
    focusMap = true,
    source: "map" | "search" | "hop" | "gps" = "map"
  ) {
    const s = stationsMap.get(stationId);
    if (!s) return;
    hideAllTooltips();

    const stnLinks = linksByStation.get(stationId) || [];

    if (highlightMallId && state.walkOnly) {
      const targetLink = stnLinks.find((l) => l.mall_id === highlightMallId);
      if (targetLink && classifyLink(targetLink).bucket !== "walk") {
        state.walkOnly = false;
        btnWalkOnly.classList.remove("active");
        btnWalkOnly.setAttribute("aria-pressed", "false");
      }
    }

    state.selectedStationId = stationId;
    state.highlightMallId = highlightMallId;
    state.popupMinimized = false;
    hintPill.classList.add("hidden");
    closeSearchDropdown();

    trackEvent("station_select", {
      station_id: s.id,
      primary_line: s.line_codes[0] || "unknown",
      mall_count_bucket: bucketMallCount(stnLinks.length),
      source,
    });

    if (highlightMallId) {
      const m = mallsMap.get(highlightMallId);
      const link = stnLinks.find((l) => l.mall_id === highlightMallId);
      if (m) {
        trackEvent("mall_select", {
          mall_id: m.id,
          district: m.district,
          access_bucket: link ? classifyLink(link).bucket : "unknown",
          source: source === "search" ? "search" : "map",
        });
      }
    }

    render();

    if (focusMap) {
      if (state.viewMode === "rapidkl") {
        rklCtrl.focusStation(s);
      } else if (geoCtrl) {
        geoCtrl.fitStationAndMalls(s, getConnectedMallsForStation(stationId), false);
      }
    }
  }

  function togglePopupMinimized() {
    if (!state.selectedStationId) return;
    state.popupMinimized = !state.popupMinimized;
    render();
    if (state.viewMode === "geo" && geoCtrl) {
      const s = stationsMap.get(state.selectedStationId);
      if (s) {
        geoCtrl.fitStationAndMalls(s, getConnectedMallsForStation(s.id), state.popupMinimized);
      }
    }
  }

  function highlightMall(mallId: string, source: "popup" | "map" = "popup") {
    hideAllTooltips();
    const nextHi = state.highlightMallId === mallId ? null : mallId;
    state.highlightMallId = nextHi;
    if (nextHi) {
      const m = mallsMap.get(mallId);
      const stnLinks = state.selectedStationId
        ? linksByStation.get(state.selectedStationId) || []
        : [];
      const link = stnLinks.find((l) => l.mall_id === mallId);
      if (m) {
        trackEvent("mall_select", {
          mall_id: m.id,
          district: m.district,
          access_bucket: link ? classifyLink(link).bucket : "unknown",
          source,
        });
      }
    }
    render();
    if (state.highlightMallId) {
      const m = mallsMap.get(mallId);
      if (m && state.viewMode === "geo" && geoCtrl) {
        geoCtrl.flyToPoint(m.lng, m.lat, 15.2, state.popupMinimized);
      }
      if (!state.popupMinimized) {
        const row = popupEl.querySelector<HTMLElement>(`[data-mall-id="${mallId}"]`);
        row?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }

  function clearSelection(resetGeoCamera = true) {
    hideAllTooltips();
    if (!state.selectedStationId) return;
    state.selectedStationId = null;
    state.highlightMallId = null;
    state.popupMinimized = false;
    render();
    // On Peta GPS, always reset persistent MapLibre padding (and smoothly show full rail lines when closed via ✕)
    if (state.viewMode === "geo" && geoCtrl) {
      geoCtrl.resetView(resetGeoCamera);
    }
  }

  function getAdjacentStations(station: Station): { prev: Station | null; next: Station | null } {
    for (const code of station.line_codes) {
      const seq = LINE_SEQS[code];
      if (!seq) continue;
      const idx = seq.indexOf(station.name);
      if (idx === -1) continue;
      const prev = idx > 0 ? stationByName.get(seq[idx - 1]) || null : null;
      const next = idx < seq.length - 1 ? stationByName.get(seq[idx + 1]) || null : null;
      if (prev || next) return { prev, next };
    }
    return { prev: null, next: null };
  }

  function renderMallRow(station: Station, link: StationMallLink, mall: Mall): string {
    const t = msg();
    const cls = classifyLink(link);
    const distStr = fmtDist(cls.displayDistM ?? link.est_distance_m);
    const isHi = state.highlightMallId === mall.id;
    const gmapsDir = `https://www.google.com/maps/dir/?api=1&origin=${station.lat},${station.lng}&destination=${mall.lat},${mall.lng}&travelmode=${cls.travelMode}`;

    return `
      <div class="mall-row ${isHi ? "highlighted" : ""}" data-mall-id="${mall.id}" role="button" tabindex="0">
        <div class="mode-icon-box mode-icon-${cls.bucket}" title="${escHtml(cls.shortBadge)}">
          ${ICONS[cls.bucket]}
        </div>
        <div class="mall-info">
          <div class="mall-name">${escHtml(mall.name)}</div>
          <div class="mall-meta">
            ${distStr ? `<span class="dist-pill">${distStr}</span>` : ""}
            <span class="route-tag" style="background:${cls.color}">${escHtml(cls.shortBadge)}</span>
            <span>${escHtml(cls.subNote)}</span>
          </div>
        </div>
        <div class="mall-nav">
          <a href="${gmapsDir}" target="_blank" rel="noopener noreferrer" class="nav-link"
            data-dir-mall="${mall.id}" data-dir-bucket="${cls.bucket}" data-dir-mode="${cls.travelMode}"
            title="${escHtml(t.dirLinkTitle(station.name, mall.name))}">Maps ↗</a>
        </div>
      </div>
    `;
  }

  function renderPopup() {
    if (!state.selectedStationId) {
      document.body.classList.remove("has-station-popup");
      popupEl.classList.add("hidden");
      popupEl.classList.remove("minimized");
      popupEl.removeAttribute("data-station-id");
      popupEl.innerHTML = "";
      return;
    }

    const s = stationsMap.get(state.selectedStationId);
    if (!s) {
      document.body.classList.remove("has-station-popup");
      return;
    }
    document.body.classList.add("has-station-popup");

    const t = msg();
    const isEn = getLang() === "en";
    const allLinks = linksByStation.get(s.id) || [];
    const walkLinks = allLinks.filter((l) => classifyLink(l).bucket === "walk");
    const farLinks = state.walkOnly ? [] : allLinks.filter((l) => classifyLink(l).bucket !== "walk");
    const totalShown = walkLinks.length + farLinks.length;

    const lineBadges = s.line_codes
      .map((c) => {
        const bg = lineColorMap.get(c) || "#475569";
        const fg = c === "12" ? "#111827" : "#ffffff";
        const ln = lineByCode.get(c);
        const lineName = ln ? (isEn ? ln.name_en : ln.name_ms) : t.lineLabel(c);
        return `<span class="line-badge" style="background:${bg};color:${fg}" title="${escHtml(lineName)}">${c}</span>`;
      })
      .join("");

    const isGpsMatched =
      state.userLoc !== null && state.gpsMatchedStationId === s.id && state.gpsDistanceM !== null;

    const facilityBadges = [
      isGpsMatched
        ? `<span class="meta-badge meta-badge-gps">${escHtml(t.gpsBadge(fmtDist(state.gpsDistanceM)))}</span>`
        : "",
      s.has_park_and_ride ? `<span class="meta-badge">🅿 Park &amp; Ride</span>` : "",
      s.is_airport ? `<span class="meta-badge">✈ Airport</span>` : "",
    ]
      .filter(Boolean)
      .join("");

    // Compact minimized bar — lets users view full map & connector lines unobstructed!
    if (state.popupMinimized) {
      popupEl.classList.add("minimized");
      popupEl.classList.remove("hidden");
      popupEl.dataset.stationId = s.id;
      popupEl.innerHTML = `
        <div class="popup-min-bar">
          <div class="popup-min-left">
            <div class="popup-badges popup-badges-inline">${lineBadges}</div>
            <strong class="popup-min-name">${escHtml(s.name)}</strong>
          </div>
          <div class="popup-head-actions">
            <button id="popup-toggle-min" type="button" class="btn-mini-expand" aria-label="${escHtml(t.expandPopup)}">${escHtml(t.showMallsBtn(totalShown))}</button>
            <button id="popup-close" type="button" class="popup-close" aria-label="${escHtml(t.closePopup)}">✕</button>
          </div>
        </div>
      `;
      popupEl.querySelector("#popup-toggle-min")?.addEventListener("click", togglePopupMinimized);
      popupEl.querySelector("#popup-close")?.addEventListener("click", () => clearSelection(true));
      return;
    }

    popupEl.classList.remove("minimized");

    let bodyHtml = "";
    if (walkLinks.length > 0) {
      bodyHtml += `
        <div>
          <div class="group-heading group-walk">
            ${ICONS.walk.replace(/19/g, "14")}
            <span>${escHtml(t.walkGroupHeading(WALK_THRESHOLD_M, walkLinks.length))}</span>
          </div>
          <div class="mall-stack">
            ${walkLinks
              .map((l) => {
                const m = mallsMap.get(l.mall_id);
                return m ? renderMallRow(s, l, m) : "";
              })
              .join("")}
          </div>
        </div>`;
    }

    if (farLinks.length > 0) {
      bodyHtml += `
        <div>
          <div class="group-heading group-far">
            ${ICONS.bus.replace(/19/g, "14")}
            <span>${escHtml(t.farGroupHeading(WALK_THRESHOLD_M, farLinks.length))}</span>
          </div>
          <div class="mall-stack">
            ${farLinks
              .map((l) => {
                const m = mallsMap.get(l.mall_id);
                return m ? renderMallRow(s, l, m) : "";
              })
              .join("")}
          </div>
        </div>`;
    }

    if (!walkLinks.length && !farLinks.length) {
      const nearestMalls = db.malls
        .map((m) => ({ m, d: Math.round(haversineM(s.lat, s.lng, m.lat, m.lng) * 1.32) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 2);
      bodyHtml = `
        <div class="popup-empty-note">
          ${
            state.walkOnly && allLinks.length > 0
              ? t.walkOnlyEmpty(WALK_THRESHOLD_M, allLinks.length)
              : escHtml(t.noDirectMallEmpty)
          }
        </div>
        ${
          !state.walkOnly
            ? `<div class="mall-stack">
                ${nearestMalls
                  .map(({ m, d }) =>
                    renderMallRow(
                      s,
                      {
                        id: `gps-${m.id}`,
                        station_id: s.id,
                        station_name: s.name,
                        mall_id: m.id,
                        mall_name: m.name,
                        access_mode: d <= WALK_THRESHOLD_M ? "walk" : "grab_drt",
                        route_codes: [],
                        notes: "",
                        est_distance_m: d,
                        walk_distance_m: d <= 2000 ? d : null,
                        drive_distance_m: d,
                        est_walk_minutes: d <= WALK_THRESHOLD_M ? Math.max(1, Math.round(d / 78)) : null,
                        est_grab_minutes: Math.max(3, Math.round(d / 420)),
                      },
                      m
                    )
                  )
                  .join("")}
              </div>`
            : ""
        }
      `;
    }

    bodyHtml += `
      <div class="popup-disclaimer-row">
        <span>${escHtml(t.popupDisclaimer)}</span>
        <button type="button" id="popup-report-btn" class="popup-report-link">${escHtml(t.reportIssue)}</button>
      </div>
    `;

    const { prev, next } = getAdjacentStations(s);
    const subLine =
      totalShown > 0
        ? `${t.nearbyCount(totalShown)}${s.alias_2025 ? ` · ${t.formerly(s.alias_2025)}` : ""}`
        : s.alias_2025
        ? t.formerly(s.alias_2025)
        : t.lineLabel(s.line_codes.join(", "));

    const prevStationId = popupEl.dataset.stationId;
    popupEl.dataset.stationId = s.id;
    popupEl.innerHTML = `
      <div class="popup-head">
        <div style="min-width:0;">
          <div class="popup-badges">${lineBadges}${facilityBadges}</div>
          <h2 class="popup-title">${escHtml(s.name)}</h2>
          <p class="popup-sub">${escHtml(subLine)}</p>
        </div>
        <div class="popup-head-actions">
          <button id="popup-toggle-min" type="button" class="popup-close" title="${escHtml(t.minimizePopup)}" aria-label="${escHtml(t.minimizePopup)}">⌄</button>
          <button id="popup-close" type="button" class="popup-close" title="${escHtml(t.closePopup)}" aria-label="${escHtml(t.closePopup)}">✕</button>
        </div>
      </div>
      <div class="popup-body">${bodyHtml}</div>
      <div class="popup-foot">
        <button type="button" class="hop-btn" id="hop-prev" ${prev ? `data-stn-id="${prev.id}"` : "disabled"} title="${prev ? escHtml(t.hopPrevTitle(prev.name)) : ""}">
          ← ${prev ? escHtml(prev.name) : escHtml(t.hopEnd)}
        </button>
        <button type="button" class="hop-btn" id="hop-next" ${next ? `data-stn-id="${next.id}"` : "disabled"} title="${next ? escHtml(t.hopNextTitle(next.name)) : ""}">
          ${next ? escHtml(next.name) : escHtml(t.hopEnd)} →
        </button>
      </div>
    `;
    popupEl.classList.remove("hidden");
    const bodyEl = popupEl.querySelector<HTMLElement>(".popup-body");
    if (bodyEl && prevStationId !== s.id) {
      bodyEl.scrollTop = 0;
    }

    popupEl.querySelector("#popup-toggle-min")?.addEventListener("click", togglePopupMinimized);
    popupEl.querySelector("#popup-close")?.addEventListener("click", () => clearSelection(true));
    popupEl.querySelector("#popup-report-btn")?.addEventListener("click", () => {
      modals.openFeedback({
        source: "popup",
        stationName: s.name,
        stationId: s.id,
      });
    });
    popupEl.querySelector<HTMLButtonElement>("#hop-prev")?.addEventListener("click", (e) => {
      const id = (e.currentTarget as HTMLElement).dataset.stnId;
      if (id) selectStation(id, null, true, "hop");
    });
    popupEl.querySelector<HTMLButtonElement>("#hop-next")?.addEventListener("click", (e) => {
      const id = (e.currentTarget as HTMLElement).dataset.stnId;
      if (id) selectStation(id, null, true, "hop");
    });

    popupEl.querySelectorAll<HTMLAnchorElement>("a.nav-link[data-dir-mall]").forEach((a) => {
      a.addEventListener("click", () => {
        trackEvent("directions_click", {
          mall_id: a.dataset.dirMall || "unknown",
          access_bucket: (a.dataset.dirBucket as AccessBucket) || "walk",
          travel_mode:
            (a.dataset.dirMode as "walking" | "transit" | "driving") || "walking",
        });
      });
    });

    popupEl.querySelectorAll<HTMLElement>(".mall-row[data-mall-id]").forEach((row) => {
      row.addEventListener("click", (e) => {
        if ((e.target as Element).closest("a")) return;
        highlightMall(row.dataset.mallId!, "popup");
      });
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          highlightMall(row.dataset.mallId!, "popup");
        }
      });
    });

    if (state.highlightMallId) {
      const hiRow = popupEl.querySelector<HTMLElement>(`[data-mall-id="${state.highlightMallId}"]`);
      hiRow?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  // Search Dropdown with Keyboard Navigation & Debounced Privacy-Safe Analytics
  let activeSearchIdx = -1;
  let searchTrackTimer: number | null = null;
  let lastTrackedSearchSig = "";

  function updateActiveSearchOption(idx: number) {
    const options = Array.from(searchResultsEl.querySelectorAll<HTMLButtonElement>(".search-item"));
    if (!options.length) {
      activeSearchIdx = -1;
      return;
    }
    activeSearchIdx = ((idx % options.length) + options.length) % options.length;
    options.forEach((btn, i) => {
      const active = i === activeSearchIdx;
      btn.classList.toggle("active-option", active);
      btn.setAttribute("aria-selected", String(active));
      if (active) btn.scrollIntoView({ block: "nearest" });
    });
  }

  function scheduleSearchAnalytics(
    qLen: number,
    hasDigits: boolean,
    stnCount: number,
    mallCount: number
  ) {
    if (searchTrackTimer !== null) {
      window.clearTimeout(searchTrackTimer);
    }
    const total = stnCount + mallCount;
    const lenBucket = bucketQueryLength(qLen);
    const sig = `${lenBucket}|${total === 0 ? "0" : bucketResultCount(total)}|${stnCount > 0}|${mallCount > 0}`;

    searchTrackTimer = window.setTimeout(() => {
      searchTrackTimer = null;
      if (getStoredConsent()?.status !== "accepted") return;
      if (sig === lastTrackedSearchSig) return;
      lastTrackedSearchSig = sig;
      if (total === 0) {
        trackEvent("search_no_result", {
          query_length_bucket: lenBucket,
          has_digits: hasDigits ? "yes" : "no",
        });
      } else {
        trackEvent("mall_search", {
          result_count_bucket: bucketResultCount(total),
          query_length_bucket: lenBucket,
          has_station_hits: stnCount > 0 ? "yes" : "no",
          has_mall_hits: mallCount > 0 ? "yes" : "no",
        });
      }
    }, 700);
  }

  function renderSearchDropdown(query: string) {
    const t = msg();
    const qNorm = normSearch(query);
    activeSearchIdx = -1;
    if (!qNorm) {
      closeSearchDropdown();
      searchResultsEl.innerHTML = "";
      return;
    }

    const tokens = qNorm.split(/\s+/).filter(Boolean);
    const qCompact = qNorm.replace(/\s+/g, "");

    const wordStartMatch = (text: string, tok: string) =>
      text.split(" ").some((w) => w.startsWith(tok));

    const scoreMatch = (primary: string, extra: string): number => {
      const pNorm = normSearch(primary);
      const eNorm = normSearch(extra);
      const allNorm = `${pNorm} ${eNorm}`.trim();
      const pCompact = pNorm.replace(/\s+/g, "");
      const allCompact = allNorm.replace(/\s+/g, "");

      if (pNorm.startsWith(qNorm)) return 0;
      if (qCompact.length >= 3 && pCompact.startsWith(qCompact)) return 0;
      if (tokens.every((tkn) => wordStartMatch(pNorm, tkn))) return 1;
      if (tokens.every((tkn) => wordStartMatch(allNorm, tkn))) return 2;
      if (pNorm.includes(qNorm) || tokens.every((tkn) => pNorm.includes(tkn))) return 3;
      if (qCompact.length >= 3 && allCompact.includes(qCompact)) return 3;
      return -1;
    };

    const rawStnHits = db.stations
      .map((s) => ({ s, score: scoreMatch(s.name, s.alias_2025 || "") }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => a.score - b.score || a.s.name.localeCompare(b.s.name));

    const rawMallHits = db.malls
      .map((m) => ({
        m,
        score: scoreMatch(m.name, `${m.brand_chain || ""} ${m.district}`),
      }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => a.score - b.score || a.m.name.localeCompare(b.m.name));

    const bestStnScore = rawStnHits.length ? rawStnHits[0].score : 99;
    const bestMallScore = rawMallHits.length ? rawMallHits[0].score : 99;
    const hasStrongMatch = Math.min(bestStnScore, bestMallScore) <= 1;

    const stnHits = (hasStrongMatch ? rawStnHits.filter((x) => x.score <= 2) : rawStnHits).map(
      (x) => x.s
    );
    const mallHits = (hasStrongMatch ? rawMallHits.filter((x) => x.score <= 2) : rawMallHits).map(
      (x) => x.m
    );

    scheduleSearchAnalytics(qNorm.length, /\d/.test(qNorm), stnHits.length, mallHits.length);

    if (!stnHits.length && !mallHits.length) {
      searchResultsEl.innerHTML = `
        <div class="search-empty">
          <div class="search-empty-title">${escHtml(t.searchEmptyTitle)}</div>
          <div class="search-empty-hint">${t.searchEmptyHintHtml}</div>
          <button type="button" id="search-empty-reset" class="search-empty-reset">${escHtml(t.searchEmptyReset)}</button>
        </div>
      `;
      searchResultsEl.classList.remove("hidden");
      searchInput.setAttribute("aria-expanded", "true");
      searchResultsEl.querySelector("#search-empty-reset")?.addEventListener("click", () => {
        resetSearch();
        searchInput.focus();
      });
      return;
    }

    const renderStationGroup = (): string[] => {
      if (!stnHits.length) return [];
      return [
        `<div class="search-group-label">${escHtml(t.groupStations(stnHits.length))}</div>`,
        ...stnHits.map((s) => {
          const cnt = (linksByStation.get(s.id) || []).length;
          return `
            <button type="button" class="search-item" role="option" aria-selected="false" data-pick-stn="${s.id}">
              <div style="min-width:0;">
                <div class="search-item-title">${escHtml(s.name)}</div>
                <div class="search-item-sub">${escHtml(t.lineLabel(s.line_codes.join(", ")))} · ${escHtml(t.nearbyCount(cnt))}</div>
              </div>
              <span class="search-kind">${escHtml(t.kindStation)}</span>
            </button>`;
        }),
      ];
    };

    const renderMallGroup = (): string[] => {
      if (!mallHits.length) return [];
      return [
        `<div class="search-group-label">${escHtml(t.groupMalls(mallHits.length))}</div>`,
        ...mallHits.map((m) => {
          const bestLink = (linksByMall.get(m.id) || [])[0];
          const cls = bestLink ? classifyLink(bestLink) : null;
          const sub = bestLink
            ? `${bestLink.station_name} · ${cls!.mapLabel}`
            : m.district;
          return `
            <button type="button" class="search-item" role="option" aria-selected="false" data-pick-mall="${m.id}" data-pick-stn="${bestLink?.station_id || ""}">
              <div style="min-width:0;">
                <div class="search-item-title">${escHtml(m.name)}</div>
                <div class="search-item-sub">${escHtml(sub)}</div>
              </div>
              <span class="search-kind">${escHtml(t.kindMall)}</span>
            </button>`;
        }),
      ];
    };

    const parts: string[] =
      bestMallScore < bestStnScore
        ? [...renderMallGroup(), ...renderStationGroup()]
        : [...renderStationGroup(), ...renderMallGroup()];

    searchResultsEl.innerHTML = parts.join("");
    searchResultsEl.scrollTop = 0;
    searchResultsEl.classList.remove("hidden");
    searchInput.setAttribute("aria-expanded", "true");

    searchResultsEl.querySelectorAll<HTMLElement>("[data-pick-stn]").forEach((btn) => {
      btn.onclick = () => {
        const stnId = btn.dataset.pickStn;
        const mallId = btn.dataset.pickMall || null;
        if (stnId) {
          selectStation(stnId, mallId, true, "search");
        } else if (mallId) {
          const m = mallsMap.get(mallId);
          if (m) {
            const nearest = db.stations
              .map((s) => ({ s, d: haversineM(m.lat, m.lng, s.lat, s.lng) }))
              .sort((a, b) => a.d - b.d)[0];
            if (nearest) selectStation(nearest.s.id, mallId, true, "search");
          }
        }
        searchInput.blur();
      };
    });
  }

  function resetSearch() {
    searchInput.value = "";
    clearSearchBtn.classList.add("hidden");
    closeSearchDropdown();
    searchResultsEl.innerHTML = "";
    lastTrackedSearchSig = "";
  }

  function render() {
    renderPopup();
    if (state.viewMode === "rapidkl") {
      rklCtrl.update(state, linksByStation, walkableStationIds, stationsMap, lineColorMap);
    } else if (geoCtrl) {
      geoCtrl.update(state, linksByStation, walkableStationIds, stationsMap, mallsMap, lineColorMap);
    }
  }

  // Search events & keyboard navigation
  searchInput.addEventListener("input", () => {
    clearSearchBtn.classList.toggle("hidden", !searchInput.value);
    renderSearchDropdown(searchInput.value);
  });
  searchInput.addEventListener("focus", () => {
    hideAllTooltips();
    if (searchInput.value.trim()) renderSearchDropdown(searchInput.value);
  });
  searchInput.addEventListener("keydown", (e) => {
    if (searchResultsEl.classList.contains("hidden")) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      updateActiveSearchOption(activeSearchIdx + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      updateActiveSearchOption(activeSearchIdx <= 0 ? -1 : activeSearchIdx - 1);
    } else if (e.key === "Enter") {
      const options = searchResultsEl.querySelectorAll<HTMLButtonElement>(".search-item");
      const target = activeSearchIdx >= 0 ? options[activeSearchIdx] : options[0];
      if (target) {
        e.preventDefault();
        target.click();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeSearchDropdown();
    }
  });
  clearSearchBtn.onclick = () => {
    resetSearch();
    searchInput.focus();
  };
  document.addEventListener("click", (e) => {
    if (!(e.target as Element).closest(".float-top-left")) {
      closeSearchDropdown();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modals.isOpen()) {
      closeSearchDropdown();
      clearSelection(true);
    }
  });

  // Walk-only Toggle
  btnWalkOnly.onclick = () => {
    state.walkOnly = !state.walkOnly;
    btnWalkOnly.classList.toggle("active", state.walkOnly);
    btnWalkOnly.setAttribute("aria-pressed", String(state.walkOnly));
    trackEvent("walk_filter_toggle", { enabled: state.walkOnly ? "on" : "off" });
    render();
  };

  // Honest Nearest Station GPS Finder
  btnNearMe.onclick = () => {
    const t = msg();
    trackEvent("gps_request", { trigger: "button" });

    if (!navigator.geolocation) {
      trackEvent("gps_result", { status: "unsupported" });
      showToast({ message: t.gpsUnsupported, tone: "warn" });
      return;
    }

    btnNearMe.setAttribute("disabled", "true");
    nearMeLabel.textContent = t.nearMeBusy;
    showToast({ message: t.gpsRequesting, tone: "info", durationMs: 3500 });

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const tn = msg();
        btnNearMe.removeAttribute("disabled");
        nearMeLabel.textContent = tn.nearMe;

        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        state.userLoc = { lat, lng };

        const candidates = state.walkOnly
          ? db.stations.filter((s) => walkableStationIds.has(s.id))
          : db.stations;
        const nearest = candidates
          .map((s) => ({ s, d: haversineM(lat, lng, s.lat, s.lng) }))
          .sort((a, b) => a.d - b.d)[0];

        if (!nearest) return;

        state.gpsMatchedStationId = nearest.s.id;
        state.gpsDistanceM = Math.round(nearest.d);

        trackEvent("gps_result", {
          status: "success",
          distance_bucket: bucketGpsDistance(nearest.d),
        });

        selectStation(nearest.s.id, null, true, "gps");

        if (nearest.d > 30000) {
          showToast({
            message: tn.gpsOutsideKv(fmtDist(nearest.d), nearest.s.name),
            tone: "info",
            durationMs: 5500,
          });
        } else {
          showToast({
            message: tn.gpsFound(nearest.s.name, fmtDist(nearest.d)),
            tone: "success",
          });
        }
      },
      (err) => {
        const tn = msg();
        btnNearMe.removeAttribute("disabled");
        nearMeLabel.textContent = tn.nearMe;

        if (err.code === err.PERMISSION_DENIED) {
          trackEvent("gps_result", { status: "denied" });
          showToast({ message: tn.gpsDenied, tone: "warn" });
        } else if (err.code === err.TIMEOUT) {
          trackEvent("gps_result", { status: "timeout" });
          showToast({ message: tn.gpsTimeout, tone: "warn" });
        } else {
          trackEvent("gps_result", { status: "unavailable" });
          showToast({ message: tn.gpsUnavailable, tone: "warn" });
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  // View Switcher (Peta Rasmi <-> Lazy-Loaded Peta GPS)
  const setViewMode = async (mode: "rapidkl" | "geo") => {
    if (state.viewMode === mode && (mode === "rapidkl" || geoCtrl)) return;
    hideAllTooltips();
    state.viewMode = mode;
    btnRapidkl.classList.toggle("active", mode === "rapidkl");
    btnRapidkl.setAttribute("aria-selected", String(mode === "rapidkl"));
    btnGeo.classList.toggle("active", mode === "geo");
    btnGeo.setAttribute("aria-selected", String(mode === "geo"));
    rapidklContainer.classList.toggle("hidden", mode !== "rapidkl");
    rklControls.classList.toggle("hidden", mode !== "rapidkl");
    geoControls.classList.toggle("hidden", mode !== "geo");
    geoContainer.classList.toggle("hidden", mode !== "geo");

    trackEvent("map_view_change", { view_mode: mode });

    const sel = state.selectedStationId ? stationsMap.get(state.selectedStationId) : undefined;
    if (mode === "geo") {
      if (!navigator.onLine) {
        showToast({ message: msg().geoOfflineWarn, tone: "warn", durationMs: 6000 });
      }
      const ctrl = await ensureGeoCtrlAsync();
      if (!ctrl || state.viewMode !== "geo") return;
      render();
      const activeMalls = sel ? getConnectedMallsForStation(sel.id) : [];
      requestAnimationFrame(() => {
        ctrl.resize();
        if (sel) {
          ctrl.fitStationAndMalls(sel, activeMalls, state.popupMinimized);
        } else {
          ctrl.resetView(true);
        }
      });
    } else {
      render();
      if (sel) rklCtrl.focusStation(sel);
    }
  };
  btnRapidkl.onclick = () => void setViewMode("rapidkl");
  btnGeo.onclick = () => void setViewMode("geo");

  // Map Zoom & Reset Controls
  btnRklZoomIn.onclick = () => rklCtrl.zoomBy(0.75);
  btnRklZoomOut.onclick = () => rklCtrl.zoomBy(1.33);
  btnRklZoomReset.onclick = () => rklCtrl.setViewBox([...RAPIDKL_DEFAULT_VB]);
  btnGeoZoomReset.onclick = () => geoCtrl?.resetView(true);

  // Theme Toggle
  btnTheme.onclick = () => {
    state.theme = state.theme === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    saveTheme(state.theme);
    if (geoCtrl) geoCtrl.setTheme(state.theme, render);
    render();
  };

  render();
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function initConnectivityStatus() {
  const offlineBadge = document.getElementById("offline-badge");
  const sync = (announce: boolean) => {
    const offline = !navigator.onLine;
    offlineBadge?.classList.toggle("hidden", !offline);
    if (announce) {
      if (offline) {
        showToast({ message: msg().offlineToast, tone: "warn", durationMs: 5500 });
      } else {
        showToast({ message: msg().onlineToast, tone: "success", durationMs: 3000 });
      }
    }
  };

  sync(false);
  window.addEventListener("offline", () => sync(true));
  window.addEventListener("online", () => sync(true));
}

function initPwa() {
  initConnectivityStatus();

  if ("serviceWorker" in navigator && import.meta.env.PROD) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    const promptSwUpdate = (waitingWorker: ServiceWorker) => {
      showToast({
        message: msg().pwaUpdateToast,
        tone: "info",
        actionLabel: msg().pwaUpdateBtn,
        onAction: () => {
          hideToast();
          waitingWorker.postMessage({ type: "SKIP_WAITING" });
        },
        persistent: true,
      });
    };

    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("./sw.js", { scope: "./" })
        .then((reg) => {
          if (reg.waiting && navigator.serviceWorker.controller) {
            promptSwUpdate(reg.waiting);
          }
          reg.addEventListener("updatefound", () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (
                installing.state === "installed" &&
                navigator.serviceWorker.controller
              ) {
                promptSwUpdate(installing);
              }
            });
          });
        })
        .catch(() => {
          // Ignore registration errors
        });
    });
  }

  const installBtn = document.getElementById("btn-install-pwa");
  if (!installBtn) return;

  let deferredPrompt: BeforeInstallPromptEvent | null = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    installBtn.classList.remove("hidden");
  });

  installBtn.addEventListener("click", async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    trackEvent("pwa_install", { outcome });
    if (outcome === "accepted") {
      installBtn.classList.add("hidden");
    }
    deferredPrompt = null;
  });

  window.addEventListener("appinstalled", () => {
    trackEvent("pwa_install", { outcome: "installed" });
    installBtn.classList.add("hidden");
    deferredPrompt = null;
  });
}

void boot();
initPwa();
