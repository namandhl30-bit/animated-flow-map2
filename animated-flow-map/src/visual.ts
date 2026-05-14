/*
 *  Animated Flow Map - Power BI Custom Visual
 *  ============================================
 *  Renders animated curved arc flows between origin and destination
 *  coordinates on an interactive Leaflet.js map.
 *
 *  Data Fields:
 *    - Origin Latitude      (required)
 *    - Origin Longitude     (required)
 *    - Destination Latitude (required)
 *    - Destination Longitude(required)
 *    - Flow Value           (optional - controls arc thickness & particle count)
 *    - Route Label          (optional - shown in tooltip)
 */

"use strict";

import powerbi from "powerbi-visuals-api";
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.IVisualHost;
import DataView = powerbi.DataView;
import DataViewTable = powerbi.DataViewTable;
import DataViewTableRow = powerbi.DataViewTableRow;
import EnumerateVisualObjectInstancesOptions = powerbi.EnumerateVisualObjectInstancesOptions;
import VisualObjectInstanceEnumeration = powerbi.VisualObjectInstanceEnumeration;

import "./../style/visual.less";

// ─── Types ────────────────────────────────────────────────────────────────────

interface FlowRecord {
    originLat: number;
    originLng: number;
    destLat: number;
    destLng: number;
    value: number;       // normalised 0–1
    rawValue: number;
    label: string;
}

interface Particle {
    flowIndex: number;
    progress: number;
    speed: number;
    opacity: number;
    size: number;
}

interface VisualSettings {
    mapStyle: "dark" | "light" | "satellite";
    flowColor: string;
    animationSpeed: "slow" | "medium" | "fast";
    showLabels: boolean;
}

// ─── Tile URL helper ─────────────────────────────────────────────────────────

function getTileUrl(style: string): string {
    switch (style) {
        case "light":
            return "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";
        case "satellite":
            return "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
        default:
            return "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";
    }
}

// ─── Main Visual Class ────────────────────────────────────────────────────────

export class AnimatedFlowMap implements IVisual {

    private host: IVisualHost;
    private rootEl: HTMLElement;
    private mapEl: HTMLElement;
    private canvas: HTMLCanvasElement;
    private placeholderEl: HTMLElement;

    private map: any;           // Leaflet map instance
    private L: any;             // Leaflet library
    private tileLayer: any;

    private flows: FlowRecord[] = [];
    private particles: Particle[] = [];
    private rafId: number = 0;

    private mapId: string;
    private settings: VisualSettings = {
        mapStyle: "dark",
        flowColor: "#63b3ed",
        animationSpeed: "medium",
        showLabels: true
    };

