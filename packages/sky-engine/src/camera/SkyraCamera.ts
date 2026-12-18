import { PerspectiveCamera, Quaternion, Vector3 } from "three";
import type { QuaternionTuple } from "@skyra/astro-core";

export interface CameraViewState {
  readonly altitudeDeg: number;
  readonly azimuthDeg: number;
  readonly fovDeg: number;
}

interface FlyToAnimation {
  readonly startAzRad: number;
  readonly startAltRad: number;
  readonly targetAzRad: number;
  readonly targetAltRad: number;
  readonly startFovDeg: number;
  readonly targetFovDeg: number;
  readonly startTimeMs: number;
  readonly durationMs: number;
}

const INITIAL_FOV_DEG = 78;
const MIN_FOV_DEG = 0.05;
const MAX_FOV_DEG = 120;
const MIN_ALT_RAD = -1.562;
const MAX_ALT_RAD = 1.562;
const DRAG_DAMPING = 10;
const FOV_SMOOTHING = 14;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const TWO_PI = Math.PI * 2;

function normalizeAngleDiff(from: number, to: number): number {
  let diff = (to - from) % TWO_PI;
  if (diff > Math.PI) diff -= TWO_PI;
  if (diff < -Math.PI) diff += TWO_PI;
  return diff;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class SkyraCamera {
  public readonly threeCamera: PerspectiveCamera;

  private azimuthRad = 0;
  private altitudeRad = 0.35;
  private minDragAltRad = -0.55;
  private velAzimuth = 0;
  private velAltitude = 0;
  private currentFovDeg = INITIAL_FOV_DEG;
  private targetFovDeg = INITIAL_FOV_DEG;
  private flyTo: FlyToAnimation | null = null;
  private sensorQuat: Quaternion | null = null;

  private readonly scratchForward = new Vector3();
  private readonly scratchTarget = new Vector3();
  private readonly scratchUp = new Vector3(0, 1, 0);
  private readonly scratchQuatA = new Quaternion();
  private readonly scratchQuatB = new Quaternion();

  public constructor() {
    this.threeCamera = new PerspectiveCamera(INITIAL_FOV_DEG, 1, 0.1, 400);
    this.syncThreeCamera();
  }

  public setAspect(aspect: number): void {
    if (aspect <= 0 || !Number.isFinite(aspect)) return;
    this.threeCamera.aspect = aspect;
    this.threeCamera.updateProjectionMatrix();
  }

  public setSubHorizonUnlocked(unlocked: boolean): void {
    this.minDragAltRad = unlocked ? MIN_ALT_RAD : -0.55;
    if (!unlocked && this.altitudeRad < this.minDragAltRad) {
      this.altitudeRad = this.minDragAltRad;
      this.velAltitude = 0;
      this.syncThreeCamera();
    }
  }

  public applyDragDelta(dxPixels: number, dyPixels: number, viewportHeight: number): void {
    this.flyTo = null;
    const height = Math.max(200, viewportHeight);
    const fovRad = this.currentFovDeg * DEG_TO_RAD;
    const radPerPixel = (2 * Math.tan(fovRad / 2)) / height;

    const dAz = -dxPixels * radPerPixel;
    const dAlt = dyPixels * radPerPixel;

    this.azimuthRad = (this.azimuthRad + dAz + TWO_PI) % TWO_PI;
    this.altitudeRad = Math.max(this.minDragAltRad, Math.min(MAX_ALT_RAD, this.altitudeRad + dAlt));
    this.velAzimuth = dAz * 18;
    this.velAltitude = dAlt * 18;
  }

  public applyZoomDelta(wheelDeltaY: number): void {
    const scale = Math.exp(wheelDeltaY * 0.0012);
    this.targetFovDeg = Math.max(MIN_FOV_DEG, Math.min(MAX_FOV_DEG, this.targetFovDeg * scale));
  }

  public setFovDeg(fovDeg: number): void {
    this.targetFovDeg = Math.max(MIN_FOV_DEG, Math.min(MAX_FOV_DEG, fovDeg));
  }

  public setSensorQuaternion(quat: QuaternionTuple | null): void {
    if (!quat) {
      if (this.sensorQuat) {
        this.scratchForward.set(0, 0, -1).applyQuaternion(this.sensorQuat);
        this.altitudeRad = Math.max(
          MIN_ALT_RAD,
          Math.min(MAX_ALT_RAD, Math.asin(Math.max(-1, Math.min(1, this.scratchForward.y))))
        );
        this.azimuthRad =
          (Math.atan2(this.scratchForward.x, -this.scratchForward.z) + TWO_PI) % TWO_PI;
        this.sensorQuat = null;
      }
      return;
    }

    if (!this.sensorQuat) this.sensorQuat = new Quaternion();
    this.sensorQuat.set(quat.x, quat.y, quat.z, quat.w);
    this.flyTo = null;
    this.velAzimuth = 0;
    this.velAltitude = 0;
    this.syncThreeCamera();
  }

  public setHorizontalInstant(altitudeDeg: number, azimuthDeg: number): void {
    this.flyTo = null;
    this.velAzimuth = 0;
    this.velAltitude = 0;
    this.altitudeRad = Math.max(MIN_ALT_RAD, Math.min(MAX_ALT_RAD, altitudeDeg * DEG_TO_RAD));
    this.azimuthRad = (((azimuthDeg % 360) + 360) % 360) * DEG_TO_RAD;
    this.syncThreeCamera();
  }

  public flyToHorizontal(
    altitudeDeg: number,
    azimuthDeg: number,
    targetFovDeg?: number,
    durationMs = 850
  ): void {
    const clampedAlt = Math.max(MIN_ALT_RAD, Math.min(MAX_ALT_RAD, altitudeDeg * DEG_TO_RAD));
    const normAz = (((azimuthDeg % 360) + 360) % 360) * DEG_TO_RAD;

    this.velAzimuth = 0;
    this.velAltitude = 0;
    this.flyTo = {
      startAzRad: this.azimuthRad,
      startAltRad: this.altitudeRad,
      targetAzRad: normAz,
      targetAltRad: clampedAlt,
      startFovDeg: this.currentFovDeg,
      targetFovDeg:
        targetFovDeg !== undefined
          ? Math.max(MIN_FOV_DEG, Math.min(MAX_FOV_DEG, targetFovDeg))
          : this.targetFovDeg,
      startTimeMs: performance.now(),
      durationMs
    };
  }

  public update(dtSeconds: number, nowMs: number): void {
    if (this.flyTo) {
      this.stepFlyTo(nowMs);
    } else {
      this.stepInertia(dtSeconds);
    }

    const fovAlpha = 1 - Math.exp(-FOV_SMOOTHING * dtSeconds);
    if (Math.abs(this.targetFovDeg - this.currentFovDeg) > 1e-4) {
      this.currentFovDeg += (this.targetFovDeg - this.currentFovDeg) * fovAlpha;
      this.threeCamera.fov = this.currentFovDeg;
      this.threeCamera.updateProjectionMatrix();
    }

    this.syncThreeCamera();
  }

  public getViewState(): CameraViewState {
    return {
      altitudeDeg: this.altitudeRad * RAD_TO_DEG,
      azimuthDeg: ((this.azimuthRad * RAD_TO_DEG) % 360 + 360) % 360,
      fovDeg: this.currentFovDeg
    };
  }

  private stepFlyTo(nowMs: number): void {
    if (!this.flyTo) return;
    const rawT = Math.min(1, (nowMs - this.flyTo.startTimeMs) / this.flyTo.durationMs);
    const t = easeInOutCubic(rawT);

    this.directionToQuaternion(this.flyTo.startAltRad, this.flyTo.startAzRad, this.scratchQuatA);
    this.directionToQuaternion(this.flyTo.targetAltRad, this.flyTo.targetAzRad, this.scratchQuatB);
    this.scratchQuatA.slerp(this.scratchQuatB, t);

    this.scratchForward.set(0, 0, -1).applyQuaternion(this.scratchQuatA);
    const ny = Math.max(-1, Math.min(1, this.scratchForward.y));
    this.altitudeRad = Math.asin(ny);
    this.azimuthRad = (Math.atan2(this.scratchForward.x, -this.scratchForward.z) + TWO_PI) % TWO_PI;

    if (rawT > 0.999) {
      const diff = normalizeAngleDiff(this.azimuthRad, this.flyTo.targetAzRad);
      this.azimuthRad = (this.azimuthRad + diff + TWO_PI) % TWO_PI;
      this.altitudeRad = this.flyTo.targetAltRad;
    }

    this.targetFovDeg =
      this.flyTo.startFovDeg + (this.flyTo.targetFovDeg - this.flyTo.startFovDeg) * t;

    if (rawT >= 1) {
      this.flyTo = null;
    }
  }

  private stepInertia(dtSeconds: number): void {
    if (Math.abs(this.velAzimuth) < 1e-5 && Math.abs(this.velAltitude) < 1e-5) {
      return;
    }
    this.azimuthRad = (this.azimuthRad + this.velAzimuth * dtSeconds + TWO_PI) % TWO_PI;
    this.altitudeRad = Math.max(
      this.minDragAltRad,
      Math.min(MAX_ALT_RAD, this.altitudeRad + this.velAltitude * dtSeconds)
    );
    const decay = Math.exp(-DRAG_DAMPING * dtSeconds);
    this.velAzimuth *= decay;
    this.velAltitude *= decay;
  }

  private directionToQuaternion(altRad: number, azRad: number, out: Quaternion): void {
    const cosAlt = Math.cos(altRad);
    this.scratchTarget.set(
      cosAlt * Math.sin(azRad),
      Math.sin(altRad),
      -cosAlt * Math.cos(azRad)
    );
    this.threeCamera.position.set(0, 0, 0);
    this.threeCamera.up.copy(this.scratchUp);
    this.threeCamera.lookAt(this.scratchTarget);
    out.copy(this.threeCamera.quaternion);
  }

  private syncThreeCamera(): void {
    this.threeCamera.position.set(0, 0, 0);
    if (this.sensorQuat) {
      this.threeCamera.quaternion.copy(this.sensorQuat);
      this.scratchForward.set(0, 0, -1).applyQuaternion(this.sensorQuat);
      this.altitudeRad = Math.asin(Math.max(-1, Math.min(1, this.scratchForward.y)));
      this.azimuthRad =
        (Math.atan2(this.scratchForward.x, -this.scratchForward.z) + TWO_PI) % TWO_PI;
      return;
    }

    const cosAlt = Math.cos(this.altitudeRad);
    this.scratchTarget.set(
      cosAlt * Math.sin(this.azimuthRad),
      Math.sin(this.altitudeRad),
      -cosAlt * Math.cos(this.azimuthRad)
    );
    this.threeCamera.up.copy(this.scratchUp);
    this.threeCamera.lookAt(this.scratchTarget);
  }
}
