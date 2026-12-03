import { msg } from "./i18n";
import { classifyLink } from "./types";
import type {
  AppState,
  Station,
  StationMallLink,
  TransitMallsDataset,
} from "./types";

const NS = "http://www.w3.org/2000/svg";

// Default viewBox framed nicely on the official RapidKL V2 rail diagram (excluding empty margins)
export const RAPIDKL_DEFAULT_VB: [number, number, number, number] = [80, 680, 3420, 3740];

// Map image boundaries in SVG coordinates (3572 x 5103) — prevents zooming out into empty white margins
const MAP_MIN_X = 0;
const MAP_MAX_X = 3572;
const MAP_MIN_Y = 260;
const MAP_MAX_Y = 4860;
const MIN_VB_W = 480;
const MAX_VB_W = RAPIDKL_DEFAULT_VB[2];

function svgEl(tag: string, attrs: Record<string, string | number> = {}) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

export interface RapidKLCallbacks {
  onSelectStation: (stationId: string) => void;
  onClear: () => void;
  isPopupMinimized?: () => boolean;
}

export class RapidKLMapController {
  private svg: SVGSVGElement;
  private gDim: SVGGElement;
  private gStations: SVGGElement;
  private gActive: SVGGElement;
  private tooltip: HTMLElement;
  private stage: HTMLElement;
  private db: TransitMallsDataset;
  private vb: [number, number, number, number] = [...RAPIDKL_DEFAULT_VB];
  private callbacks: RapidKLCallbacks;
  private suppressClick = false;
  private animRafId: number | null = null;
  private lastRenderArgs: [
    AppState,
    Map<string, StationMallLink[]>,
    Set<string>,
    Map<string, Station>,
    Map<string, string>
  ] | null = null;

  constructor(
    svg: SVGSVGElement,
    tooltip: HTMLElement,
    stage: HTMLElement,
    db: TransitMallsDataset,
    callbacks: RapidKLCallbacks
  ) {
    this.svg = svg;
    this.tooltip = tooltip;
    this.stage = stage;
    this.db = db;
    this.callbacks = callbacks;

    this.gDim = svg.querySelector("#rkl-dim")!;
    this.gStations = svg.querySelector("#rkl-stations")!;
    this.gActive = svg.querySelector("#rkl-active")!;

    this.setViewBox([...RAPIDKL_DEFAULT_VB], false);
    this.bindPanZoom();
    window.addEventListener("resize", () => this.redraw());
  }

  private cancelAnimation() {
    if (this.animRafId !== null) {
      cancelAnimationFrame(this.animRafId);
      this.animRafId = null;
    }
  }

  private getUnitScale(): number {
    const r = this.svg.getBoundingClientRect();
    const w = Math.max(r.width || 900, 320);
    const h = Math.max(r.height || 700, 320);
    return Math.max(this.vb[2] / w, this.vb[3] / h);
  }

  /** Convert screen coordinates (clientX, clientY) to exact SVG coordinates, accounting for preserveAspectRatio. */
  private clientToSvg(clientX: number, clientY: number, vbOverride?: [number, number, number, number]): [number, number] {
    const rect = this.svg.getBoundingClientRect();
    const vb = vbOverride || this.vb;
    const scale = Math.min(rect.width / vb[2], rect.height / vb[3]);
    const renderedW = vb[2] * scale;
    const renderedH = vb[3] * scale;
    const padX = (rect.width - renderedW) / 2;
    const padY = (rect.height - renderedH) / 2;
    const sx = vb[0] + (clientX - rect.left - padX) / scale;
    const sy = vb[1] + (clientY - rect.top - padY) / scale;
    return [sx, sy];
  }

  private clampViewBox(vb: [number, number, number, number]): [number, number, number, number] {
    let [x, y, w, h] = vb;
    const ratio = h / w || RAPIDKL_DEFAULT_VB[3] / RAPIDKL_DEFAULT_VB[2];

    if (w < MIN_VB_W) {
      w = MIN_VB_W;
      h = w * ratio;
    } else if (w > MAX_VB_W) {
      w = MAX_VB_W;
      h = w * ratio;
    }

    const maxH = MAP_MAX_Y - MAP_MIN_Y;
    if (h > maxH) {
      h = maxH;
      w = h / ratio;
    }

    const minX = MAP_MIN_X;
    const maxX = Math.max(minX, MAP_MAX_X - w);
    const minY = MAP_MIN_Y;
    const maxY = Math.max(minY, MAP_MAX_Y - h);

    if (w >= MAP_MAX_X - MAP_MIN_X) {
      x = (MAP_MIN_X + MAP_MAX_X - w) / 2;
    } else {
      x = Math.max(minX, Math.min(maxX, x));
    }

    if (h >= maxH) {
      y = (MAP_MIN_Y + MAP_MAX_Y - h) / 2;
    } else {
      y = Math.max(minY, Math.min(maxY, y));
    }

    return [x, y, w, h];
  }

