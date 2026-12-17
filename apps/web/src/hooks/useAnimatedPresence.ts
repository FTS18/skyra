import { useEffect, useState } from "react";

export interface AnimatedPresenceState {
  readonly mounted: boolean;
  readonly visible: boolean;
}

/**
 * Keeps overlays mounted through exit transitions and triggers enter transition after initial offscreen paint.
 */
export function useAnimatedPresence(open: boolean, durationMs = 380): AnimatedPresenceState {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let rafTwo = 0;
      const rafOne = requestAnimationFrame(() => {
        rafTwo = requestAnimationFrame(() => {
          setVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(rafOne);
        cancelAnimationFrame(rafTwo);
      };
    }

    setVisible(false);
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, durationMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [durationMs, open]);

  return { mounted, visible };
}
