import type { PhotoOverlayAnnotations } from "./overlayProjector.ts";
import { convertTangentSipToPixelSip } from "./projectionModels.ts";
import type { PlateSolveSolution, StarExtractionResult } from "./types.ts";

const RAD_TO_DEG = 180 / Math.PI;

function padFitsCard(key: string, value: string, comment?: string): string {
  const lhs = `${key.padEnd(8, " ")}= ${value.padStart(20, " ")}`;
  const full = comment ? `${lhs} / ${comment}` : lhs;
  return full.slice(0, 80).padEnd(80, " ");
}

function formatFloat(val: number): string {
  return Number.isFinite(val) ? val.toExponential(8).toUpperCase() : "0.0";
}

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function computePixelScaleArcsec(solution: PlateSolveSolution): number {
  return (RAD_TO_DEG / Math.max(10, solution.focalLengthPx)) * 3600;
}

export function computeFieldRadiusDeg(solution: PlateSolveSolution): number {
  const halfW = solution.fovWidthDeg * 0.5;
  const halfH = solution.fovHeightDeg * 0.5;
  return Math.hypot(halfW, halfH);
}

/**
 * Formats image-up sky angle using the standard "Up is X deg E of N" convention.
 */
export function computeOrientationUpLabel(solution: PlateSolveSolution): string {
  const eOfN = (((-solution.rollDeg * solution.projection.parity) % 360) + 360) % 360;
  return `Up is ${eOfN.toFixed(1)}° E of N`;
}

