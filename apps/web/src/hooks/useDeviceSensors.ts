import {
  complementaryFilterStep,
  deviceOrientationToWorldQuaternion,
  type QuaternionTuple
} from "@skyra/astro-core";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

interface PermissionCapableEvent {
  requestPermission?: () => Promise<"granted" | "denied">;
}

interface SafariDeviceOrientationEvent extends DeviceOrientationEvent {
  readonly webkitCompassHeading?: number;
}

export interface UseDeviceSensorsOptions {
  readonly videoRef: RefObject<HTMLVideoElement | null>;
  readonly onOrientationQuat: (quat: QuaternionTuple | null) => void;
  readonly onArModeChange: (enabled: boolean) => void;
}

const DEG_TO_RAD = Math.PI / 180;

async function requestMotionPermissions(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const orientationCtor = window.DeviceOrientationEvent as unknown as PermissionCapableEvent | undefined;
  const motionCtor = window.DeviceMotionEvent as unknown as PermissionCapableEvent | undefined;

  if (typeof orientationCtor?.requestPermission === "function") {
    const res = await orientationCtor.requestPermission();
    if (res !== "granted") return false;
  }
  if (typeof motionCtor?.requestPermission === "function") {
    const res = await motionCtor.requestPermission();
    if (res !== "granted") return false;
  }
  return true;
}

