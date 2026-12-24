import { computeDistortionDiagnostics, isPointInAutoMaskGrid, type HorizonLineSpec, type NormalizedMaskRect, type PhotoOverlayAnnotations, type PlateSolveSolution, type ProjectedCatalogStar, type ProjectedDsoAnnotation, type ProjectedReferenceBody, type RejectedBlobReason, type StarExtractionResult } from "@skyra/astro-core";
import { bvToStarColor, formatCatalogStarTitle } from "./matcherUtils.ts";

export interface AnnotationLayerVisibility {
  readonly stars: boolean;
  readonly dsos: boolean;
  readonly constellations: boolean;
  readonly grid: boolean;
  readonly transients: boolean;
  readonly redGreen: boolean;
  readonly detections: boolean;
  readonly rejected: boolean;
  readonly distortion: boolean;
  readonly seedQuad: boolean;
}

export interface HoveredAnnotationTarget {
  readonly kind: "star" | "dso" | "planet" | "transient" | "detection" | "rejected";
  readonly x: number;
  readonly y: number;
  readonly title: string;
  readonly detail: string;
  readonly star?: ProjectedCatalogStar;
  readonly dso?: ProjectedDsoAnnotation;
  readonly body?: ProjectedReferenceBody;
}

export interface AnnotationOverlayExtras {
  readonly horizonMaskBottomPct?: number;
  readonly horizonMaskAutoApplied?: boolean;
  readonly excludeRects?: readonly NormalizedMaskRect[];
  readonly draftMaskRect?: NormalizedMaskRect | null;
  readonly horizonLine?: HorizonLineSpec | null;
  readonly moonPinPixel?: { readonly x: number; readonly y: number } | null;
  readonly activeTransientIdx?: number | null;
}

const REJECT_REASON_LABEL: Readonly<Record<RejectedBlobReason, string>> = {
  glare: "Glare halo / bloom",
  foliage: "Tree canopy / leaf-gap texture",
  warm: "Warm lamp or foliage",
  cluster: "Dense foreground cluster",
  artifact: "Noise or hot pixel",
  trail_angle: "Mismatched trail angle"
};

interface LabelBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function overlapsExisting(box: LabelBox, placed: readonly LabelBox[]): boolean {
  for (const existing of placed) {
    if (
      box.left < existing.right &&
      box.right > existing.left &&
      box.top < existing.bottom &&
      box.bottom > existing.top
    ) {
      return true;
    }
  }
  return false;
}

function tryPlaceLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  anchorX: number,
  anchorY: number,
  offsetPx: number,
  canvasW: number,
  canvasH: number,
  placed: LabelBox[],
  color: string,
  pillBg?: string
): boolean {
  const width = ctx.measureText(text).width + 6;
  const height = 14;
  const candidates: readonly [number, number][] = [
    [anchorX + offsetPx, anchorY - 4],
    [anchorX + offsetPx, anchorY + 12],
    [anchorX - offsetPx - width, anchorY - 4],
    [anchorX - width * 0.5, anchorY - offsetPx - 6]
  ];

  for (const [lx, ly] of candidates) {
    const left = lx - 2;
    const top = ly - height + 3;
    const right = left + width;
    const bottom = ly + 3;
    if (left < 4 || right > canvasW - 4 || top < 4 || bottom > canvasH - 4) continue;
    const box: LabelBox = { left, top, right, bottom };
    if (overlapsExisting(box, placed)) continue;
    placed.push(box);

    if (pillBg) {
      ctx.fillStyle = pillBg;
      ctx.beginPath();
      ctx.roundRect(left, top, width, height, 4);
      ctx.fill();
    }
    ctx.fillStyle = color;
    ctx.fillText(text, lx + 1, ly);
    return true;
  }
  return false;
}

