import { raDecToUnitCartesian, unitCartesianToRaDec, type CartesianVec3 } from "./spatialGrid.ts";

export interface MeteorShowerTarget {
  readonly id: string;
  readonly name: string;
  readonly peakLabel: string;
  readonly peakMonth: number;
  readonly peakDay: number;
  readonly zhr: number;
  readonly velocityKmS: number;
  readonly raHours: number;
  readonly decDeg: number;
  readonly unitPosition: CartesianVec3;
  readonly parentBody: string;
}

export interface CometTarget {
  readonly id: string;
  readonly name: string;
  readonly raHours: number;
  readonly decDeg: number;
  readonly magnitude: number;
  readonly distanceAu: number;
  readonly sunDistanceAu: number;
  readonly unitPosition: CartesianVec3;
  readonly tailDirectionEq: CartesianVec3;
  readonly orbitPeriodYears: number;
}

export interface CometSeed {
  readonly id: string;
  readonly name: string;
  readonly qAu: number;
  readonly e: number;
  readonly incDeg: number;
  readonly omegaDeg: number;
  readonly nodeDeg: number;
  readonly tpJd: number;
  readonly absMagH: number;
  readonly slopeG: number;
  readonly orbitPeriodYears: number;
}

interface MeteorSeed {
  readonly id: string;
  readonly name: string;
  readonly peakLabel: string;
  readonly peakMonth: number;
  readonly peakDay: number;
  readonly zhr: number;
  readonly velocityKmS: number;
  readonly raHours: number;
  readonly decDeg: number;
  readonly parentBody: string;
}

const METEOR_SEEDS: readonly MeteorSeed[] = [
  {
    id: "shower-qua",
    name: "Quadrantids",
    peakLabel: "Jan 3–4",
    peakMonth: 1,
    peakDay: 4,
    zhr: 120,
    velocityKmS: 41,
    raHours: 15.33,
    decDeg: 49,
    parentBody: "2003 EH1"
  },
  {
    id: "shower-lyr",
    name: "Lyrids",
    peakLabel: "Apr 22–23",
    peakMonth: 4,
    peakDay: 22,
    zhr: 18,
    velocityKmS: 49,
    raHours: 18.07,
    decDeg: 34,
    parentBody: "C/1861 G1 Thatcher"
  },
  {
    id: "shower-eta",
    name: "Eta Aquariids",
    peakLabel: "May 5–6",
    peakMonth: 5,
    peakDay: 6,
    zhr: 50,
    velocityKmS: 66,
    raHours: 22.53,
    decDeg: -1,
    parentBody: "1P/Halley"
  },
  {
    id: "shower-sda",
    name: "Delta Aquariids",
    peakLabel: "Jul 29–30",
    peakMonth: 7,
    peakDay: 30,
    zhr: 25,
    velocityKmS: 41,
    raHours: 22.67,
    decDeg: -16,
    parentBody: "96P/Machholz"
  },
  {
    id: "shower-per",
    name: "Perseids",
    peakLabel: "Aug 12–13",
    peakMonth: 8,
    peakDay: 12,
    zhr: 100,
    velocityKmS: 59,
    raHours: 3.2,
    decDeg: 58,
    parentBody: "109P/Swift-Tuttle"
  },
  {
    id: "shower-ori",
    name: "Orionids",
    peakLabel: "Oct 21–22",
    peakMonth: 10,
    peakDay: 21,
    zhr: 20,
    velocityKmS: 66,
    raHours: 6.33,
    decDeg: 16,
    parentBody: "1P/Halley"
  },
  {
    id: "shower-leo",
    name: "Leonids",
    peakLabel: "Nov 17–18",
    peakMonth: 11,
    peakDay: 17,
    zhr: 15,
    velocityKmS: 71,
    raHours: 10.13,
    decDeg: 22,
    parentBody: "55P/Tempel-Tuttle"
  },
  {
    id: "shower-gem",
    name: "Geminids",
    peakLabel: "Dec 13–14",
    peakMonth: 12,
    peakDay: 14,
    zhr: 150,
    velocityKmS: 35,
    raHours: 7.47,
    decDeg: 33,
    parentBody: "3200 Phaethon"
  },
  {
    id: "shower-urs",
    name: "Ursids",
    peakLabel: "Dec 21–22",
    peakMonth: 12,
    peakDay: 22,
    zhr: 10,
    velocityKmS: 33,
    raHours: 14.47,
    decDeg: 76,
    parentBody: "8P/Tuttle"
  }
];

export const METEOR_SHOWERS: readonly MeteorShowerTarget[] = METEOR_SEEDS.map((s) => ({
  ...s,
  unitPosition: raDecToUnitCartesian(s.raHours, s.decDeg)
}));

export function isMeteorShowerActive(shower: MeteorShowerTarget, date: Date): boolean {
  const year = date.getUTCFullYear();
  const peakMs = Date.UTC(year, shower.peakMonth - 1, shower.peakDay);
  const diffDays = Math.abs(date.getTime() - peakMs) / 86_400_000;
  return diffDays <= 10 || diffDays >= 355;
}