export function useDeviceSensors({
  videoRef,
  onOrientationQuat,
  onArModeChange
}: UseDeviceSensorsOptions) {
  const [gyroEnabled, setGyroEnabled] = useState(false);
  const [arEnabled, setArEnabled] = useState(false);
  const [azimuthOffsetDeg, setAzimuthOffsetDeg] = useState(0);
  const [sensorSourceLabel, setSensorSourceLabel] = useState<string>("Gyro");
  const [sensorNotice, setSensorNotice] = useState<string | null>(null);

  const azimuthOffsetRef = useRef(0);
  const fusedQuatRef = useRef<QuaternionTuple | null>(null);
  const gyroRateRef = useRef<{ readonly x: number; readonly y: number; readonly z: number } | null>(
    null
  );
  const lastOrientationMsRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const gyroAcceptingEventsRef = useRef(false);
  const arStartedGyroRef = useRef(false);

  const adjustAzimuthOffset = useCallback((deltaDeg: number) => {
    setAzimuthOffsetDeg((prev) => {
      const next = ((prev + deltaDeg + 180) % 360 + 360) % 360 - 180;
      azimuthOffsetRef.current = next;
      return next;
    });
  }, []);

  const alignAzimuthToTarget = useCallback((expectedAzimuthDeg: number, currentAzimuthDeg: number) => {
    const rawDelta = ((expectedAzimuthDeg - currentAzimuthDeg + 540) % 360) - 180;
    adjustAzimuthOffset(rawDelta);
  }, [adjustAzimuthOffset]);

  const resetAzimuthOffset = useCallback(() => {
    azimuthOffsetRef.current = 0;
    setAzimuthOffsetDeg(0);
  }, []);

  const clearNotice = useCallback(() => {
    setSensorNotice(null);
  }, []);

  const stopCameraStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, [videoRef]);

  useEffect(() => {
    if (!gyroEnabled) {
      gyroAcceptingEventsRef.current = false;
      fusedQuatRef.current = null;
      gyroRateRef.current = null;
      onOrientationQuat(null);
      return;
    }

    gyroAcceptingEventsRef.current = true;
    let receivedEvent = false;
    const noSignalTimer = window.setTimeout(() => {
      if (!receivedEvent) {
        setSensorNotice("No hardware orientation sensor detected on this device.");
        setGyroEnabled(false);
      }
    }, 1500);

    const handleMotion = (e: DeviceMotionEvent) => {
      if (!gyroAcceptingEventsRef.current) return;
      const rate = e.rotationRate;
      if (!rate) return;
      if (rate.alpha === null && rate.beta === null && rate.gamma === null) return;
      gyroRateRef.current = {
        x: (rate.beta ?? 0) * DEG_TO_RAD,
        y: (rate.gamma ?? 0) * DEG_TO_RAD,
        z: (rate.alpha ?? 0) * DEG_TO_RAD
      };
    };

    const handleOrientation = (e: Event) => {
      if (!gyroAcceptingEventsRef.current) return;
      const ev = e as SafariDeviceOrientationEvent;
      if (ev.alpha === null && ev.beta === null && ev.gamma === null) return;
      if (!receivedEvent) {
        receivedEvent = true;
        setSensorNotice(null);
      }

      const nowMs = performance.now();
      const dtSeconds =
        lastOrientationMsRef.current > 0 ? (nowMs - lastOrientationMsRef.current) / 1000 : 0.016;
      lastOrientationMsRef.current = nowMs;

      const screenAngle =
        typeof screen.orientation.angle === "number" ? screen.orientation.angle : 0;
      const targetQuat = deviceOrientationToWorldQuaternion(
        {
          alphaDeg: ev.alpha ?? 0,
          betaDeg: ev.beta ?? 90,
          gammaDeg: ev.gamma ?? 0,
          screenAngleDeg: screenAngle,
          ...(typeof ev.webkitCompassHeading === "number"
            ? { compassHeadingDeg: ev.webkitCompassHeading }
            : {})
        },
        azimuthOffsetRef.current
      );

      const nextQuat = fusedQuatRef.current
        ? complementaryFilterStep(fusedQuatRef.current, targetQuat, gyroRateRef.current, dtSeconds, 0.22)
        : targetQuat;

      fusedQuatRef.current = nextQuat;
      onOrientationQuat(nextQuat);
    };

    const useAbsolute = "ondeviceorientationabsolute" in window;
    setSensorSourceLabel(useAbsolute ? "Mag+Gyro Fusion" : "Gyro");
    if (useAbsolute) {
      window.addEventListener("deviceorientationabsolute", handleOrientation);
    } else {
      window.addEventListener("deviceorientation", handleOrientation);
    }
    window.addEventListener("devicemotion", handleMotion);

    return () => {
      gyroAcceptingEventsRef.current = false;
      window.clearTimeout(noSignalTimer);
      if (useAbsolute) {
        window.removeEventListener("deviceorientationabsolute", handleOrientation);
      } else {
        window.removeEventListener("deviceorientation", handleOrientation);
      }
      window.removeEventListener("devicemotion", handleMotion);
    };
  }, [gyroEnabled, onOrientationQuat]);

  useEffect(() => {
    onArModeChange(arEnabled);
    if (!arEnabled) {
      stopCameraStream();
      return;
    }

    const mediaDevices = navigator.mediaDevices as MediaDevices | undefined;
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
      setSensorNotice("Camera AR stream requires HTTPS or camera support.");
      setArEnabled(false);
      if (arStartedGyroRef.current) {
        arStartedGyroRef.current = false;
        setGyroEnabled(false);
      }
      return;
    }

    let cancelled = false;
    void mediaDevices
      .getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 }
        },
        audio: false
      })
      .then(async (stream) => {
        if (cancelled) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setSensorNotice("Camera permission was denied or no rear camera was found.");
        setArEnabled(false);
        if (arStartedGyroRef.current) {
          arStartedGyroRef.current = false;
          setGyroEnabled(false);
        }
      });

    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [arEnabled, onArModeChange, stopCameraStream, videoRef]);

  const pauseGyro = useCallback(() => {
    // Synchronously release camera sensor lock so immediate flyTo/track uses the last phone angle.
    gyroAcceptingEventsRef.current = false;
    fusedQuatRef.current = null;
    gyroRateRef.current = null;
    arStartedGyroRef.current = false;
    onOrientationQuat(null);
    setGyroEnabled(false);
  }, [onOrientationQuat]);

  const toggleGyro = useCallback(async () => {
    if (gyroEnabled) {
      arStartedGyroRef.current = false;
      setGyroEnabled(false);
      setSensorNotice(null);
      return;
    }
    try {
      const granted = await requestMotionPermissions();
      if (!granted) {
        setSensorNotice("Motion sensor permission denied.");
        return;
      }
      setSensorNotice(null);
      setGyroEnabled(true);
    } catch {
      setSensorNotice("Unable to request motion sensor permission.");
    }
  }, [gyroEnabled]);

  const toggleAr = useCallback(async () => {
    if (arEnabled) {
      setArEnabled(false);
      if (arStartedGyroRef.current) {
        arStartedGyroRef.current = false;
        setGyroEnabled(false);
      }
      return;
    }
    setSensorNotice(null);
    setArEnabled(true);
    if (!gyroEnabled) {
      try {
        const granted = await requestMotionPermissions();
        if (granted) {
          arStartedGyroRef.current = true;
          setGyroEnabled(true);
        }
      } catch {
        // Proceed with AR video even if motion prompt fails so user sees camera feed.
      }
    }
  }, [arEnabled, gyroEnabled]);

  return {
    gyroEnabled,
    arEnabled,
    azimuthOffsetDeg,
    sensorSourceLabel,
    sensorNotice,
    adjustAzimuthOffset,
    alignAzimuthToTarget,
    resetAzimuthOffset,
    clearNotice,
    pauseGyro,
    toggleGyro,
    toggleAr
  };
}
