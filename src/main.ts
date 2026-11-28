import "./styles.css";
import { GeoMapController } from "./geoMap";
import type { GeoFeatureCollection } from "./geoMap";
import { RAPIDKL_DEFAULT_VB, RapidKLMapController } from "./schematicMap";
import { LINE_SEQS, WALK_THRESHOLD_M, classifyLink, fmtDist } from "./types";
import type {
  AccessBucket,
  AppState,
  Mall,
  Station,
  StationMallLink,
  TransitMallsDataset,
} from "./types";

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
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const ICONS: Record<AccessBucket, string> = {
  walk: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13" cy="4" r="2"/><path d="m10 22 2-7 3 3v4"/><path d="m7 17 3-6 2-2 4 2 2-2"/></svg>`,
  bus: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/></svg>`,
  grab: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>`,
};

function escHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

async function boot() {
  const [dbRes, linesRes] = await Promise.all([
    fetch("./data/klang_valley_malls_transit.json"),
    fetch("./data/transit_lines.geojson"),
  ]);
  const db: TransitMallsDataset = await dbRes.json();
  const linesGeo: GeoFeatureCollection = await linesRes.json();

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
    theme: "light",
    walkOnly: false,
    selectedStationId: null,
    highlightMallId: null,
    userLoc: null,
  };

  // DOM refs
  const canvasStage = document.querySelector<HTMLElement>(".canvas-stage")!;
  const rapidklContainer = document.getElementById("rapidkl-container")!;
  const rapidklSvg = document.getElementById("rapidkl-svg") as unknown as SVGSVGElement;
  const rklControls = document.getElementById("rkl-controls")!;
  const geoContainer = document.getElementById("geo-container")!;
  const tooltipEl = document.getElementById("map-tooltip")!;
  const hintPill = document.getElementById("hint-pill")!;
  const popupEl = document.getElementById("station-popup")!;
  const searchInput = document.getElementById("search-input") as HTMLInputElement;
  const clearSearchBtn = document.getElementById("btn-clear-search")!;
  const searchResultsEl = document.getElementById("search-results")!;
  const btnWalkOnly = document.getElementById("btn-walk-only")!;
  const btnNearMe = document.getElementById("btn-near-me")!;
  const btnRapidkl = document.getElementById("view-rapidkl")!;
  const btnGeo = document.getElementById("view-geo")!;
  const btnTheme = document.getElementById("btn-theme")!;

  let geoCtrl: GeoMapController | null = null;
  const ensureGeoCtrl = () => {
    if (!geoCtrl) {
      geoCtrl = new GeoMapController(geoContainer, db, linesGeo, {
        onSelectStation: (id) => selectStation(id, null, true),
        onHighlightMall: (id) => highlightMall(id),
        onClear: clearSelection,
      });
      if (state.theme === "dark") geoCtrl.setTheme("dark", render);
    }
    return geoCtrl;
  };

  const rklCtrl = new RapidKLMapController(rapidklSvg, tooltipEl, canvasStage, db, {
    onSelectStation: (id) => selectStation(id, null, true),
    onClear: clearSelection,
  });

  function hideAllTooltips() {
    rklCtrl.hideTooltip();
    geoCtrl?.hideTooltip();
  }

  function selectStation(stationId: string, highlightMallId: string | null = null, focusMap = true) {
    const s = stationsMap.get(stationId);
    if (!s) return;
    hideAllTooltips();

    // If user picked a specific non-walkable mall from search while Walk-Only filter is ON, turn off filter so mall is visible
    if (highlightMallId && state.walkOnly) {
      const stnLinks = linksByStation.get(stationId) || [];
      const targetLink = stnLinks.find((l) => l.mall_id === highlightMallId);
      if (targetLink && classifyLink(targetLink).bucket !== "walk") {
        state.walkOnly = false;
        btnWalkOnly.classList.remove("active");
        btnWalkOnly.setAttribute("aria-pressed", "false");
      }
    }

    state.selectedStationId = stationId;
    state.highlightMallId = highlightMallId;
    hintPill.classList.add("hidden");
    searchResultsEl.classList.add("hidden");

    render();

    if (focusMap) {
      if (state.viewMode === "rapidkl") {
        rklCtrl.focusStation(s);
      } else {
        const rawLinks = linksByStation.get(stationId) || [];
        const activeLinks = state.walkOnly
          ? rawLinks.filter((l) => classifyLink(l).bucket === "walk")
          : rawLinks;
        const connectedMalls = activeLinks
          .map((l) => mallsMap.get(l.mall_id))
          .filter((m): m is Mall => !!m);
        ensureGeoCtrl().fitStationAndMalls(s, connectedMalls);
      }
    }
  }

  function highlightMall(mallId: string) {
    hideAllTooltips();
    state.highlightMallId = state.highlightMallId === mallId ? null : mallId;
    render();
    if (state.highlightMallId) {
      const m = mallsMap.get(mallId);
      if (m && state.viewMode === "geo") {
        ensureGeoCtrl().flyToPoint(m.lng, m.lat, 15.2);
      }
      const row = popupEl.querySelector<HTMLElement>(`[data-mall-id="${mallId}"]`);
      row?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  function clearSelection() {
    hideAllTooltips();
    if (!state.selectedStationId) return;
    state.selectedStationId = null;
    state.highlightMallId = null;
    render();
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
          <a href="${gmapsDir}" target="_blank" rel="noopener" class="nav-link" title="Arah Google Maps dari stesen ke mall">Maps ↗</a>
        </div>
      </div>
    `;
  }

  function renderPopup() {
    if (!state.selectedStationId) {
      popupEl.classList.add("hidden");
      popupEl.removeAttribute("data-station-id");
      popupEl.innerHTML = "";
      return;
    }

    const s = stationsMap.get(state.selectedStationId);
    if (!s) return;

    const allLinks = linksByStation.get(s.id) || [];
    const walkLinks = allLinks.filter((l) => classifyLink(l).bucket === "walk");
    const farLinks = state.walkOnly ? [] : allLinks.filter((l) => classifyLink(l).bucket !== "walk");

    const lineBadges = s.line_codes
      .map((c) => {
        const bg = lineColorMap.get(c) || "#475569";
        const fg = c === "12" ? "#111827" : "#ffffff";
        const lineName = lineByCode.get(c)?.name_ms || `Laluan ${c}`;
        return `<span class="line-badge" style="background:${bg};color:${fg}" title="${escHtml(lineName)}">${c}</span>`;
      })
      .join("");

    const facilityBadges = [
      s.has_park_and_ride ? `<span class="meta-badge">🅿 Park &amp; Ride</span>` : "",
      s.is_airport ? `<span class="meta-badge">✈ Airport</span>` : "",
    ]
      .filter(Boolean)
      .join("");

    let bodyHtml = "";
    if (walkLinks.length > 0) {
      bodyHtml += `
        <div>
          <div class="group-heading group-walk">
            ${ICONS.walk.replace(/19/g, "14")}
            <span>Jalan Kaki (sekitar 700m) · ${walkLinks.length}</span>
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
            <span>Bas / Grab (&gt; 700m) · ${farLinks.length}</span>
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
        <div style="font-size:12.5px;color:var(--ink-muted);line-height:1.5;">
          ${
            state.walkOnly && allLinks.length > 0
              ? `Tiada mall jarak jalan kaki (≤700m) di stesen ini. Matikan penapis <strong>Jalan Kaki</strong> untuk melihat ${allLinks.length} mall dengan bas/Grab.`
              : `Tiada mall tersenarai terus di stesen ini. Mall paling hampir mengikut GPS:`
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

    const { prev, next } = getAdjacentStations(s);
    const totalShown = walkLinks.length + farLinks.length;
    const subLine =
      totalShown > 0
        ? `${totalShown} mall terdekat${s.alias_2025 ? ` · dulu ${s.alias_2025}` : ""}`
        : s.alias_2025
        ? `Dulu dikenali sebagai ${s.alias_2025}`
        : `Laluan ${s.line_codes.join(", ")}`;

    const prevStationId = popupEl.dataset.stationId;
    popupEl.dataset.stationId = s.id;
    popupEl.innerHTML = `
      <div class="popup-head">
        <div style="min-width:0;">
          <div class="popup-badges">${lineBadges}${facilityBadges}</div>
          <h2 class="popup-title">Stesen ${escHtml(s.name)}</h2>
          <p class="popup-sub">${escHtml(subLine)}</p>
        </div>
        <button id="popup-close" class="popup-close" aria-label="Tutup popup">✕</button>
      </div>
      <div class="popup-body">${bodyHtml}</div>
      <div class="popup-foot">
        <button class="hop-btn" id="hop-prev" ${prev ? `data-stn-id="${prev.id}"` : "disabled"} title="${prev ? `Stesen sebelum: ${escHtml(prev.name)}` : ""}">
          ← ${prev ? escHtml(prev.name) : "Tamat"}
        </button>
        <button class="hop-btn" id="hop-next" ${next ? `data-stn-id="${next.id}"` : "disabled"} title="${next ? `Stesen seterusnya: ${escHtml(next.name)}` : ""}">
          ${next ? escHtml(next.name) : "Tamat"} →
        </button>
      </div>
    `;
    popupEl.classList.remove("hidden");
    const bodyEl = popupEl.querySelector<HTMLElement>(".popup-body");
    if (bodyEl && prevStationId !== s.id) {
      bodyEl.scrollTop = 0;
    }

    popupEl.querySelector("#popup-close")?.addEventListener("click", clearSelection);
    popupEl.querySelector<HTMLButtonElement>("#hop-prev")?.addEventListener("click", (e) => {
      const id = (e.currentTarget as HTMLElement).dataset.stnId;
      if (id) selectStation(id, null, true);
    });
    popupEl.querySelector<HTMLButtonElement>("#hop-next")?.addEventListener("click", (e) => {
      const id = (e.currentTarget as HTMLElement).dataset.stnId;
      if (id) selectStation(id, null, true);
    });

    popupEl.querySelectorAll<HTMLElement>(".mall-row[data-mall-id]").forEach((row) => {
      row.addEventListener("click", (e) => {
        if ((e.target as Element).closest("a")) return;
        highlightMall(row.dataset.mallId!);
      });
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          highlightMall(row.dataset.mallId!);
        }
      });
    });

    if (state.highlightMallId) {
      const hiRow = popupEl.querySelector<HTMLElement>(`[data-mall-id="${state.highlightMallId}"]`);
      hiRow?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  function renderSearchDropdown(query: string) {
    const qNorm = normSearch(query);
    if (!qNorm) {
      searchResultsEl.classList.add("hidden");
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
      const allCompact = pNorm.replace(/\s+/g, "");

      if (pNorm.startsWith(qNorm)) return 0;
      if (tokens.every((t) => wordStartMatch(pNorm, t))) return 1;
      if (pNorm.includes(qNorm) || tokens.every((t) => pNorm.includes(t))) return 2;
      if (qCompact.length >= 2 && allCompact.includes(qCompact)) return 2;
      if (tokens.every((t) => wordStartMatch(allNorm, t))) return 3;
      return -1;
    };

    const stnHits = db.stations
      .map((s) => ({ s, score: scoreMatch(s.name, s.alias_2025 || "") }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => a.score - b.score || a.s.name.localeCompare(b.s.name))
      .map((x) => x.s);

    const mallHits = db.malls
      .map((m) => ({
        m,
        score: scoreMatch(m.name, `${m.brand_chain || ""} ${m.district}`),
      }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => a.score - b.score || a.m.name.localeCompare(b.m.name))
      .map((x) => x.m);

    if (!stnHits.length && !mallHits.length) {
      searchResultsEl.innerHTML = `<div style="padding:12px;font-size:12.5px;color:var(--ink-muted);text-align:center;">Tiada stesen atau mall sepadan.</div>`;
      searchResultsEl.classList.remove("hidden");
      return;
    }

    const parts: string[] = [];
    if (stnHits.length) {
      parts.push(`<div class="search-group-label">Stesen (${stnHits.length})</div>`);
      parts.push(
        ...stnHits.map((s) => {
          const cnt = (linksByStation.get(s.id) || []).length;
          return `
            <button class="search-item" role="option" data-pick-stn="${s.id}">
              <div style="min-width:0;">
                <div class="search-item-title">${escHtml(s.name)}</div>
                <div class="search-item-sub">Laluan ${s.line_codes.join(", ")} · ${cnt} mall terdekat</div>
              </div>
              <span class="search-kind">Stesen</span>
            </button>`;
        })
      );
    }

    if (mallHits.length) {
      parts.push(`<div class="search-group-label">Mall (${mallHits.length})</div>`);
      parts.push(
        ...mallHits.map((m) => {
          const bestLink = (linksByMall.get(m.id) || [])[0];
          const cls = bestLink ? classifyLink(bestLink) : null;
          const sub = bestLink
            ? `Stesen ${bestLink.station_name} · ${cls!.mapLabel}`
            : m.district;
          return `
            <button class="search-item" role="option" data-pick-mall="${m.id}" data-pick-stn="${bestLink?.station_id || ""}">
              <div style="min-width:0;">
                <div class="search-item-title">${escHtml(m.name)}</div>
                <div class="search-item-sub">${escHtml(sub)}</div>
              </div>
              <span class="search-kind">Mall</span>
            </button>`;
        })
      );
    }

    searchResultsEl.innerHTML = parts.join("");
    searchResultsEl.scrollTop = 0;
    searchResultsEl.classList.remove("hidden");

    searchResultsEl.querySelectorAll<HTMLElement>("[data-pick-stn]").forEach((btn) => {
      btn.onclick = () => {
        const stnId = btn.dataset.pickStn;
        const mallId = btn.dataset.pickMall || null;
        if (stnId) {
          selectStation(stnId, mallId, true);
        } else if (mallId) {
          const m = mallsMap.get(mallId);
          if (m) {
            const nearest = db.stations
              .map((s) => ({ s, d: haversineM(m.lat, m.lng, s.lat, s.lng) }))
              .sort((a, b) => a.d - b.d)[0];
            if (nearest) selectStation(nearest.s.id, mallId, true);
          }
        }
        searchInput.blur();
      };
    });
  }

  function render() {
    renderPopup();
    if (state.viewMode === "rapidkl") {
      rklCtrl.update(state, linksByStation, walkableStationIds, stationsMap, lineColorMap);
    } else {
      ensureGeoCtrl().update(state, linksByStation, walkableStationIds, stationsMap, mallsMap, lineColorMap);
    }
  }

  // Search
  searchInput.addEventListener("input", () => {
    clearSearchBtn.classList.toggle("hidden", !searchInput.value);
    renderSearchDropdown(searchInput.value);
  });
  searchInput.addEventListener("focus", () => {
    hideAllTooltips();
    if (searchInput.value.trim()) renderSearchDropdown(searchInput.value);
  });
  clearSearchBtn.onclick = () => {
    searchInput.value = "";
    clearSearchBtn.classList.add("hidden");
    searchResultsEl.classList.add("hidden");
  };
  document.addEventListener("click", (e) => {
    if (!(e.target as Element).closest(".float-top-left")) {
      searchResultsEl.classList.add("hidden");
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      searchResultsEl.classList.add("hidden");
      clearSelection();
    }
  });

  // Walk-only Toggle
  btnWalkOnly.onclick = () => {
    state.walkOnly = !state.walkOnly;
    btnWalkOnly.classList.toggle("active", state.walkOnly);
    btnWalkOnly.setAttribute("aria-pressed", String(state.walkOnly));
    render();
  };

  // Nearest Station GPS Finder
  const jumpToNearestStation = (lat: number, lng: number) => {
    state.userLoc = { lat, lng };
    const candidates = state.walkOnly
      ? db.stations.filter((s) => walkableStationIds.has(s.id))
      : db.stations;
    const nearest = candidates
      .map((s) => ({ s, d: haversineM(lat, lng, s.lat, s.lng) }))
      .sort((a, b) => a.d - b.d)[0];
    if (nearest) selectStation(nearest.s.id, null, true);
  };

  btnNearMe.onclick = () => {
    if (!navigator.geolocation) {
      jumpToNearestStation(3.1466, 101.7112);
      return;
    }
    btnNearMe.setAttribute("disabled", "true");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        btnNearMe.removeAttribute("disabled");
        jumpToNearestStation(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        btnNearMe.removeAttribute("disabled");
        jumpToNearestStation(3.1342, 101.6861);
      },
      { timeout: 6000 }
    );
  };

  // View Switcher (Peta Rasmi RapidKL <-> Peta GPS)
  const setViewMode = (mode: "rapidkl" | "geo") => {
    hideAllTooltips();
    state.viewMode = mode;
    btnRapidkl.classList.toggle("active", mode === "rapidkl");
    btnRapidkl.setAttribute("aria-selected", String(mode === "rapidkl"));
    btnGeo.classList.toggle("active", mode === "geo");
    btnGeo.setAttribute("aria-selected", String(mode === "geo"));
    rapidklContainer.classList.toggle("hidden", mode !== "rapidkl");
    rklControls.classList.toggle("hidden", mode !== "rapidkl");
    geoContainer.classList.toggle("hidden", mode !== "geo");
    render();

    const sel = state.selectedStationId ? stationsMap.get(state.selectedStationId) : undefined;
    if (mode === "geo") {
      const ctrl = ensureGeoCtrl();
      const activeMalls = sel
        ? (linksByStation.get(sel.id) || [])
            .filter((l) => !state.walkOnly || classifyLink(l).bucket === "walk")
            .map((l) => mallsMap.get(l.mall_id))
            .filter((m): m is Mall => !!m)
        : [];
      requestAnimationFrame(() => {
        ctrl.resize();
        if (sel) ctrl.fitStationAndMalls(sel, activeMalls);
      });
    } else if (sel) {
      rklCtrl.focusStation(sel);
    }
  };
  btnRapidkl.onclick = () => setViewMode("rapidkl");
  btnGeo.onclick = () => setViewMode("geo");

  // RapidKL Map Zoom Buttons
  document.getElementById("rkl-zoom-in")!.onclick = () => rklCtrl.zoomBy(0.75);
  document.getElementById("rkl-zoom-out")!.onclick = () => rklCtrl.zoomBy(1.33);
  document.getElementById("rkl-zoom-reset")!.onclick = () => rklCtrl.setViewBox([...RAPIDKL_DEFAULT_VB]);

  // Theme Toggle
  btnTheme.onclick = () => {
    state.theme = state.theme === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    if (geoCtrl) geoCtrl.setTheme(state.theme, render);
    render();
  };

  render();
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function initPwa() {
  if ("serviceWorker" in navigator && import.meta.env.PROD) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {
        // Ignore registration errors in restricted contexts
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
    if (outcome === "accepted") {
      installBtn.classList.add("hidden");
    }
    deferredPrompt = null;
  });

  window.addEventListener("appinstalled", () => {
    installBtn.classList.add("hidden");
    deferredPrompt = null;
  });
}

boot();
initPwa();
