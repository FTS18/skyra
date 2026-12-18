import { useCallback, useEffect, useState } from "react";

interface SkyraNativeBridge {
  readonly setKeepAwake?: (enabled: boolean) => void;
  readonly setImmersive?: (enabled: boolean) => void;
  readonly setVolumeZoomEnabled?: (enabled: boolean) => void;
}

interface SkyraNativeWindow extends Window {
  readonly SkyraNative?: SkyraNativeBridge;
}

/**
 * Coordinates screen KeepAwake (Android flag + Web WakeLock), immersive bar visibility, and Android volume zoom.
 */
export function useWakeLockAndImmersive(keepAwake = true, volumeZoomEnabled = true) {
  const [immersiveHudHidden, setImmersiveHudHidden] = useState(false);

  useEffect(() => {
    const bridge = (window as SkyraNativeWindow).SkyraNative;
    bridge?.setKeepAwake?.(keepAwake);
    if (!keepAwake) return;

    let sentinel: WakeLockSentinel | null = null;
    let released = false;

    const acquire = async () => {
      if (!("wakeLock" in navigator) || released || document.visibilityState !== "visible") return;
      try {
        sentinel = await navigator.wakeLock.request("screen");
      } catch {
        // Ignore browsers blocking WakeLock on low-battery/unsupported contexts.
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void acquire();
      }
    };

    void acquire();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (sentinel) {
        void sentinel.release().catch(() => undefined);
      }
    };
  }, [keepAwake]);

  useEffect(() => {
    const bridge = (window as SkyraNativeWindow).SkyraNative;
    bridge?.setVolumeZoomEnabled?.(volumeZoomEnabled);
  }, [volumeZoomEnabled]);

  useEffect(() => {
    const bridge = (window as SkyraNativeWindow).SkyraNative;
    bridge?.setImmersive?.(true);
  }, [immersiveHudHidden]);

  const toggleImmersiveHud = useCallback(() => {
    setImmersiveHudHidden((prev) => !prev);
  }, []);

  return {
    immersiveHudHidden,
    setImmersiveHudHidden,
    toggleImmersiveHud
  };
}
