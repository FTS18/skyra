import { reconstructCameraProjectionModel, raDecToUnitCartesian, type CameraProjectionModel, type CartesianVec3 } from "@skyra/astro-core";
import type { AtlasPlateFootprint, PhotoOverlayRenderOptions } from "@skyra/sky-engine";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getFirebaseIdToken } from "../lib/firebaseAuth.ts";
import {
  fetchGalleryAtlas,
  fetchGalleryFeed,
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
  const [error, setError] = useState<string | null>(null);
  const [inViewPlates, setInViewPlates] = useState<readonly GalleryPlateView[]>([]);
  const [allPlates, setAllPlates] = useState<readonly GalleryPlateView[]>([]);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [projectedPlateId, setProjectedPlateId] = useState<string | null>(null);
  const lastQueryRef = useRef<{ raDeg: number; decDeg: number; radiusDeg: number } | null>(null);
  const atlasObjUrlRef = useRef<string | null>(null);

  const optsRef = useRef(opts);
  optsRef.current = opts;
  const coordsRef = useRef({
    raHours: opts.centerRaHours,
    decDeg: opts.centerDecDeg,
    fovDeg: opts.fovDeg
  });
  coordsRef.current = {
    raHours: opts.centerRaHours,
    decDeg: opts.centerDecDeg,
    fovDeg: opts.fovDeg
  };

  const runAtlasFetch = useCallback(async (forceAll: boolean, signal?: AbortSignal) => {
    const { raHours, decDeg, fovDeg } = coordsRef.current;
    const raDeg = (((raHours * 15) % 360) + 360) % 360;
    const radiusDeg = Math.max(8, Math.min(45, fovDeg * 0.85));

    setLoading(true);
    setError(null);
    try {
      const [atlasRes, feedRes] = await Promise.all([
        fetchGalleryAtlas({ raDeg, decDeg, radiusDeg, ...(signal ? { signal } : {}) }),
        forceAll
          ? fetchGalleryFeed({ limit: 24, sort: "likes" }).catch(() => null)
          : Promise.resolve(null)
      ]);
      if (signal?.aborted) return;
      lastQueryRef.current = { raDeg, decDeg, radiusDeg };
      setInViewPlates(atlasRes.items);
      if (feedRes && Array.isArray(feedRes.items)) {
        setAllPlates(feedRes.items);
      }
    } catch (err: unknown) {
      if (!signal?.aborted) {
        setError(err instanceof Error ? err.message : "Could not reach Skyra Atlas.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled || opts.viewMode !== "sky") {
      optsRef.current.setCommunityAtlasFootprints([], null);
      return;
    }

    const ctrl = new AbortController();
    void runAtlasFetch(true, ctrl.signal);

    // Poll camera movement at 1 Hz so continuous sidereal drift never cancels the fetch.
    const intervalId = window.setInterval(() => {
      const { raHours, decDeg, fovDeg } = coordsRef.current;
      const raDeg = (((raHours * 15) % 360) + 360) % 360;
      const radiusDeg = Math.max(8, Math.min(45, fovDeg * 0.85));
      const prev = lastQueryRef.current;
      if (
        prev &&
        Math.hypot(raDeg - prev.raDeg, decDeg - prev.decDeg) < Math.max(3, radiusDeg * 0.25) &&
        Math.abs(radiusDeg - prev.radiusDeg) < 6
      ) {
        return;
      }
      void runAtlasFetch(false, ctrl.signal);
    }, 1000);

    return () => {
      ctrl.abort();
      window.clearInterval(intervalId);
    };
  }, [enabled, opts.viewMode, runAtlasFetch]);

  const combinedFootprints = useMemo(() => {
    const byId = new Map<string, GalleryPlateView>();
    for (const p of inViewPlates) byId.set(p.id, p);
    for (const p of allPlates) {
      if (!byId.has(p.id)) byId.set(p.id, p);
    }
    return [...byId.values()];
  }, [allPlates, inViewPlates]);

  const displayPlates = inViewPlates.length > 0 ? inViewPlates : allPlates;

  useEffect(() => {
    if (!enabled || opts.viewMode !== "sky") {
      optsRef.current.setCommunityAtlasFootprints([], null);
      return;
    }
    optsRef.current.setCommunityAtlasFootprints(combinedFootprints, highlightedId ?? projectedPlateId);
  }, [combinedFootprints, enabled, highlightedId, opts.viewMode, projectedPlateId]);

  const toggleAtlas = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev;
      if (!next) {
        lastQueryRef.current = null;
        setHighlightedId(null);
      } else {
        optsRef.current.onToast?.("Skyra Live Atlas enabled — loading community sky footprints");
      }
      return next;
    });
  }, []);

  const refreshAtlas = useCallback(() => {
    void runAtlasFetch(true);
  }, [runAtlasFetch]);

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
    error,
    plates: displayPlates,
    inViewCount: inViewPlates.length,
    totalCount: combinedFootprints.length,
    highlightedId,
    projectedPlateId,
    setHighlightedId,
    setProjectedPlateId,
    toggleAtlas,
    refreshAtlas,
    projectPlateOnSky
  };
}
