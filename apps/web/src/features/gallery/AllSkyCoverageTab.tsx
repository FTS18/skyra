import {
  computeAllSkyCoverageStats,
  type AllSkyFrame,
  type AllSkyOverlapHotspot,
  type SkyLandmark
} from "@skyra/astro-core";
import { Compass, Image as ImageIcon, Loader2, MapPin, Minus, Plus, RefreshCw, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { GalleryPlateView } from "../../lib/galleryClient.ts";
import { formatDecDms, formatRaHms } from "../matcher/matcherUtils.ts";
import { AllSkyBlendInspector } from "./AllSkyBlendInspector.tsx";
import { fetchAllPublicPlates } from "./allSkyFeed.ts";
import { AllSkyMapCanvas, type AllSkyMapClickPayload } from "./AllSkyMapCanvas.tsx";
import { AllSkyStatsBar } from "./AllSkyStatsBar.tsx";

export interface AllSkyCoverageTabProps {
  readonly onOpenDetail: (plate: GalleryPlateView) => void;
  readonly onAnalyzePlate?: (plate: GalleryPlateView) => void;
  readonly onBlinkPair?: (plateA: GalleryPlateView, plateB: GalleryPlateView, pool: readonly GalleryPlateView[]) => void;
  readonly onJumpToCoords?: (raHours: number, decDeg: number, fovDeg: number, label: string) => void;
}

export function AllSkyCoverageTab({
  onOpenDetail,
  onAnalyzePlate,
  onBlinkPair,
  onJumpToCoords
}: AllSkyCoverageTabProps) {
  const [plates, setPlates] = useState<readonly GalleryPlateView[]>([]);
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(true);
  const [truncated, setTruncated] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [frame, setFrame] = useState<AllSkyFrame>("galactic");
  const [showLandmarks, setShowLandmarks] = useState(true);
  const [showThumbnails, setShowThumbnails] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [resetToken, setResetToken] = useState(0);
  const [hoverCoord, setHoverCoord] = useState<{ readonly raDeg: number; readonly decDeg: number; readonly lonDeg: number; readonly latDeg: number } | null>(null);
  const [hoverPlate, setHoverPlate] = useState<GalleryPlateView | null>(null);
  const [selectedPlates, setSelectedPlates] = useState<readonly GalleryPlateView[]>([]);
  const [clickedEmpty, setClickedEmpty] = useState<{ readonly raDeg: number; readonly decDeg: number } | null>(null);

  const loadPlates = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchAllPublicPlates();
      setAvailable(res.available);
      setPlates(res.items);
      setTruncated(res.truncated);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load community sky coverage.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlates();
  }, [loadPlates]);

  const stats = useMemo(() => computeAllSkyCoverageStats(plates), [plates]);
  const unclaimedIds = useMemo(() => new Set(stats.unclaimedLandmarks.map((l) => l.id)), [stats.unclaimedLandmarks]);
  const selectedIds = useMemo(() => new Set(selectedPlates.map((p) => p.id)), [selectedPlates]);

  const handleClickSky = (payload: AllSkyMapClickPayload) => {
    if (payload.plates.length > 0) {
      setSelectedPlates(payload.plates);
      setClickedEmpty(null);
    } else {
      setSelectedPlates([]);
      setClickedEmpty({ raDeg: payload.raDeg, decDeg: payload.decDeg });
    }
  };

  const handleSelectHotspot = (spot: AllSkyOverlapHotspot) => {
    const idSet = new Set(spot.plateIds);
    const group = plates.filter((p) => idSet.has(p.id));
    if (group.length > 0) {
      setSelectedPlates(group);
      setClickedEmpty(null);
    }
  };

  const handleJumpLandmark = (lm: SkyLandmark) => {
    if (onJumpToCoords) onJumpToCoords(lm.raDeg / 15, lm.decDeg, 18, lm.label);
    else setClickedEmpty({ raDeg: lm.raDeg, decDeg: lm.decDeg });
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-(--skyra-bg-surface) p-0.5">
          {(["galactic", "equatorial"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={frame === mode}
              onClick={() => {
                setFrame(mode);
              }}
              className={`skyra-touch-btn rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                frame === mode ? "bg-(--skyra-accent)/20 text-(--skyra-accent)" : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              {mode === "galactic" ? "Galactic" : "Equatorial"}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            aria-pressed={showLandmarks}
            onClick={() => {
              setShowLandmarks((v) => !v);
            }}
            className={`skyra-touch-btn inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium ${
              showLandmarks
                ? "border-(--skyra-accent)/40 bg-(--skyra-accent)/15 text-(--skyra-accent)"
                : "border-(--skyra-border) text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
            }`}
          >
            <MapPin size={11} aria-hidden="true" />
            Targets
          </button>
          <button
            type="button"
            aria-pressed={showThumbnails}
            onClick={() => {
              setShowThumbnails((v) => !v);
            }}
            className={`skyra-touch-btn inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium ${
              showThumbnails
                ? "border-(--skyra-accent)/40 bg-(--skyra-accent)/15 text-(--skyra-accent)"
                : "border-(--skyra-border) text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
            }`}
          >
            <ImageIcon size={11} aria-hidden="true" />
            Mosaic
          </button>
          <div className="flex items-center rounded-lg border border-(--skyra-border) bg-(--skyra-bg-surface)/80 p-0.5">
            <button type="button" aria-label="Zoom out" onClick={() => { setZoom((z) => Math.max(1, z / 1.4)); }} className="rounded p-1 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)">
              <Minus size={12} aria-hidden="true" />
            </button>
            <button type="button" aria-label="Zoom in" onClick={() => { setZoom((z) => Math.min(8, z * 1.4)); }} className="rounded p-1 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)">
              <Plus size={12} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Reset sky map view"
              onClick={() => {
                setZoom(1);
                setResetToken((n) => n + 1);
              }}
              className="rounded p-1 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
            >
              <RotateCcw size={12} aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            aria-label="Refresh coverage map"
            onClick={() => {
              void loadPlates();
            }}
            className="skyra-touch-btn rounded-lg border border-(--skyra-border) p-1.5 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} aria-hidden="true" />
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg bg-(--skyra-danger-bg) px-2.5 py-1.5 text-[11px] text-(--skyra-danger-text)">
          {errorMsg}
        </div>
      )}

      {!available && !loading && (
        <div className="rounded-xl bg-(--skyra-surface-hover)/20 p-3 text-[11px] text-(--skyra-text-muted)">
          Public Gallery API is unavailable on this host right now.
        </div>
      )}

      <AllSkyStatsBar stats={stats} truncated={truncated} onSelectHotspot={handleSelectHotspot} onJumpLandmark={handleJumpLandmark} />

      <div className="relative">
        <AllSkyMapCanvas
          frame={frame}
          plates={plates}
          unclaimedIds={unclaimedIds}
          showLandmarks={showLandmarks}
          showThumbnails={showThumbnails}
          zoom={zoom}
          onZoomChange={setZoom}
          resetToken={resetToken}
          selectedPlateIds={selectedIds}
          onHoverCoord={setHoverCoord}
          onHoverPlate={setHoverPlate}
          onClickSky={handleClickSky}
        />
        {loading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-[#070c18]/55">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-(--skyra-bg-surface)/90 px-3 py-1 text-[11px] text-(--skyra-text-secondary)">
              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
              Projecting sky plates...
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-(--skyra-text-muted)">
        <span className="tabular-nums">
          {hoverCoord
            ? frame === "galactic"
              ? `l ${hoverCoord.lonDeg.toFixed(1)}° · b ${hoverCoord.latDeg >= 0 ? "+" : ""}${hoverCoord.latDeg.toFixed(1)}° (RA ${formatRaHms(hoverCoord.raDeg / 15)} Dec ${formatDecDms(hoverCoord.decDeg)})`
              : `RA ${formatRaHms(hoverCoord.raDeg / 15)} · Dec ${formatDecDms(hoverCoord.decDeg)}`
            : "Equal-area Mollweide projection · Click any footprint to inspect or blend, or unclaimed sky to explore."}
        </span>
        {hoverPlate && <span className="truncate font-medium text-(--skyra-accent)">{hoverPlate.title}</span>}
      </div>

      {selectedPlates.length > 0 && (
        <AllSkyBlendInspector
          plates={selectedPlates}
          onOpenDetail={onOpenDetail}
          {...(onAnalyzePlate ? { onAnalyzePlate } : {})}
          {...(onBlinkPair ? { onBlinkPair } : {})}
          {...(onJumpToCoords ? { onJumpToCoords } : {})}
          onClose={() => {
            setSelectedPlates([]);
          }}
        />
      )}

      {clickedEmpty && selectedPlates.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--skyra-surface-hover)/25 px-3 py-2 text-[11px]">
          <span className="tabular-nums text-(--skyra-text-secondary)">
            Unclaimed sky patch at RA {formatRaHms(clickedEmpty.raDeg / 15)} · Dec {formatDecDms(clickedEmpty.decDeg)} — no public plates here yet.
          </span>
          {onJumpToCoords && (
            <button
              type="button"
              onClick={() => {
                onJumpToCoords(clickedEmpty.raDeg / 15, clickedEmpty.decDeg, 20, "Unclaimed Sky");
              }}
              className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-2.5 py-1 font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
            >
              <Compass size={11} aria-hidden="true" />
              Jump in 3D
            </button>
          )}
        </div>
      )}
    </div>
  );
}
