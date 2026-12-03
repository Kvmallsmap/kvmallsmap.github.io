import * as maplibregl from "maplibre-gl";
import type { Map as MLMap, Popup } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { msg } from "./i18n";
import { classifyLink } from "./types";
import type {
  AppState,
  Mall,
  Station,
  StationMallLink,
  TransitMallsDataset,
} from "./types";

// MapLibre GL v6 requires an explicit worker URL when bundled by Vite/Rolldown
maplibregl.setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);

export interface GeoFeature {
  type: "Feature";
  properties: Record<string, unknown>;
  geometry:
    | { type: "Point"; coordinates: [number, number] }
    | { type: "LineString"; coordinates: [number, number][] };
}

export interface GeoFeatureCollection {
  type: "FeatureCollection";
  features: GeoFeature[];
}

const BASEMAP_LIGHT = "https://tiles.openfreemap.org/styles/positron";
const BASEMAP_DARK = "https://tiles.openfreemap.org/styles/dark";
const DEFAULT_CENTER: [number, number] = [101.6869, 3.139];
const DEFAULT_ZOOM = 11.2;

export interface GeoCallbacks {
  onSelectStation: (stationId: string) => void;
  onHighlightMall: (mallId: string) => void;
  onClear: () => void;
}

export class GeoMapController {
  private map: MLMap;
  private ready = false;
  private currentTheme: "light" | "dark" = "light";
  private popup: Popup;
  private linesGeo: GeoFeatureCollection;
  private db: TransitMallsDataset;
  private callbacks: GeoCallbacks;
  private pendingRender: (() => void) | null = null;

