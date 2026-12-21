import { useEffect, useRef, useState } from "react";

type SplashPhase = "loading" | "exiting" | "done";

const SPLASH_DURATION_MS = 3000;
const SPLASH_FADE_MS = 360;

export function SplashScreen() {
  const [phase, setPhase] = useState<SplashPhase>("loading");
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const start = performance.now();
    let rafId = 0;

    // Drive progress via rAF so the 3s bar still fills smoothly when OS reduced-motion disables CSS keyframes.
    const tick = (now: number) => {
      const linear = Math.min(1, Math.max(0, (now - start) / SPLASH_DURATION_MS));
      const eased = 1 - (1 - linear) ** 1.65;
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${eased.toFixed(4)})`;
      }
      if (linear < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setPhase("exiting");
      }
    };

    rafId = window.requestAnimationFrame(tick);
    const doneTimer = window.setTimeout(() => {
      setPhase("done");
    }, SPLASH_DURATION_MS + SPLASH_FADE_MS);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(doneTimer);
    };
  }, []);

  if (phase === "done") return null;

  const isExiting = phase === "exiting";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Skyra"
      className={`fixed inset-0 z-200 flex flex-col items-center justify-center bg-(--skyra-bg-canvas) transition-opacity duration-360 ease-out ${
        isExiting ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <svg
        viewBox="96 96 320 320"
        fill="none"
        role="img"
        aria-label="Skyra"
        className="h-24 w-24 text-(--skyra-text-primary) select-none sm:h-28 sm:w-28"
      >
        <circle cx="256" cy="256" r="142" stroke="#7dd3fc" strokeOpacity="0.38" strokeWidth="9" />
        <circle cx="256" cy="256" r="92" stroke="currentColor" strokeOpacity="0.5" strokeWidth="5.5" />
        <path
          d="M256 128L275 237L384 256L275 275L256 384L237 275L128 256L237 237Z"
          fill="currentColor"
        />
        <circle cx="344" cy="168" r="11" fill="#34d399" />
      </svg>

      <div
        aria-hidden="true"
        className="mt-8 h-0.5 w-36 overflow-hidden rounded-full bg-(--skyra-text-primary)/20 sm:w-44"
      >
        <div
          ref={barRef}
          className="h-full w-full origin-left rounded-full bg-(--skyra-text-primary)"
          style={{ transform: "scaleX(0)" }}
        />
      </div>
    </div>
  );
}
