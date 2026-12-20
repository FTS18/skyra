import { reconstructCameraProjectionModel, raDecToUnitCartesian, type CameraProjectionModel, type CartesianVec3 } from "@skyra/astro-core";
import type { AtlasPlateFootprint, PhotoOverlayRenderOptions } from "@skyra/sky-engine";
import { useCallback, useEffect, useRef, useState } from "react";
import { getFirebaseIdToken } from "../lib/firebaseAuth.ts";
import {
  fetchGalleryAtlas,
  resolveGalleryMediaUrl,
  type GalleryPlateView
} from "../lib/galleryClient.ts";
import { loadImageElement } from "./platePhotoDecode.ts";

export interface UseCommunityAtlasOptions {
  readonly viewMode: "sky" | "orrery";
  readonly centerRaHours: number;
  readonly centerDecDeg: number;
  readonly fovDeg: number;
  readonly setCommunityAtlasFootprints: (
    plates: readonly AtlasPlateFootprint[],
    highlightedId?: string | null
  ) => void;
  readonly setSolvedPhotoOverlay: (
    image: CanvasImageSource | null,
    model: CameraProjectionModel | null,
    options?: Partial<PhotoOverlayRenderOptions> | number
  ) => void;
  readonly flyToUnitEquatorial: (unitEq: CartesianVec3, fovDeg?: number) => void;
  readonly onActiveOverlayChange?: (active: boolean) => void;
  readonly onToast?: (msg: string) => void;
}

export function useCommunityAtlas(opts: UseCommunityAtlasOptions) {
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [plates, setPlates] = useState<readonly GalleryPlateView[]>([]);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [projectedPlateId, setProjectedPlateId] = useState<string | null>(null);
  const lastQueryRef = useRef<{ raDeg: number; decDeg: number; radiusDeg: number } | null>(null);
  const atlasObjUrlRef = useRef<string | null>(null);

  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => {
    if (!enabled || opts.viewMode !== "sky") {
      optsRef.current.setCommunityAtlasFootprints([], null);
      return;
    }
    const raDeg = (((opts.centerRaHours * 15) % 360) + 360) % 360;
    const decDeg = opts.centerDecDeg;
    const radiusDeg = Math.max(8, Math.min(45, opts.fovDeg * 0.85));
    const prev = lastQueryRef.current;
    if (
      prev &&
      Math.hypot(raDeg - prev.raDeg, decDeg - prev.decDeg) < Math.max(2, radiusDeg * 0.25) &&
      Math.abs(radiusDeg - prev.radiusDeg) < 6
    ) {
      return;
    }

    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      void fetchGalleryAtlas({ raDeg, decDeg, radiusDeg, signal: ctrl.signal })
        .then((res) => {
          if (ctrl.signal.aborted) return;
          lastQueryRef.current = { raDeg, decDeg, radiusDeg };
          setPlates(res.items);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false);
        });
    }, 380);

    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [enabled, opts.centerDecDeg, opts.centerRaHours, opts.fovDeg, opts.viewMode]);

  useEffect(() => {
    if (!enabled || opts.viewMode !== "sky") {
      optsRef.current.setCommunityAtlasFootprints([], null);
      return;
    }
    optsRef.current.setCommunityAtlasFootprints(plates, highlightedId ?? projectedPlateId);
  }, [enabled, highlightedId, opts.viewMode, plates, projectedPlateId]);

  const toggleAtlas = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev;
      if (!next) {
        lastQueryRef.current = null;
        setHighlightedId(null);
      } else {
        optsRef.current.onToast?.("Skyra Live Atlas enabled — community sky footprints loaded");
      }
      return next;
    });
  }, []);

  const projectPlateOnSky = useCallback(async (plate: GalleryPlateView) => {
    const mediaUrl = resolveGalleryMediaUrl(plate.displayUrl);
    let objUrl: string | null = null;
    try {
      const headers: Record<string, string> = {};
      if (plate.visibility === "private") {
        const token = await getFirebaseIdToken();
        if (token) headers["Authorization"] = `Bearer ${token}`;
      }
      const res = await fetch(mediaUrl, { headers, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${String(res.status)}`);
      objUrl = URL.createObjectURL(await res.blob());
      const img = await loadImageElement(objUrl);
      if (atlasObjUrlRef.current) URL.revokeObjectURL(atlasObjUrlRef.current);
      atlasObjUrlRef.current = objUrl;

      const width = img.naturalWidth || 1280;
      const height = img.naturalHeight || 960;
      const model = reconstructCameraProjectionModel({
        centerRaHours: plate.raDeg / 15,
        centerDecDeg: plate.decDeg,
        fovHeightDeg: plate.fovHDeg,
        rollDeg: plate.rollDeg,
        parity: plate.parity,
        width,
        height
      });
      optsRef.current.setSolvedPhotoOverlay(img, model, {
        opacity: 0.72,
        edgeFeather: 0.14
      });
      optsRef.current.onActiveOverlayChange?.(true);
      setProjectedPlateId(plate.id);
      setHighlightedId(plate.id);
      optsRef.current.flyToUnitEquatorial(
        raDecToUnitCartesian(plate.raDeg / 15, plate.decDeg),
        Math.min(100, Math.max(2.5, plate.fovHDeg * 1.45))
      );
      optsRef.current.onToast?.(`Projected "${plate.title}" onto 3D sky`);
    } catch {
      if (objUrl) URL.revokeObjectURL(objUrl);
      optsRef.current.onToast?.(`Could not project "${plate.title}" onto 3D sky`);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (atlasObjUrlRef.current) {
        URL.revokeObjectURL(atlasObjUrlRef.current);
        atlasObjUrlRef.current = null;
      }
    };
  }, []);

  return {
    enabled,
    loading,
    plates,
    highlightedId,
    projectedPlateId,
    setHighlightedId,
    setProjectedPlateId,
    toggleAtlas,
    projectPlateOnSky
  };
}
