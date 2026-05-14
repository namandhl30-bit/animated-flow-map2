# Animated Flow Map - Power BI Custom Visual

An animated origin-to-destination flow map that renders glowing arc flows
between coordinates on an interactive dark map.

---

## ✨ Features
- Animated glowing particles travelling along curved arc paths
- Dark/Light/Satellite map styles (CartoDB & ArcGIS tiles)
- Auto-fits map to all data points on load
- Arc thickness scales with Flow Value
- Format pane controls: map style, flow colour, animation speed

---

## 🔧 Prerequisites

Install Node.js (v16+) from https://nodejs.org

Then install the Power BI visuals tools globally:

```bash
npm install -g powerbi-visuals-tools
```

---

## 🚀 Build Steps

### 1. Install dependencies
```bash
cd animated-flow-map
npm install
```

### 2. Package the visual
```bash
pbiviz package
```

This creates `dist/animatedFlowMap.pbiviz` — the file you import into Power BI.

---

## 📥 Import into Power BI Desktop

1. Open **Power BI Desktop**
2. In the **Visualizations** pane → click **"..."** (More options)
3. Select **"Import a visual from a file"**
4. Browse to `dist/animatedFlowMap.pbiviz` → click **Import**
5. The visual will appear in your visualizations panel

---

## 📊 Data Fields

| Field | Type | Required | Description |
|---|---|---|---|
| Origin Latitude | Measure | ✅ Yes | Latitude of the start point |
| Origin Longitude | Measure | ✅ Yes | Longitude of the start point |
| Destination Latitude | Measure | ✅ Yes | Latitude of the end point |
| Destination Longitude | Measure | ✅ Yes | Longitude of the end point |
| Flow Value | Measure | ❌ Optional | Controls arc thickness & particle density |
| Route Label | Grouping/Measure | ❌ Optional | Tooltip label for each route |

### Example Data Table

| OriginLat | OriginLon | DestLat | DestLon | Volume |
|---|---|---|---|---|
| 51.5 | -0.12 | 48.86 | 2.35 | 1200 |
| 40.71 | -74.0 | 34.05 | -118.24 | 850 |
| 1.35 | 103.82 | 35.68 | 139.69 | 600 |
| -33.87 | 151.21 | 22.30 | 114.18 | 450 |

---

## ⚙️ Format Pane Options

**Map Settings**
- Map Style: Dark | Light | Satellite

**Flow Settings**
- Flow Color: colour picker
- Animation Speed: Slow | Medium | Fast
- Show Labels on Hover: on/off

---

## 🛠 Development / Hot Reload

To run in dev mode with live reload:
```bash
pbiviz start
```
Then in Power BI Desktop → enable Developer Visual from the Format pane.

---

## 📝 Notes

- Map tiles are loaded from the internet (CartoDB / ArcGIS CDN).
  Works in Power BI Desktop and Power BI Service with internet access.
- Maximum 2,000 rows are rendered for performance.
