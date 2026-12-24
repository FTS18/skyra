import {
  buildEclipticPolyline,
  buildGreatCirclePolyline,
  projectMollweide,
  projectSkyCoords,
  samplePlateFootprintSegments,
  SKY_LANDMARKS,
  type AllSkyFrame,
  type AllSkyPoint
} from "@skyra/astro-core";
import type { GalleryPlateView } from "../../lib/galleryClient.ts";

export interface AllSkyViewport {
  readonly width: number;
  readonly height: number;
  readonly zoom: number;
  readonly panX: number;
  readonly panY: number;
}

export interface AllSkyDrawOptions {
  readonly frame: AllSkyFrame;
  readonly plates: readonly GalleryPlateView[];
  readonly unclaimedIds: ReadonlySet<string>;
  readonly showLandmarks: boolean;
  readonly showThumbnails: boolean;
  readonly hoveredPlateId: string | null;
  readonly selectedPlateIds: ReadonlySet<string>;
  readonly thumbs: ReadonlyMap<string, HTMLImageElement>;
}

export function getEllipseMetrics(vp: AllSkyViewport): {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
} {
  const padX = Math.max(18, Math.min(34, vp.width * 0.04));
  const padY = Math.max(18, Math.min(28, vp.height * 0.06));
  const availW = Math.max(100, vp.width - padX * 2);
  const availH = Math.max(60, vp.height - padY * 2);
  const ry = Math.min(availH * 0.5, availW * 0.25) * vp.zoom;
  const rx = ry * 2;
  return {
    cx: vp.width * 0.5 + vp.panX * rx,
    cy: vp.height * 0.5 + vp.panY * ry,
    rx,
    ry
  };
}

function toPx(pt: AllSkyPoint, m: ReturnType<typeof getEllipseMetrics>): { x: number; y: number } {
  return { x: m.cx + pt.x * m.rx, y: m.cy - pt.y * m.ry };
}

function strokePolyline(
  ctx: CanvasRenderingContext2D,
  pts: readonly AllSkyPoint[],
  m: ReturnType<typeof getEllipseMetrics>,
  close = false
): void {
  const first = pts[0];
  if (!first) return;
  const p0 = toPx(first, m);
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  for (let i = 1; i < pts.length; i += 1) {
    const pt = pts[i];
    if (!pt) continue;
    const p = toPx(pt, m);
    ctx.lineTo(p.x, p.y);
  }
  if (close) ctx.closePath();
  ctx.stroke();
}

