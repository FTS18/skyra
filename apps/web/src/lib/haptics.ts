export type HapticStyle = "light" | "medium" | "success";

interface SkyraNativeHaptics {
  readonly triggerHaptic?: (kind: string) => void;
}

interface HapticWindow extends Window {
  readonly SkyraNative?: SkyraNativeHaptics;
}

const HAPTIC_COOLDOWN_MS = 35;
let lastHapticAtMs = 0;

/**
 * Triggers a light tactile detent via the Android native view bridge or Web Vibration API.
 */
export function triggerHaptic(style: HapticStyle = "light"): void {
  if (typeof window === "undefined") return;
  const now = performance.now();
  if (now - lastHapticAtMs < HAPTIC_COOLDOWN_MS) return;
  lastHapticAtMs = now;

  try {
    const bridge = (window as HapticWindow).SkyraNative;
    if (bridge?.triggerHaptic) {
      bridge.triggerHaptic(style);
      return;
    }
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(style === "medium" ? 34 : style === "success" ? [20, 40, 26] : 22);
    }
  } catch {
    // Ignore haptic failures on restricted or unsupported WebViews.
  }
}
