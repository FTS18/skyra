import { useEffect, useState } from "react";
import { getFirebaseIdToken } from "../../lib/firebaseAuth.ts";
import { resolveGalleryMediaUrl, type GalleryPlateView } from "../../lib/galleryClient.ts";
import { SurveyComparePanel } from "../cosmos/SurveyComparePanel.tsx";

export interface PlateSurveyCompareProps {
  readonly plate: GalleryPlateView;
}

export function PlateSurveyCompare({ plate }: PlateSurveyCompareProps) {
  const [privateBlobUrl, setPrivateBlobUrl] = useState<string | null>(null);
  const directPlateUrl = resolveGalleryMediaUrl(plate.displayUrl);

  useEffect(() => {
    if (plate.visibility !== "private") {
      setPrivateBlobUrl(null);
      return;
    }
    const ctrl = new AbortController();
    const isAborted = (): boolean => ctrl.signal.aborted;
    let created: string | null = null;
    void (async () => {
      const token = await getFirebaseIdToken();
      if (!token || isAborted()) return;
      const res = await fetch(directPlateUrl, {
        headers: { Authorization: `Bearer ${token}` },
        signal: ctrl.signal
      });
      if (!res.ok || isAborted()) return;
      const blob = await res.blob();
      if (isAborted()) return;
      created = URL.createObjectURL(blob);
      setPrivateBlobUrl(created);
    })().catch(() => undefined);

    return () => {
      ctrl.abort();
      if (created) URL.revokeObjectURL(created);
    };
  }, [directPlateUrl, plate.visibility]);

  return (
    <SurveyComparePanel
      imageUrl={plate.visibility === "private" ? privateBlobUrl : directPlateUrl}
      title={plate.title}
      raDeg={plate.raDeg}
      decDeg={plate.decDeg}
      fovDeg={Math.max(plate.fovWDeg, plate.fovHDeg)}
      rollDeg={plate.rollDeg}
      parity={plate.parity}
      photoLabel="Your Plate"
    />
  );
}
