import "./styles.css";
import {
  bucketGpsDistance,
  bucketMallCount,
  bucketQueryLength,
  bucketResultCount,
  initAnalytics,
  trackEvent,
} from "./analytics";
import { hasUnreadChangelog } from "./changelog";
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
  initAnalytics();

  const initialTheme = getSavedTheme();
  document.documentElement.setAttribute("data-theme", initialTheme);

  let db: TransitMallsDataset;
  try {
    const dbRes = await fetch(`./data/klang_valley_malls_transit.json?v=${__DATA_VERSION__}`);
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
    activeLineCode: null,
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
  const btnMapZoomIn = document.getElementById("map-zoom-in")!;
  const btnMapZoomOut = document.getElementById("map-zoom-out")!;
  const btnMapZoomReset = document.getElementById("map-zoom-reset")!;
  const footerInfoBtn = document.getElementById("footer-info-btn")!;
  const footerWhatsNewBtn = document.getElementById("footer-whatsnew-btn")!;
  const footerWhatsNewLabel = document.getElementById("footer-whatsnew-label")!;
  const whatsNewDot = document.getElementById("whatsnew-dot")!;
  const footerFeedbackBtn = document.getElementById("footer-feedback-btn")!;
  const footerShareBtn = document.getElementById("footer-share-btn")!;
  const modalBackdrop = document.getElementById("modal-backdrop")!;
  const modalDialog = document.getElementById("modal-dialog")!;

  const modals = new ModalManager(modalBackdrop, modalDialog, db);

  function syncWhatsNewDot() {
    whatsNewDot.classList.toggle("hidden", !hasUnreadChangelog());
  }
  syncWhatsNewDot();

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
    btnMapZoomIn.setAttribute("aria-label", t.zoomIn);
    btnMapZoomOut.setAttribute("aria-label", t.zoomOut);
    btnMapZoomReset.title = t.zoomReset;
    btnMapZoomReset.setAttribute("aria-label", t.zoomReset);

    hintPill.innerHTML = t.hintHtml;

    footerInfoBtn.textContent = t.footerInfo;
    footerWhatsNewLabel.textContent = t.footerWhatsNew;
    footerFeedbackBtn.textContent = t.footerFeedback;
    footerShareBtn.textContent = t.footerShare;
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

  // Single-CTA Footer actions (no duplicates in header)
  footerInfoBtn.addEventListener("click", () => modals.openInfo());
  footerWhatsNewBtn.addEventListener("click", () => {
    modals.openWhatsNew();
    syncWhatsNewDot();
  });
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
          fetch(`./data/transit_lines.geojson?v=${__DATA_VERSION__}`),
        ]);
        if (!linesRes.ok) throw new Error(`HTTP ${linesRes.status}`);
        const linesGeo: GeoFeatureCollection = await linesRes.json();

        geoCtrl = new GeoCtor(
          geoContainer,
          db,
          linesGeo,
          {
            onSelectStation: (id) => selectStation(id, null, true, "map"),
            onHighlightMall: (id) => highlightMall(id, "map"),
            onClear: () => clearSelection(false),
          },
          state.theme
        );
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
    isPopupMinimized: () => state.popupMinimized,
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
    state.activeLineCode = resolveActiveLine(s, source === "hop");
    state.highlightMallId = highlightMallId;
    state.popupMinimized = false;
    hintPill.classList.add("hidden");
    if ((source === "hop" || source === "map") && searchInput.value) {
      resetSearch();
    } else {
      closeSearchDropdown();
    }

    trackEvent("station_select", {
      station_id: s.id,
      primary_line: state.activeLineCode || s.line_codes[0] || "unknown",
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

  function seqNameForLine(stationName: string, lineCode: string): string {
    if (stationName === "Glenmarie" && lineCode === "11") return "Glenmarie 2";
    return stationName;
  }

  function resolveActiveLine(station: Station, preferCurrent: boolean): string {
    if (preferCurrent && state.activeLineCode && station.line_codes.includes(state.activeLineCode)) {
      return state.activeLineCode;
    }
    if (state.activeLineCode && station.line_codes.includes(state.activeLineCode)) {
      return state.activeLineCode;
    }
    for (const c of station.line_codes) {
      if (LINE_SEQS[c]?.includes(seqNameForLine(station.name, c))) return c;
    }
    return station.line_codes[0] || "";
  }

  let suppressClearUntil = 0;

  function setPopupMinimized(nextMinimized: boolean) {
    if (!state.selectedStationId) return;
    suppressClearUntil = performance.now() + 420;
    popupEl.style.transform = "";
    popupEl.classList.remove("is-dragging");
    if (state.popupMinimized === nextMinimized) return;
    state.popupMinimized = nextMinimized;
    render();
    if (state.viewMode === "geo" && geoCtrl) {
      const s = stationsMap.get(state.selectedStationId);
      if (s) {
        geoCtrl.fitStationAndMalls(s, getConnectedMallsForStation(s.id), state.popupMinimized);
      }
    }
  }

  function bindPopupDragGesture(surface: HTMLElement | null, isHandleEl: boolean) {
    if (!surface) return;
    let pointerId: number | null = null;
    let startY = 0;
    let startTime = 0;
    let lastDy = 0;
    let dragged = false;

    const resetVisual = () => {
      popupEl.classList.remove("is-dragging");
      popupEl.style.transform = "";
    };

    surface.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      // Don't hijack taps on interactive buttons inside header (close, line badge switcher)
      if (!isHandleEl && (e.target as Element).closest("button, a")) return;
      pointerId = e.pointerId;
      startY = e.clientY;
      startTime = performance.now();
      lastDy = 0;
      dragged = false;
      try {
        surface.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures
      }
    });

    surface.addEventListener("pointermove", (e) => {
      if (pointerId !== e.pointerId) return;
      const dy = e.clientY - startY;
      lastDy = dy;
      if (Math.abs(dy) > 6) {
        dragged = true;
        popupEl.classList.add("is-dragging");
      }
      if (!dragged) return;

      if (!state.popupMinimized) {
        // Expanded: drag down follows pointer smoothly; slight rubber resistance upward
        const clamped = dy >= 0 ? Math.min(dy, 190) : Math.max(-16, dy * 0.22);
        popupEl.style.transform = `translateY(${clamped.toFixed(1)}px)`;
      } else {
        // Minimized: drag up lifts smoothly; slight rubber resistance downward
        const clamped = dy <= 0 ? Math.max(dy, -96) : Math.min(16, dy * 0.22);
        popupEl.style.transform = `translateY(${clamped.toFixed(1)}px)`;
      }
    });

    const finishDrag = (e: PointerEvent, cancelled: boolean) => {
      if (pointerId !== e.pointerId) return;
      pointerId = null;
      const dt = Math.max(16, performance.now() - startTime);
      const velocity = lastDy / dt; // px/ms
      const wasDragged = dragged;
      resetVisual();
      if (cancelled) return;

      if (!wasDragged) {
        // Quick tap on the drag handle (or minimized bar) toggles smoothly without leaking synthetic click to map
        if (isHandleEl || state.popupMinimized) {
          e.preventDefault();
          e.stopPropagation();
          setPopupMinimized(!state.popupMinimized);
        }
        return;
      }

      if (!state.popupMinimized) {
        if (lastDy > 42 || (velocity > 0.42 && lastDy > 16)) {
          setPopupMinimized(true);
        }
      } else {
        if (lastDy < -28 || (velocity < -0.38 && lastDy < -12)) {
          setPopupMinimized(false);
        }
      }
    };

    surface.addEventListener("pointerup", (e) => finishDrag(e, false));
    surface.addEventListener("pointercancel", (e) => finishDrag(e, true));
    surface.addEventListener("click", (e) => {
      if (isHandleEl || state.popupMinimized) {
        e.stopPropagation();
      }
    });

    if (isHandleEl) {
      surface.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setPopupMinimized(!state.popupMinimized);
        }
      });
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
    // Ignore delayed synthetic touch clicks that leak onto the map canvas right after minimizing/expanding the sheet
    if (!resetGeoCamera && performance.now() < suppressClearUntil) return;
    hideAllTooltips();
    if (!state.selectedStationId) return;
    state.selectedStationId = null;
    state.activeLineCode = null;
    state.highlightMallId = null;
    state.popupMinimized = false;
    popupEl.style.transform = "";
    popupEl.classList.remove("is-dragging");
    render();
    // On Peta GPS, always reset persistent MapLibre padding (and smoothly show full rail lines when closed via ✕)
    if (state.viewMode === "geo" && geoCtrl) {
      geoCtrl.resetView(resetGeoCamera);
    }
  }

  function getAdjacentStations(
    station: Station,
    preferredLineCode?: string | null
  ): { lineCode: string; prev: Station | null; next: Station | null } {
    const orderedCodes =
      preferredLineCode && station.line_codes.includes(preferredLineCode)
        ? [preferredLineCode, ...station.line_codes.filter((c) => c !== preferredLineCode)]
        : station.line_codes;

    for (const code of orderedCodes) {
      const seq = LINE_SEQS[code];
      if (!seq) continue;
      const idx = seq.indexOf(seqNameForLine(station.name, code));
      if (idx === -1) continue;
      const prev = idx > 0 ? stationByName.get(seq[idx - 1]) || null : null;
      const next = idx < seq.length - 1 ? stationByName.get(seq[idx + 1]) || null : null;
      if (prev || next) return { lineCode: code, prev, next };
    }
    return { lineCode: station.line_codes[0] || "", prev: null, next: null };
  }

  function renderMallRow(station: Station, link: StationMallLink, mall: Mall, rowIndex = 0): string {
    const t = msg();
    const cls = classifyLink(link);
    const distStr = fmtDist(cls.displayDistM ?? link.est_distance_m);
    const isHi = state.highlightMallId === mall.id;
    const gmapsDir = `https://www.google.com/maps/dir/?api=1&origin=${station.lat},${station.lng}&destination=${mall.lat},${mall.lng}&travelmode=${cls.travelMode}`;
    const staggerIdx = Math.min(rowIndex, 6);

    return `
      <div class="mall-row ${isHi ? "highlighted" : ""}" style="--row-i:${staggerIdx}" data-mall-id="${mall.id}" role="button" tabindex="0">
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
      popupEl.classList.remove("minimized", "is-dragging");
      popupEl.style.transform = "";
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
    const isInterchange = s.line_codes.length > 1;
    const adj = getAdjacentStations(s, resolveActiveLine(s, true));
    const activeLine = adj.lineCode;
    state.activeLineCode = activeLine;

    const renderLineBadges = (interactive: boolean) =>
      s.line_codes
        .map((c) => {
          const bg = lineColorMap.get(c) || "#475569";
          const fg = c === "12" ? "#111827" : "#ffffff";
          const ln = lineByCode.get(c);
          const lineName = ln ? (isEn ? ln.name_en : ln.name_ms) : t.lineLabel(c);
          if (interactive && isInterchange) {
            const isAct = c === activeLine;
            return `<button type="button" class="line-badge line-badge-btn ${isAct ? "active" : ""}" data-line-code="${c}" aria-pressed="${isAct}" style="background:${bg};color:${fg}" title="${escHtml(t.switchLineAria(lineName))}">${c}</button>`;
          }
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

    const dragHandleHtml = `
      <div id="popup-drag-handle" class="popup-drag-zone" role="button" tabindex="0" aria-label="${escHtml(state.popupMinimized ? t.expandPopup : t.minimizePopup)}" title="${escHtml(state.popupMinimized ? t.expandPopup : t.minimizePopup)}">
        <span class="popup-drag-pill" aria-hidden="true"></span>
      </div>
    `;

    // Compact minimized bar — drag handle up or tap to expand!
    if (state.popupMinimized) {
      popupEl.classList.add("minimized");
      popupEl.classList.remove("hidden");
      popupEl.dataset.stationId = s.id;
      popupEl.innerHTML = `
        ${dragHandleHtml}
        <div class="popup-min-bar">
          <div class="popup-min-left">
            <div class="popup-badges popup-badges-inline">${renderLineBadges(false)}</div>
            <strong class="popup-min-name">${escHtml(s.name)}</strong>
            <span class="popup-min-count">${escHtml(t.miniCountLabel(totalShown))}</span>
          </div>
          <div class="popup-head-actions">
            <button id="popup-close" type="button" class="popup-close" aria-label="${escHtml(t.closePopup)}">✕</button>
          </div>
        </div>
      `;
      bindPopupDragGesture(popupEl.querySelector("#popup-drag-handle"), true);
      bindPopupDragGesture(popupEl.querySelector(".popup-min-bar"), false);
      popupEl.querySelector("#popup-close")?.addEventListener("click", () => clearSelection(true));
      return;
    }

    popupEl.classList.remove("minimized");

    let rowCounter = 0;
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
                return m ? renderMallRow(s, l, m, rowCounter++) : "";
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
                return m ? renderMallRow(s, l, m, rowCounter++) : "";
              })
              .join("")}
          </div>
        </div>`;
    }

    if (!walkLinks.length && !farLinks.length) {
      if (state.walkOnly && allLinks.length > 0) {
        bodyHtml = `<div class="popup-empty-note">${t.walkOnlyEmpty(WALK_THRESHOLD_M, allLinks.length)}</div>`;
      } else {
        bodyHtml = `<div class="popup-empty-card">${escHtml(t.noDirectMallEmpty)}</div>`;
      }
    }

    bodyHtml += `
      <div class="popup-disclaimer-row">
        <span>${escHtml(t.popupDisclaimer)}</span>
        <button type="button" id="popup-report-btn" class="popup-report-link">${escHtml(t.reportIssue)}</button>
      </div>
    `;

    const activeLnObj = lineByCode.get(adj.lineCode);
    const activeLnLabel = activeLnObj
      ? isEn
        ? activeLnObj.name_en
        : activeLnObj.name_ms
      : t.lineLabel(adj.lineCode);
    const activeLnColor = lineColorMap.get(adj.lineCode) || "#475569";

    const subLine =
      totalShown > 0
        ? `${t.nearbyCount(totalShown)}${s.alias_2025 ? ` · ${t.formerly(s.alias_2025)}` : ""}`
        : s.alias_2025
        ? `${t.formerly(s.alias_2025)} · ${t.lineLabel(s.line_codes.join(", "))}`
        : t.lineLabel(s.line_codes.join(", "));

    const prevStationId = popupEl.dataset.stationId;
    const isSameStation = prevStationId === s.id;
    const prevBodyEl = popupEl.querySelector<HTMLElement>(".popup-body");
    const prevScrollTop = isSameStation && prevBodyEl ? prevBodyEl.scrollTop : 0;

    popupEl.dataset.stationId = s.id;
    popupEl.innerHTML = `
      ${dragHandleHtml}
      <div class="popup-head">
        <div style="min-width:0;">
          <div class="popup-badges">${renderLineBadges(true)}${facilityBadges}</div>
          <h2 class="popup-title">${escHtml(s.name)}</h2>
          <p class="popup-sub">${escHtml(subLine)}</p>
        </div>
        <div class="popup-head-actions">
          <button id="popup-close" type="button" class="popup-close" title="${escHtml(t.closePopup)}" aria-label="${escHtml(t.closePopup)}">✕</button>
        </div>
      </div>
      <div class="popup-body${isSameStation ? " no-row-anim" : ""}">${bodyHtml}</div>
      <div class="popup-foot">
        ${
          isInterchange
            ? `<div class="hop-line-row" title="${escHtml(t.switchLineHint)}">
                 <span class="hop-line-dot" style="background:${activeLnColor}"></span>
                 <span class="hop-line-text">${escHtml(activeLnLabel)}</span>
               </div>`
            : ""
        }
        <div class="hop-btns-row">
          <button type="button" class="hop-btn" id="hop-prev" ${adj.prev ? `data-stn-id="${adj.prev.id}"` : "disabled"} title="${adj.prev ? escHtml(t.hopPrevTitle(adj.prev.name)) : ""}">
            ← ${adj.prev ? escHtml(adj.prev.name) : escHtml(t.hopEnd)}
          </button>
          <button type="button" class="hop-btn" id="hop-next" ${adj.next ? `data-stn-id="${adj.next.id}"` : "disabled"} title="${adj.next ? escHtml(t.hopNextTitle(adj.next.name)) : ""}">
            ${adj.next ? escHtml(adj.next.name) : escHtml(t.hopEnd)} →
          </button>
        </div>
      </div>
    `;
    popupEl.classList.remove("hidden");
    const bodyEl = popupEl.querySelector<HTMLElement>(".popup-body");
    if (bodyEl) {
      bodyEl.scrollTop = prevScrollTop;
    }

    bindPopupDragGesture(popupEl.querySelector("#popup-drag-handle"), true);
    bindPopupDragGesture(popupEl.querySelector(".popup-head"), false);
    popupEl.querySelector("#popup-close")?.addEventListener("click", () => clearSelection(true));
    popupEl.querySelectorAll<HTMLButtonElement>(".line-badge-btn[data-line-code]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const code = btn.dataset.lineCode;
        if (code && code !== state.activeLineCode) {
          state.activeLineCode = code;
          render();
        }
      });
    });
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
    btnNearMe.classList.add("gps-locating");
    nearMeLabel.textContent = t.nearMeBusy;
    showToast({ message: t.gpsRequesting, tone: "info", durationMs: 3500 });

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const tn = msg();
        btnNearMe.removeAttribute("disabled");
        btnNearMe.classList.remove("gps-locating");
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
        btnNearMe.classList.remove("gps-locating");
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

  // View Switcher (Peta Transit <-> Lazy-Loaded Peta GPS)
  const setViewMode = async (mode: "rapidkl" | "geo") => {
    if (state.viewMode === mode && (mode === "rapidkl" || geoCtrl)) return;
    hideAllTooltips();
    state.viewMode = mode;
    btnRapidkl.classList.toggle("active", mode === "rapidkl");
    btnRapidkl.setAttribute("aria-selected", String(mode === "rapidkl"));
    btnGeo.classList.toggle("active", mode === "geo");
    btnGeo.setAttribute("aria-selected", String(mode === "geo"));
    rapidklContainer.classList.toggle("hidden", mode !== "rapidkl");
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

  // Unified Map Zoom & Refresh Controls (exact same position on BOTH Peta Transit & Peta GPS)
  btnMapZoomIn.onclick = () => {
    if (state.viewMode === "rapidkl") {
      rklCtrl.zoomBy(0.75, undefined, undefined, true);
    } else {
      geoCtrl?.zoomIn();
    }
  };
  btnMapZoomOut.onclick = () => {
    if (state.viewMode === "rapidkl") {
      rklCtrl.zoomBy(1.33, undefined, undefined, true);
    } else {
      geoCtrl?.zoomOut();
    }
  };
  btnMapZoomReset.onclick = () => {
    if (state.viewMode === "rapidkl") {
      rklCtrl.animateViewBox([...RAPIDKL_DEFAULT_VB], 280);
    } else {
      geoCtrl?.resetView(true);
    }
  };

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
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || refreshing) return;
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
        .register("./sw.js", { scope: "./", updateViaCache: "none" })
        .then((reg) => {
          if (reg.waiting && hadController) {
            promptSwUpdate(reg.waiting);
          }
          reg.addEventListener("updatefound", () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (installing.state === "installed" && hadController) {
                installing.postMessage({ type: "SKIP_WAITING" });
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