export function drawAllSkyMap(
  ctx: CanvasRenderingContext2D,
  vp: AllSkyViewport,
  opts: AllSkyDrawOptions
): void {
  const m = getEllipseMetrics(vp);
  const centerLon = opts.frame === "galactic" ? 0 : 180;

  ctx.clearRect(0, 0, vp.width, vp.height);
  ctx.fillStyle = "#070c18";
  ctx.fillRect(0, 0, vp.width, vp.height);

  // Clip all gridlines, planes, and footprints to the Mollweide boundary ellipse.
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(m.cx, m.cy, m.rx, m.ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#0a1224";
  ctx.fill();
  ctx.clip();

  // Graticule parallels and meridians.
  ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
  ctx.lineWidth = 1;
  for (const lat of [-60, -30, 0, 30, 60]) {
    const line: AllSkyPoint[] = [];
    for (let i = 0; i <= 72; i += 1) {
      line.push(projectMollweide((i / 72) * 360 + centerLon - 180, lat, centerLon));
    }
    strokePolyline(ctx, line, m);
  }
  for (let d = -150; d <= 150; d += 30) {
    const line: AllSkyPoint[] = [];
    for (let i = 0; i <= 48; i += 1) {
      line.push(projectMollweide(centerLon + d, -90 + (i / 48) * 180, centerLon));
    }
    strokePolyline(ctx, line, m);
  }

  // Reference planes: Galactic plane (in Eq view) or Celestial equator (in Gal view), plus Ecliptic.
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = opts.frame === "equatorial" ? "rgba(125, 211, 252, 0.35)" : "rgba(148, 163, 184, 0.35)";
  const planeSegs =
    opts.frame === "equatorial"
      ? buildGreatCirclePolyline(0, "galactic", "equatorial", 140)
      : buildGreatCirclePolyline(0, "equatorial", "galactic", 140);
  for (const seg of planeSegs) strokePolyline(ctx, seg, m);

  ctx.strokeStyle = "rgba(251, 191, 36, 0.25)";
  ctx.setLineDash([2, 4]);
  for (const seg of buildEclipticPolyline(opts.frame, 140)) strokePolyline(ctx, seg, m);
  ctx.setLineDash([]);

  // Subtle horizontal band around Galactic equator for orientation.
  if (opts.frame === "galactic") {
    ctx.strokeStyle = "rgba(125, 211, 252, 0.22)";
    ctx.lineWidth = 14 * vp.zoom;
    const eqLine = [projectMollweide(-179.9, 0, 0), projectMollweide(179.9, 0, 0)];
    strokePolyline(ctx, eqLine, m);
    ctx.lineWidth = 1;
  }

  // Plate footprints drawn in two passes: normal plates first, then hovered/selected on top.
  const orderedPlates = [...opts.plates].sort((a, b) => {
    const aHot = opts.selectedPlateIds.has(a.id) || opts.hoveredPlateId === a.id ? 1 : 0;
    const bHot = opts.selectedPlateIds.has(b.id) || opts.hoveredPlateId === b.id ? 1 : 0;
    return aHot - bHot;
  });

  for (const plate of orderedPlates) {
    const sampled = samplePlateFootprintSegments(plate, opts.frame, 6);
    const active = opts.selectedPlateIds.has(plate.id) || opts.hoveredPlateId === plate.id;
    const cPx = toPx(sampled.center, m);

    if (sampled.closedLoop && sampled.closedLoop.length >= 3) {
      const firstPt = sampled.closedLoop[0];
      if (firstPt) {
        ctx.beginPath();
        const p0 = toPx(firstPt, m);
        ctx.moveTo(p0.x, p0.y);
        let minX = p0.x;
        let maxX = p0.x;
        let minY = p0.y;
        let maxY = p0.y;
        for (let i = 1; i < sampled.closedLoop.length; i += 1) {
          const pt = sampled.closedLoop[i];
          if (!pt) continue;
          const p = toPx(pt, m);
          ctx.lineTo(p.x, p.y);
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        ctx.closePath();

        const img = opts.showThumbnails ? opts.thumbs.get(plate.id) : undefined;
        if (img && maxX - minX >= 8 && maxY - minY >= 8) {
          ctx.save();
          ctx.clip();
          ctx.globalAlpha = active ? 0.95 : 0.82;
          ctx.drawImage(img, minX, minY, maxX - minX, maxY - minY);
          ctx.restore();
        } else {
          ctx.fillStyle = active ? "rgba(56, 189, 248, 0.42)" : "rgba(56, 189, 248, 0.22)";
          ctx.fill();
        }
      }
    }

    ctx.strokeStyle = active ? "rgba(224, 242, 254, 0.95)" : "rgba(56, 189, 248, 0.72)";
    ctx.lineWidth = active ? 1.8 : 1;
    for (const seg of sampled.segments) strokePolyline(ctx, seg, m);

    // Ensure narrow sub-degree plates remain visible and clickable at full-sky scale.
    const smallPlate = Math.max(plate.fovWDeg, plate.fovHDeg) * (m.rx / 180) < 9;
    if (smallPlate || active) {
      ctx.beginPath();
      ctx.arc(cPx.x, cPx.y, active ? 5.5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = active ? "rgba(251, 191, 36, 0.92)" : "rgba(56, 189, 248, 0.88)";
      ctx.fill();
      ctx.strokeStyle = "#070c18";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Reference landmarks with simple bounding-box culling so labels never overlap.
  if (opts.showLandmarks) {
    drawLandmarks(ctx, m, opts.frame, opts.unclaimedIds, vp.width);
  }

  ctx.restore();

  // Outer ellipse border and axis labels.
  ctx.beginPath();
  ctx.ellipse(m.cx, m.cy, m.rx, m.ry, 0, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(148, 163, 184, 0.4)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  drawAxisLabels(ctx, vp, m, opts.frame);
}

function drawLandmarks(
  ctx: CanvasRenderingContext2D,
  m: ReturnType<typeof getEllipseMetrics>,
  frame: AllSkyFrame,
  unclaimedIds: ReadonlySet<string>,
  canvasW: number
): void {
  const placed: { x1: number; y1: number; x2: number; y2: number }[] = [];
  ctx.font = "500 10px Inter, system-ui, sans-serif";
  ctx.textBaseline = "middle";
  const maxLabels = canvasW < 460 ? 8 : SKY_LANDMARKS.length;
  let shown = 0;

  for (const lm of SKY_LANDMARKS) {
    const p = toPx(projectSkyCoords(lm.raDeg, lm.decDeg, frame), m);
    const unclaimed = unclaimedIds.has(lm.id);
    ctx.beginPath();
    ctx.arc(p.x, p.y, unclaimed ? 2.6 : 2, 0, Math.PI * 2);
    if (unclaimed) {
      ctx.strokeStyle = "rgba(203, 213, 225, 0.55)";
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      ctx.fillStyle = "rgba(74, 222, 128, 0.78)";
      ctx.fill();
    }
    if (shown >= maxLabels) continue;
    const tw = ctx.measureText(lm.label).width;
    const box = { x1: p.x + 5, y1: p.y - 6, x2: p.x + 7 + tw, y2: p.y + 6 };
    const collides = placed.some((b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2));
    if (collides) continue;
    placed.push(box);
    shown += 1;
    ctx.fillStyle = unclaimed ? "rgba(203, 213, 225, 0.62)" : "rgba(134, 239, 172, 0.85)";
    ctx.fillText(lm.label, p.x + 6, p.y);
  }
}

function drawAxisLabels(
  ctx: CanvasRenderingContext2D,
  vp: AllSkyViewport,
  m: ReturnType<typeof getEllipseMetrics>,
  frame: AllSkyFrame
): void {
  ctx.font = "500 10px Inter, system-ui, sans-serif";
  ctx.fillStyle = "rgba(148, 163, 184, 0.75)";
  ctx.textAlign = "center";
  const ticks =
    frame === "galactic"
      ? [
          { d: -120, label: "240°" },
          { d: -60, label: "300°" },
          { d: 0, label: "l=0°" },
          { d: 60, label: "60°" },
          { d: 120, label: "120°" }
        ]
      : [
          { d: -120, label: "4h" },
          { d: -60, label: "8h" },
          { d: 0, label: "12h" },
          { d: 60, label: "16h" },
          { d: 120, label: "20h" }
        ];
  for (const tick of ticks) {
    const p = toPx(projectMollweide((frame === "galactic" ? 0 : 180) + tick.d, 0, frame === "galactic" ? 0 : 180), m);
    if (p.x > 16 && p.x < vp.width - 16 && p.y > 14 && p.y < vp.height - 8) {
      ctx.fillText(tick.label, p.x, p.y + 12);
    }
  }
  if (m.cy - m.ry > 10) ctx.fillText(frame === "galactic" ? "+90° b" : "+90° Dec", m.cx, m.cy - m.ry - 6);
  if (m.cy + m.ry < vp.height - 10) ctx.fillText(frame === "galactic" ? "-90° b" : "-90° Dec", m.cx, m.cy + m.ry + 12);
  ctx.textAlign = "left";
}
