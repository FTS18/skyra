import { Quaternion, Vector3, type PerspectiveCamera } from "three";
import {
  unitCartesianToHorizontal,
  unitCartesianToRaDec,
  type CartesianVec3,
  type CometTarget,
  type HorizontalCoords,
  type MeteorShowerTarget,
  type SatelliteCategory,
  type SolarSystemTarget
} from "@skyra/astro-core";
import type { DsoCatalogItem } from "../core/DsoLayer.ts";
import type { CatalogWorkerClient } from "../workers/CatalogWorkerClient.ts";
import type { SatelliteVisibleEntry } from "../workers/satelliteProtocol.ts";

export interface SelectedSkyObject {
  readonly id: string;
  readonly rawNumericId?: number;
  readonly name: string;
  readonly kind: "planet" | "dso" | "star" | "constellation" | "comet" | "meteor" | "satellite";
  readonly magnitude: number;
  readonly raHours: number;
  readonly decDeg: number;
  readonly horizontal: HorizontalCoords;
  readonly unitPosition: CartesianVec3;
  readonly phaseFraction?: number;
  readonly dsoType?: string;
  readonly dim?: string;
  readonly cometDistanceAu?: number;
  readonly cometPeriodYears?: number;
  readonly meteorZhr?: number;
  readonly meteorPeak?: string;
  readonly meteorVelocityKmS?: number;
  readonly noradId?: number;
  readonly orbitHeightKm?: number;
  readonly speedKmS?: number;
  readonly rangeKm?: number;
  readonly isSunlit?: boolean;
  readonly satelliteCategory?: SatelliteCategory;
}

const RAD_TO_DEG = 180 / Math.PI;

export function buildSelectedSatellite(
  sat: SatelliteVisibleEntry,
  skyQuat: Quaternion
): SelectedSkyObject {
  const invSky = new Quaternion().copy(skyQuat).invert();
  const eqVec = new Vector3(
    sat.unitHorizontal.x,
    sat.unitHorizontal.y,
    sat.unitHorizontal.z
  )
    .applyQuaternion(invSky)
    .normalize();
  const unitPosition: CartesianVec3 = { x: eqVec.x, y: eqVec.y, z: eqVec.z };
  const eq = unitCartesianToRaDec(unitPosition);
  const magEstimate = sat.category === "station" ? -1.8 : sat.category === "visual" ? 2.4 : 5.2;

  return {
    id: `sat-${String(sat.noradId)}`,
    name: sat.name,
    kind: "satellite",
    magnitude: magEstimate,
    raHours: eq.raHours,
    decDeg: eq.decDeg,
    horizontal: { altitudeDeg: sat.altitudeDeg, azimuthDeg: sat.azimuthDeg },
    unitPosition,
    noradId: sat.noradId,
    orbitHeightKm: sat.orbitHeightKm,
    speedKmS: sat.speedKmS,
    rangeKm: sat.rangeKm,
    isSunlit: sat.isSunlit,
    satelliteCategory: sat.category
  };
}

