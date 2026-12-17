import type { CartesianVec3 } from "./spatialGrid.ts";

export type LunarFeatureKind = "mare" | "crater" | "landing" | "basin";

export interface LunarFeature {
  readonly id: string;
  readonly name: string;
  readonly kind: LunarFeatureKind;
  readonly latDeg: number;
  readonly lonDeg: number;
}

const DEG_TO_RAD = Math.PI / 180;

export const LUNAR_FEATURES: readonly LunarFeature[] = [
  { id: "lunar-mare-tranq", name: "Mare Tranquillitatis", kind: "mare", latDeg: 8.5, lonDeg: 31.4 },
  { id: "lunar-mare-seren", name: "Mare Serenitatis", kind: "mare", latDeg: 28.0, lonDeg: 17.5 },
  { id: "lunar-mare-imbrium", name: "Mare Imbrium", kind: "mare", latDeg: 32.8, lonDeg: -15.6 },
  { id: "lunar-ocean-procellarum", name: "Oceanus Procellarum", kind: "basin", latDeg: 18.4, lonDeg: -57.4 },
  { id: "lunar-mare-crisium", name: "Mare Crisium", kind: "mare", latDeg: 17.0, lonDeg: 59.1 },
  { id: "lunar-tycho", name: "Tycho", kind: "crater", latDeg: -43.3, lonDeg: -11.4 },
  { id: "lunar-copernicus", name: "Copernicus", kind: "crater", latDeg: 9.6, lonDeg: -20.1 },
  { id: "lunar-kepler", name: "Kepler", kind: "crater", latDeg: 8.1, lonDeg: -38.0 },
  { id: "lunar-aristarchus", name: "Aristarchus", kind: "crater", latDeg: 23.7, lonDeg: -47.4 },
  { id: "lunar-plato", name: "Plato", kind: "crater", latDeg: 51.6, lonDeg: -9.3 },
  { id: "lunar-clavius", name: "Clavius", kind: "crater", latDeg: -58.4, lonDeg: -14.4 },
  { id: "lunar-apollo11", name: "Apollo 11", kind: "landing", latDeg: 0.67, lonDeg: 23.47 }
];

export function selenographicToMoonLocal(latDeg: number, lonDeg: number): CartesianVec3 {
  const latRad = latDeg * DEG_TO_RAD;
  const lonRad = lonDeg * DEG_TO_RAD;
  const cosLat = Math.cos(latRad);
  return {
    x: cosLat * Math.cos(lonRad),
    y: Math.sin(latRad),
    z: -cosLat * Math.sin(lonRad)
  };
}