    // ── Constructor ────────────────────────────────────────────────────────────

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.rootEl = options.element;
        this.mapId = "afm-" + Math.random().toString(36).slice(2, 10);
        this.buildDOM();
        this.loadLeaflet();
    }

    // ── DOM Setup ──────────────────────────────────────────────────────────────

    private buildDOM(): void {
        this.rootEl.innerHTML = "";
        this.rootEl.className = "animatedFlowMap";
        this.rootEl.style.cssText =
            "position:relative;width:100%;height:100%;overflow:hidden;background:#0d1117;";

        // Map container
        this.mapEl = document.createElement("div");
        this.mapEl.id = this.mapId;
        this.mapEl.className = "map-container";
        this.mapEl.style.cssText =
            "position:absolute;top:0;left:0;width:100%;height:100%;z-index:1;";
        this.rootEl.appendChild(this.mapEl);

        // Canvas for animation
        this.canvas = document.createElement("canvas");
        this.canvas.className = "flow-canvas";
        this.canvas.style.cssText =
            "position:absolute;top:0;left:0;pointer-events:none;z-index:1000;";
        this.rootEl.appendChild(this.canvas);

        // Legend
        const legend = document.createElement("div");
        legend.className = "flow-legend";
        legend.innerHTML = `
            <div class="legend-title">&#127754; Flow Map</div>
            <div class="legend-item">
                <div class="legend-line"></div>
                <span>Flow Route</span>
            </div>
            <div class="legend-item">
                <div class="legend-dot" style="background:#63b3ed;box-shadow:0 0 6px #63b3ed;"></div>
                <span>Origin</span>
                <div class="legend-dot" style="background:#f6ad55;box-shadow:0 0 6px #f6ad55;margin-left:8px;"></div>
                <span>Destination</span>
            </div>`;
        this.rootEl.appendChild(legend);

        // Placeholder
        this.placeholderEl = document.createElement("div");
        this.placeholderEl.className = "flow-placeholder";
        this.placeholderEl.innerHTML = `
            <div class="placeholder-icon">&#127758;</div>
            <div class="placeholder-title">Animated Flow Map</div>
            <div class="placeholder-subtitle">
                Add the following fields to get started:<br>
                <strong>Origin Latitude &amp; Longitude</strong><br>
                <strong>Destination Latitude &amp; Longitude</strong>
            </div>`;
        this.rootEl.appendChild(this.placeholderEl);
    }

    // ── Leaflet Loading ────────────────────────────────────────────────────────

    private loadLeaflet(): void {
        // Inject Leaflet CSS
        if (!document.getElementById("leaflet-css")) {
            const link = document.createElement("link");
            link.id = "leaflet-css";
            link.rel = "stylesheet";
            link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
            document.head.appendChild(link);
        }

        // Use cached Leaflet if already loaded
        if ((window as any).L) {
            this.L = (window as any).L;
            this.initMap();
            return;
        }

        const script = document.createElement("script");
        script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
        script.onload = () => {
            this.L = (window as any).L;
            this.initMap();
        };
        document.head.appendChild(script);
    }

    // ── Map Initialisation ─────────────────────────────────────────────────────

    private initMap(): void {
        if (!this.L) return;
        try {
            this.map = this.L.map(this.mapEl, {
                center: [20, 10],
                zoom: 2,
                zoomControl: true,
                attributionControl: true,
                preferCanvas: true
            });

            this.tileLayer = this.L.tileLayer(
                getTileUrl(this.settings.mapStyle),
                { attribution: "© OpenStreetMap © CartoDB", subdomains: "abcd", maxZoom: 19 }
            ).addTo(this.map);

            this.map.on("move zoom resize", () => this.syncCanvas());
            this.syncCanvas();
            this.startAnimation();
        } catch (e) {
            console.error("AnimatedFlowMap: map init failed", e);
        }
    }

    // ── Canvas Sync ────────────────────────────────────────────────────────────

    private syncCanvas(): void {
        const r = this.mapEl.getBoundingClientRect();
        const w = r.width  || this.rootEl.clientWidth;
        const h = r.height || this.rootEl.clientHeight;
        this.canvas.width  = w;
        this.canvas.height = h;
        this.canvas.style.width  = w + "px";
        this.canvas.style.height = h + "px";
    }

    // ── Project lat/lng → canvas pixel ────────────────────────────────────────

    private project(lat: number, lng: number): { x: number; y: number } | null {
        if (!this.map || !this.L) return null;
        try {
            const p = this.map.latLngToContainerPoint(this.L.latLng(lat, lng));
            return { x: p.x, y: p.y };
        } catch { return null; }
    }

    // ── Particle System ────────────────────────────────────────────────────────

    private initParticles(): void {
        this.particles = [];
        const speedMap = { slow: 0.0015, medium: 0.003, fast: 0.006 };
        const baseSpeed = speedMap[this.settings.animationSpeed] ?? 0.003;

        this.flows.forEach((flow, i) => {
            const count = Math.max(2, Math.min(12, Math.round(flow.value * 8) + 2));
            for (let j = 0; j < count; j++) {
                this.particles.push({
                    flowIndex: i,
                    progress: Math.random(),
                    speed: baseSpeed + Math.random() * baseSpeed,
                    opacity: 0.55 + Math.random() * 0.45,
                    size: 2.5 + Math.random() * 3
                });
            }
        });
    }

    // ── Quadratic Bezier control point ────────────────────────────────────────

    private controlPoint(
        fx: number, fy: number,
        tx: number, ty: number
    ): { cx: number; cy: number } {
        const dx = tx - fx;
        const dy = ty - fy;
        return {
            cx: (fx + tx) / 2 - dy * 0.35,
            cy: (fy + ty) / 2 + dx * 0.35
        };
    }

    private bezier(
        t: number,
        fx: number, fy: number,
        cx: number, cy: number,
        tx: number, ty: number
    ): { x: number; y: number } {
        const mt = 1 - t;
        return {
            x: mt * mt * fx + 2 * mt * t * cx + t * t * tx,
            y: mt * mt * fy + 2 * mt * t * cy + t * t * ty
        };
    }

    // ── Animation Loop ─────────────────────────────────────────────────────────

    private startAnimation(): void {
        if (this.rafId) cancelAnimationFrame(this.rafId);
        this.initParticles();
        this.tick();
    }

    private tick = (): void => {
        const ctx = this.canvas.getContext("2d");
        if (!ctx) { this.rafId = requestAnimationFrame(this.tick); return; }

        const W = this.canvas.width;
        const H = this.canvas.height;
        ctx.clearRect(0, 0, W, H);

        if (this.flows.length > 0 && this.map) {
            // ── Draw static arcs ─────────────────────────────────────────────
            this.flows.forEach(flow => {
                const from = this.project(flow.originLat, flow.originLng);
                const to   = this.project(flow.destLat,   flow.destLng);
                if (!from || !to) return;

                const { cx, cy } = this.controlPoint(from.x, from.y, to.x, to.y);
                const thickness  = Math.max(0.8, flow.value * 3);

                ctx.beginPath();
                ctx.moveTo(from.x, from.y);
                ctx.quadraticCurveTo(cx, cy, to.x, to.y);
                ctx.strokeStyle = this.hexToRgba(this.settings.flowColor, 0.22);
                ctx.lineWidth   = thickness;
                ctx.stroke();

                // Origin dot
                this.drawGlowDot(ctx, from.x, from.y, 5, "#63b3ed");
                // Destination dot
                this.drawGlowDot(ctx, to.x, to.y, 5, "#f6ad55");
            });

            // ── Draw animated particles ──────────────────────────────────────
            this.particles.forEach(p => {
                p.progress += p.speed;
                if (p.progress > 1) p.progress = 0;

                const flow = this.flows[p.flowIndex];
                if (!flow) return;

                const from = this.project(flow.originLat, flow.originLng);
                const to   = this.project(flow.destLat,   flow.destLng);
                if (!from || !to) return;

                const { cx, cy } = this.controlPoint(from.x, from.y, to.x, to.y);
                const pos = this.bezier(p.progress, from.x, from.y, cx, cy, to.x, to.y);

                const alpha = Math.sin(p.progress * Math.PI) * p.opacity;

                ctx.beginPath();
                ctx.arc(pos.x, pos.y, p.size, 0, Math.PI * 2);
                ctx.fillStyle    = this.hexToRgba("#90cdf4", alpha);
                ctx.shadowColor  = "#90cdf4";
                ctx.shadowBlur   = 10;
                ctx.fill();
                ctx.shadowBlur   = 0;
            });
        }

        this.rafId = requestAnimationFrame(this.tick);
    };

    // ── Helpers ────────────────────────────────────────────────────────────────

    private drawGlowDot(
        ctx: CanvasRenderingContext2D,
        x: number, y: number,
        r: number, color: string
    ): void {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle   = color;
        ctx.shadowColor = color;
        ctx.shadowBlur  = 14;
        ctx.fill();
        ctx.shadowBlur  = 0;
    }

    private hexToRgba(hex: string, alpha: number): string {
        const h = hex.replace("#", "");
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        return `rgba(${r},${g},${b},${alpha})`;
    }

    // ── Data Extraction ────────────────────────────────────────────────────────

    private extractFlows(dataView: DataView): FlowRecord[] {
        const flows: FlowRecord[] = [];
        if (!dataView?.table) return flows;

        const { columns, rows } = dataView.table;
        if (!columns || !rows || rows.length === 0) return flows;

        // Map column indices by role
        let oLatI = -1, oLngI = -1, dLatI = -1, dLngI = -1, valI = -1, lblI = -1;

        columns.forEach((col, i) => {
            const roles = col.roles ?? {};
            if (roles["originLatitude"])       oLatI = i;
            if (roles["originLongitude"])      oLngI = i;
            if (roles["destinationLatitude"])  dLatI = i;
            if (roles["destinationLongitude"]) dLngI = i;
            if (roles["flowValue"])            valI  = i;
            if (roles["routeLabel"])           lblI  = i;
        });

        // Fallback: match by display name
        if (oLatI === -1) {
            columns.forEach((col, i) => {
                const n = (col.displayName ?? "").toLowerCase().replace(/[\s_\-]/g, "");
                if (/originlat|olat|startlat|fromlat|lat1/.test(n))   oLatI = i;
                if (/originlon|olon|startlon|fromlon|lng1|long1/.test(n)) oLngI = i;
                if (/destlat|dstlat|endlat|tolat|lat2/.test(n))       dLatI = i;
                if (/destlon|dstlon|endlon|tolon|lng2|long2/.test(n)) dLngI = i;
                if (/value|volume|weight|count|flow/.test(n))          valI  = i;
                if (/label|name|route|title/.test(n))                  lblI  = i;
            });
        }

        // Last resort: positional (col 0–3 = oLat, oLng, dLat, dLng)
        if (oLatI === -1 && columns.length >= 4) {
            oLatI = 0; oLngI = 1; dLatI = 2; dLngI = 3;
            if (columns.length >= 5) valI = 4;
            if (columns.length >= 6) lblI = 5;
        }

        if (oLatI < 0 || oLngI < 0 || dLatI < 0 || dLngI < 0) return flows;

        // Normalise values
        let maxVal = 1;
        if (valI >= 0) {
            rows.forEach(row => {
                const v = Number(row[valI]);
                if (!isNaN(v) && v > maxVal) maxVal = v;
            });
        }

        rows.forEach((row: DataViewTableRow) => {
            const oLat = Number(row[oLatI]);
            const oLng = Number(row[oLngI]);
            const dLat = Number(row[dLatI]);
            const dLng = Number(row[dLngI]);

            if ([oLat, oLng, dLat, dLng].some(isNaN)) return;
            if (oLat < -90 || oLat > 90 || dLat < -90 || dLat > 90)    return;
            if (oLng < -180 || oLng > 180 || dLng < -180 || dLng > 180) return;

            const rawValue = valI >= 0 ? (Number(row[valI]) || 1) : 1;
            flows.push({
                originLat: oLat, originLng: oLng,
                destLat:   dLat, destLng:   dLng,
                value:     rawValue / maxVal,
                rawValue,
                label: lblI >= 0 ? String(row[lblI] ?? "") : ""
            });
        });

        return flows;
    }

    // ── Fit map to data ────────────────────────────────────────────────────────

    private fitBounds(): void {
        if (!this.flows.length || !this.map || !this.L) return;
        try {
            const lats = this.flows.flatMap(f => [f.originLat, f.destLat]);
            const lngs = this.flows.flatMap(f => [f.originLng, f.destLng]);
            const bounds = this.L.latLngBounds(
                [Math.min(...lats), Math.min(...lngs)],
                [Math.max(...lats), Math.max(...lngs)]
            );
            this.map.fitBounds(bounds, { padding: [50, 50] });
        } catch { /* ignore */ }
    }

    // ── IVisual: update ────────────────────────────────────────────────────────

    public update(options: VisualUpdateOptions): void {
        // Parse format-pane settings
        this.parseSettings(options.dataViews?.[0]);

        // Extract flows from data
        this.flows = options.dataViews?.[0]
            ? this.extractFlows(options.dataViews[0])
            : [];

        // Show/hide placeholder
        this.placeholderEl.style.display = this.flows.length ? "none" : "block";

        // Update map tile style
        if (this.map && this.tileLayer) {
            const newUrl = getTileUrl(this.settings.mapStyle);
            this.tileLayer.setUrl(newUrl);
        }

        setTimeout(() => {
            if (this.map) {
                this.map.invalidateSize();
                this.syncCanvas();
                if (this.flows.length) this.fitBounds();
            }
        }, 100);

        this.initParticles();
    }

    // ── Settings Parsing ───────────────────────────────────────────────────────

    private parseSettings(dataView?: DataView): void {
        if (!dataView?.metadata?.objects) return;
        const objs = dataView.metadata.objects;

        const mapStyle = objs?.mapSettings?.mapStyle as string;
        if (mapStyle) this.settings.mapStyle = mapStyle as any;

        const flowColor = (objs?.flowSettings?.flowColor as any)?.solid?.color;
        if (flowColor) this.settings.flowColor = flowColor;

        const animSpeed = objs?.flowSettings?.animationSpeed as string;
        if (animSpeed) this.settings.animationSpeed = animSpeed as any;

        const showLabels = objs?.flowSettings?.showLabels as boolean;
        if (showLabels !== undefined) this.settings.showLabels = showLabels;
    }

    // ── IVisual: enumerateObjectInstances ──────────────────────────────────────

    public enumerateObjectInstances(
        options: EnumerateVisualObjectInstancesOptions
    ): VisualObjectInstanceEnumeration {
        const { objectName } = options;

        if (objectName === "mapSettings") {
            return [{
                objectName,
                properties: { mapStyle: this.settings.mapStyle },
                selector: null
            }];
        }
        if (objectName === "flowSettings") {
            return [{
                objectName,
                properties: {
                    flowColor:      { solid: { color: this.settings.flowColor } },
                    animationSpeed: this.settings.animationSpeed,
                    showLabels:     this.settings.showLabels
                },
                selector: null
            }];
        }
        return [];
    }

    // ── IVisual: destroy ───────────────────────────────────────────────────────

    public destroy(): void {
        if (this.rafId) cancelAnimationFrame(this.rafId);
        if (this.map) { try { this.map.remove(); } catch { /* ignore */ } }
    }
}
