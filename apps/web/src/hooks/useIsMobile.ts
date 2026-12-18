import { useEffect, useState } from "react";

const MOBILE_MEDIA_QUERY = "(max-width: 639px)";
const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const mql = window.matchMedia(query);
    const update = () => {
      setMatches(mql.matches);
    };
    update();
    mql.addEventListener("change", update);
    return () => {
      mql.removeEventListener("change", update);
    };
  }, [query]);

  return matches;
}

/**
 * Tracks mobile viewport breakpoint (<640px) safely after mount for portal/sheet switching.
 */
export function useIsMobile(): boolean {
  return useMediaQuery(MOBILE_MEDIA_QUERY);
}

/**
 * Tracks desktop viewport breakpoint (>=1024px) safely after mount for HUD layout switching.
 */
export function useIsDesktop(): boolean {
  return useMediaQuery(DESKTOP_MEDIA_QUERY);
}