function escapeCsvCell(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

/**
 * Exports matched star correspondences (pixel X/Y, catalog RA/Dec, residual px) as CSV.
 */
export function formatCorrespondenceCsv(
  solution: PlateSolveSolution,
  extraction: StarExtractionResult | null
): string {
  const header =
    "detected_idx,x_px,y_px,catalog_x,catalog_y,residual_px,catalog_id,name,ra_deg,dec_deg,mag";
  const rows: string[] = [header];
  for (const pair of solution.matchedPairs) {
    const det = extraction?.stars[pair.detectedIndex];
    const dx = det ? det.x.toFixed(2) : "";
    const dy = det ? det.y.toFixed(2) : "";
    const raDeg = (((pair.raHours * 15) % 360) + 360) % 360;
    rows.push(
      [
        String(pair.detectedIndex),
        dx,
        dy,
        pair.catalogX.toFixed(2),
        pair.catalogY.toFixed(2),
        pair.errorPx.toFixed(3),
        String(pair.catalogId),
        escapeCsvCell(pair.name ?? ""),
        raDeg.toFixed(6),
        pair.decDeg.toFixed(6),
        pair.magnitude.toFixed(2)
      ].join(",")
    );
  }
  return rows.join("\n");
}

/**
 * Emits standard FITS WCS header text (TAN-SIP when SIP coefficients are fitted, else TAN)
 * directly importable by Siril, PixInsight, DS9, or Astropy.
 */
export function formatFitsWcsHeader(
  solution: PlateSolveSolution,
  photoName = "skyra-photo"
): string {
  const m = solution.projection;
  const crval1 = ((solution.centerRaHours * 15) % 360 + 360) % 360;
  const crval2 = solution.centerDecDeg;
  const crpix1 = (m.crpixX ?? m.width * 0.5) + 0.5;
  const crpix2 = m.height - (m.crpixY ?? m.height * 0.5) + 0.5;

  // Build CD matrix (deg/pixel) matching sky equatorial East (right) & North (up).
  const degPerPx = RAD_TO_DEG / Math.max(10, m.focalLengthPx);
  const sinR = Math.sin((solution.rollDeg * Math.PI) / 180);
  const cosR = Math.cos((solution.rollDeg * Math.PI) / 180);
  const cd11 = -degPerPx * cosR * m.parity;
  const cd12 = degPerPx * sinR;
  const cd21 = degPerPx * sinR * m.parity;
  const cd22 = degPerPx * cosR;
  const pixelScaleArcsec = degPerPx * 3600;

  const pixelSip = m.projectionKind === "tan-sip" ? convertTangentSipToPixelSip(m) : null;
  const ctype1 = pixelSip ? "'RA---TAN-SIP'" : "'RA---TAN'";
  const ctype2 = pixelSip ? "'DEC--TAN-SIP'" : "'DEC--TAN'";

  const cards: string[] = [
    padFitsCard("WCSAXES", "2", "Skyra offline astrometry WCS"),
    padFitsCard("CTYPE1", ctype1, "Projection along X axis"),
    padFitsCard("CTYPE2", ctype2, "Projection along Y axis"),
    padFitsCard("EQUINOX", "2000.0", "J2000 equatorial frame"),
    padFitsCard("LONPOLE", "180.0", "Native longitude of celestial pole"),
    padFitsCard("CRVAL1", formatFloat(crval1), "RA at reference pixel (deg)"),
    padFitsCard("CRVAL2", formatFloat(crval2), "Dec at reference pixel (deg)"),
    padFitsCard("CRPIX1", formatFloat(crpix1), "X reference pixel (1-based)"),
    padFitsCard("CRPIX2", formatFloat(crpix2), "Y reference pixel (1-based, bottom-up)"),
    padFitsCard("CD1_1", formatFloat(cd11), "dRA/dx (deg/px)"),
    padFitsCard("CD1_2", formatFloat(cd12), "dRA/dy (deg/px)"),
    padFitsCard("CD2_1", formatFloat(cd21), "dDec/dx (deg/px)"),
    padFitsCard("CD2_2", formatFloat(cd22), "dDec/dy (deg/px)"),
    padFitsCard("IMAGEW", String(m.width), "Solved frame width (px)"),
    padFitsCard("IMAGEH", String(m.height), "Solved frame height (px)")
  ];

  if (pixelSip) {
    const order = pixelSip.order;
    cards.push(padFitsCard("A_ORDER", String(order), "Forward SIP polynomial order"));
    cards.push(padFitsCard("A_2_0", formatFloat(pixelSip.a[0])));
    cards.push(padFitsCard("A_1_1", formatFloat(pixelSip.a[1])));
    cards.push(padFitsCard("A_0_2", formatFloat(pixelSip.a[2])));
    if (order === 3) {
      cards.push(padFitsCard("A_3_0", formatFloat(pixelSip.a[3])));
      cards.push(padFitsCard("A_2_1", formatFloat(pixelSip.a[4])));
      cards.push(padFitsCard("A_1_2", formatFloat(pixelSip.a[5])));
      cards.push(padFitsCard("A_0_3", formatFloat(pixelSip.a[6])));
    }
    cards.push(padFitsCard("B_ORDER", String(order), "Forward SIP polynomial order"));
    cards.push(padFitsCard("B_2_0", formatFloat(pixelSip.b[0])));
    cards.push(padFitsCard("B_1_1", formatFloat(pixelSip.b[1])));
    cards.push(padFitsCard("B_0_2", formatFloat(pixelSip.b[2])));
    if (order === 3) {
      cards.push(padFitsCard("B_3_0", formatFloat(pixelSip.b[3])));
      cards.push(padFitsCard("B_2_1", formatFloat(pixelSip.b[4])));
      cards.push(padFitsCard("B_1_2", formatFloat(pixelSip.b[5])));
      cards.push(padFitsCard("B_0_3", formatFloat(pixelSip.b[6])));
    }
    cards.push(padFitsCard("AP_ORDER", String(order), "Inverse SIP polynomial order"));
    cards.push(padFitsCard("AP_2_0", formatFloat(pixelSip.ap[0])));
    cards.push(padFitsCard("AP_1_1", formatFloat(pixelSip.ap[1])));
    cards.push(padFitsCard("AP_0_2", formatFloat(pixelSip.ap[2])));
    cards.push(padFitsCard("BP_ORDER", String(order), "Inverse SIP polynomial order"));
    cards.push(padFitsCard("BP_2_0", formatFloat(pixelSip.bp[0])));
    cards.push(padFitsCard("BP_1_1", formatFloat(pixelSip.bp[1])));
    cards.push(padFitsCard("BP_0_2", formatFloat(pixelSip.bp[2])));
  }

  cards.push(
    `COMMENT Solved by Skyra for ${photoName}`.slice(0, 80).padEnd(80, " "),
    `COMMENT Scale=${pixelScaleArcsec.toFixed(2)} arcsec/px RMS=${solution.residualRmsPx.toFixed(2)}px LogOdds=${solution.logOddsScore.toFixed(1)}`.slice(0, 80).padEnd(80, " "),
    "END".padEnd(80, " ")
  );

  return cards.join("\n");
}

export function formatSolutionJson(
  solution: PlateSolveSolution,
  photoName: string,
  extraction: StarExtractionResult | null
): string {
  const pixelScaleArcsec = (RAD_TO_DEG / Math.max(10, solution.focalLengthPx)) * 3600;
  return JSON.stringify(
    {
      photoName,
      centerRaHours: solution.centerRaHours,
      centerRaDeg: ((solution.centerRaHours * 15) % 360 + 360) % 360,
      centerDecDeg: solution.centerDecDeg,
      fovWidthDeg: solution.fovWidthDeg,
      fovHeightDeg: solution.fovHeightDeg,
      pixelScaleArcsecPerPx: Number(pixelScaleArcsec.toFixed(3)),
      rollDeg: solution.rollDeg,
      parity: solution.parity === -1 ? "mirrored" : "normal",
      projectionKind: solution.projection.projectionKind ?? "tan-sip",
      crpix: {
        x: solution.projection.crpixX ?? solution.projection.width * 0.5,
        y: solution.projection.crpixY ?? solution.projection.height * 0.5
      },
      radialK1: solution.radialK1,
      sip: solution.projection.sip ?? null,
      matchedInliers: solution.matchedInliers,
      checkedDetectedStars: solution.checkedDetectedStars,
      residualRmsPx: solution.residualRmsPx,
      logOddsScore: solution.logOddsScore,
      magnitudeRankCorr: solution.magnitudeRankCorr ?? null,
      photometricZeropoint: solution.photometricZeropoint ?? null,
      photometricZeropointErr: solution.photometricZeropointErr ?? null,
      indexSource: solution.indexSource ?? "runtime",
      confidenceTier: solution.confidenceTier,
      diagnostics: extraction?.quality ?? null,
      matchedStars: solution.matchedPairs.slice(0, 80),
      referenceBodies: solution.referenceBodies,
      unmatchedTransients: solution.unmatchedTransients ?? []
    },
    null,
    2
  );
}

/**
 * Generates a standalone vector SVG star-chart annotation overlay with RA/Dec grid,
 * constellations, DSOs, N/E compass indicator, and plate-scale legend.
 */
export function renderAnnotatedSvg(
  solution: PlateSolveSolution,
  annotations: PhotoOverlayAnnotations | null,
  photoName: string
): string {
  const w = solution.projection.width;
  const h = solution.projection.height;
  const arcsecPx = (RAD_TO_DEG / Math.max(10, solution.focalLengthPx)) * 3600;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(w)} ${String(h)}" width="${String(w)}" height="${String(h)}" font-family="Inter, system-ui, sans-serif">`,
    `<rect width="${String(w)}" height="${String(h)}" fill="#07101f" />`
  ];

  if (annotations) {
    for (const line of annotations.gridLines) {
      if (line.points.length < 2) continue;
      const d = line.points
        .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(" ");
      parts.push(`<path d="${d}" fill="none" stroke="rgba(125,211,252,0.28)" stroke-dasharray="4 4" stroke-width="1" />`);
    }
    for (const seg of annotations.constellationSegments) {
      parts.push(
        `<line x1="${seg.x1.toFixed(1)}" y1="${seg.y1.toFixed(1)}" x2="${seg.x2.toFixed(1)}" y2="${seg.y2.toFixed(1)}" stroke="rgba(125,211,252,0.75)" stroke-width="1.4" />`
      );
    }
    for (const lbl of annotations.constellationLabels) {
      parts.push(
        `<text x="${lbl.x.toFixed(1)}" y="${lbl.y.toFixed(1)}" fill="#7dd3fc" font-size="13" font-weight="600">${escapeXml(lbl.name.toUpperCase())}</text>`
      );
    }
    for (const dso of annotations.dsos) {
      parts.push(
        `<circle cx="${dso.x.toFixed(1)}" cy="${dso.y.toFixed(1)}" r="${Math.max(7, dso.radiusPx).toFixed(1)}" fill="none" stroke="#fbbf24" stroke-dasharray="4 3" stroke-width="1.2" />`,
        `<text x="${(dso.x + Math.max(7, dso.radiusPx) + 4).toFixed(1)}" y="${(dso.y + 4).toFixed(1)}" fill="#fde68a" font-size="11">${escapeXml(dso.name)}</text>`
      );
    }
  }

  for (const star of solution.visibleCatalogStars.slice(0, 260)) {
    const r = Math.max(1.2, Math.min(5.2, 4.4 - star.magnitude * 0.45));
    parts.push(
      `<circle cx="${star.x.toFixed(1)}" cy="${star.y.toFixed(1)}" r="${r.toFixed(1)}" fill="#e2e8f0" fill-opacity="0.88" />`
    );
    if (star.name && star.magnitude <= 3.6) {
      parts.push(
        `<text x="${(star.x + r + 4).toFixed(1)}" y="${(star.y + 4).toFixed(1)}" fill="#cbd5e1" font-size="11">${escapeXml(star.name)}</text>`
      );
    }
  }

  for (const t of solution.unmatchedTransients ?? []) {
    parts.push(
      `<polygon points="${t.x.toFixed(1)},${(t.y - 8).toFixed(1)} ${(t.x + 8).toFixed(1)},${t.y.toFixed(1)} ${t.x.toFixed(1)},${(t.y + 8).toFixed(1)} ${(t.x - 8).toFixed(1)},${t.y.toFixed(1)}" fill="none" stroke="#c084fc" stroke-width="1.5" />`
    );
  }

  // N/E orientation compass arrow anchored top-right.
  const cx = w - 48;
  const cy = 48;
  const nRad = (solution.rollDeg * Math.PI) / 180;
  const nx = cx + Math.sin(nRad) * 26;
  const ny = cy - Math.cos(nRad) * 26;
  const ex = cx - Math.cos(nRad) * 22 * solution.projection.parity;
  const ey = cy - Math.sin(nRad) * 22 * solution.projection.parity;
  parts.push(
    `<line x1="${String(cx)}" y1="${String(cy)}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#38bdf8" stroke-width="1.8" />`,
    `<text x="${(nx + 4).toFixed(1)}" y="${(ny + 4).toFixed(1)}" fill="#38bdf8" font-size="11" font-weight="600">N</text>`,
    `<line x1="${String(cx)}" y1="${String(cy)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="#94a3b8" stroke-width="1.4" />`,
    `<text x="${(ex + 4).toFixed(1)}" y="${(ey + 4).toFixed(1)}" fill="#94a3b8" font-size="10">E</text>`,
    `<rect x="12" y="${String(h - 34)}" width="${String(Math.min(w - 24, 520))}" height="24" rx="5" fill="rgba(2,6,23,0.78)" />`,
    `<text x="20" y="${String(h - 18)}" fill="#e2e8f0" font-size="11">${escapeXml(photoName)} · FOV ${solution.fovWidthDeg.toFixed(1)}° × ${solution.fovHeightDeg.toFixed(1)}° · ${arcsecPx.toFixed(1)}"/px · RMS ${solution.residualRmsPx.toFixed(1)}px</text>`,
    `</svg>`
  );

  return parts.join("\n");
}
