/*
 *  Animated Flow Map - Power BI Custom Visual (Mapbox)
 *  All features: animated arrows, legend colors, origin shapes,
 *  tooltips, format pane, legend category colors
 */

"use strict";

import powerbi from "powerbi-visuals-api";
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.IVisualHost;
import DataView = powerbi.DataView;
import DataViewTableRow = powerbi.DataViewTableRow;
import EnumerateVisualObjectInstancesOptions = powerbi.EnumerateVisualObjectInstancesOptions;
import VisualObjectInstanceEnumeration = powerbi.VisualObjectInstanceEnumeration;
import mapboxgl from "mapbox-gl";
import "./../style/visual.less";
import "./../style/mapbox-gl.css";

// ─── Types ────────────────────────────────────────────────────────────────────

interface FlowRecord {
    originLat: number;
    originLng: number;
    destLat: number;
    destLng: number;
    value: number;
    rawValue: number;
    label: string;
    legendCategory: string;
    originName: string;
    destName: string;
}

interface Particle {
    flowIndex: number;
    progress: number;
    speed: number;
    opacity: number;
    size: number;
}

interface VisualSettings {
    mapStyle: "light" | "dark" | "satellite" | "streets";
    flowColor: string;
    animationSpeed: "slow" | "medium" | "fast";
    animate: boolean;
    particleColor: string;
    originShape: "circle" | "triangle" | "warehouse";
    originSize: number;
    originColor: string;
    bubbleSize: number;
    destColor: string;
    showLabels: boolean;
    lineStyle: "straight" | "arc";
    lineOpacity: number;
    minLineWidth: number;
    maxLineWidth: number;
    showOrigin: boolean;
    showDest: boolean;
}

// ─── Palette ──────────────────────────────────────────────────────────────────

const LABEL_PALETTE = [
    "#e74c3c", "#3498db", "#2ecc71", "#f39c12", "#9b59b6",
    "#1abc9c", "#e67e22", "#e91e63", "#00bcd4", "#8bc34a",
    "#ff5722", "#607d8b", "#795548", "#673ab7", "#009688",
    "#E60049", "#0BB4C4", "#50E991", "#FFA300", "#DC0AB4"
];

const MAPBOX_TOKEN = "pk.eyJ1IjoiZHVwYXRpbCIsImEiOiJjbWptcXlmc2kwMnVrM2RzY3pnMmFnbDFxIn0.Cuh5IXekoWcVjgeVCVkEiA";

function getMapboxStyle(style: string): string {
    switch (style) {
        case "dark":      return "mapbox://styles/mapbox/dark-v11";
        case "satellite": return "mapbox://styles/mapbox/satellite-streets-v12";
        case "streets":   return "mapbox://styles/mapbox/streets-v12";
        default:          return "mapbox://styles/mapbox/light-v11";
    }
}

// ─── Main Visual ──────────────────────────────────────────────────────────────

export class AnimatedFlowMap implements IVisual {

    private host: IVisualHost;
    private rootEl: HTMLElement;
    private mapEl: HTMLElement;
    private canvas: HTMLCanvasElement;
    private legendEl: HTMLElement;
    private tooltipEl: HTMLElement;
    private placeholderEl: HTMLElement;

    private map: mapboxgl.Map;
    private mapLoaded: boolean = false;
    private currentStyle: string = "";

    private flows: FlowRecord[] = [];
    private particles: Particle[] = [];

    private categoryIndexMap: Map<string, number> = new Map();
    private nextCategoryIndex: number = 0;
    private visibleCategories: string[] = [];
    private labelColorMap: Map<string, string> = new Map();
    private categoryColorOverrides: Map<string, string> = new Map();

    private rafId: number = 0;
    private animationStarted: boolean = false;

