import { Body, Ecliptic, EclipticGeoMoon, GeoMoonState, GeoVector, MoonPhase, SunPosition } from "astronomy-engine";
import type { ObserverLocation } from "../coords/skyTransforms.ts";
import { unitCartesianToRaDec, type CartesianVec3 } from "./spatialGrid.ts";
import { INDIAN_NAKSHATRAS, type NakshatraAsterism } from "./nakshatras.ts";

export interface RashiInfo {
  readonly index: number;
  readonly name: string;
  readonly english: string;
  readonly sanskrit: string;
  readonly lord: string;
}

export interface LunarNodeSnapshot {
  readonly name: "Rahu" | "Ketu";
  readonly sanskrit: string;
  readonly siderealLonDeg: number;
  readonly rashi: RashiInfo;
  readonly nakshatra: NakshatraAsterism;
  readonly pada: 1 | 2 | 3 | 4;
  readonly unitPosition: CartesianVec3;
  readonly raHours: number;
  readonly decDeg: number;
}

export interface VedicPanchangSnapshot {
  readonly ayanamsaDeg: number;
  readonly paksha: "Shukla" | "Krishna";
  readonly tithiNumber: number;
  readonly tithiName: string;
  readonly karanaName: string;
  readonly bhadraActive: boolean;
  readonly panchakActive: boolean;
  readonly moonNakshatra: NakshatraAsterism;
  readonly moonPada: 1 | 2 | 3 | 4;
  readonly moonRashi: RashiInfo;
  readonly sunRashi: RashiInfo;
  readonly shaniRashi: RashiInfo;
  readonly sadeSati: {
    readonly settingRashi: RashiInfo;
    readonly peakRashi: RashiInfo;
    readonly risingRashi: RashiInfo;
    readonly dhaiyaFourthRashi: RashiInfo;
    readonly dhaiyaEighthRashi: RashiInfo;
  };
  readonly rahu: LunarNodeSnapshot;
  readonly ketu: LunarNodeSnapshot;
}

const FIRST_RASHI: RashiInfo = {
  index: 0,
  name: "Mesha",
  english: "Aries",
  sanskrit: "मेष",
  lord: "Mangal"
};

export const VEDIC_RASHIS: readonly RashiInfo[] = [
  FIRST_RASHI,
  { index: 1, name: "Vrishabha", english: "Taurus", sanskrit: "वृषभ", lord: "Shukra" },
  { index: 2, name: "Mithuna", english: "Gemini", sanskrit: "मिथुन", lord: "Budh" },
  { index: 3, name: "Karka", english: "Cancer", sanskrit: "कर्क", lord: "Chandra" },
  { index: 4, name: "Simha", english: "Leo", sanskrit: "सिंह", lord: "Surya" },
  { index: 5, name: "Kanya", english: "Virgo", sanskrit: "कन्या", lord: "Budh" },
  { index: 6, name: "Tula", english: "Libra", sanskrit: "तुला", lord: "Shukra" },
  { index: 7, name: "Vrishchika", english: "Scorpio", sanskrit: "वृश्चिक", lord: "Mangal" },
  { index: 8, name: "Dhanu", english: "Sagittarius", sanskrit: "धनु", lord: "Brihaspati" },
  { index: 9, name: "Makara", english: "Capricorn", sanskrit: "मकर", lord: "Shani" },
  { index: 10, name: "Kumbha", english: "Aquarius", sanskrit: "कुंभ", lord: "Shani" },
  { index: 11, name: "Meena", english: "Pisces", sanskrit: "मीन", lord: "Brihaspati" }
];

const TITHI_NAMES = [
  "Pratipada",
  "Dwitiya",
  "Tritiya",
  "Chaturthi",
  "Panchami",
  "Shashthi",
  "Saptami",
  "Ashtami",
  "Navami",
  "Dashami",
  "Ekadashi",
  "Dwadashi",
  "Trayodashi",
  "Chaturdashi"
] as const;

const MOVABLE_KARANAS = [
  "Bava",
  "Balava",
  "Kaulava",
  "Taitila",
  "Garaja",
  "Vanija",
  "Vishti (Bhadra)"
] as const;

const INDIA_LAT_MIN = 6.4;
const INDIA_LAT_MAX = 37.5;
const INDIA_LON_MIN = 68.0;
const INDIA_LON_MAX = 97.6;