export const FALLBACK_COMET_SEEDS: readonly CometSeed[] = [
  {
    id: "comet-12p",
    name: "12P/Pons-Brooks",
    qAu: 0.781,
    e: 0.954,
    incDeg: 74.19,
    omegaDeg: 199.0,
    nodeDeg: 255.86,
    tpJd: 2460421.7,
    absMagH: 5.0,
    slopeG: 3.4,
    orbitPeriodYears: 71.2
  },
  {
    id: "comet-c2023a3",
    name: "C/2023 A3 (Tsuchinshan-ATLAS)",
    qAu: 0.391,
    e: 0.999,
    incDeg: 139.11,
    omegaDeg: 308.49,
    nodeDeg: 21.56,
    tpJd: 2460581.2,
    absMagH: 4.5,
    slopeG: 3.2,
    orbitPeriodYears: 80000
  },
  {
    id: "comet-2p",
    name: "2P/Encke",
    qAu: 0.336,
    e: 0.848,
    incDeg: 11.78,
    omegaDeg: 186.55,
    nodeDeg: 334.57,
    tpJd: 2460239.8,
    absMagH: 10.2,
    slopeG: 3.8,
    orbitPeriodYears: 3.3
  },
  {
    id: "comet-1p",
    name: "1P/Halley",
    qAu: 0.586,
    e: 0.967,
    incDeg: 162.26,
    omegaDeg: 111.33,
    nodeDeg: 58.42,
    tpJd: 2446470.9,
    absMagH: 5.5,
    slopeG: 4.0,
    orbitPeriodYears: 75.3
  },
  {
    id: "comet-67p",
    name: "67P/Churyumov-Gerasimenko",
    qAu: 1.211,
    e: 0.65,
    incDeg: 3.87,
    omegaDeg: 22.14,
    nodeDeg: 36.33,
    tpJd: 2459520.9,
    absMagH: 10.4,
    slopeG: 3.5,
    orbitPeriodYears: 6.44
  }
];

const DEG_TO_RAD = Math.PI / 180;
const OBLIQUITY_J2000_RAD = 23.439291 * DEG_TO_RAD;
const COS_OBL = Math.cos(OBLIQUITY_J2000_RAD);
const SIN_OBL = Math.sin(OBLIQUITY_J2000_RAD);
const GAUSS_K = 0.01720209895;
const MPC_LINE_RE =
  /^([A-Za-z0-9]{4,12})\s+(\d{4})\s+(\d{2})\s+(\d+(?:\.\d+)?)\s+(\d+\.\d+)\s+(\d+\.\d+)\s+(\d+\.\d+)\s+(\d+\.\d+)\s+(\d+\.\d+)\s+\d{8}\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(.+)$/;

function toJulianDay(date: Date): number {
  return date.getTime() / 86_400_000 + 2440587.5;
}

function eclipticToEquatorial(x: number, y: number, z: number): CartesianVec3 {
  const eqX = x;
  const eqY = y * COS_OBL - z * SIN_OBL;
  const eqZ = y * SIN_OBL + z * COS_OBL;
  return { x: eqX, y: -eqZ, z: eqY };
}

function earthHeliocentricEq(jd: number): { readonly x: number; readonly y: number; readonly z: number } {
  const n = jd - 2451545.0;
  const g = (357.528 + 0.9856003 * n) * DEG_TO_RAD;
  const l = (280.46 + 0.9856474 * n) * DEG_TO_RAD;
  const lambda = l + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG_TO_RAD;
  const r = 1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g);
  const xe = r * Math.cos(lambda);
  const ye = r * Math.sin(lambda);
  return { x: xe, y: ye * COS_OBL, z: ye * SIN_OBL };
}

function solveOrbitalPlane(seed: CometSeed, jd: number): { readonly x: number; readonly y: number } {
  const dtDays = jd - seed.tpJd;
  if (seed.e < 0.9999) {
    const a = seed.qAu / (1 - seed.e);
    const n = GAUSS_K / Math.pow(a, 1.5);
    const rawM = n * dtDays;
    const m = Math.atan2(Math.sin(rawM), Math.cos(rawM));
    let eccentric = m;
    for (let iter = 0; iter < 8; iter += 1) {
      const f = eccentric - seed.e * Math.sin(eccentric) - m;
      const fp = 1 - seed.e * Math.cos(eccentric);
      eccentric -= f / fp;
    }
    return {
      x: a * (Math.cos(eccentric) - seed.e),
      y: a * Math.sqrt(1 - seed.e * seed.e) * Math.sin(eccentric)
    };
  }

  if (seed.e <= 1.0001) {
    const w = (1.5 * GAUSS_K * dtDays) / (Math.SQRT2 * Math.pow(seed.qAu, 1.5));
    const y = Math.cbrt(w + Math.sqrt(w * w + 1));
    const d = y - 1 / y;
    return {
      x: seed.qAu * (1 - d * d),
      y: 2 * seed.qAu * d
    };
  }

  const a = seed.qAu / (seed.e - 1);
  const n = GAUSS_K / Math.pow(a, 1.5);
  const m = n * dtDays;
  let hyp = Math.sign(m) * Math.log((2 * Math.abs(m)) / seed.e + 1.8);
  for (let iter = 0; iter < 10; iter += 1) {
    const f = seed.e * Math.sinh(hyp) - hyp - m;
    const fp = seed.e * Math.cosh(hyp) - 1;
    hyp -= f / fp;
  }
  return {
    x: a * (seed.e - Math.cosh(hyp)),
    y: a * Math.sqrt(seed.e * seed.e - 1) * Math.sinh(hyp)
  };
}