    private settings: VisualSettings = {
        mapStyle: "light",
        flowColor: "#63b3ed",
        animationSpeed: "medium",
        animate: true,
        particleColor: "#90cdf4",
        originShape: "circle",
        originSize: 5,
        originColor: "#63b3ed",
        bubbleSize: 4,
        destColor: "#f6ad55",
        showLabels: true,
        lineStyle: "straight",
        lineOpacity: 90,
        minLineWidth: 1,
        maxLineWidth: 4,
        showOrigin: true,
        showDest: true
    };

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.rootEl = options.element;
        this.buildDOM();
        this.initMap();
    }

    // ── DOM ───────────────────────────────────────────────────────────────────

    private buildDOM(): void {
        while (this.rootEl.firstChild) { this.rootEl.removeChild(this.rootEl.firstChild); }
        this.rootEl.className = "animatedFlowMap";
        this.rootEl.style.cssText = "position:relative;width:100%;height:100%;overflow:hidden;";

        this.mapEl = document.createElement("div");
        this.mapEl.style.cssText = "position:absolute;top:0;left:0;width:100%;height:100%;z-index:1;";
        this.rootEl.appendChild(this.mapEl);

        this.canvas = document.createElement("canvas");
        this.canvas.style.cssText = "position:absolute;top:0;left:0;pointer-events:none;z-index:1000;";
        this.rootEl.appendChild(this.canvas);

        this.legendEl = document.createElement("div");
        this.legendEl.className = "flow-legend";
        this.rootEl.appendChild(this.legendEl);

        this.tooltipEl = document.createElement("div");
        this.tooltipEl.style.cssText = [
            "position:absolute","z-index:5000",
            "background:rgba(13,17,23,0.92)","color:#e6edf3",
            "padding:7px 11px","border-radius:6px",
            "font-family:Segoe UI,sans-serif","font-size:12px",
            "pointer-events:none","display:none",
            "border:1px solid rgba(99,179,237,0.35)",
            "max-width:220px","line-height:1.6"
        ].join(";");
        this.rootEl.appendChild(this.tooltipEl);

        this.placeholderEl = document.createElement("div");
        this.placeholderEl.className = "flow-placeholder";
        this.rootEl.appendChild(this.placeholderEl);
        const icon = document.createElement("div"); icon.className = "placeholder-icon"; icon.textContent = "🌍";
        const title = document.createElement("div"); title.className = "placeholder-title"; title.textContent = "Animated Flow Map";
        const sub = document.createElement("div"); sub.className = "placeholder-subtitle";
        sub.textContent = "Add Origin Latitude, Origin Longitude, Destination Latitude and Destination Longitude to get started.";
        this.placeholderEl.appendChild(icon);
        this.placeholderEl.appendChild(title);
        this.placeholderEl.appendChild(sub);
    }

    // ── Map ───────────────────────────────────────────────────────────────────

    private initMap(): void {
        (mapboxgl as any).accessToken = MAPBOX_TOKEN;
        const style = getMapboxStyle(this.settings.mapStyle);
        this.currentStyle = style;

        this.map = new mapboxgl.Map({
            container: this.mapEl,
            style,
            center: [0, 20],
            zoom: 1.5,
            attributionControl: false
        });

        this.map.addControl(new mapboxgl.NavigationControl({ showCompass: false }));

        this.map.on("load", () => {
            this.mapLoaded = true;
            this.syncCanvas();
            if (!this.animationStarted) {
                this.animationStarted = true;
                this.startAnimation();
            }
        });

        this.map.on("move",   () => this.syncCanvas());
        this.map.on("zoom",   () => this.syncCanvas());
        this.map.on("resize", () => this.syncCanvas());
        this.mapEl.addEventListener("mousemove",  (e) => this.onMouseMove(e));
        this.mapEl.addEventListener("mouseleave", ()  => this.hideTooltip());
    }

    private syncCanvas(): void {
        const r = this.mapEl.getBoundingClientRect();
        const w = r.width  || this.rootEl.clientWidth;
        const h = r.height || this.rootEl.clientHeight;
        this.canvas.width = w; this.canvas.height = h;
        this.canvas.style.width = w + "px"; this.canvas.style.height = h + "px";
    }

    private project(lat: number, lng: number): { x: number; y: number } | null {
        if (!this.map || !this.mapLoaded) return null;
        try {
            const p = this.map.project([lng, lat]);
            return { x: p.x, y: p.y };
        } catch { return null; }
    }

    // ── Tooltip ───────────────────────────────────────────────────────────────

    private onMouseMove(e: MouseEvent): void {
        if (!this.settings.showLabels) { this.hideTooltip(); return; }
        const rect = this.mapEl.getBoundingClientRect();
        const mx = e.clientX - rect.left, my = e.clientY - rect.top;

        for (let i = 0; i < this.flows.length; i++) {
            const flow = this.flows[i];
            const from = this.project(flow.originLat, flow.originLng);
            const to   = this.project(flow.destLat,   flow.destLng);
            if (!from || !to) continue;
            const { cx, cy } = this.controlPoint(from.x, from.y, to.x, to.y);
            for (let t = 0; t <= 1; t += 0.05) {
                const pt = this.bezier(t, from.x, from.y, cx, cy, to.x, to.y);
                if (Math.hypot(pt.x - mx, pt.y - my) < 7) {
                    const lines: string[] = [];
                    if (flow.legendCategory) lines.push("<strong>" + flow.legendCategory + "</strong>");
                    if (flow.label)          lines.push(flow.label);
                    if (flow.originName)     lines.push("From: " + flow.originName);
                    if (flow.destName)       lines.push("To: " + flow.destName);
                    if (flow.rawValue !== 1) lines.push("Vol: " + flow.rawValue);
                    if (lines.length > 0)   { this.showTooltip(mx, my, lines.join("<br>")); return; }
                }
            }
        }
        this.hideTooltip();
    }

    private showTooltip(x: number, y: number, html: string): void {
        this.tooltipEl.innerHTML = html; // eslint-disable-line powerbi-visuals/no-inner-outer-html
        this.tooltipEl.style.display = "block";
        const tw = this.tooltipEl.offsetWidth || 180, th = this.tooltipEl.offsetHeight || 60;
        let tx = x + 14, ty = y - 10;
        if (tx + tw > this.canvas.width)  tx = x - tw - 14;
        if (ty + th > this.canvas.height) ty = this.canvas.height - th - 4;
        if (ty < 0) ty = 4;
        this.tooltipEl.style.left = tx + "px";
        this.tooltipEl.style.top  = ty + "px";
    }

    private hideTooltip(): void { this.tooltipEl.style.display = "none"; }

    // ── Legend ────────────────────────────────────────────────────────────────

    private updateLegend(): void {
        while (this.legendEl.firstChild) { this.legendEl.removeChild(this.legendEl.firstChild); }
        const title = document.createElement("div"); title.className = "legend-title"; title.textContent = "Flow Map";
        this.legendEl.appendChild(title);

        if (this.labelColorMap.size > 0) {
            this.visibleCategories.forEach(label => {
                const color = this.categoryColorOverrides.get(label) ?? this.labelColorMap.get(label) ?? "#cccccc";
                const item = document.createElement("div"); item.className = "legend-item";
                const dot  = document.createElement("div"); dot.className = "legend-dot";
                dot.style.cssText = "background:" + color + ";border:1.5px solid #000;";
                const span = document.createElement("span"); span.textContent = label;
                item.appendChild(dot); item.appendChild(span);
                this.legendEl.appendChild(item);
            });
        } else {
            const routeItem = document.createElement("div"); routeItem.className = "legend-item";
            const line = document.createElement("div"); line.className = "legend-line";
            const routeSpan = document.createElement("span"); routeSpan.textContent = "Flow Route";
            routeItem.appendChild(line); routeItem.appendChild(routeSpan);
            this.legendEl.appendChild(routeItem);

            const dotItem = document.createElement("div"); dotItem.className = "legend-item";
            const oDot = document.createElement("div"); oDot.className = "legend-dot";
            oDot.style.cssText = "background:" + this.settings.originColor + ";border:1.5px solid #000;";
            const oSpan = document.createElement("span"); oSpan.textContent = "Origin";
            const dDot = document.createElement("div"); dDot.className = "legend-dot";
            dDot.style.cssText = "background:" + this.settings.destColor + ";border:1.5px solid #000;margin-left:8px;";
            const dSpan = document.createElement("span"); dSpan.textContent = "Destination";
            dotItem.appendChild(oDot); dotItem.appendChild(oSpan);
            dotItem.appendChild(dDot); dotItem.appendChild(dSpan);
            this.legendEl.appendChild(dotItem);
        }
    }

    // ── Particles ─────────────────────────────────────────────────────────────

    private initParticles(): void {
        this.particles = [];
        const speedMap: any = { slow: 0.0015, medium: 0.003, fast: 0.006 };
        const baseSpeed = speedMap[this.settings.animationSpeed] ?? 0.003;
        this.flows.forEach((flow, i) => {
            const count = Math.max(1, Math.min(6, Math.round(flow.value * 4) + 1));
            for (let j = 0; j < count; j++) {
                this.particles.push({
                    flowIndex: i,
                    progress: (window.crypto.getRandomValues(new Uint32Array(1))[0] / 0xFFFFFFFF),
                    speed: baseSpeed + (window.crypto.getRandomValues(new Uint32Array(1))[0] / 0xFFFFFFFF) * baseSpeed,
                    opacity: 0.6 + (window.crypto.getRandomValues(new Uint32Array(1))[0] / 0xFFFFFFFF) * 0.4,
                    size: 1.5 + (window.crypto.getRandomValues(new Uint32Array(1))[0] / 0xFFFFFFFF) * 1.5
                });
            }
        });
    }

    // ── Bezier ────────────────────────────────────────────────────────────────

    private controlPoint(fx: number, fy: number, tx: number, ty: number): { cx: number; cy: number } {
        const mx = (fx + tx) / 2;
        const my = (fy + ty) / 2;
        if (this.settings.lineStyle === "arc") {
            const dist = Math.sqrt(Math.pow(tx - fx, 2) + Math.pow(ty - fy, 2));
            const arcHeight = 0.4;
            return { cx: mx, cy: my + dist * arcHeight };
        }
        return { cx: mx, cy: my };
    }

    private bezier(t: number, fx: number, fy: number, cx: number, cy: number, tx: number, ty: number): { x: number; y: number } {
        const mt = 1 - t;
        return { x: mt*mt*fx + 2*mt*t*cx + t*t*tx, y: mt*mt*fy + 2*mt*t*cy + t*t*ty };
    }

    // ── Colors ────────────────────────────────────────────────────────────────

    private getArcColor(flow: FlowRecord): string {
        if (this.labelColorMap.size > 0 && flow.legendCategory)
            return this.categoryColorOverrides.get(flow.legendCategory) ?? this.labelColorMap.get(flow.legendCategory) ?? this.settings.flowColor;
        return this.settings.flowColor;
    }

    private getParticleColor(flow: FlowRecord): string {
        if (this.labelColorMap.size > 0 && flow.legendCategory)
            return this.categoryColorOverrides.get(flow.legendCategory) ?? this.labelColorMap.get(flow.legendCategory) ?? this.settings.particleColor;
        return this.settings.particleColor;
    }

    // ── Animation ─────────────────────────────────────────────────────────────

    private startAnimation(): void {
        if (this.rafId) cancelAnimationFrame(this.rafId);
        this.initParticles();
        this.tick();
    }

    private tick = (): void => {
        const ctx = this.canvas.getContext("2d");
        if (!ctx) { this.rafId = requestAnimationFrame(this.tick); return; }
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

        if (this.flows.length > 0 && this.mapLoaded) {
            const lineOpacity = (this.settings.lineOpacity ?? 70) / 100;

            // Arcs
            this.flows.forEach(flow => {
                const from = this.project(flow.originLat, flow.originLng);
                const to   = this.project(flow.destLat,   flow.destLng);
                if (!from || !to) return;
                const { cx, cy } = this.controlPoint(from.x, from.y, to.x, to.y);
                ctx.beginPath();
                ctx.moveTo(from.x, from.y);
                ctx.quadraticCurveTo(cx, cy, to.x, to.y);
                ctx.strokeStyle = this.hexToRgba(this.getArcColor(flow), lineOpacity);
                ctx.lineJoin = 'round';
                ctx.lineCap  = 'round';
                const minW = this.settings.minLineWidth ?? 1;
                const maxW = this.settings.maxLineWidth ?? 4;
                ctx.lineWidth = minW + flow.value * (maxW - minW);
                ctx.shadowBlur  = 0;
                ctx.stroke();
            });

            // Arrows
            if (this.settings.animate) {
                this.particles.forEach(p => {
                    p.progress += p.speed;
                    if (p.progress > 1) p.progress = 0;
                    const flow = this.flows[p.flowIndex];
                    if (!flow) return;
                    const from = this.project(flow.originLat, flow.originLng);
                    const to   = this.project(flow.destLat,   flow.destLng);
                    if (!from || !to) return;
                    const { cx, cy } = this.controlPoint(from.x, from.y, to.x, to.y);
                    const pos  = this.bezier(p.progress,                     from.x, from.y, cx, cy, to.x, to.y);
                    const pos2 = this.bezier(Math.min(p.progress+0.01, 1),   from.x, from.y, cx, cy, to.x, to.y);
                    const angle = Math.atan2(pos2.y - pos.y, pos2.x - pos.x);
                    const alpha = Math.sin(p.progress * Math.PI) * p.opacity;
                    const as = p.size * 2.5;
                    ctx.save();
                    ctx.translate(pos.x, pos.y);
                    ctx.rotate(angle);
                    ctx.beginPath();
                    ctx.moveTo(as, 0); ctx.lineTo(-as, as*0.6); ctx.lineTo(-as*0.4, 0); ctx.lineTo(-as, -as*0.6);
                    ctx.closePath();
                    ctx.fillStyle  = this.hexToRgba(this.getParticleColor(flow), alpha);
                    ctx.shadowBlur = 0;
                    ctx.fill();
                    ctx.restore();
                });
            }

            // Markers on top
            this.flows.forEach(flow => {
                const from = this.project(flow.originLat, flow.originLng);
                const to   = this.project(flow.destLat,   flow.destLng);
                if (!from || !to) return;
                if (this.settings.showOrigin) this.drawOriginMarker(ctx, from.x, from.y, this.settings.originSize, this.settings.originColor);
                if (this.settings.showDest)   this.drawCircle(ctx, to.x, to.y, this.settings.bubbleSize, this.settings.destColor);
            });
        }

        this.rafId = requestAnimationFrame(this.tick);
    };

    // ── Markers ───────────────────────────────────────────────────────────────

    private drawOriginMarker(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
        switch (this.settings.originShape) {
            case "triangle":  this.drawTriangle(ctx, x, y, r, color);  break;
            case "warehouse": this.drawWarehouse(ctx, x, y, r, color); break;
            default:          this.drawCircle(ctx, x, y, r, color);
        }
    }

    private drawCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
        ctx.shadowBlur = 0;
        ctx.beginPath(); ctx.arc(x, y, r+1, 0, Math.PI*2); ctx.fillStyle = "#fff"; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, r,   0, Math.PI*2); ctx.fillStyle = color;  ctx.fill();
    }

    private drawTriangle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
        const h = r*2; ctx.shadowBlur = 0;
        ctx.beginPath(); ctx.moveTo(x, y-h-1); ctx.lineTo(x+r+1, y+r+1); ctx.lineTo(x-r-1, y+r+1); ctx.closePath(); ctx.fillStyle = "#fff"; ctx.fill();
        ctx.beginPath(); ctx.moveTo(x, y-h);   ctx.lineTo(x+r,   y+r);   ctx.lineTo(x-r,   y+r);   ctx.closePath(); ctx.fillStyle = color; ctx.fill();
    }

    private drawWarehouse(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
        const s = r*2; ctx.shadowBlur = 0;
        ctx.fillStyle = "#fff"; ctx.fillRect(x-r-1, y-r-1, s+2, s+2);
        ctx.fillStyle = color;  ctx.fillRect(x-r,   y-r,   s,   s);
        ctx.beginPath(); ctx.arc(x, y, r*0.3, 0, Math.PI*2); ctx.fillStyle = "#fff"; ctx.fill();
    }

    private hexToRgba(hex: string, alpha: number): string {
        const h = (hex || "#000000").replace("#", "");
        return "rgba(" + (parseInt(h.slice(0,2),16)||0) + "," + (parseInt(h.slice(2,4),16)||0) + "," + (parseInt(h.slice(4,6),16)||0) + "," + alpha + ")";
    }

    // ── Data ──────────────────────────────────────────────────────────────────

    private extractFlows(dataView: DataView): FlowRecord[] {
        const flows: FlowRecord[] = [];
        if (!dataView?.table) return flows;
        const { columns, rows } = dataView.table;
        if (!columns || !rows || rows.length === 0) return flows;

        let oLatI=-1, oLngI=-1, dLatI=-1, dLngI=-1, valI=-1, lblI=-1, catI=-1, oCityI=-1, dCityI=-1;
        columns.forEach((col, i) => {
            const r = col.roles ?? {};
            if (r["originLatitude"])       oLatI  = i;
            if (r["originLongitude"])      oLngI  = i;
            if (r["destinationLatitude"])  dLatI  = i;
            if (r["destinationLongitude"]) dLngI  = i;
            if (r["flowValue"])            valI   = i;
            if (r["routeLabel"])           lblI   = i;
            if (r["legendCategory"])       catI   = i;
            if (r["originCity"])           oCityI = i;
            if (r["destCity"])             dCityI = i;
        });

        if (oLatI === -1) {
            columns.forEach((col, i) => {
                const n = (col.displayName ?? "").toLowerCase().replace(/[\s_\-]/g, "");
                if (/originlat|olat|sourcelat|lat1/.test(n))       oLatI  = i;
                if (/originlon|olon|sourcelon|lng1|long1/.test(n)) oLngI  = i;
                if (/destlat|dstlat|tolat|customerlat|lat2/.test(n))  dLatI  = i;
                if (/destlon|dstlon|tolon|customerlon|lng2/.test(n))   dLngI  = i;
                if (/value|volume|weight|count|flow/.test(n))      valI   = i;
                if (/label|name|route|title/.test(n))               lblI   = i;
            });
        }

        if (oLatI === -1 && columns.length >= 4) { oLatI=0; oLngI=1; dLatI=2; dLngI=3; if (columns.length>=5) valI=4; if (columns.length>=6) lblI=5; }
        if (oLatI<0||oLngI<0||dLatI<0||dLngI<0) return flows;

        let maxVal = 1;
        if (valI >= 0) rows.forEach(row => { const v = Number(row[valI]); if (!isNaN(v) && v > maxVal) maxVal = v; });

        rows.forEach((row: DataViewTableRow) => {
            const oLat=Number(row[oLatI]), oLng=Number(row[oLngI]), dLat=Number(row[dLatI]), dLng=Number(row[dLngI]);
            if ([oLat,oLng,dLat,dLng].some(isNaN)) return;
            if (oLat<-90||oLat>90||dLat<-90||dLat>90) return;
            if (oLng<-180||oLng>180||dLng<-180||dLng>180) return;
            const rawValue = valI>=0 ? (Number(row[valI])||1) : 1;
            flows.push({
                originLat:oLat, originLng:oLng, destLat:dLat, destLng:dLng,
                value:rawValue/maxVal, rawValue,
                label:          lblI  >=0 ? String(row[lblI]  ??"") : "",
                legendCategory: catI  >=0 ? String(row[catI]  ??"") : "",
                originName:     oCityI>=0 ? String(row[oCityI]??"") : "",
                destName:       dCityI>=0 ? String(row[dCityI]??"") : ""
            });
        });
        return flows;
    }

    private fitBounds(): void {
        if (!this.flows.length || !this.map) return;
        try {
            const lats = this.flows.flatMap(f => [f.originLat, f.destLat]);
            const lngs = this.flows.flatMap(f => [f.originLng, f.destLng]);
            this.map.fitBounds(
                [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
                { padding: 50, duration: 500 }
            );
        } catch { /* ignore */ }
    }

    // ── Update ────────────────────────────────────────────────────────────────

    public update(options: VisualUpdateOptions): void {
        this.parseSettings(options.dataViews?.[0]);
        this.flows = options.dataViews?.[0] ? this.extractFlows(options.dataViews[0]) : [];

        const catsInView = Array.from(new Set(this.flows.map(f => f.legendCategory).filter(l => l !== "")));
        catsInView.forEach(cat => {
            if (!this.categoryIndexMap.has(cat) && this.nextCategoryIndex < 20)
                this.categoryIndexMap.set(cat, this.nextCategoryIndex++);
        });
        this.labelColorMap = new Map();
        this.visibleCategories = [];
        catsInView.forEach(cat => {
            const idx = this.categoryIndexMap.get(cat) ?? 0;
            this.labelColorMap.set(cat, LABEL_PALETTE[idx % LABEL_PALETTE.length]);
            this.visibleCategories.push(cat);
        });

        this.categoryColorOverrides = new Map();
        const legendObjs = options.dataViews?.[0]?.metadata?.objects?.legendColors;
        if (legendObjs) {
            this.categoryIndexMap.forEach((idx, cat) => {
                const colorObj = (legendObjs as any)["cat" + idx];
                if (colorObj?.solid?.color) this.categoryColorOverrides.set(cat, colorObj.solid.color);
            });
        }

        this.updateLegend();
        this.placeholderEl.style.display = this.flows.length ? "none" : "block";

        // Update map style if changed
        const newStyle = getMapboxStyle(this.settings.mapStyle);
        if (this.map && this.mapLoaded && newStyle !== this.currentStyle) {
            this.currentStyle = newStyle;
            try { this.map.setStyle(newStyle); } catch { /* ignore */ }
        }

        setTimeout(() => {
            if (this.map) {
                this.map.resize();
                this.syncCanvas();
                if (this.flows.length) this.fitBounds();
            }
        }, 100);

        this.initParticles();

        if (!this.animationStarted && this.mapLoaded) {
            this.animationStarted = true;
            this.startAnimation();
        }
    }

    // ── Settings ──────────────────────────────────────────────────────────────

    private parseSettings(dataView?: DataView): void {
        if (!dataView?.metadata?.objects) return;
        const objs = dataView.metadata.objects;

        const mapStyle = objs?.mapSettings?.mapStyle as string;
        if (mapStyle) this.settings.mapStyle = mapStyle as any;

        const flowColor = (objs?.flowSettings?.flowColor as any)?.solid?.color;
        if (flowColor) this.settings.flowColor = flowColor;

        const animSpeed = objs?.flowSettings?.animationSpeed as string;
        if (animSpeed) this.settings.animationSpeed = animSpeed as any;

        const animate = objs?.flowSettings?.animate as boolean;
        if (animate !== undefined) this.settings.animate = animate;

        const particleColor = (objs?.flowSettings?.particleColor as any)?.solid?.color;
        if (particleColor) this.settings.particleColor = particleColor;

        const originShape = objs?.flowSettings?.originShape as string;
        if (originShape) this.settings.originShape = originShape as any;

        const originSize = objs?.flowSettings?.originSize;
        if (originSize !== undefined && originSize !== null) { const n = Number(originSize); if (!isNaN(n)) this.settings.originSize = Math.max(1, Math.min(30, n)); }

        const originColor = (objs?.flowSettings?.originColor as any)?.solid?.color;
        if (originColor) this.settings.originColor = originColor;

        const bubbleSize = objs?.flowSettings?.bubbleSize;
        if (bubbleSize !== undefined && bubbleSize !== null) { const n = Number(bubbleSize); if (!isNaN(n)) this.settings.bubbleSize = Math.max(1, Math.min(30, n)); }

        const destColor = (objs?.flowSettings?.destColor as any)?.solid?.color;
        if (destColor) this.settings.destColor = destColor;

        const showLabels = objs?.flowSettings?.showLabels as boolean;
        if (showLabels !== undefined) this.settings.showLabels = showLabels;

        const lineStyle = objs?.flowSettings?.lineStyle as string;
        if (lineStyle) this.settings.lineStyle = lineStyle as any;

        const lineOpacity = objs?.flowSettings?.lineOpacity as number;
        if (lineOpacity !== undefined && !isNaN(Number(lineOpacity))) this.settings.lineOpacity = Math.max(1, Math.min(100, Number(lineOpacity)));

        const minLineWidth = objs?.flowSettings?.minLineWidth as number;
        if (minLineWidth !== undefined && !isNaN(Number(minLineWidth))) this.settings.minLineWidth = Math.max(0.5, Math.min(20, Number(minLineWidth)));

        const maxLineWidth = objs?.flowSettings?.maxLineWidth as number;
        if (maxLineWidth !== undefined && !isNaN(Number(maxLineWidth))) this.settings.maxLineWidth = Math.max(0.5, Math.min(20, Number(maxLineWidth)));

        const showOrigin = objs?.flowSettings?.showOrigin as boolean;
        if (showOrigin !== undefined) this.settings.showOrigin = showOrigin;

        const showDest = objs?.flowSettings?.showDest as boolean;
        if (showDest !== undefined) this.settings.showDest = showDest;
    }

    public enumerateObjectInstances(options: EnumerateVisualObjectInstancesOptions): VisualObjectInstanceEnumeration {
        const { objectName } = options;

        if (objectName === "mapSettings") {
            return [{ objectName, properties: { mapStyle: this.settings.mapStyle }, selector: null }];
        }

        if (objectName === "flowSettings") {
            return [{
                objectName,
                properties: {
                    flowColor:      { solid: { color: this.settings.flowColor } },
                    animationSpeed: this.settings.animationSpeed,
                    animate:        this.settings.animate,
                    particleColor:  { solid: { color: this.settings.particleColor } },
                    lineStyle:      this.settings.lineStyle,
                    lineOpacity:    this.settings.lineOpacity,
                    minLineWidth:   this.settings.minLineWidth,
                    maxLineWidth:   this.settings.maxLineWidth,
                    originShape:    this.settings.originShape,
                    originSize:     this.settings.originSize,
                    originColor:    { solid: { color: this.settings.originColor } },
                    showOrigin:     this.settings.showOrigin,
                    bubbleSize:     this.settings.bubbleSize,
                    destColor:      { solid: { color: this.settings.destColor } },
                    showDest:       this.settings.showDest,
                    showLabels:     this.settings.showLabels
                },
                selector: null
            }];
        }

        if (objectName === "legendColors") {
            const instances: powerbi.VisualObjectInstance[] = [];
            this.visibleCategories.forEach(cat => {
                const idx = this.categoryIndexMap.get(cat) ?? 0;
                const key = "cat" + idx;
                const currentColor = this.categoryColorOverrides.get(cat) ?? this.labelColorMap.get(cat) ?? "#cccccc";
                const props: any = {};
                props[key] = { solid: { color: currentColor } };
                instances.push({ objectName, displayName: cat, properties: props, selector: null });
            });
            return instances;
        }

        return [];
    }

    public destroy(): void {
        if (this.rafId) cancelAnimationFrame(this.rafId);
        if (this.map) { try { this.map.remove(); } catch { /* ignore */ } }
    }
}