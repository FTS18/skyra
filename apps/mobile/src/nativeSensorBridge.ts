import { normalizeQuaternion, type QuaternionTuple } from "@skyra/astro-core";

export interface NativeOrientationEvent {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
  readonly accuracyDeg: number;
  readonly timestampMs: number;
}

export interface NativePluginHandle {
  remove: () => Promise<void>;
}

export interface SkyraSensorPluginApi {
  startSensors: (options: { readonly rateHz: number }) => Promise<void>;
  stopSensors: () => Promise<void>;
  addListener: (
    eventName: "orientation",
    callback: (event: NativeOrientationEvent) => void
  ) => Promise<NativePluginHandle>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    readonly isNativePlatform?: () => boolean;
    readonly Plugins?: {
      readonly SkyraSensor?: SkyraSensorPluginApi;
    };
  };
}

export function getNativeSkyraSensorPlugin(): SkyraSensorPluginApi | null {
  if (typeof window === "undefined") return null;
  const cap = (window as CapacitorWindow).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.SkyraSensor ?? null;
}

export function nativeEventToWorldQuaternion(event: NativeOrientationEvent): QuaternionTuple {
  return normalizeQuaternion({
    x: event.x,
    y: event.y,
    z: event.z,
    w: event.w
  });
}
