import { Quaternion, Vector3, type PerspectiveCamera } from "three";
import {
  applyAtmosphericRefractionDeg,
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

export interface PickSkyOptions {
  readonly isTouch?: boolean;
  readonly viewportHeightPx?: number;
  readonly refractionActive?: boolean;
  readonly clipBelowHorizon?: boolean;
}

export interface PickSkyResult {
  readonly object: SelectedSkyObject | null;
  readonly angularDistanceDeg: number;
  readonly coneDeg: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function unrefractRayWorld(rayWorld: Vector3): Vector3 {
  const sinAlt = Math.max(-1, Math.min(1, rayWorld.y));
  const apparentAltDeg = Math.asin(sinAlt) * RAD_TO_DEG;
  if (apparentAltDeg <= -1.5 || apparentAltDeg >= 55) return rayWorld;

  const liftDeg = applyAtmosphericRefractionDeg(apparentAltDeg) - apparentAltDeg;
  if (liftDeg <= 0.005) return rayWorld;

  const trueAltRad = Math.max(-Math.PI * 0.499, (apparentAltDeg - liftDeg) * DEG_TO_RAD);
  const horizLen = Math.hypot(rayWorld.x, rayWorld.z);
  if (horizLen < 1e-6) return rayWorld;

  const nextHoriz = Math.cos(trueAltRad) / horizLen;
  return new Vector3(rayWorld.x * nextHoriz, Math.sin(trueAltRad), rayWorld.z * nextHoriz);
}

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
  meteorShowers: readonly MeteorShowerTarget[] = [],
  options: PickSkyOptions = {}
): Promise<PickSkyResult> {
  camera.updateMatrixWorld();
  const rawRayWorld = new Vector3(ndcX, ndcY, 0.5).unproject(camera).normalize();
  const viewportH = Math.max(200, options.viewportHeightPx ?? 720);
  const hitRadiusPx = options.isTouch ? 24 : 14;
  const degPerPx = ((2 * Math.tan((camera.fov * DEG_TO_RAD) / 2)) / viewportH) * RAD_TO_DEG;
  const coneDeg = Math.max(0.08, Math.min(2.6, hitRadiusPx * degPerPx));

  if (options.clipBelowHorizon && rawRayWorld.y < -0.005) {
    return { object: null, angularDistanceDeg: Number.POSITIVE_INFINITY, coneDeg };
  }

  const rayWorld = options.refractionActive ? unrefractRayWorld(rawRayWorld) : rawRayWorld;
  const invSky = new Quaternion().copy(skyQuat).invert();
  const rayEqVec = rayWorld.clone().applyQuaternion(invSky).normalize();
  const rayEq: CartesianVec3 = { x: rayEqVec.x, y: rayEqVec.y, z: rayEqVec.z };

  interface Candidate {
    readonly score: number;
    readonly angleDeg: number;
    readonly worldY?: number;
    readonly build: () => SelectedSkyObject;
  }

  let best: Candidate | null = null;
  const consider = (candidate: Candidate) => {
    if (options.clipBelowHorizon && candidate.worldY !== undefined && candidate.worldY < -0.01) {
      return;
    }
    if (!best || candidate.score < best.score) {
      best = candidate;
    }
  };

  for (const planet of planets) {
    const dot =
      planet.unitPosition.x * rayEq.x +
      planet.unitPosition.y * rayEq.y +
      planet.unitPosition.z * rayEq.z;
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
    if (angleDeg <= coneDeg * 1.25) {
      const worldVec = new Vector3(
        planet.unitPosition.x,
        planet.unitPosition.y,
        planet.unitPosition.z
      ).applyQuaternion(skyQuat);
      consider({
        score: angleDeg * 0.85,
        angleDeg,
        worldY: worldVec.y,
        build: () => ({
          id: planet.id,
          name: planet.name,
          kind: "planet",
          magnitude: planet.magnitude,
          raHours: planet.raHours,
          decDeg: planet.decDeg,
          horizontal: unitCartesianToHorizontal({ x: worldVec.x, y: worldVec.y, z: worldVec.z }),
          unitPosition: planet.unitPosition,
          phaseFraction: planet.phaseFraction
        })
      });
    }
  }

  for (const sat of satellites) {
    const dot =
      sat.unitHorizontal.x * rawRayWorld.x +
      sat.unitHorizontal.y * rawRayWorld.y +
      sat.unitHorizontal.z * rawRayWorld.z;
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
    if (angleDeg <= coneDeg * 1.9) {
      consider({
        score: angleDeg * 0.7,
        angleDeg,
        worldY: sat.unitHorizontal.y,
        build: () => buildSelectedSatellite(sat, skyQuat)
      });
    }
  }

  for (const comet of comets) {
    const dot =
      comet.unitPosition.x * rayEq.x +
      comet.unitPosition.y * rayEq.y +
      comet.unitPosition.z * rayEq.z;
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
    if (angleDeg <= coneDeg * 1.1) {
      const worldVec = new Vector3(
        comet.unitPosition.x,
        comet.unitPosition.y,
        comet.unitPosition.z
      ).applyQuaternion(skyQuat);
      consider({
        score: angleDeg,
        angleDeg,
        worldY: worldVec.y,
        build: () => ({
          id: comet.id,
          name: comet.name,
          kind: "comet",
          magnitude: comet.magnitude,
          raHours: comet.raHours,
          decDeg: comet.decDeg,
          horizontal: unitCartesianToHorizontal({ x: worldVec.x, y: worldVec.y, z: worldVec.z }),
          unitPosition: comet.unitPosition,
          cometDistanceAu: comet.distanceAu,
          cometPeriodYears: comet.orbitPeriodYears
        })
      });
    }
  }

  for (const shower of meteorShowers) {
    const dot =
      shower.unitPosition.x * rayEq.x +
      shower.unitPosition.y * rayEq.y +
      shower.unitPosition.z * rayEq.z;
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
    if (angleDeg <= coneDeg * 1.1) {
      const worldVec = new Vector3(
        shower.unitPosition.x,
        shower.unitPosition.y,
        shower.unitPosition.z
      ).applyQuaternion(skyQuat);
      consider({
        score: angleDeg,
        angleDeg,
        worldY: worldVec.y,
        build: () => ({
          id: shower.id,
          name: shower.name,
          kind: "meteor",
          magnitude: 2.0,
          raHours: shower.raHours,
          decDeg: shower.decDeg,
          horizontal: unitCartesianToHorizontal({ x: worldVec.x, y: worldVec.y, z: worldVec.z }),
          unitPosition: shower.unitPosition,
          meteorZhr: shower.zhr,
          meteorPeak: shower.peakLabel,
          meteorVelocityKmS: shower.velocityKmS
        })
      });
    }
  }

  const maxDsoMag = 5.5 + Math.max(0, 75 - camera.fov) * 0.09;
  for (const dso of dsos) {
    if (dso.magnitude > maxDsoMag) continue;
    const dot =
      dso.unitPosition.x * rayEq.x +
      dso.unitPosition.y * rayEq.y +
      dso.unitPosition.z * rayEq.z;
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
    if (angleDeg <= coneDeg) {
      const worldVec = new Vector3(
        dso.unitPosition.x,
        dso.unitPosition.y,
        dso.unitPosition.z
      ).applyQuaternion(skyQuat);
      consider({
        score: angleDeg + Math.max(0, dso.magnitude - 2) * (coneDeg * 0.06),
        angleDeg,
        worldY: worldVec.y,
        build: () => ({
          id: `dso-${dso.id}`,
          name: dso.name,
          kind: "dso",
          magnitude: dso.magnitude,
          raHours: dso.raHours,
          decDeg: dso.decDeg,
          horizontal: unitCartesianToHorizontal({ x: worldVec.x, y: worldVec.y, z: worldVec.z }),
          unitPosition: dso.unitPosition,
          dsoType: dso.dsoType,
          ...(dso.dim ? { dim: dso.dim } : {})
        })
      });
    }
  }

  const effectiveStarMag = camera.fov > 50 ? Math.min(maxStarMagnitude, 5.8) : maxStarMagnitude;
  const star = await worker.pickCone(rayEq, coneDeg, effectiveStarMag);
  if (star) {
    const dot =
      star.unitPosition.x * rayEq.x +
      star.unitPosition.y * rayEq.y +
      star.unitPosition.z * rayEq.z;
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
    const worldVec = new Vector3(
      star.unitPosition.x,
      star.unitPosition.y,
      star.unitPosition.z
    ).applyQuaternion(skyQuat);
    consider({
      score: angleDeg + Math.max(0, star.magnitude + 1) * (coneDeg * 0.08),
      angleDeg,
      worldY: worldVec.y,
      build: () => {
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
    });
  }

  const picked = best as Candidate | null;
  if (!picked) {
    return { object: null, angularDistanceDeg: Number.POSITIVE_INFINITY, coneDeg };
  }
  return { object: picked.build(), angularDistanceDeg: picked.angleDeg, coneDeg };
}
