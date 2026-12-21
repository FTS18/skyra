import { useEffect, useRef } from "react";
import { consumePendingSharedImage } from "../lib/shareTargetBridge.ts";

/**
 * Listens for Android ACTION_SEND or PWA Web Share Target images and routes them
 * straight into the Plate Solver.
 */
export function useSharedImageIntent(onSharedImage: (file: File) => void): void {
  const cbRef = useRef(onSharedImage);
  cbRef.current = onSharedImage;

  useEffect(() => {
    let active = true;
    const checkPending = () => {
      void consumePendingSharedImage().then((file) => {
        if (active && file) {
          cbRef.current(file);
        }
      });
    };

    checkPending();
    window.addEventListener("skyra-shared-image", checkPending);
    return () => {
      active = false;
      window.removeEventListener("skyra-shared-image", checkPending);
    };
  }, []);
}
