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

function svgEl(tag: string, attrs: Record<string, string | number> = {}) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

export interface RapidKLCallbacks {
  onSelectStation: (stationId: string) => void;
  onClear: () => void;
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

  private getUnitScale(): number {
    const r = this.svg.getBoundingClientRect();
    const w = Math.max(r.width || 900, 320);
    const h = Math.max(r.height || 700, 320);
    return Math.max(this.vb[2] / w, this.vb[3] / h);
  }

  public setViewBox(vb: [number, number, number, number], redraw = true) {
    this.vb = vb;
    this.svg.setAttribute("viewBox", vb.map((v) => v.toFixed(1)).join(" "));
    if (redraw) this.redraw();
  }

  public zoomBy(factor: number, cx?: number, cy?: number) {
    const [x, y, w, h] = this.vb;
    const nw = Math.max(520, Math.min(4400, w * factor));
    const nh = nw * (h / w);
    const mx = cx ?? x + w / 2;
    const my = cy ?? y + h / 2;
    this.setViewBox([
      mx - ((mx - x) / w) * nw,
      my - ((my - y) / h) * nh,
      nw,
      nh,
    ]);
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
    this.setViewBox([sx - w / 2 - ox, sy - h / 2 - oy, w, h]);
  }

  private redraw() {
    if (this.lastRenderArgs) {
      this.update(...this.lastRenderArgs);
    }
  }

  private bindPanZoom() {
    let dragging = false;
    let moved = false;
    let start: [number, number] = [0, 0];
    let vb0: [number, number, number, number] = [...this.vb];

    this.svg.addEventListener("pointerdown", (e) => {
      if ((e.target as Element).closest(".node-hit")) return;
      dragging = true;
      moved = false;
      start = [e.clientX, e.clientY];
      vb0 = [...this.vb];
      this.svg.setPointerCapture(e.pointerId);
    });
    this.svg.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const rect = this.svg.getBoundingClientRect();
      const dx = (e.clientX - start[0]) * (vb0[2] / rect.width);
      const dy = (e.clientY - start[1]) * (vb0[3] / rect.height);
      if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 4) moved = true;
      this.setViewBox([vb0[0] - dx, vb0[1] - dy, vb0[2], vb0[3]], false);
    });
    this.svg.addEventListener("pointerup", () => {
      if (dragging) {
        dragging = false;
        this.redraw();
      }
    });
    this.svg.addEventListener("click", () => {
      if (!moved) this.callbacks.onClear();
    });
    this.svg.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.16 : 0.86;
        const rect = this.svg.getBoundingClientRect();
        const mx = this.vb[0] + ((e.clientX - rect.left) / rect.width) * this.vb[2];
        const my = this.vb[1] + ((e.clientY - rect.top) / rect.height) * this.vb[3];
        this.zoomBy(factor, mx, my);
      },
      { passive: false }
    );
  }

  private showTip(e: MouseEvent, html: string) {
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

    // 153 pixel-accurate interactive station hotspots aligned dead-center on Official RapidKL V2 badges
    for (const s of this.db.stations) {
      const [x, y] = s.plain_xy;
      const sLinks = linksByStation.get(s.id) || [];
      const walkCnt = sLinks.filter((l) => classifyLink(l).bucket === "walk").length;
      const isSel = s.id === selId;
      const isWalkable = walkableStationIds.has(s.id);
      const col = lineColorMap.get(s.line_codes[0]) || "#e11d48";

      const g = svgEl("g", { class: "node-hit rkl-hotspot" });

      // Generous invisible touch/click target (always easy to tap even zoomed out)
      const hitR = Math.max(24, 15 * u);
      g.appendChild(svgEl("circle", { cx: x, cy: y, r: hitR, fill: "transparent" }));

      // Hover / active ring (subtle on idle so official RapidKL graphics stay 100% pure & crisp!)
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
      } else if (!isSel && sLinks.length > 0) {
        // Subtle interactive hover indicator ring (styled via CSS on hover)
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
        // Animated pulse ring + bold highlight right on the selected official RapidKL station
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
          ? `${sLinks.length} mall terdekat${walkCnt > 0 ? ` (${walkCnt} jalan kaki)` : ""}`
          : "Tiada mall tersenarai";
      g.addEventListener("mousemove", (e) =>
        this.showTip(
          e,
          `<strong>Stesen ${s.name}</strong><br/><span style="opacity:0.75">${tipSub}</span>`
        )
      );
      g.addEventListener("mouseleave", () => this.tooltip.classList.add("hidden"));
      g.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onSelectStation(s.id);
      });

      (isSel ? this.gActive : this.gStations).appendChild(g);
    }
  }
}