const INDIAN_CITY_HINTS = new Set([
  "mumbai",
  "delhi",
  "new delhi",
  "kanpur",
  "bengaluru",
  "bangalore",
  "jaipur",
  "kolkata",
  "chennai",
  "hyderabad",
  "pune",
  "ahmedabad",
  "hanle",
  "ladakh",
  "leh",
  "spiti",
  "kavalur",
  "devasthal",
  "nainital",
  "udaipur",
  "varanasi",
  "lucknow",
  "bhopal",
  "indore",
  "kochi",
  "thiruvananthapuram"
]);

const ISRO_PATTERNS = [
  "CARTOSAT",
  "RESOURCESAT",
  "OCEANSAT",
  "RISAT",
  "GSAT",
  "INSAT",
  "IRNSS",
  "NAVIC",
  "ASTROSAT",
  "ADITYA",
  "PSLV",
  "GSLV",
  "LVM3",
  "XPOSAT",
  "SCATSAT",
  "SARAL",
  "MEGHA-TROPIQUES",
  "MICROSAT",
  "EOS-"
] as const;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const J2000_OBLIQUITY_RAD = 23.4392911 * DEG_TO_RAD;
const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
const TROPICAL_YEAR_MS = 365.24219 * 86_400_000;

function normalizeDeg(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

function rashiAt(index: number): RashiInfo {
  const wrapped = ((index % 12) + 12) % 12;
  return VEDIC_RASHIS[wrapped] ?? FIRST_RASHI;
}

function eclipticLonToEqUnit(lonDeg: number): CartesianVec3 {
  const rad = lonDeg * DEG_TO_RAD;
  const cosLon = Math.cos(rad);
  const sinLon = Math.sin(rad);
  return {
    x: cosLon,
    y: sinLon * Math.cos(J2000_OBLIQUITY_RAD),
    z: sinLon * Math.sin(J2000_OBLIQUITY_RAD)
  };
}

function karanaFromDiff(diffDeg: number): string {
  const halfTithi = Math.floor(normalizeDeg(diffDeg) / 6);
  if (halfTithi === 0) return "Kimstughna";
  if (halfTithi === 57) return "Shakuni";
  if (halfTithi === 58) return "Chatushpada";
  if (halfTithi === 59) return "Nagava";
  return MOVABLE_KARANAS[(halfTithi - 1) % 7] ?? "Bava";
}

function nakshatraAndPada(siderealLonDeg: number): {
  readonly nakshatra: NakshatraAsterism;
  readonly pada: 1 | 2 | 3 | 4;
} {
  const span = 360 / 27;
  const norm = normalizeDeg(siderealLonDeg);
  const idx = Math.min(26, Math.floor(norm / span));
  const padaSpan = span / 4;
  const pada = (Math.min(3, Math.floor((norm - idx * span) / padaSpan)) + 1) as 1 | 2 | 3 | 4;
  const fallbackNak: NakshatraAsterism = {
    id: "nak-01",
    name: "Ashwini",
    sanskrit: "अश्विनी",
    rashi: "Mesha",
    deity: "Ashwini Kumaras",
    ruler: "Ketu",
    groupLabel: "Beta-Gamma Arietis",
    center: { x: 0.85, y: 0.35, z: -0.39 },
    segments: []
  };
  return {
    nakshatra: INDIAN_NAKSHATRAS[idx] ?? fallbackNak,
    pada
  };
}

function computeTrueRahuTropicalLonDeg(date: Date): number {
  const state = GeoMoonState(date);
  const cosE = Math.cos(J2000_OBLIQUITY_RAD);
  const sinE = Math.sin(J2000_OBLIQUITY_RAD);

  const rx = state.x;
  const ry = state.y * cosE + state.z * sinE;
  const rz = -state.y * sinE + state.z * cosE;

  const vx = state.vx;
  const vy = state.vy * cosE + state.vz * sinE;
  const vz = -state.vy * sinE + state.vz * cosE;

  const hx = ry * vz - rz * vy;
  const hy = rz * vx - rx * vz;
  return normalizeDeg(Math.atan2(hx, -hy) * RAD_TO_DEG);
}

/**
 * Lahiri (Chitra Paksha) ayanamsa relative to J2000.0 (Spica at 180 deg sidereal).
 */
export function computeLahiriAyanamsaDeg(date: Date): number {
  const yearsFromJ2000 = (date.getTime() - J2000_MS) / TROPICAL_YEAR_MS;
  return 23.853 + (yearsFromJ2000 * 50.29) / 3600;
}

export function isIndiaLocation(observer: ObserverLocation, locationLabel?: string): boolean {
  const { latitudeDeg, longitudeDeg } = observer;
  if (
    latitudeDeg >= INDIA_LAT_MIN &&
    latitudeDeg <= INDIA_LAT_MAX &&
    longitudeDeg >= INDIA_LON_MIN &&
    longitudeDeg <= INDIA_LON_MAX
  ) {
    return true;
  }
  const normalized = locationLabel?.trim().toLowerCase() ?? "";
  if (!normalized) return false;
  if (normalized.includes("india")) return true;
  return INDIAN_CITY_HINTS.has(normalized);
}

export function isIndianSpacecraft(name: string): boolean {
  const upper = name.toUpperCase();
  return ISRO_PATTERNS.some((pattern) => upper.includes(pattern));
}

export function computeVedicPanchang(date: Date): VedicPanchangSnapshot {
  const ayanamsaDeg = computeLahiriAyanamsaDeg(date);
  const sunTrop = SunPosition(date).elon;
  const moonTrop = EclipticGeoMoon(date).lon;
  const shaniTrop = Ecliptic(GeoVector(Body.Saturn, date, false)).elon;
  const rahuTrop = computeTrueRahuTropicalLonDeg(date);

  const sunSidereal = normalizeDeg(sunTrop - ayanamsaDeg);
  const moonSidereal = normalizeDeg(moonTrop - ayanamsaDeg);
  const shaniSidereal = normalizeDeg(shaniTrop - ayanamsaDeg);
  const rahuSidereal = normalizeDeg(rahuTrop - ayanamsaDeg);
  const ketuSidereal = normalizeDeg(rahuSidereal + 180);

  const diffDeg = normalizeDeg(MoonPhase(date));
  const rawTithi = Math.floor(diffDeg / 12) + 1;
  const paksha: "Shukla" | "Krishna" = rawTithi <= 15 ? "Shukla" : "Krishna";
  const tithiNumber = rawTithi <= 15 ? rawTithi : rawTithi - 15;
  const tithiName =
    rawTithi === 15
      ? "Purnima"
      : rawTithi === 30
        ? "Amavasya"
        : (TITHI_NAMES[tithiNumber - 1] ?? "Pratipada");

  const karanaName = karanaFromDiff(diffDeg);
  const bhadraActive = karanaName === "Vishti (Bhadra)";
  const panchakActive = moonSidereal >= 293.3333;

  const moonNak = nakshatraAndPada(moonSidereal);
  const moonRashi = rashiAt(Math.floor(moonSidereal / 30));
  const sunRashi = rashiAt(Math.floor(sunSidereal / 30));
  const shaniIdx = Math.floor(shaniSidereal / 30);
  const shaniRashi = rashiAt(shaniIdx);

  const buildNode = (
    name: "Rahu" | "Ketu",
    sanskrit: string,
    tropLon: number,
    siderealLon: number
  ): LunarNodeSnapshot => {
    const unitPosition = eclipticLonToEqUnit(tropLon);
    const { raHours, decDeg } = unitCartesianToRaDec(unitPosition);
    const nak = nakshatraAndPada(siderealLon);
    return {
      name,
      sanskrit,
      siderealLonDeg: siderealLon,
      rashi: rashiAt(Math.floor(siderealLon / 30)),
      nakshatra: nak.nakshatra,
      pada: nak.pada,
      unitPosition,
      raHours,
      decDeg
    };
  };

  return {
    ayanamsaDeg,
    paksha,
    tithiNumber,
    tithiName,
    karanaName,
    bhadraActive,
    panchakActive,
    moonNakshatra: moonNak.nakshatra,
    moonPada: moonNak.pada,
    moonRashi,
    sunRashi,
    shaniRashi,
    sadeSati: {
      settingRashi: rashiAt(shaniIdx - 1),
      peakRashi: shaniRashi,
      risingRashi: rashiAt(shaniIdx + 1),
      dhaiyaFourthRashi: rashiAt(shaniIdx - 3),
      dhaiyaEighthRashi: rashiAt(shaniIdx - 7)
    },
    rahu: buildNode("Rahu", "राहु", rahuTrop, rahuSidereal),
    ketu: buildNode("Ketu", "केतु", normalizeDeg(rahuTrop + 180), ketuSidereal)
  };
}