  public setViewBox(vb: [number, number, number, number], redraw = true) {
    this.cancelAnimation();
    this.vb = this.clampViewBox(vb);
    this.svg.setAttribute("viewBox", this.vb.map((v) => v.toFixed(1)).join(" "));
    if (redraw) this.redraw();
  }

  public animateViewBox(target: [number, number, number, number], durationMs = 260) {
    const dest = this.clampViewBox(target);
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || durationMs <= 0) {
      this.setViewBox(dest, true);
      return;
    }
    this.cancelAnimation();
    const start: [number, number, number, number] = [...this.vb];
    const t0 = performance.now();

    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      // Smooth ease-out cubic
      const e = 1 - Math.pow(1 - p, 3);
      this.vb = [
        start[0] + (dest[0] - start[0]) * e,
        start[1] + (dest[1] - start[1]) * e,
        start[2] + (dest[2] - start[2]) * e,
        start[3] + (dest[3] - start[3]) * e,
      ];
      this.svg.setAttribute("viewBox", this.vb.map((v) => v.toFixed(1)).join(" "));
      if (p < 1) {
        this.animRafId = requestAnimationFrame(step);
      } else {
        this.animRafId = null;
        this.vb = dest;
        this.redraw();
      }
    };
    this.animRafId = requestAnimationFrame(step);
  }

  public zoomBy(factor: number, cx?: number, cy?: number, animate = false) {
    const [x, y, w, h] = this.vb;
    const nw = Math.max(MIN_VB_W, Math.min(MAX_VB_W, w * factor));
    const nh = nw * (h / w);
    const mx = cx ?? x + w / 2;
    const my = cy ?? y + h / 2;
    const next: [number, number, number, number] = [
      mx - ((mx - x) / w) * nw,
      my - ((my - y) / h) * nh,
      nw,
      nh,
    ];
    if (animate) {
      this.animateViewBox(next, 220);
    } else {
      this.setViewBox(next);
    }
  }

  public focusStation(station: Station) {
    const [sx, sy] = station.plain_xy;
    const r = this.svg.getBoundingClientRect();
    const aspect = Math.max(r.width || 900, 320) / Math.max(r.height || 700, 320);
    const w = Math.min(this.vb[2], 1450);
    const h = w / aspect;
    // Shift slightly right on desktop (away from top-left popup), or slightly up on mobile (away from bottom sheet)
    const isDesktop = window.innerWidth > 680;
    const ox = isDesktop ? w * 0.16 : 0;
    const oy = isDesktop ? 0 : -h * 0.16;
    this.animateViewBox([sx - w / 2 - ox, sy - h / 2 - oy, w, h], 280);
  }

  private redraw() {
    if (this.lastRenderArgs) {
      this.update(...this.lastRenderArgs);
    }
  }

  private bindPanZoom() {
    const pointers = new Map<number, { x: number; y: number }>();
    let moved = false;
    let panStart: [number, number] = [0, 0];
    let vb0: [number, number, number, number] = [...this.vb];

    // Two-finger pinch-to-zoom state
    let pinchDist0 = 0;
    let pinchSvgAnchor: [number, number] = [0, 0];
    let pinchVb0: [number, number, number, number] = [...this.vb];

    // Double-tap zoom state
    let lastTapTime = 0;
    let lastTapPos: [number, number] = [0, 0];

    const startPinch = () => {
      const [p1, p2] = Array.from(pointers.values());
      pinchDist0 = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      pinchVb0 = [...this.vb];
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      pinchSvgAnchor = this.clientToSvg(midX, midY, pinchVb0);
      moved = true;
      this.suppressClick = true;
      this.hideTooltip();
      this.callbacks.onClear();
    };

    let dismissedOnDrag = false;

    this.svg.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      this.cancelAnimation();
      this.hideTooltip();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 1) {
        moved = false;
        dismissedOnDrag = false;
        this.suppressClick = false;
        panStart = [e.clientX, e.clientY];
        vb0 = [...this.vb];
      } else if (pointers.size === 2) {
        startPinch();
      }
    });

    this.svg.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 2) {
        const [p1, p2] = Array.from(pointers.values());
        const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
        const ratio = pinchDist0 / dist;
        const nw = Math.max(MIN_VB_W, Math.min(MAX_VB_W, pinchVb0[2] * ratio));
        const nh = nw * (pinchVb0[3] / pinchVb0[2]);

        // Pin exact SVG point under the user's moving two-finger midpoint (simultaneous zoom + pan)
        const rect = this.svg.getBoundingClientRect();
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const newScale = Math.min(rect.width / nw, rect.height / nh);
        const padX = (rect.width - nw * newScale) / 2;
        const padY = (rect.height - nh * newScale) / 2;
        const nx = pinchSvgAnchor[0] - (midX - rect.left - padX) / newScale;
        const ny = pinchSvgAnchor[1] - (midY - rect.top - padY) / newScale;

        this.setViewBox([nx, ny, nw, nh], false);
        return;
      }

      if (pointers.size === 1) {
        const distPx = Math.hypot(e.clientX - panStart[0], e.clientY - panStart[1]);
        const dragSlop = e.pointerType === "mouse" ? 6 : 14;
        if (distPx > dragSlop) {
          moved = true;
          this.suppressClick = true;
          this.hideTooltip();
          if (!this.svg.hasPointerCapture(e.pointerId)) {
            try { this.svg.setPointerCapture(e.pointerId); } catch { /* ignore */ }
          }
          // When user actively pans away to browse another station, dismiss expanded popup (keep minimized bar!)
          if (!dismissedOnDrag && distPx > 32 && !this.callbacks.isPopupMinimized?.()) {
            dismissedOnDrag = true;
            this.callbacks.onClear();
          }
        }
        if (moved) {
          const rect = this.svg.getBoundingClientRect();
          const scale = Math.min(rect.width / vb0[2], rect.height / vb0[3]);
          const dx = (e.clientX - panStart[0]) / scale;
          const dy = (e.clientY - panStart[1]) / scale;
          this.setViewBox([vb0[0] - dx, vb0[1] - dy, vb0[2], vb0[3]], false);
        }
      }
    });

    const endPointer = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);

      if (pointers.size === 1) {
        // Seamlessly continue panning with the remaining finger without jumping
        const [rem] = Array.from(pointers.values());
        panStart = [rem.x, rem.y];
        vb0 = [...this.vb];
      } else if (pointers.size === 0) {
        if (moved) {
          this.redraw();
          // Reset suppressClick right after browser dispatches any synthetic click
          setTimeout(() => { this.suppressClick = false; }, 40);
        } else if (e.pointerType === "touch" && !(e.target as Element).closest(".node-hit")) {
          // Double-tap empty map to zoom in smoothly on mobile
          const now = Date.now();
          const tapDist = Math.hypot(e.clientX - lastTapPos[0], e.clientY - lastTapPos[1]);
          if (now - lastTapTime < 300 && tapDist < 36) {
            const [sx, sy] = this.clientToSvg(e.clientX, e.clientY);
            this.zoomBy(0.62, sx, sy, true);
            lastTapTime = 0;
            this.suppressClick = true;
            setTimeout(() => { this.suppressClick = false; }, 40);
          } else {
            lastTapTime = now;
            lastTapPos = [e.clientX, e.clientY];
          }
        }
      }
    };

    this.svg.addEventListener("pointerup", endPointer);
    this.svg.addEventListener("pointercancel", endPointer);

    // Prevent iOS Safari native pinch-zoom on the page when pinching the SVG map
    this.svg.addEventListener("gesturestart", (e) => e.preventDefault());
    this.svg.addEventListener("gesturechange", (e) => e.preventDefault());

    this.svg.addEventListener("click", (e) => {
      this.hideTooltip();
      if (this.suppressClick || moved) return;
      // Generous nearest-center fallback so tapping slightly off a small badge picks the closest station
      const [sx, sy] = this.clientToSvg(e.clientX, e.clientY);
      const nearest = this.findNearestStation(sx, sy, Math.max(26, 17 * this.getUnitScale()));
      if (nearest) {
        this.callbacks.onSelectStation(nearest.id);
      } else {
        this.callbacks.onClear();
      }
    });

    this.svg.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.hideTooltip();
        const factor = e.deltaY > 0 ? 1.16 : 0.86;
        const [mx, my] = this.clientToSvg(e.clientX, e.clientY);
        this.zoomBy(factor, mx, my);
      },
      { passive: false }
    );
  }

  private findNearestStation(sx: number, sy: number, maxDistSvg: number): Station | null {
    let best: Station | null = null;
    let bestDist = maxDistSvg;
    for (const s of this.db.stations) {
      const d = Math.hypot(s.plain_xy[0] - sx, s.plain_xy[1] - sy);
      if (d <= bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return best;
  }

  public hideTooltip() {
    this.tooltip.classList.add("hidden");
  }

  private showTip(e: PointerEvent, html: string) {
    if (e.pointerType !== "mouse") return;
    this.tooltip.innerHTML = html;
    this.tooltip.classList.remove("hidden");
    const rect = this.stage.getBoundingClientRect();
    let x = e.clientX - rect.left + 12;
    let y = e.clientY - rect.top + 12;
    if (x + 250 > rect.width) x = Math.max(8, x - 260);
    if (y + 64 > rect.height) y = Math.max(8, y - 70);
    this.tooltip.style.left = `${x}px`;
    this.tooltip.style.top = `${y}px`;
  }

  public update(
    state: AppState,
    linksByStation: Map<string, StationMallLink[]>,
    walkableStationIds: Set<string>,
    stationsMap: Map<string, Station>,
    lineColorMap: Map<string, string>
  ) {
    this.lastRenderArgs = [state, linksByStation, walkableStationIds, stationsMap, lineColorMap];
    this.hideTooltip();
    this.gDim.innerHTML = "";
    this.gStations.innerHTML = "";
    this.gActive.innerHTML = "";

    const u = this.getUnitScale();
    const selId = state.selectedStationId;

    // Subtle veil when Walk-Only mode is active so walkable RapidKL stations pop out clearly
    if (state.walkOnly) {
      this.gDim.appendChild(
        svgEl("rect", {
          x: 0,
          y: 0,
          width: 3572,
          height: 5103,
          fill: "#ffffff",
          opacity: 0.34,
          "pointer-events": "none",
        })
      );
    }

    // All 213 pixel-accurate interactive station hotspots aligned dead-center on Official RapidKL V2 badges
    for (const s of this.db.stations) {
      const [x, y] = s.plain_xy;
      const sLinks = linksByStation.get(s.id) || [];
      const walkCnt = sLinks.filter((l) => classifyLink(l).bucket === "walk").length;
      const isSel = s.id === selId;
      const isWalkable = walkableStationIds.has(s.id);
      const col = lineColorMap.get(s.line_codes[0]) || "#e11d48";

      const g = svgEl("g", { class: "node-hit rkl-hotspot" });

      // Capped hit circle prevents zoomed-out downtown badges from stealing clicks from neighbors;
      // SVG-level nearest-center lookup handles wider finger taps seamlessly.
      const hitR = Math.min(34, Math.max(20, 10 * u));
      g.appendChild(svgEl("circle", { cx: x, cy: y, r: hitR, fill: "transparent" }));

      // Hover / active ring for ALL stations (including 0-mall stations)
      const badgeR = Math.max(17, 7.5 * u);
      if (state.walkOnly && isWalkable && !isSel) {
        g.appendChild(
          svgEl("circle", {
            cx: x,
            cy: y,
            r: badgeR + 6 * u,
            fill: "rgba(5, 150, 105, 0.16)",
            stroke: "#059669",
            "stroke-width": Math.max(4, 2.2 * u),
          })
        );
      } else if (!isSel) {
        g.appendChild(
          svgEl("circle", {
            class: "rkl-hover-ring",
            cx: x,
            cy: y,
            r: badgeR + 4 * u,
            fill: "rgba(15, 23, 42, 0.04)",
            stroke: col,
            "stroke-width": Math.max(3.5, 2 * u),
          })
        );
      }

      if (isSel) {
        g.appendChild(
          svgEl("circle", {
            class: "rkl-pulse",
            cx: x,
            cy: y,
            r: badgeR + 10 * u,
            fill: col,
            opacity: 0.28,
          })
        );
        g.appendChild(
          svgEl("circle", {
            cx: x,
            cy: y,
            r: badgeR + 4 * u,
            fill: "none",
            stroke: "#0f172a",
            "stroke-width": Math.max(5.5, 3 * u),
          })
        );
        g.appendChild(
          svgEl("circle", {
            cx: x,
            cy: y,
            r: badgeR + 1.5 * u,
            fill: "none",
            stroke: "#ffffff",
            "stroke-width": Math.max(3, 1.6 * u),
          })
        );
      }

      const tipSub =
        sLinks.length > 0
          ? msg().tooltipSummary(sLinks.length, walkCnt)
          : msg().tooltipNoMalls;
      g.addEventListener("pointermove", (e) =>
        this.showTip(
          e,
          `<strong>${s.name}</strong><br/><span style="opacity:0.75">${tipSub}</span>`
        )
      );
      g.addEventListener("pointerleave", () => this.hideTooltip());
      g.addEventListener("click", (e) => {
        e.stopPropagation();
        this.hideTooltip();
        if (this.suppressClick) return;
        // Tie-break overlapping dense downtown stations by picking exact closest station center
        const [sx, sy] = this.clientToSvg(e.clientX, e.clientY);
        const nearest = this.findNearestStation(sx, sy, Math.max(34, 17 * this.getUnitScale()));
        this.callbacks.onSelectStation(nearest ? nearest.id : s.id);
      });

      (isSel ? this.gActive : this.gStations).appendChild(g);
    }
  }
}
