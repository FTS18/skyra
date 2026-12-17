import { unitCartesianToRaDec, type CartesianVec3 } from "./spatialGrid.ts";

const JRLL = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4] as const;
const JPLL = [1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7] as const;
const QUARTER_PI = Math.PI / 4;
const TWO_PI = Math.PI * 2;
const Z_POLAR_CAP = 2 / 3;

export function encodeNestedPixel(order: number, face: number, ix: number, iy: number): number {
  let interleave = 0;
  for (let bit = 0; bit < order; bit += 1) {
    const bx = (ix >> bit) & 1;
    const by = (iy >> bit) & 1;
    interleave += (bx + by * 2) * 4 ** bit;
  }
  return face * 4 ** order + interleave;
}

export function decodeNestedPixel(
  order: number,
  ipix: number
): { readonly face: number; readonly ix: number; readonly iy: number } {
  const nside = 1 << order;
  const facePixels = nside * nside;
  const face = Math.floor(ipix / facePixels);
  let rem = ipix - face * facePixels;
  let ix = 0;
  let iy = 0;

  for (let bit = 0; bit < order; bit += 1) {
    const twoBits = rem & 3;
    ix |= (twoBits & 1) << bit;
    iy |= ((twoBits >> 1) & 1) << bit;
    rem = Math.floor(rem / 4);
  }

  return { face, ix, iy };
}

export function vecToHealpixNest(order: number, eqVec: CartesianVec3): number {
  const { raHours, decDeg } = unitCartesianToRaDec(eqVec);
  const phi = (raHours / 12) * Math.PI;
  const z = Math.max(-1, Math.min(1, Math.sin((decDeg * Math.PI) / 180)));
  const za = Math.abs(z);
  const tt = (((phi % TWO_PI) + TWO_PI) % TWO_PI) / QUARTER_PI * 0.5;

  const nside = 1 << order;
  let face = 0;
  let ix = 0;
  let iy = 0;

  if (za <= Z_POLAR_CAP) {
    const temp1 = nside * (0.5 + tt);
    const temp2 = nside * z * 0.75;
    const jp = Math.floor(temp1 - temp2);
    const jm = Math.floor(temp1 + temp2);
    const ifp = Math.floor(jp / nside);
    const ifm = Math.floor(jm / nside);

    if (ifp === ifm) {
      face = ifp === 4 ? 4 : ifp + 4;
    } else if (ifp < ifm) {
      face = ifp;
    } else {
      face = ifm + 8;
    }

    ix = jm & (nside - 1);
    iy = nside - (jp & (nside - 1)) - 1;
  } else {
    const ntt = Math.min(3, Math.floor(tt));
    const tp = tt - ntt;
    const tmp = nside * Math.sqrt(3 * (1 - za));
    const jp = Math.floor(tp * tmp);
    const jm = Math.floor((1 - tp) * tmp);
    const clampedJp = Math.min(jp, nside - 1);
    const clampedJm = Math.min(jm, nside - 1);

    if (z >= 0) {
      face = ntt;
      ix = nside - clampedJm - 1;
      iy = nside - clampedJp - 1;
    } else {
      face = ntt + 8;
      ix = clampedJp;
      iy = clampedJm;
    }
  }

  return encodeNestedPixel(order, face, ix, iy);
}

export function healpixFracToEqCartesian(
  face: number,
  fx: number,
  fy: number
): CartesianVec3 {
  const jrll = JRLL[face] ?? 2;
  const jpll = JPLL[face] ?? 1;
  const jr = jrll - fx - fy;

  let z = 0;
  let phi = 0;

  if (jr < 1) {
    const nr = Math.max(1e-9, jr);
    z = 1 - (nr * nr) / 3;
    phi = QUARTER_PI * (jpll + (fx - fy) / nr);
  } else if (jr > 3) {
    const nr = Math.max(1e-9, 4 - jr);
    z = -(1 - (nr * nr) / 3);
    phi = QUARTER_PI * (jpll + (fx - fy) / nr);
  } else {
    z = (2 - jr) * Z_POLAR_CAP;
    phi = QUARTER_PI * (jpll + fx - fy);
  }

  const sinTheta = Math.sqrt(Math.max(0, 1 - z * z));
  return {
    x: sinTheta * Math.cos(phi),
    y: z,
    z: -sinTheta * Math.sin(phi)
  };
}

export function computeHealpixTileCenter(order: number, ipix: number): CartesianVec3 {
  const nside = 1 << order;
  const { face, ix, iy } = decodeNestedPixel(order, ipix);
  return healpixFracToEqCartesian(face, (ix + 0.5) / nside, (iy + 0.5) / nside);
}

export function queryVisibleHealpixTiles(
  order: number,
  centerEq: CartesianVec3,
  fovDeg: number,
  aspect: number
): number[] {
  const nside = 1 << order;
  const tileRadiusDeg = 58 / nside;
  const viewHalfDiagDeg = Math.hypot(fovDeg * 0.5, fovDeg * 0.5 * Math.max(1, aspect));
  const searchRadiusRad = ((viewHalfDiagDeg + tileRadiusDeg * 1.45) * Math.PI) / 180;
  const minDot = Math.cos(Math.min(Math.PI, searchRadiusRad));

  const centerPix = vecToHealpixNest(order, centerEq);
  const visited = new Set<number>([centerPix]);
  const queue: number[] = [centerPix];
  const visible: Array<{ readonly ipix: number; readonly dot: number }> = [];

  while (queue.length > 0 && visible.length < 48) {
    const current = queue.shift();
    if (current === undefined) break;

    const cVec = computeHealpixTileCenter(order, current);
    const dot = cVec.x * centerEq.x + cVec.y * centerEq.y + cVec.z * centerEq.z;
    if (dot < minDot && current !== centerPix) continue;
    visible.push({ ipix: current, dot });

    const { face, ix, iy } = decodeNestedPixel(order, current);
    const neighborOffsets = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [1, 1],
      [-1, 1],
      [1, -1]
    ] as const;

    for (const [dx, dy] of neighborOffsets) {
      const nx = ix + dx;
      const ny = iy + dy;
      let neighborPix: number;

      if (nx >= 0 && nx < nside && ny >= 0 && ny < nside) {
        neighborPix = encodeNestedPixel(order, face, nx, ny);
      } else {
        const probe = healpixFracToEqCartesian(
          face,
          Math.max(-0.5 / nside, Math.min(1 + 0.5 / nside, (nx + 0.5) / nside)),
          Math.max(-0.5 / nside, Math.min(1 + 0.5 / nside, (ny + 0.5) / nside))
        );
        neighborPix = vecToHealpixNest(order, probe);
      }

      if (!visited.has(neighborPix)) {
        visited.add(neighborPix);
        queue.push(neighborPix);
      }
    }
  }

  visible.sort((a, b) => b.dot - a.dot);
  return visible.map((v) => v.ipix);
}