export async function pickSkyObjectAtNdc(
  ndcX: number,
  ndcY: number,
  camera: PerspectiveCamera,
  skyQuat: Quaternion,
  planets: readonly SolarSystemTarget[],
  dsos: readonly DsoCatalogItem[],
  satellites: readonly SatelliteVisibleEntry[],
  namesById: ReadonlyMap<number, string>,
  worker: CatalogWorkerClient,
  maxStarMagnitude: number,
  comets: readonly CometTarget[] = [],
  meteorShowers: readonly MeteorShowerTarget[] = []
): Promise<SelectedSkyObject | null> {
  camera.updateMatrixWorld();
  const rayWorld = new Vector3(ndcX, ndcY, 0.5).unproject(camera).normalize();
  const invSky = new Quaternion().copy(skyQuat).invert();
  const rayEqVec = rayWorld.clone().applyQuaternion(invSky).normalize();
  const rayEq: CartesianVec3 = { x: rayEqVec.x, y: rayEqVec.y, z: rayEqVec.z };

  const coneDeg = Math.max(0.35, Math.min(3.5, camera.fov * 0.045));

  let bestPlanet: SolarSystemTarget | null = null;
  let bestPlanetAngle = coneDeg * 1.4;

  for (const planet of planets) {
    const dot =
      planet.unitPosition.x * rayEq.x +
      planet.unitPosition.y * rayEq.y +
      planet.unitPosition.z * rayEq.z;
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
    if (angleDeg < bestPlanetAngle) {
      bestPlanetAngle = angleDeg;
      bestPlanet = planet;
    }
  }

  if (bestPlanet) {
    const worldVec = new Vector3(
      bestPlanet.unitPosition.x,
      bestPlanet.unitPosition.y,
      bestPlanet.unitPosition.z
    ).applyQuaternion(skyQuat);
    return {
      id: bestPlanet.id,
      name: bestPlanet.name,
      kind: "planet",
      magnitude: bestPlanet.magnitude,
      raHours: bestPlanet.raHours,
      decDeg: bestPlanet.decDeg,
      horizontal: unitCartesianToHorizontal({ x: worldVec.x, y: worldVec.y, z: worldVec.z }),
      unitPosition: bestPlanet.unitPosition,
      phaseFraction: bestPlanet.phaseFraction
    };
  }

  let bestSat: SatelliteVisibleEntry | null = null;
  let bestSatAngle = coneDeg * 1.25;

  for (const sat of satellites) {
    const dot =
      sat.unitHorizontal.x * rayWorld.x +
      sat.unitHorizontal.y * rayWorld.y +
      sat.unitHorizontal.z * rayWorld.z;
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
    if (angleDeg < bestSatAngle) {
      bestSatAngle = angleDeg;
      bestSat = sat;
    }
  }

  if (bestSat) {
    return buildSelectedSatellite(bestSat, skyQuat);
  }

  let bestComet: CometTarget | null = null;
  let bestCometAngle = coneDeg * 1.25;
  for (const comet of comets) {
    const dot =
      comet.unitPosition.x * rayEq.x +
      comet.unitPosition.y * rayEq.y +
      comet.unitPosition.z * rayEq.z;
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
    if (angleDeg < bestCometAngle) {
      bestCometAngle = angleDeg;
      bestComet = comet;
    }
  }
  if (bestComet) {
    const worldVec = new Vector3(
      bestComet.unitPosition.x,
      bestComet.unitPosition.y,
      bestComet.unitPosition.z
    ).applyQuaternion(skyQuat);
    return {
      id: bestComet.id,
      name: bestComet.name,
      kind: "comet",
      magnitude: bestComet.magnitude,
      raHours: bestComet.raHours,
      decDeg: bestComet.decDeg,
      horizontal: unitCartesianToHorizontal({ x: worldVec.x, y: worldVec.y, z: worldVec.z }),
      unitPosition: bestComet.unitPosition,
      cometDistanceAu: bestComet.distanceAu,
      cometPeriodYears: bestComet.orbitPeriodYears
    };
  }

  let bestShower: MeteorShowerTarget | null = null;
  let bestShowerAngle = coneDeg * 1.25;
  for (const shower of meteorShowers) {
    const dot =
      shower.unitPosition.x * rayEq.x +
      shower.unitPosition.y * rayEq.y +
      shower.unitPosition.z * rayEq.z;
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
    if (angleDeg < bestShowerAngle) {
      bestShowerAngle = angleDeg;
      bestShower = shower;
    }
  }
  if (bestShower) {
    const worldVec = new Vector3(
      bestShower.unitPosition.x,
      bestShower.unitPosition.y,
      bestShower.unitPosition.z
    ).applyQuaternion(skyQuat);
    return {
      id: bestShower.id,
      name: bestShower.name,
      kind: "meteor",
      magnitude: 2.0,
      raHours: bestShower.raHours,
      decDeg: bestShower.decDeg,
      horizontal: unitCartesianToHorizontal({ x: worldVec.x, y: worldVec.y, z: worldVec.z }),
      unitPosition: bestShower.unitPosition,
      meteorZhr: bestShower.zhr,
      meteorPeak: bestShower.peakLabel,
      meteorVelocityKmS: bestShower.velocityKmS
    };
  }

  const maxDsoMag = 5.5 + Math.max(0, 75 - camera.fov) * 0.09;
  let bestDso: DsoCatalogItem | null = null;
  let bestDsoAngle = coneDeg * 1.1;

  for (const dso of dsos) {
    if (dso.magnitude > maxDsoMag) break;
    const dot =
      dso.unitPosition.x * rayEq.x +
      dso.unitPosition.y * rayEq.y +
      dso.unitPosition.z * rayEq.z;
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
    if (angleDeg < bestDsoAngle) {
      bestDsoAngle = angleDeg;
      bestDso = dso;
    }
  }

  if (bestDso) {
    const worldVec = new Vector3(
      bestDso.unitPosition.x,
      bestDso.unitPosition.y,
      bestDso.unitPosition.z
    ).applyQuaternion(skyQuat);
    return {
      id: `dso-${bestDso.id}`,
      name: bestDso.name,
      kind: "dso",
      magnitude: bestDso.magnitude,
      raHours: bestDso.raHours,
      decDeg: bestDso.decDeg,
      horizontal: unitCartesianToHorizontal({ x: worldVec.x, y: worldVec.y, z: worldVec.z }),
      unitPosition: bestDso.unitPosition,
      dsoType: bestDso.dsoType,
      ...(bestDso.dim ? { dim: bestDso.dim } : {})
    };
  }

  const effectiveStarMag = camera.fov > 50 ? Math.min(maxStarMagnitude, 5.8) : maxStarMagnitude;
  const star = await worker.pickCone(rayEq, coneDeg, effectiveStarMag);
  if (!star) return null;

  const worldVec = new Vector3(
    star.unitPosition.x,
    star.unitPosition.y,
    star.unitPosition.z
  ).applyQuaternion(skyQuat);
  const { raHours, decDeg } = unitCartesianToRaDec(star.unitPosition);
  const label = namesById.get(star.id) ?? `HIP ${String(star.id)}`;

  return {
    id: `star-${String(star.id)}`,
    rawNumericId: star.id,
    name: label,
    kind: "star",
    magnitude: star.magnitude,
    raHours,
    decDeg,
    horizontal: unitCartesianToHorizontal({ x: worldVec.x, y: worldVec.y, z: worldVec.z }),
    unitPosition: star.unitPosition
  };
}
