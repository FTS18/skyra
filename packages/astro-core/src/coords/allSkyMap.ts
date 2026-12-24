export type AllSkyFrame = "equatorial" | "galactic";

export interface AllSkyPoint {
  readonly x: number;
  readonly y: number;
}

export interface SkyLandmark {
  readonly id: string;
  readonly label: string;
  readonly raDeg: number;
  readonly decDeg: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const OBLIQUITY_RAD = 23.4392911 * DEG_TO_RAD;

// Standard Hipparcos J2000 equatorial-to-galactic rotation matrix rows.
const EQ_TO_GAL = [
  [-0.0548755604162154, -0.873437090234885, -0.4838350155487132],
  [0.4941094278755837, -0.4448296299600112, 0.7469822444972189],
  [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669]
] as const;

export const SKY_LANDMARKS: readonly SkyLandmark[] = [
  { id: "m31", label: "M31", raDeg: 10.6847, decDeg: 41.2687 },
  { id: "m42", label: "M42", raDeg: 83.8221, decDeg: -5.3911 },
  { id: "m45", label: "M45", raDeg: 56.75, decDeg: 24.1167 },
  { id: "rosette", label: "Rosette", raDeg: 98.0, decDeg: 5.05 },
  { id: "ngc6992", label: "Veil", raDeg: 314.08, decDeg: 31.66 },
  { id: "ngc7000", label: "NGC 7000", raDeg: 314.7, decDeg: 44.33 },
  { id: "sgr", label: "Gal. Center", raDeg: 266.4168, decDeg: -29.0078 },
  { id: "m8", label: "M8", raDeg: 270.92, decDeg: -24.38 },
  { id: "m51", label: "M51", raDeg: 202.4696, decDeg: 47.1953 },
  { id: "m81", label: "M81", raDeg: 148.8882, decDeg: 69.0653 },
  { id: "m13", label: "M13", raDeg: 250.4235, decDeg: 36.4613 },
  { id: "virgo", label: "Virgo/M87", raDeg: 187.7059, decDeg: 12.3911 },
  { id: "carina", label: "Carina", raDeg: 161.265, decDeg: -59.867 },
  { id: "lmc", label: "LMC", raDeg: 80.8942, decDeg: -69.7561 },
  { id: "smc", label: "SMC", raDeg: 13.1583, decDeg: -72.8003 },
  { id: "m1", label: "M1", raDeg: 83.6331, decDeg: 22.0145 }
];

export function wrapLon360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function eqToGalacticDeg(raDeg: number, decDeg: number): { readonly lDeg: number; readonly bDeg: number } {
  const ra = wrapLon360(raDeg) * DEG_TO_RAD;
  const dec = Math.max(-90, Math.min(90, decDeg)) * DEG_TO_RAD;
  const c = Math.cos(dec);
  const x = c * Math.cos(ra);
  const y = c * Math.sin(ra);
  const z = Math.sin(dec);
  const gx = EQ_TO_GAL[0][0] * x + EQ_TO_GAL[0][1] * y + EQ_TO_GAL[0][2] * z;
  const gy = EQ_TO_GAL[1][0] * x + EQ_TO_GAL[1][1] * y + EQ_TO_GAL[1][2] * z;
  const gz = EQ_TO_GAL[2][0] * x + EQ_TO_GAL[2][1] * y + EQ_TO_GAL[2][2] * z;
  return {
    lDeg: wrapLon360(Math.atan2(gy, gx) * RAD_TO_DEG),
    bDeg: Math.asin(Math.max(-1, Math.min(1, gz))) * RAD_TO_DEG
  };
}

export function galacticToEqDeg(lDeg: number, bDeg: number): { readonly raDeg: number; readonly decDeg: number } {
  const l = wrapLon360(lDeg) * DEG_TO_RAD;
  const b = Math.max(-90, Math.min(90, bDeg)) * DEG_TO_RAD;
  const c = Math.cos(b);
  const gx = c * Math.cos(l);
  const gy = c * Math.sin(l);
  const gz = Math.sin(b);
  // Transpose of orthogonal matrix inverts EQ_TO_GAL.
  const x = EQ_TO_GAL[0][0] * gx + EQ_TO_GAL[1][0] * gy + EQ_TO_GAL[2][0] * gz;
  const y = EQ_TO_GAL[0][1] * gx + EQ_TO_GAL[1][1] * gy + EQ_TO_GAL[2][1] * gz;
  const z = EQ_TO_GAL[0][2] * gx + EQ_TO_GAL[1][2] * gy + EQ_TO_GAL[2][2] * gz;
  return {
    raDeg: wrapLon360(Math.atan2(y, x) * RAD_TO_DEG),
    decDeg: Math.asin(Math.max(-1, Math.min(1, z))) * RAD_TO_DEG
  };
}

// Projects onto normalized Mollweide ellipse (x, y in [-1, 1]); increasing longitude runs left per sky-chart convention.
export function projectMollweide(lonDeg: number, latDeg: number, centerLonDeg: number): AllSkyPoint {
  let dLon = wrapLon360(lonDeg - centerLonDeg);
  if (dLon > 180) dLon -= 360;
  const phi = Math.max(-90, Math.min(90, latDeg)) * DEG_TO_RAD;
  if (Math.abs(phi) >= Math.PI / 2 - 1e-12) {
    return { x: 0, y: phi >= 0 ? 1 : -1 };
  }
  const target = Math.PI * Math.sin(phi);
  let theta = phi;
  for (let i = 0; i < 8; i += 1) {
    const denom = 2 + 2 * Math.cos(2 * theta);
    if (Math.abs(denom) < 1e-12) break;
    const delta = (2 * theta + Math.sin(2 * theta) - target) / denom;
    theta -= delta;
    if (Math.abs(delta) < 1e-11) break;
  }
  return { x: -(dLon / 180) * Math.cos(theta), y: Math.sin(theta) };
}

export function unprojectMollweide(x: number, y: number, centerLonDeg: number): { readonly lonDeg: number; readonly latDeg: number } | null {
  if (x * x + y * y > 1) return null;
  const clampedY = Math.max(-1, Math.min(1, y));
  const theta = Math.asin(clampedY);
  const cosTheta = Math.cos(theta);
  if (Math.abs(cosTheta) < 1e-9) {
    return { lonDeg: wrapLon360(centerLonDeg), latDeg: clampedY >= 0 ? 90 : -90 };
  }
  const sinPhi = Math.max(-1, Math.min(1, (2 * theta + Math.sin(2 * theta)) / Math.PI));
  const dLon = -(x / cosTheta) * 180;
  if (Math.abs(dLon) > 180.001) return null;
  return { lonDeg: wrapLon360(centerLonDeg + dLon), latDeg: Math.asin(sinPhi) * RAD_TO_DEG };
}

export function projectSkyCoords(raDeg: number, decDeg: number, frame: AllSkyFrame): AllSkyPoint {
  if (frame === "galactic") {
    const { lDeg, bDeg } = eqToGalacticDeg(raDeg, decDeg);
    return projectMollweide(lDeg, bDeg, 0);
  }
  return projectMollweide(wrapLon360(raDeg), decDeg, 180);
}

export function unprojectSkyCoords(
  x: number,
  y: number,
  frame: AllSkyFrame
): { readonly raDeg: number; readonly decDeg: number; readonly lonDeg: number; readonly latDeg: number } | null {
  const pt = unprojectMollweide(x, y, frame === "galactic" ? 0 : 180);
  if (!pt) return null;
  if (frame === "galactic") {
    const eq = galacticToEqDeg(pt.lonDeg, pt.latDeg);
    return { raDeg: eq.raDeg, decDeg: eq.decDeg, lonDeg: pt.lonDeg, latDeg: pt.latDeg };
  }
  return { raDeg: pt.lonDeg, decDeg: pt.latDeg, lonDeg: pt.lonDeg, latDeg: pt.latDeg };
}

export function splitPolylineOnSeam(pts: readonly AllSkyPoint[], maxJumpX = 0.65): AllSkyPoint[][] {
  const out: AllSkyPoint[][] = [];
  let current: AllSkyPoint[] = [];
  for (const pt of pts) {
    const prev = current[current.length - 1];
    if (prev && Math.abs(pt.x - prev.x) > maxJumpX) {
      if (current.length >= 2) out.push(current);
      current = [pt];
    } else {
      current.push(pt);
    }
  }
  if (current.length >= 2) out.push(current);
  return out;
}

export function buildEclipticPolyline(frame: AllSkyFrame, steps = 120): AllSkyPoint[][] {
  const pts: AllSkyPoint[] = [];
  const sinE = Math.sin(OBLIQUITY_RAD);
  const cosE = Math.cos(OBLIQUITY_RAD);
  for (let i = 0; i <= steps; i += 1) {
    const lam = (i / steps) * Math.PI * 2;
    const raDeg = wrapLon360(Math.atan2(cosE * Math.sin(lam), Math.cos(lam)) * RAD_TO_DEG);
    const decDeg = Math.asin(Math.max(-1, Math.min(1, sinE * Math.sin(lam)))) * RAD_TO_DEG;
    pts.push(projectSkyCoords(raDeg, decDeg, frame));
  }
  return splitPolylineOnSeam(pts);
}

export function buildGreatCirclePolyline(latDeg: number, sourceFrame: AllSkyFrame, targetFrame: AllSkyFrame, steps = 120): AllSkyPoint[][] {
  const pts: AllSkyPoint[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const lon = (i / steps) * 360;
    const eq = sourceFrame === "galactic" ? galacticToEqDeg(lon, latDeg) : { raDeg: lon, decDeg: latDeg };
    pts.push(projectSkyCoords(eq.raDeg, eq.decDeg, targetFrame));
  }
  return splitPolylineOnSeam(pts);
}