export function drawPhotoAnnotations(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  photoW: number,
  photoH: number,
  extraction: StarExtractionResult | null,
  solution: PlateSolveSolution | null,
  annotations: PhotoOverlayAnnotations | null,
  layers: AnnotationLayerVisibility,
  hovered: HoveredAnnotationTarget | null,
  extras: AnnotationOverlayExtras = {}
): readonly HoveredAnnotationTarget[] {
  ctx.clearRect(0, 0, canvasW, canvasH);
  if (photoW <= 0 || photoH <= 0) return [];

  const sx = canvasW / photoW;
  const sy = canvasH / photoH;
  const placedBoxes: LabelBox[] = [];
  const hitTargets: HoveredAnnotationTarget[] = [];
  const autoGrid = extraction?.autoMaskGrid;
  // Reserve top-left auto-mask badge area upfront so star/DSO/constellation labels never collide with it.
  if (autoGrid && autoGrid.maskedFraction > 0) {
    ctx.save();
    ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
    const badgeW = ctx.measureText(`MASKED AUTO ${String(autoGrid.maskedPct)}%`).width + 12;
    placedBoxes.push({ left: 6, top: 6, right: 8 + badgeW + 4, bottom: 28 });
    ctx.restore();
  }
  // Reserve top-right N/E orientation compass circle with generous padding so star/DSO pills never clip it.
  if (solution && canvasW >= 180 && canvasH >= 140) {
    placedBoxes.push({ left: canvasW - 72, top: 4, right: canvasW - 4, bottom: 72 });
  }

  const accentColor = "#7dd3fc";
  const gridStroke = "rgba(125, 211, 252, 0.24)";
  const constStroke = "rgba(125, 211, 252, 0.64)";
  const dsoStroke = "#fbbf24";
  const labelBg = "rgba(8, 14, 28, 0.78)";

  if (annotations && layers.grid) {
    ctx.save();
    ctx.strokeStyle = gridStroke;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.font = '500 10px "Inter", system-ui, sans-serif';
    for (const line of annotations.gridLines) {
      if (line.points.length < 2) continue;
      ctx.beginPath();
      line.points.forEach((pt, idx) => {
        const px = pt.x * sx;
        const py = pt.y * sy;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();

      const mid = line.points[Math.floor(line.points.length * 0.5)];
      if (mid) {
        tryPlaceLabel(
          ctx,
          line.label,
          mid.x * sx,
          mid.y * sy,
          4,
          canvasW,
          canvasH,
          placedBoxes,
          "rgba(180, 195, 216, 0.72)"
        );
      }
    }
    ctx.restore();
  }

  if (annotations && layers.constellations) {
    ctx.save();
    ctx.strokeStyle = constStroke;
    ctx.lineWidth = 1.4;
    for (const seg of annotations.constellationSegments) {
      ctx.beginPath();
      ctx.moveTo(seg.x1 * sx, seg.y1 * sy);
      ctx.lineTo(seg.x2 * sx, seg.y2 * sy);
      ctx.stroke();
    }
    ctx.font = '600 11px "Inter", system-ui, sans-serif';
    for (const label of annotations.constellationLabels) {
      const lx = label.x * sx;
      const ly = label.y * sy;
      if (lx < 8 || lx > canvasW - 8 || ly < 8 || ly > canvasH - 8) continue;
      const text = label.name.toUpperCase();
      tryPlaceLabel(ctx, text, lx, ly, 4, canvasW, canvasH, placedBoxes, accentColor, labelBg);
    }
    ctx.restore();
  }

  if (annotations && layers.dsos) {
    ctx.save();
    ctx.font = '500 10.5px "Inter", system-ui, sans-serif';
    for (const dso of annotations.dsos) {
      const dx = dso.x * sx;
      const dy = dso.y * sy;
      if (dx < -20 || dx > canvasW + 20 || dy < -20 || dy > canvasH + 20) continue;
      const rad = Math.max(8, Math.min(28, dso.radiusPx * ((sx + sy) * 0.5)));

      ctx.strokeStyle = dsoStroke;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(dx, dy, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      tryPlaceLabel(
        ctx,
        dso.name,
        dx,
        dy,
        rad + 4,
        canvasW,
        canvasH,
        placedBoxes,
        dsoStroke,
        labelBg
      );
      hitTargets.push({
        kind: "dso",
        x: dx,
        y: dy,
        title: dso.name,
        detail: `${dso.dsoType} · Mag ${dso.magnitude.toFixed(1)}`,
        dso
      });
    }
    ctx.restore();
  }

  if (extraction && layers.detections) {
    ctx.save();
    ctx.strokeStyle = "rgba(52, 211, 153, 0.68)";
    ctx.lineWidth = 1.1;
    for (let i = 0; i < extraction.stars.length; i += 1) {
      const blob = extraction.stars[i];
      if (!blob) continue;
      const bx = blob.x * sx;
      const by = blob.y * sy;
      const arm = i < 24 ? 5.5 : 4;
      ctx.beginPath();
      ctx.moveTo(bx - arm, by);
      ctx.lineTo(bx + arm, by);
      ctx.moveTo(bx, by - arm);
      ctx.lineTo(bx, by + arm);
      ctx.stroke();
      if (!solution) {
        hitTargets.push({
          kind: "detection",
          x: bx,
          y: by,
          title: `Detected Star #${String(i + 1)}`,
          detail: `SNR ${blob.snr.toFixed(1)} · FWHM ${blob.fwhmPx.toFixed(1)}px`
        });
      }
    }
    ctx.restore();
  }

  if (solution && layers.stars) {
    const matchedIds = new Set<number>(solution.matchedPairs.map((pair) => pair.catalogId));
    const maskPctForStars = extras.horizonMaskBottomPct ?? 0;
    const skyClipY = maskPctForStars > 0.5 ? canvasH * (1 - maskPctForStars / 100) : canvasH;
    const isWideField = solution.fovWidthDeg >= 30 || solution.fovHeightDeg >= 24;
    const faintDotLimit = isWideField ? 140 : 280;
    const faintMagCutoff = isWideField ? 5.6 : 7.5;
    const sortedStars = [...solution.visibleCatalogStars].sort((a, b) => {
      const aNamed = a.name ? 0 : 1;
      const bNamed = b.name ? 0 : 1;
      if (aNamed !== bNamed) return aNamed - bNamed;
      return a.magnitude - b.magnitude;
    });

    ctx.save();
    ctx.font = '500 10.5px "Inter", system-ui, sans-serif';
    let labeledCount = 0;
    let ringCount = 0;
    let faintDotCount = 0;
    for (const star of sortedStars) {
      const px = star.x * sx;
      const py = star.y * sy;
      if (px < 2 || px > canvasW - 2 || py < 2 || py > canvasH - 2) continue;

      const isMatched = matchedIds.has(star.catalogId);
      // Skip faint catalog dots inside masked building/horizon tiles or bottom cut so foreground stays clean.
      if (!isMatched && py > skyClipY) continue;
      if (
        !isMatched &&
        extraction?.autoMaskGrid &&
        isPointInAutoMaskGrid(star.x, star.y, photoW, photoH, extraction.autoMaskGrid)
      ) {
        continue;
      }
      if (!isMatched && star.magnitude > faintMagCutoff && star.name === null) continue;

      const color = bvToStarColor(star.bvColor);
      const showRing = isMatched || (ringCount < 42 && (star.name !== null || star.magnitude < 3.5));
      const markerRad = isMatched ? 6.2 : star.magnitude < 3.2 ? 5.0 : 4.0;

      if (showRing) {
        if (!isMatched) ringCount += 1;
        ctx.strokeStyle = isMatched ? accentColor : color;
        ctx.lineWidth = isMatched ? 1.5 : 1.05;
        ctx.beginPath();
        ctx.arc(px, py, markerRad, 0, Math.PI * 2);
        ctx.stroke();

        if (isMatched) {
          ctx.fillStyle = accentColor;
          ctx.beginPath();
          ctx.arc(px, py, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        if (faintDotCount >= faintDotLimit) continue;
        faintDotCount += 1;
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.42;
        ctx.beginPath();
        ctx.arc(px, py, 1.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Hide secondary visual-binary component labels (e.g. "Castor B") on widefield frames to reduce clutter.
      const isSecondaryCompanion = star.name !== null && /\s[BC]$/.test(star.name);
      const shouldTryLabel =
        !(isWideField && isSecondaryCompanion && !isMatched) &&
        labeledCount < 24 &&
        (star.name !== null || star.magnitude < 2.6);
      if (shouldTryLabel) {
        const label = formatCatalogStarTitle(star);
        const placedOk = tryPlaceLabel(
          ctx,
          label,
          px,
          py,
          markerRad + 4,
          canvasW,
          canvasH,
          placedBoxes,
          color,
          labelBg
        );
        if (placedOk) labeledCount += 1;
      }

      hitTargets.push({
        kind: "star",
        x: px,
        y: py,
        title: formatCatalogStarTitle(star),
        detail: `${isMatched ? "Matched Quad Star · " : ""}Mag ${star.magnitude.toFixed(2)}`,
        star
      });
    }
    ctx.restore();
  }

  if (hovered) {
    ctx.save();
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(hovered.x, hovered.y, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  if (solution && layers.stars && solution.referenceBodies.length > 0) {
    ctx.save();
    ctx.font = '600 10.5px "Inter", system-ui, sans-serif';
    for (const body of solution.referenceBodies) {
      const bx = body.x * sx;
      const by = body.y * sy;
      if (bx < -12 || bx > canvasW + 12 || by < -12 || by > canvasH + 12) continue;
      const r = body.kind === "moon" ? 11 : 8;
      ctx.strokeStyle = "#34d399";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.stroke();
      tryPlaceLabel(
        ctx,
        body.name,
        bx,
        by,
        r + 4,
        canvasW,
        canvasH,
        placedBoxes,
        "#6ee7b7",
        labelBg
      );
      hitTargets.push({
        kind: "planet",
        x: bx,
        y: by,
        title: body.name,
        detail: `${body.matchedDetectedIndex !== null ? "Matched " : ""}${body.kind === "moon" ? "Moon" : "Planet"} · Mag ${body.magnitude.toFixed(1)}`,
        body
      });
    }
    ctx.restore();
  }

  if (solution && layers.transients && (solution.unmatchedTransients?.length ?? 0) > 0) {
    const activeTr = extras.activeTransientIdx ?? null;
    const list = solution.unmatchedTransients ?? [];
    ctx.save();
    ctx.font = '600 10px "Inter", system-ui, sans-serif';
    list.forEach((tr, idx) => {
      const tx = tr.x * sx;
      const ty = tr.y * sy;
      if (tx < -10 || tx > canvasW + 10 || ty < -10 || ty > canvasH + 10) return;
      const isFocused = activeTr === idx;
      const isDimmed = activeTr !== null && !isFocused;
      const rad = isFocused ? 11 : 7.5;

      ctx.strokeStyle = isFocused
        ? "#f3e8ff"
        : isDimmed
          ? "rgba(192, 132, 252, 0.30)"
          : "#c084fc";
      ctx.lineWidth = isFocused ? 2.2 : isDimmed ? 1.1 : 1.5;

      ctx.beginPath();
      ctx.moveTo(tx, ty - rad);
      ctx.lineTo(tx + rad, ty);
      ctx.lineTo(tx, ty + rad);
      ctx.lineTo(tx - rad, ty);
      ctx.closePath();
      ctx.stroke();

      if (isFocused) {
        ctx.strokeStyle = "rgba(216, 180, 254, 0.72)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(tx, ty, rad + 6, 0, Math.PI * 2);
        ctx.stroke();
      }

      const isHoveredTr = hovered?.kind === "transient" && Math.hypot(hovered.x - tx, hovered.y - ty) < 10;
      if (isFocused || isHoveredTr) {
        tryPlaceLabel(
          ctx,
          isFocused ? `#${String(idx + 1)} Transient` : `#${String(idx + 1)}`,
          tx,
          ty,
          rad + (isFocused ? 8 : 3),
          canvasW,
          canvasH,
          placedBoxes,
          isFocused ? "#f3e8ff" : "#d8b4fe",
          isFocused ? "rgba(88, 28, 135, 0.90)" : labelBg
        );
      }

      hitTargets.push({
        kind: "transient",
        x: tx,
        y: ty,
        title: `Unmatched Source #${String(idx + 1)}`,
        detail: `SNR ${tr.snr.toFixed(1)} · Possible asteroid, satellite, comet or nova`
      });
    });
    ctx.restore();
  }

  if (extraction && layers.rejected) {
    const glareMasks = extraction.glareMasks ?? [];
    if (glareMasks.length > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(251, 113, 133, 0.72)";
      ctx.fillStyle = "rgba(244, 63, 94, 0.12)";
      ctx.lineWidth = 1.25;
      ctx.setLineDash([5, 4]);
      ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
      for (const mask of glareMasks) {
        const mx = mask.x * sx;
        const my = mask.y * sy;
        const mr = mask.radiusPx * ((sx + sy) * 0.5);
        ctx.beginPath();
        ctx.arc(mx, my, mr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(253, 164, 175, 0.92)";
        ctx.fillText("GLARE MASK", Math.max(6, mx - 28), Math.max(12, my - mr + 12));
        ctx.fillStyle = "rgba(244, 63, 94, 0.12)";
        ctx.setLineDash([5, 4]);
      }
      ctx.restore();
    }

    const rejected = extraction.rejectedBlobs ?? [];
    if (rejected.length > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(248, 113, 113, 0.78)";
      ctx.lineWidth = 1.1;
      for (const rej of rejected) {
        const rx = rej.x * sx;
        const ry = rej.y * sy;
        const arm = 3.5;
        ctx.beginPath();
        ctx.moveTo(rx - arm, ry - arm);
        ctx.lineTo(rx + arm, ry + arm);
        ctx.moveTo(rx + arm, ry - arm);
        ctx.lineTo(rx - arm, ry + arm);
        ctx.stroke();
        if (!solution) {
          hitTargets.push({
            kind: "rejected",
            x: rx,
            y: ry,
            title: "Rejected Blob",
            detail: REJECT_REASON_LABEL[rej.reason]
          });
        }
      }
      ctx.restore();
    }
  }

  if (autoGrid && autoGrid.maskedFraction > 0) {
    const { left, right, top, bottom } = autoGrid.borderInsets;
    const innerX0 = left * sx;
    const innerY0 = top * sy;
    const innerW = Math.max(1, (photoW - left - right) * sx);
    const innerH = Math.max(1, (photoH - top - bottom) * sy);
    const tileW = innerW / autoGrid.cols;
    const tileH = innerH / autoGrid.rows;
    ctx.save();
    // Draw all masked tiles in a single path fill with integer-snapped bounds so semi-transparent seams never double-blend.
    ctx.fillStyle = "rgba(2, 6, 23, 0.44)";
    ctx.beginPath();
    for (let r = 0; r < autoGrid.rows; r += 1) {
      const y0 = Math.floor(innerY0 + r * tileH);
      const y1 = Math.ceil(innerY0 + (r + 1) * tileH);
      for (let c = 0; c < autoGrid.cols; c += 1) {
        if ((autoGrid.maskedTiles[r * autoGrid.cols + c] ?? 0) === 0) continue;
        const x0 = Math.floor(innerX0 + c * tileW);
        const x1 = Math.ceil(innerX0 + (c + 1) * tileW);
        ctx.rect(x0, y0, x1 - x0, y1 - y0);
      }
    }
    ctx.fill();
    // Stroke only frontier boundaries between masked and open-sky tiles so shapes stay crisp at any rotation.
    ctx.strokeStyle = "rgba(125, 211, 252, 0.62)";
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (let r = 0; r < autoGrid.rows; r += 1) {
      for (let c = 0; c < autoGrid.cols; c += 1) {
        if ((autoGrid.maskedTiles[r * autoGrid.cols + c] ?? 0) === 0) continue;
        const x0 = innerX0 + c * tileW;
        const y0 = innerY0 + r * tileH;
        const x1 = x0 + tileW;
        const y1 = y0 + tileH;
        if (r > 0 && (autoGrid.maskedTiles[(r - 1) * autoGrid.cols + c] ?? 0) === 0) {
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y0);
        }
        if (r < autoGrid.rows - 1 && (autoGrid.maskedTiles[(r + 1) * autoGrid.cols + c] ?? 0) === 0) {
          ctx.moveTo(x0, y1);
          ctx.lineTo(x1, y1);
        }
        if (c > 0 && (autoGrid.maskedTiles[r * autoGrid.cols + c - 1] ?? 0) === 0) {
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0, y1);
        }
        if (c < autoGrid.cols - 1 && (autoGrid.maskedTiles[r * autoGrid.cols + c + 1] ?? 0) === 0) {
          ctx.moveTo(x1, y0);
          ctx.lineTo(x1, y1);
        }
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
    const badgeText = `MASKED AUTO ${String(autoGrid.maskedPct)}%`;
    ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    const badgeW = ctx.measureText(badgeText).width + 12;
    ctx.fillStyle = "rgba(8, 14, 28, 0.82)";
    ctx.beginPath();
    ctx.roundRect(8, 8, badgeW, 17, 4);
    ctx.fill();
    ctx.fillStyle = "rgba(186, 230, 253, 0.94)";
    ctx.fillText(badgeText, 14, 20);
    ctx.restore();
  }

  const maskPct = autoGrid && autoGrid.maskedFraction > 0 ? 0 : (extras.horizonMaskBottomPct ?? 0);
  if (maskPct > 0.5) {
    const cutY = canvasH * (1 - maskPct / 100);
    ctx.save();
    ctx.fillStyle = "rgba(2, 6, 23, 0.56)";
    ctx.fillRect(0, cutY, canvasW, canvasH - cutY);
    ctx.strokeStyle = "rgba(125, 211, 252, 0.72)";
    ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(0, cutY);
    ctx.lineTo(canvasW, cutY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
    ctx.fillStyle = "rgba(186, 230, 253, 0.9)";
    const maskPrefix = extras.horizonMaskAutoApplied ? "AUTO MASK" : "MASKED BOTTOM";
    ctx.fillText(`${maskPrefix} ${String(Math.round(maskPct))}%`, 8, Math.min(canvasH - 6, cutY + 13));
    ctx.restore();
  }

  if (extras.horizonLine) {
    const midX = canvasW * 0.5;
    const midY = extras.horizonLine.yCenterNorm * canvasH;
    const dyEdge = Math.tan((extras.horizonLine.tiltDeg * Math.PI) / 180) * midX;
    ctx.save();
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 1.8;
    ctx.setLineDash([8, 4]);
    ctx.beginPath();
    ctx.moveTo(0, midY - dyEdge);
    ctx.lineTo(canvasW, midY + dyEdge);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#fbbf24";
    ctx.beginPath();
    ctx.arc(midX, midY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
    ctx.fillStyle = "rgba(8, 14, 28, 0.8)";
    ctx.beginPath();
    ctx.roundRect(midX + 10, midY - 12, 86, 15, 4);
    ctx.fill();
    ctx.fillStyle = "#fde68a";
    ctx.fillText("TRUE HORIZON", midX + 15, midY - 1);
    ctx.restore();
  }

  if (solution && layers.redGreen) {
    // Red-Green verification view: green = detected photo centroid, red = projected catalog star, yellow = matched inlier.
    const matchedDetSet = new Set<number>(solution.matchedPairs.map((p) => p.detectedIndex));
    const matchedCatSet = new Set<number>(solution.matchedPairs.map((p) => p.catalogId));
    ctx.save();
    if (extraction) {
      for (let i = 0; i < extraction.stars.length; i += 1) {
        const b = extraction.stars[i];
        if (!b) continue;
        const bx = b.x * sx;
        const by = b.y * sy;
        const isMatched = matchedDetSet.has(i);
        ctx.strokeStyle = isMatched ? "#facc15" : "rgba(74, 222, 128, 0.9)";
        ctx.lineWidth = isMatched ? 1.7 : 1.25;
        ctx.beginPath();
        ctx.arc(bx, by, isMatched ? 7.5 : 5.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.lineWidth = 1.25;
    for (const star of solution.visibleCatalogStars.slice(0, 260)) {
      const px = star.x * sx;
      const py = star.y * sy;
      if (px < 2 || px > canvasW - 2 || py < 2 || py > canvasH - 2) continue;
      const isMatched = matchedCatSet.has(star.catalogId);
      ctx.strokeStyle = isMatched ? "#facc15" : "rgba(248, 113, 113, 0.88)";
      const arm = isMatched ? 4.5 : 4;
      ctx.beginPath();
      ctx.moveTo(px - arm, py);
      ctx.lineTo(px + arm, py);
      ctx.moveTo(px, py - arm);
      ctx.lineTo(px, py + arm);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (solution && layers.seedQuad && solution.seedQuad && solution.seedQuad.length === 4) {
    const q = solution.seedQuad;
    ctx.save();
    ctx.strokeStyle = "rgba(52, 211, 153, 0.92)";
    ctx.fillStyle = "rgba(16, 185, 129, 0.08)";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    const p0 = q[0];
    if (p0) {
      ctx.moveTo(p0.x * sx, p0.y * sy);
      for (let i = 1; i < 4; i += 1) {
        const pt = q[i];
        if (pt) ctx.lineTo(pt.x * sx, pt.y * sy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.setLineDash([]);
    let cx = 0;
    let cy = 0;
    for (const pt of q) {
      const px = pt.x * sx;
      const py = pt.y * sy;
      cx += px;
      cy += py;
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
    ctx.fillStyle = "#6ee7b7";
    ctx.textAlign = "center";
    const tierTag = solution.seedQuadTier !== undefined ? ` T${String(solution.seedQuadTier)}` : "";
    ctx.fillText(`SEED QUAD${tierTag}`, cx / 4, cy / 4 - 4);
    ctx.restore();
  }

  if (solution && layers.distortion) {
    const diag = computeDistortionDiagnostics(solution, extraction);
    if (diag) {
      const arrowScale = 8;
      const maxLen = 48;
      ctx.save();
      for (const v of diag.vectors) {
        const ox = v.px * sx;
        const oy = v.py * sy;
        // Amber: linear TAN residual; cyan: final TAN+k1/SIP residual.
        const drawVec = (vx: number, vy: number, color: string) => {
          const rawX = vx * sx * arrowScale;
          const rawY = vy * sy * arrowScale;
          const len = Math.hypot(rawX, rawY);
          if (len < 0.8) return;
          const factor = len > maxLen ? maxLen / len : 1;
          const tx = ox + rawX * factor;
          const ty = oy + rawY * factor;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          ctx.lineTo(tx, ty);
          ctx.stroke();
        };
        drawVec(v.tanDx, v.tanDy, "rgba(251, 191, 36, 0.72)");
        drawVec(v.dx, v.dy, "rgba(56, 189, 248, 0.95)");
      }
      ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
      ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
      ctx.fillRect(8, canvasH - 26, 224, 18);
      ctx.fillStyle = "#fcd34d";
      ctx.fillText(`TAN ${diag.tanRmsPx.toFixed(2)}px`, 14, canvasH - 13);
      ctx.fillStyle = "#7dd3fc";
      ctx.fillText(`${diag.modelLabel} ${diag.modelRmsPx.toFixed(2)}px (${String(arrowScale)}×)`, 92, canvasH - 13);
      ctx.restore();
    }
  }

  const maskRects = extras.excludeRects ?? [];
  const drawMaskRect = (r: NormalizedMaskRect, isDraft: boolean) => {
    const rx = r.x * canvasW;
    const ry = r.y * canvasH;
    const rw = r.w * canvasW;
    const rh = r.h * canvasH;
    ctx.save();
    ctx.fillStyle = isDraft ? "rgba(251, 113, 133, 0.24)" : "rgba(244, 63, 94, 0.16)";
    ctx.strokeStyle = isDraft ? "rgba(253, 164, 175, 0.95)" : "rgba(244, 63, 94, 0.78)";
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.setLineDash([]);
    if (!isDraft && rw >= 34 && rh >= 18) {
      ctx.font = '600 9px "Inter", system-ui, sans-serif';
      ctx.fillStyle = "rgba(254, 205, 211, 0.92)";
      ctx.fillText("MASK", rx + 5, ry + 11);
    }
    ctx.restore();
  };
  for (const r of maskRects) drawMaskRect(r, false);
  if (extras.draftMaskRect) drawMaskRect(extras.draftMaskRect, true);

  if (solution && canvasW >= 180 && canvasH >= 140) {
    // N/E sky orientation compass anchored in the top-right corner.
    const cx = canvasW - 38;
    const cy = 38;
    const nRad = (solution.rollDeg * Math.PI) / 180;
    const nx = cx + Math.sin(nRad) * 14;
    const ny = cy - Math.cos(nRad) * 14;
    const ex = cx - Math.cos(nRad) * 12 * solution.projection.parity;
    const ey = cy - Math.sin(nRad) * 12 * solution.projection.parity;
    ctx.save();
    ctx.fillStyle = "rgba(8, 14, 28, 0.8)";
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.34)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(nx, ny);
    ctx.stroke();

    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.font = '700 9px "Inter", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#7dd3fc";
    ctx.fillText("N", cx + Math.sin(nRad) * 20, cy - Math.cos(nRad) * 20);
    ctx.fillStyle = "#e2e8f0";
    ctx.fillText("E", cx - Math.cos(nRad) * 18.5 * solution.projection.parity, cy - Math.sin(nRad) * 18.5 * solution.projection.parity);
    ctx.restore();
  }

  if (extras.moonPinPixel) {
    const mx = extras.moonPinPixel.x * sx;
    const my = extras.moonPinPixel.y * sy;
    ctx.save();
    ctx.strokeStyle = "#fde68a";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(mx, my, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(mx - 16, my);
    ctx.lineTo(mx + 16, my);
    ctx.moveTo(mx, my - 16);
    ctx.lineTo(mx, my + 16);
    ctx.stroke();
    ctx.restore();
  }

  return hitTargets;
}