export function parseMpcComets(mpcText: string): readonly CometSeed[] {
  const seeds: CometSeed[] = [];
  for (const rawLine of mpcText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = MPC_LINE_RE.exec(line);
    if (!match) continue;

    const code = match[1];
    const year = Number(match[2]);
    const month = Number(match[3]);
    const dayFloat = Number(match[4]);
    const qAu = Number(match[5]);
    const e = Number(match[6]);
    const omegaDeg = Number(match[7]);
    const nodeDeg = Number(match[8]);
    const incDeg = Number(match[9]);
    const absMagH = Number(match[10]);
    const slopeG = Number(match[11]);
    const rawName = (match[12] ?? "").replace(/\s{2,}.*$/, "").trim();
    if (!code || !rawName || !Number.isFinite(qAu) || qAu <= 0 || !Number.isFinite(e)) continue;

    const wholeDay = Math.floor(dayFloat);
    const fracMs = (dayFloat - wholeDay) * 86_400_000;
    const tpJd = (Date.UTC(year, month - 1, wholeDay) + fracMs) / 86_400_000 + 2440587.5;
    const a = e < 0.999 ? qAu / (1 - e) : 0;
    const periodYears = e < 0.999 ? Math.round(Math.pow(a, 1.5) * 10) / 10 : 10000;

    seeds.push({
      id: `comet-${code.toLowerCase()}`,
      name: rawName,
      qAu,
      e,
      incDeg,
      omegaDeg,
      nodeDeg,
      tpJd,
      absMagH,
      slopeG,
      orbitPeriodYears: periodYears
    });
  }
  return seeds;
}

export function getCometHeliocentricEcliptic(
  seed: CometSeed,
  date: Date
): { readonly x: number; readonly y: number; readonly z: number } {
  const jd = toJulianDay(date);
  const { x: orbX, y: orbY } = solveOrbitalPlane(seed, jd);
  const w = seed.omegaDeg * DEG_TO_RAD;
  const om = seed.nodeDeg * DEG_TO_RAD;
  const inc = seed.incDeg * DEG_TO_RAD;
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const cosOm = Math.cos(om);
  const sinOm = Math.sin(om);
  const cosI = Math.cos(inc);
  const sinI = Math.sin(inc);

  return {
    x: (cosW * cosOm - sinW * sinOm * cosI) * orbX + (-sinW * cosOm - cosW * sinOm * cosI) * orbY,
    y: (cosW * sinOm + sinW * cosOm * cosI) * orbX + (-sinW * sinOm + cosW * cosOm * cosI) * orbY,
    z: sinW * sinI * orbX + cosW * sinI * orbY
  };
}

export function propagateComets(
  date: Date,
  seeds: readonly CometSeed[] = FALLBACK_COMET_SEEDS
): readonly CometTarget[] {
  const jd = toJulianDay(date);
  const earth = earthHeliocentricEq(jd);
  const earthThree = { x: earth.x, y: earth.z, z: -earth.y };

  return seeds.map((seed) => {
    const ecl = getCometHeliocentricEcliptic(seed, date);
    const helio = eclipticToEquatorial(ecl.x, ecl.y, ecl.z);
    const geoX = helio.x - earthThree.x;
    const geoY = helio.y - earthThree.y;
    const geoZ = helio.z - earthThree.z;

    const distAu = Math.max(0.05, Math.hypot(geoX, geoY, geoZ));
    const sunDistAu = Math.max(0.05, Math.hypot(helio.x, helio.y, helio.z));
    const unitPosition: CartesianVec3 = { x: geoX / distAu, y: geoY / distAu, z: geoZ / distAu };
    const { raHours, decDeg } = unitCartesianToRaDec(unitPosition);
    const tailDirectionEq: CartesianVec3 = {
      x: helio.x / sunDistAu,
      y: helio.y / sunDistAu,
      z: helio.z / sunDistAu
    };
    const magnitude =
      seed.absMagH + 5 * Math.log10(distAu) + 2.5 * seed.slopeG * Math.log10(sunDistAu);

    return {
      id: seed.id,
      name: seed.name,
      raHours,
      decDeg,
      magnitude: Math.round(magnitude * 10) / 10,
      distanceAu: Math.round(distAu * 100) / 100,
      sunDistanceAu: Math.round(sunDistAu * 100) / 100,
      unitPosition,
      tailDirectionEq,
      orbitPeriodYears: seed.orbitPeriodYears
    };
  });
}