  constructor(
    container: HTMLElement,
    db: TransitMallsDataset,
    linesGeo: GeoFeatureCollection,
    callbacks: GeoCallbacks,
    initialTheme: "light" | "dark" = "light"
  ) {
    this.db = db;
    this.linesGeo = linesGeo;
    this.callbacks = callbacks;
    this.currentTheme = initialTheme;
    this.popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 11,
    });

    this.map = new maplibregl.Map({
      container,
      style: initialTheme === "dark" ? BASEMAP_DARK : BASEMAP_LIGHT,
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      minZoom: 8.2,
      maxZoom: 18,
      // Map credits (MapLibre, OpenFreeMap, OpenMapTiles, OpenStreetMap ODbL) are consolidated cleanly in the Info modal
      attributionControl: false,
    });

    this.map.on("style.load", () => {
      this.installLayers();
      this.ready = true;
      if (this.pendingRender) {
        this.pendingRender();
        this.pendingRender = null;
      }
    });

    let lastTouchTime = 0;
    const markTouch = () => {
      lastTouchTime = Date.now();
      this.popup.remove();
    };
    this.map.getContainer().addEventListener("touchstart", markTouch, { passive: true });
    this.map.on("dragstart", () => this.popup.remove());
    this.map.on("zoomstart", () => this.popup.remove());

    this.map.on("click", (e) => {
      this.popup.remove();
      // Generous 28x28px touch box around tap point with nearest-center tie-breaker
      const pad = 14;
      const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];
      const hits = this.map.queryRenderedFeatures(bbox, {
        layers: ["active-malls-layer", "stations-layer"],
      });
      if (!hits.length) {
        this.callbacks.onClear();
        return;
      }

      const pickNearest = (layerId: string) => {
        let bestId: string | null = null;
        let bestDist = Infinity;
        for (const f of hits) {
          if (f.layer.id !== layerId || f.geometry.type !== "Point") continue;
          const id = f.properties?.id ? String(f.properties.id) : null;
          if (!id) continue;
          const [lng, lat] = f.geometry.coordinates as [number, number];
          const p = this.map.project([lng, lat]);
          const d = Math.hypot(p.x - e.point.x, p.y - e.point.y);
          if (d < bestDist) {
            bestDist = d;
            bestId = id;
          }
        }
        return bestId ? { id: bestId, dist: bestDist } : null;
      };

      const nearMall = pickNearest("active-malls-layer");
      const nearStn = pickNearest("stations-layer");
      if (nearMall && (!nearStn || nearMall.dist <= nearStn.dist + 2)) {
        this.callbacks.onHighlightMall(nearMall.id);
      } else if (nearStn) {
        this.callbacks.onSelectStation(nearStn.id);
      } else {
        this.callbacks.onClear();
      }
    });

    const isTouchHover = () => Date.now() - lastTouchTime < 800;

    this.map.on("mousemove", "stations-layer", (e) => {
      if (isTouchHover()) return;
      this.map.getCanvas().style.cursor = "pointer";
      const feat = e.features?.[0];
      if (!feat || feat.geometry.type !== "Point") return;
      const p = feat.properties || {};
      const coords = feat.geometry.coordinates as [number, number];
      const total = Number(p.mall_count || 0);
      const walk = Number(p.walk_count || 0);
      const sub =
        total > 0 ? msg().tooltipSummary(total, walk) : msg().tooltipNoMalls;
      this.popup
        .setLngLat(coords)
        .setHTML(
          `<strong>${p.name}</strong><br/><span style="opacity:0.75">${sub}</span>`
        )
        .addTo(this.map);
    });

    this.map.on("mousemove", "active-malls-layer", (e) => {
      if (isTouchHover()) return;
      this.map.getCanvas().style.cursor = "pointer";
      const feat = e.features?.[0];
      if (!feat || feat.geometry.type !== "Point") return;
      const p = feat.properties || {};
      const coords = feat.geometry.coordinates as [number, number];
      this.popup
        .setLngLat(coords)
        .setHTML(
          `<strong>${p.name}</strong><br/><span style="opacity:0.78">${p.badge}</span>`
        )
        .addTo(this.map);
    });

    const hideHover = () => {
      this.map.getCanvas().style.cursor = "";
      this.popup.remove();
    };
    this.map.on("mouseleave", "stations-layer", hideHover);
    this.map.on("mouseleave", "active-malls-layer", hideHover);
  }

  public hideTooltip() {
    this.popup.remove();
  }

  private installLayers() {
    const emptyFC: GeoFeatureCollection = { type: "FeatureCollection", features: [] };

    this.map.addSource("rail-lines", { type: "geojson", data: this.linesGeo });
    this.map.addSource("active-links", { type: "geojson", data: emptyFC });
    this.map.addSource("stations", { type: "geojson", data: emptyFC });
    this.map.addSource("active-malls", { type: "geojson", data: emptyFC });
    this.map.addSource("user-loc", { type: "geojson", data: emptyFC });

    // Operational rail lines
    this.map.addLayer({
      id: "rail-operational",
      type: "line",
      source: "rail-lines",
      filter: ["!=", ["get", "status"], "upcoming"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["get", "color_hex"],
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2.4, 12, 3.8, 16, 5.5],
        "line-opacity": 0.88,
      },
    });

    // Upcoming rail line (LRT3 dashed)
    this.map.addLayer({
      id: "rail-upcoming",
      type: "line",
      source: "rail-lines",
      filter: ["==", ["get", "status"], "upcoming"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["get", "color_hex"],
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2.2, 12, 3.6],
        "line-dasharray": [2.2, 1.4],
        "line-opacity": 0.8,
      },
    });

    // Solid walk connector links (only shown for selected station)
    this.map.addLayer({
      id: "active-links-walk",
      type: "line",
      source: "active-links",
      filter: ["==", ["get", "bucket"], "walk"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": ["case", ["get", "highlighted"], 5, 3.4],
        "line-opacity": 0.94,
      },
    });

    // Dashed bus / Grab connector links (only shown for selected station)
    this.map.addLayer({
      id: "active-links-far",
      type: "line",
      source: "active-links",
      filter: ["!=", ["get", "bucket"], "walk"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": ["case", ["get", "highlighted"], 4.6, 3],
        "line-dasharray": [2.2, 1.4],
        "line-opacity": 0.92,
      },
    });

    // Route / distance pill labels on active links
    this.map.addLayer({
      id: "active-links-labels",
      type: "symbol",
      source: "active-links",
      layout: {
        "symbol-placement": "line-center",
        "text-field": ["get", "label"],
        "text-font": ["Noto Sans Bold"],
        "text-size": 11,
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": "#ffffff",
        "text-halo-color": ["get", "color"],
        "text-halo-width": 4.2,
      },
    });

    // Selected station soft halo
    this.map.addLayer({
      id: "station-selected-halo",
      type: "circle",
      source: "stations",
      filter: ["==", ["get", "selected"], true],
      paint: {
        "circle-radius": 16,
        "circle-color": ["get", "stroke"],
        "circle-opacity": 0.22,
      },
    });

    // All 213 stations (clickable dots, including 0-mall stations)
    this.map.addLayer({
      id: "stations-layer",
      type: "circle",
      source: "stations",
      paint: {
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          9,
          ["case", ["get", "selected"], 7.5, ["case", ["get", "has_malls"], 4.2, 3.4]],
          13,
          [
            "case",
            ["get", "selected"],
            9.5,
            ["case", ["get", "interchange"], 6.6, ["case", ["get", "has_malls"], 5.4, 4.4]],
          ],
        ],
        "circle-color": this.currentTheme === "dark" ? "#161d26" : "#ffffff",
        "circle-stroke-color": ["get", "stroke"],
        "circle-stroke-width": ["case", ["get", "selected"], 3.5, 2.3],
        "circle-opacity": ["get", "opacity"],
        "circle-stroke-opacity": ["get", "opacity"],
      },
    });

    // Station labels on zoom >= 11.4 or when selected
    this.map.addLayer({
      id: "stations-labels",
      type: "symbol",
      source: "stations",
      minzoom: 11.4,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": ["case", ["get", "selected"], 13, 10.5],
        "text-offset": [0, 1.25],
        "text-anchor": "top",
        "text-optional": true,
      },
      paint: {
        "text-color": this.currentTheme === "dark" ? "#f1f5f9" : "#0f172a",
        "text-halo-color": this.currentTheme === "dark" ? "#0f1419" : "#ffffff",
        "text-halo-width": 1.8,
        "text-opacity": ["get", "opacity"],
      },
    });

    // Connected malls for the selected station ONLY (zero idle clutter!)
    this.map.addLayer({
      id: "active-malls-layer",
      type: "circle",
      source: "active-malls",
      paint: {
        "circle-radius": ["case", ["get", "highlighted"], 9.5, 7.2],
        "circle-color": ["get", "color"],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": ["case", ["get", "highlighted"], 3, 2.2],
      },
    });

    this.map.addLayer({
      id: "active-malls-labels",
      type: "symbol",
      source: "active-malls",
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Bold"],
        "text-size": ["case", ["get", "highlighted"], 13, 11.5],
        "text-offset": [0, -1.2],
        "text-anchor": "bottom",
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": this.currentTheme === "dark" ? "#f8fafc" : "#0f172a",
        "text-halo-color": this.currentTheme === "dark" ? "#0f1419" : "#ffffff",
        "text-halo-width": 2.2,
      },
    });

    // User GPS dot
    this.map.addLayer({
      id: "user-loc-ring",
      type: "circle",
      source: "user-loc",
      paint: {
        "circle-radius": 14,
        "circle-color": "#0ea5e9",
        "circle-opacity": 0.22,
      },
    });
    this.map.addLayer({
      id: "user-loc-dot",
      type: "circle",
      source: "user-loc",
      paint: {
        "circle-radius": 5.5,
        "circle-color": "#0284c7",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2.5,
      },
    });
  }

  public setTheme(theme: "light" | "dark", rerender: () => void) {
    if (this.currentTheme === theme) return;
    this.currentTheme = theme;
    this.ready = false;
    this.pendingRender = rerender;
    this.map.setStyle(theme === "dark" ? BASEMAP_DARK : BASEMAP_LIGHT);
  }

  public resize() {
    this.map.resize();
  }

  public zoomIn() {
    this.map.zoomIn({ duration: 220 });
  }

  public zoomOut() {
    this.map.zoomOut({ duration: 220 });
  }

  public resetView(zoomOut = true) {
    const zeroPad = { top: 0, right: 0, bottom: 0, left: 0 };
    if (zoomOut) {
      this.map.easeTo({
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        padding: zeroPad,
        duration: 600,
        essential: true,
      });
    } else {
      this.map.easeTo({
        padding: zeroPad,
        duration: 400,
        essential: true,
      });
    }
  }

  public flyToPoint(lng: number, lat: number, zoom = 14.8, minimized = false) {
    const isDesktop = window.innerWidth > 680;
    const padding = minimized
      ? { top: 96, right: 48, bottom: 112, left: 48 }
      : {
          top: 70,
          right: 50,
          bottom: isDesktop ? 60 : 280,
          left: isDesktop ? 410 : 32,
        };
    this.map.flyTo({
      center: [lng, lat],
      zoom,
      padding,
      duration: 650,
      essential: true,
    });
  }

  public fitStationAndMalls(station: Station, malls: Mall[], minimized = false) {
    const isDesktop = window.innerWidth > 680;
    const padding = minimized
      ? { top: 100, right: 48, bottom: 120, left: 48 }
      : isDesktop
      ? { top: 80, right: 70, bottom: 70, left: 425 }
      : { top: 110, right: 36, bottom: Math.round(window.innerHeight * 0.56), left: 36 };

    if (!malls.length) {
      this.map.flyTo({
        center: [station.lng, station.lat],
        zoom: 14.2,
        padding,
        duration: 650,
        essential: true,
      });
      return;
    }

    const bounds = new maplibregl.LngLatBounds([station.lng, station.lat], [station.lng, station.lat]);
    for (const m of malls) bounds.extend([m.lng, m.lat]);
    this.map.fitBounds(bounds, {
      padding,
      maxZoom: 15.2,
      duration: 700,
    });
  }

  public update(
    state: AppState,
    linksByStation: Map<string, StationMallLink[]>,
    walkableStationIds: Set<string>,
    stationsMap: Map<string, Station>,
    mallsMap: Map<string, Mall>,
    lineColorMap: Map<string, string>
  ) {
    this.popup.remove();
    if (!this.ready) {
      this.pendingRender = () =>
        this.update(state, linksByStation, walkableStationIds, stationsMap, mallsMap, lineColorMap);
      return;
    }

    const selId = state.selectedStationId;
    const hasSel = selId !== null;
    const selStation = selId ? stationsMap.get(selId) : undefined;
    const rawLinks = selId ? linksByStation.get(selId) || [] : [];
    const activeLinks = state.walkOnly
      ? rawLinks.filter((l) => classifyLink(l).bucket === "walk")
      : rawLinks;

    // 1. Stations
    const stnFeatures: GeoFeature[] = [];
    for (const s of this.db.stations) {
      const sLinks = linksByStation.get(s.id) || [];
      const walkCnt = sLinks.filter((l) => classifyLink(l).bucket === "walk").length;
      const isSelected = s.id === selId;
      const matchesWalk = !state.walkOnly || walkableStationIds.has(s.id);

      let opacity = 1;
      if (hasSel) {
        opacity = isSelected ? 1 : matchesWalk ? 0.35 : 0.14;
      } else if (state.walkOnly) {
        opacity = matchesWalk ? 1 : 0.16;
      } else {
        opacity = sLinks.length > 0 ? 1 : 0.45;
      }

      stnFeatures.push({
        type: "Feature",
        properties: {
          id: s.id,
          name: s.name,
          interchange: s.is_interchange,
          selected: isSelected,
          has_malls: sLinks.length > 0,
          mall_count: sLinks.length,
          walk_count: walkCnt,
          stroke: lineColorMap.get(s.line_codes[0]) || "#334155",
          opacity,
        },
        geometry: { type: "Point", coordinates: [s.lng, s.lat] },
      });
    }
    (this.map.getSource("stations") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: stnFeatures,
    });

    // 2. Active Links & Malls (ONLY for the clicked station)
    const linkFeatures: GeoFeature[] = [];
    const mallFeatures: GeoFeature[] = [];
    if (selStation) {
      for (const l of activeLinks) {
        const m = mallsMap.get(l.mall_id);
        if (!m) continue;
        const cls = classifyLink(l);
        const highlighted = state.highlightMallId === m.id;
        linkFeatures.push({
          type: "Feature",
          properties: {
            bucket: cls.bucket,
            color: cls.color,
            label: cls.mapLabel,
            highlighted,
          },
          geometry: {
            type: "LineString",
            coordinates: [
              [selStation.lng, selStation.lat],
              [m.lng, m.lat],
            ],
          },
        });
        mallFeatures.push({
          type: "Feature",
          properties: {
            id: m.id,
            name: m.name,
            color: cls.color,
            badge: cls.mapLabel,
            highlighted,
          },
          geometry: { type: "Point", coordinates: [m.lng, m.lat] },
        });
      }
    }

    (this.map.getSource("active-links") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: linkFeatures,
    });
    (this.map.getSource("active-malls") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: mallFeatures,
    });

    // 3. User GPS dot
    const userFeatures: GeoFeature[] = state.userLoc
      ? [
          {
            type: "Feature",
            properties: {},
            geometry: { type: "Point", coordinates: [state.userLoc.lng, state.userLoc.lat] },
          },
        ]
      : [];
    (this.map.getSource("user-loc") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: userFeatures,
    });
  }
}
