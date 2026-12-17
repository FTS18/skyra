import { useEffect, useState } from "react";

const MOBILE_MEDIA_QUERY = "(max-width: 639px)";

/**
 * Tracks mobile viewport breakpoint (<640px) safely after mount for portal/sheet switching.
 */
export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
    const update = () => {
      setIsMobile(mql.matches);
    };
    update();
    mql.addEventListener("change", update);
    return () => {
      mql.removeEventListener("change", update);
    };
  }, []);

  return isMobile;
}
